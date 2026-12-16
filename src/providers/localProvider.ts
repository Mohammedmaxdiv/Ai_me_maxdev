import type { ModelInfo, StreamEvent } from '@/src/types';
import type { AIProvider, KeyTestResult, ProviderSendOptions } from '@/src/providers/base';
import { localLlamaRuntime } from '@/src/inference/LocalLlamaRuntime';
import { liveClusterClient } from '@/src/realtime/LiveStateManager';
import { useAppStore } from '@/src/stores/useAppStore';
import { distributedInferenceCoordinator } from '@/src/inference/DistributedInferenceCoordinator';

export const LOCAL_MODELS: ModelInfo[] = [
  {
    id: 'local-gguf-active',
    providerId: 'local',
    name: 'Local GGUF (llama.cpp)',
    contextWindowTokens: 8192,
    supportsStreaming: true,
    supportsVision: false,
    phaseAvailable: true,
    descriptionAr: 'تشغيل النماذج المحلية GGUF عبر llama.cpp على هاتف واحد أو بالتوزيع بين الهواتف',
    descriptionEn: 'Run local GGUF models via llama.cpp on a single phone or distributed across peers',
  },
];

export class LocalModelProvider implements AIProvider {
  readonly id = 'local' as const;
  readonly displayName = 'Local Model (llama.cpp)';
  readonly models = LOCAL_MODELS;

  async *streamChat(options: ProviderSendOptions): AsyncGenerator<StreamEvent, void, unknown> {
    const appState = useAppStore.getState();
    const { llamaInit, llamaGen, language } = appState.settings;

    // Auto-load target model if user picked a downloaded/selected local model that is not loaded yet
    if (!localLlamaRuntime.isLoaded()) {
      const targetModel =
        appState.localModels.find((m) => m.id === options.modelId) ??
        appState.localModels.find((m) => m.isDownloaded || localLlamaRuntime.getLocalBlobs(m.id));

      if (!targetModel) {
        yield {
          type: 'error',
          error:
            language === 'ar'
              ? 'لا يوجد نموذج GGUF محمّل حالياً. افتح «النماذج» واختر ملف GGUF من جهازك أو حمّل نموذجاً من Hugging Face.'
              : 'No local GGUF model loaded yet. Open Models to pick a GGUF file or download from Hugging Face.',
          errorCode: 'BAD_REQUEST',
        };
        return;
      }

      try {
        await localLlamaRuntime.loadModel(targetModel, llamaInit);
      } catch (err) {
        yield {
          type: 'error',
          error: err instanceof Error ? err.message : 'Failed to initialize local llama.cpp model.',
          errorCode: 'PROVIDER_ERROR',
        };
        return;
      }
    }

    const loadedState = localLlamaRuntime.getState();
    const clusterNodes = liveClusterClient
      .getState()
      .nodes.filter((n) => n.authenticated && n.consentGranted && n.state !== 'offline');
    const workerNodes = clusterNodes.filter((n) => !n.isLocalDevice && n.role === 'worker');

    // Compute real layer distribution plan across available consenting devices
    const totalLayers = loadedState.nLayerLoaded || loadedState.loadedModel?.layerCount || 24;
    const plan = distributedInferenceCoordinator.layerScheduler.planLayers(
      totalLayers,
      clusterNodes.map((n) => ({
        nodeId: n.nodeId,
        deviceName: n.deviceName,
        role: n.role,
        freeRamMb:
          n.resources?.ramAvailableMb ??
          (n.resources?.deviceMemoryApproxGb ? n.resources.deviceMemoryApproxGb * 700 : 2048),
        cpuLogicalCores: n.resources?.cpuLogicalCores,
        thermalCelsius: n.resources?.thermalCelsius,
        batteryCharging: n.resources?.batteryCharging,
        measuredTokensPerSec: n.measuredTokensPerSec,
        rpcEndpoint: n.rpcEndpoint,
      })),
      loadedState.loadedModel?.sizeBytes ?? 0,
      loadedState.loadedModel ? localLlamaRuntime.getParsedHeader(loadedState.loadedModel.id) : undefined
    );

    let enrichedMessages = [...options.messages];
    let executionMode: 'single_device' | 'speculative_cluster' | 'chunk_parallel' = 'single_device';
    let distributedNodesUsed = 1;

    // Multi-phone efficiency: distribute attached file / long context prefill across ready worker phones
    const allowDistributed =
      llamaInit.distributedStrategy !== 'single_only' &&
      llamaInit.hardwareBackend !== 'cpu' &&
      workerNodes.length > 0;

    if (allowDistributed && options.attachedFiles.length > 0) {
      const toolId = `cluster_prefill_${Date.now()}`;
      yield {
        type: 'tool_start',
        toolCallId: toolId,
        toolName: 'llama_cluster_prefill',
        toolLabel:
          language === 'ar'
            ? `توزيع تحليل السياق على ${workerNodes.length + 1} أجهزة (${plan.map((p) => `${p.deviceName}: L${p.startLayer}-${p.endLayer}`).join(' | ')})`
            : `Distributing context evaluation across ${workerNodes.length + 1} devices`,
        toolStatus: 'running',
      };

      const fileSummaries: string[] = [];
      const evalPromises = options.attachedFiles.slice(0, workerNodes.length).map(async (file, idx) => {
        const peer = workerNodes[idx % workerNodes.length];
        const excerpt = (file.extractedText || '').slice(0, 2800);
        if (!excerpt.trim()) return null;
        try {
          const res = await liveClusterClient.dispatchTaskAndAwait({
            targetNodeId: peer.nodeId,
            kind: 'llama_chunk_eval',
            title: `تلخيص مقطع: ${file.name}`,
            payload: {
              fileName: file.name,
              chunkText: excerpt,
              question: options.messages[options.messages.length - 1]?.content || '',
            },
            timeoutMs: 25_000,
          });
          if (res.ok && res.resultSummary) {
            distributedNodesUsed++;
            return `[من الجهاز المساعد ${peer.deviceName} - ${file.name}]:\n${res.resultSummary}`;
          }
        } catch {
          // Graceful fallback to local execution on coordinator
        }
        return null;
      });

      const results = await Promise.all(evalPromises);
      for (const r of results) {
        if (r) fileSummaries.push(r);
      }

      if (fileSummaries.length > 0) {
        executionMode = 'chunk_parallel';
        const lastIdx = enrichedMessages.length - 1;
        if (lastIdx >= 0) {
          enrichedMessages[lastIdx] = {
            ...enrichedMessages[lastIdx],
            content: `${enrichedMessages[lastIdx].content}\n\n${fileSummaries.join('\n\n')}`,
          };
        }
      }

      yield {
        type: 'tool_end',
        toolCallId: toolId,
        toolName: 'llama_cluster_prefill',
        toolLabel:
          language === 'ar'
            ? fileSummaries.length > 0
              ? `تم دمج نتائج ${fileSummaries.length} جهاز مساعد عبر llama.cpp`
              : 'متابعة التنفيذ محلياً على هذا الجهاز'
            : fileSummaries.length > 0
              ? `Merged parallel llama.cpp results from ${fileSummaries.length} peer(s)`
              : 'Proceeding on local coordinator device',
        toolStatus: 'completed',
      };
    }

    let lastPromptSpeed: number | undefined;
    let lastDecodeSpeed: number | undefined;

    try {
      for await (const chunk of localLlamaRuntime.streamChat({
        messages: enrichedMessages,
        systemPrompt: options.systemPrompt,
        genConfig: llamaGen,
        signal: options.signal,
      })) {
        lastPromptSpeed = chunk.promptTokPerSec ?? lastPromptSpeed;
        lastDecodeSpeed = chunk.decodeTokPerSec ?? lastDecodeSpeed;
        yield {
          type: 'delta',
          text: chunk.text,
          generationMetrics: {
            promptTokensPerSec: lastPromptSpeed,
            tokensPerSec: lastDecodeSpeed,
            distributedNodes: distributedNodesUsed,
            executionMode,
          },
        };
      }

      yield {
        type: 'done',
        generationMetrics: {
          promptTokensPerSec: lastPromptSpeed,
          tokensPerSec: lastDecodeSpeed,
          distributedNodes: distributedNodesUsed,
          executionMode,
        },
      };
    } catch (err) {
      if (options.signal.aborted) {
        yield { type: 'done' };
        return;
      }
      yield {
        type: 'error',
        error: err instanceof Error ? err.message : 'Local llama.cpp generation failed.',
        errorCode: 'PROVIDER_ERROR',
      };
    }
  }

  async testKey(): Promise<KeyTestResult> {
    const loaded = localLlamaRuntime.getState().loadedModel;
    return {
      valid: true,
      status: 'valid',
      message: loaded
        ? `llama.cpp ready (${loaded.name})`
        : 'Local llama.cpp runtime is ready. Load a GGUF file in Models.',
    };
  }
}
