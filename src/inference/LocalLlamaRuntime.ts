import { CacheManager, Wllama, LoggerWithoutDebug, type AssetsPathConfig } from '@wllama/wllama';
import type {
  BenchmarkRunRecord,
  ChatMessage,
  LlamaGenerationConfig,
  LlamaInitConfig,
  LocalModelEntry,
} from '@/src/types';
import { inspectGgufBlobHeader, type GgufParsedHeader } from '@/src/inference/ggufParser';
import { smartModelStorageBackend } from '@/src/inference/modelCacheBackend';
import { createSafBackedGgufBlob } from '@/src/services/safBridge';

const WLLAMA_ASSETS: AssetsPathConfig = {
  default: '/wllama/wllama.wasm',
};

const MAX_PERSISTABLE_LOCAL_GGUF_BYTES = 512 * 1024 * 1024; // 512 MB cap for browser IndexedDB local file copy

export interface LocalRuntimeState {
  status: 'idle' | 'downloading' | 'loading' | 'ready' | 'generating' | 'error';
  loadedModel: LocalModelEntry | null;
  downloadingModelId: string | null;
  progressPercent: number | null;
  progressStage: string | null;
  error: string | null;
  isMultithread: boolean;
  threadsUsed: number;
  webGpuUsed: boolean;
  nCtxLoaded: number;
  nLayerLoaded: number;
  lastPromptTokPerSec: number | null;
  lastDecodeTokPerSec: number | null;
}

class LocalLlamaRuntimeService {
  private wllama: Wllama | null = null;
  private cacheManager: CacheManager | null = null;
  private localBlobsByModelId = new Map<string, Blob[]>();
  private draftBlobsByModelId = new Map<string, Blob>();
  private parsedHeaderByModelId = new Map<string, GgufParsedHeader>();
  private activeDownloadAbort: AbortController | null = null;
  private listeners = new Set<(state: LocalRuntimeState) => void>();

  private state: LocalRuntimeState = {
    status: 'idle',
    loadedModel: null,
    downloadingModelId: null,
    progressPercent: null,
    progressStage: null,
    error: null,
    isMultithread: false,
    threadsUsed: 1,
    webGpuUsed: false,
    nCtxLoaded: 0,
    nLayerLoaded: 0,
    lastPromptTokPerSec: null,
    lastDecodeTokPerSec: null,
  };

  subscribe(listener: (state: LocalRuntimeState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getState(): LocalRuntimeState {
    return this.state;
  }

  private setState(patch: Partial<LocalRuntimeState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private ensureCacheManager(): CacheManager {
    if (!this.cacheManager) {
      this.cacheManager = new CacheManager([smartModelStorageBackend]);
    }
    return this.cacheManager;
  }

  private ensureInstance(): Wllama {
    if (!this.wllama) {
      const cacheManager = this.ensureCacheManager();
      this.wllama = new Wllama(WLLAMA_ASSETS, {
        suppressNativeLog: true,
        logger: LoggerWithoutDebug,
        parallelDownloads: 2,
        allowOffline: true,
        cacheManager,
      });
      // Always serve compat WASM from local bundle so offline/mobile never touches external CDNs
      this.wllama.setCompat({ wasm: '/wllama/wllama-compat.wasm' });
    }
    return this.wllama;
  }

  registerLocalBlobs(modelId: string, blobs: Blob[], header?: GgufParsedHeader) {
    this.localBlobsByModelId.set(modelId, blobs);
    if (header) this.parsedHeaderByModelId.set(modelId, header);
  }

  async persistLocalBlobs(modelId: string, blobs: Blob[]): Promise<boolean> {
    const totalBytes = blobs.reduce((sum, b) => sum + b.size, 0);
    if (totalBytes <= 0 || totalBytes > MAX_PERSISTABLE_LOCAL_GGUF_BYTES) {
      return false;
    }
    try {
      for (let i = 0; i < blobs.length; i++) {
        const key = `local-gguf::${modelId}::${i}`;
        await smartModelStorageBackend.write(key, blobs[i].stream() as ReadableStream<Uint8Array>);
      }
      return true;
    } catch {
      return false;
    }
  }

  async restoreLocalBlobs(model: LocalModelEntry): Promise<Blob[] | undefined> {
    const inMemory = this.localBlobsByModelId.get(model.id);
    if (inMemory && inMemory.length > 0) return inMemory;

    if (model.safUri) {
      const safBlob = createSafBackedGgufBlob(model.safUri, model.fileName, model.sizeBytes);
      this.localBlobsByModelId.set(model.id, [safBlob]);
      return [safBlob];
    }

    const shardCount = Math.max(1, model.shardCount || 1);
    const restored: Blob[] = [];
    for (let i = 0; i < shardCount; i++) {
      const blob = await smartModelStorageBackend.read(`local-gguf::${model.id}::${i}`).catch(() => null);
      if (!blob || blob.size === 0) {
        return undefined;
      }
      restored.push(blob);
    }
    if (restored.length > 0) {
      this.localBlobsByModelId.set(model.id, restored);
      return restored;
    }
    return undefined;
  }

  async hasPersistedLocalBlobs(model: LocalModelEntry): Promise<boolean> {
    if (this.localBlobsByModelId.has(model.id)) return true;
    if (model.safUri) return true;
    const size = await smartModelStorageBackend.getSize(`local-gguf::${model.id}::0`).catch(() => -1);
    return size > 0;
  }

  registerDraftBlob(modelId: string, draftBlob: Blob) {
    this.draftBlobsByModelId.set(modelId, draftBlob);
  }

  getLocalBlobs(modelId: string): Blob[] | undefined {
    return this.localBlobsByModelId.get(modelId);
  }

  getParsedHeader(modelId: string): GgufParsedHeader | undefined {
    return this.parsedHeaderByModelId.get(modelId);
  }

  async inspectLocalFiles(files: Blob[]): Promise<GgufParsedHeader> {
    if (files.length === 0) {
      throw new Error('لم يتم اختيار ملف GGUF.');
    }
    const header = await inspectGgufBlobHeader(files[0]);
    if (!header.validMagic) {
      throw new Error('الملف المختار ليس بصيغة GGUF صالحة (توقيع GGUF مفقود).');
    }
    return header;
  }

  isWebGpuSupported(): boolean {
    try {
      return this.ensureInstance().isSupportWebGPU();
    } catch {
      return typeof navigator !== 'undefined' && 'gpu' in navigator;
    }
  }

  async listCachedDownloads(): Promise<Array<{ url: string; size: number }>> {
    try {
      const wllama = this.ensureInstance();
      const models = await wllama.modelManager.getModels();
      return models.map((m) => ({ url: m.url, size: m.size }));
    } catch {
      return [];
    }
  }

  cancelActiveDownload() {
    if (this.activeDownloadAbort) {
      this.activeDownloadAbort.abort();
      this.activeDownloadAbort = null;
    }
  }

  private async downloadViaServerProxy(
    model: LocalModelEntry,
    signal: AbortSignal,
    onProgress?: (loaded: number, total: number) => void
  ): Promise<void> {
    if (!model.downloadUrl) {
      throw new Error('Missing downloadUrl');
    }
    const cacheManager = this.ensureCacheManager();
    const safeFileName = encodeURIComponent(model.fileName || 'model.gguf');
    const proxyUrl = `/api/hf/download/${safeFileName}?url=${encodeURIComponent(model.downloadUrl)}`;

    const response = await fetch(proxyUrl, { signal });
    if (!response.ok || !response.body) {
      throw new Error(`فشل تنزيل النموذج عبر الخادم: HTTP ${response.status}`);
    }

    const headerTotal = Number(response.headers.get('content-length') || '0');
    const total = headerTotal > 0 ? headerTotal : model.sizeBytes || 0;
    const etag = (response.headers.get('etag') || '').replace(/[^A-Za-z0-9]/g, '');
    let loaded = 0;
    let lastReportAt = 0;

    const progressStream = new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        loaded += chunk.byteLength;
        const now = Date.now();
        if (now - lastReportAt > 100) {
          lastReportAt = now;
          const pct = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 0;
          this.setState({
            status: 'downloading',
            downloadingModelId: model.id,
            progressPercent: pct,
            progressStage: `${(loaded / (1024 * 1024)).toFixed(1)} MB / ${(total / (1024 * 1024)).toFixed(1)} MB`,
          });
          onProgress?.(loaded, total);
        }
        controller.enqueue(chunk);
      },
      flush: () => {
        onProgress?.(loaded, total || loaded);
      },
    });

    const fileKey = await cacheManager.getNameFromURL(model.downloadUrl);
    await cacheManager.write(fileKey, response.body.pipeThrough(progressStream), {
      originalURL: model.downloadUrl,
      originalSize: total || loaded,
      etag,
    });
  }

  async downloadHuggingFaceModel(
    model: LocalModelEntry,
    onProgress?: (loaded: number, total: number) => void,
    externalSignal?: AbortSignal
  ): Promise<void> {
    if (!model.downloadUrl) {
      throw new Error('رابط تنزيل GGUF غير متوفر لهذا النموذج.');
    }
    const wllama = this.ensureInstance();
    const internalAbort = new AbortController();
    this.activeDownloadAbort = internalAbort;
    const onExternalAbort = () => internalAbort.abort();
    externalSignal?.addEventListener('abort', onExternalAbort);

    this.setState({
      status: 'downloading',
      downloadingModelId: model.id,
      progressPercent: 0,
      progressStage: `تنزيل ${model.name}`,
      error: null,
    });

    try {
      let directSucceeded = false;
      try {
        await wllama.modelManager.downloadModel(model.downloadUrl, {
          signal: internalAbort.signal,
          connections: 2,
          retries: 1,
          progressCallback: ({ loaded, total }) => {
            const effectiveTotal = total || model.sizeBytes || 0;
            const pct = effectiveTotal > 0 ? Math.min(99, Math.round((loaded / effectiveTotal) * 100)) : 0;
            this.setState({
              status: 'downloading',
              downloadingModelId: model.id,
              progressPercent: pct,
              progressStage: `${(loaded / (1024 * 1024)).toFixed(1)} MB / ${(effectiveTotal / (1024 * 1024)).toFixed(1)} MB`,
            });
            onProgress?.(loaded, effectiveTotal);
          },
        });
        directSucceeded = true;
      } catch (directErr) {
        if (internalAbort.signal.aborted) {
          throw directErr;
        }
        // Fallback transparently to same-origin streaming proxy for CORS/mobile WebView compatibility
        await this.downloadViaServerProxy(model, internalAbort.signal, onProgress);
        directSucceeded = true;
      }

      if (directSucceeded) {
        this.setState({
          status: this.state.loadedModel ? 'ready' : 'idle',
          downloadingModelId: null,
          progressPercent: null,
          progressStage: null,
        });
      }
    } catch (err) {
      const isAbort =
        internalAbort.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      if (isAbort) {
        this.setState({
          status: this.state.loadedModel ? 'ready' : 'idle',
          downloadingModelId: null,
          progressPercent: null,
          progressStage: null,
          error: null,
        });
        throw new DOMException('Download cancelled', 'AbortError');
      }
      const msg = err instanceof Error ? err.message : String(err);
      this.setState({
        status: 'error',
        downloadingModelId: null,
        error: msg,
        progressPercent: null,
        progressStage: null,
      });
      throw err;
    } finally {
      externalSignal?.removeEventListener('abort', onExternalAbort);
      if (this.activeDownloadAbort === internalAbort) {
        this.activeDownloadAbort = null;
      }
    }
  }

  async removeCachedModel(modelId: string, downloadUrl?: string, shardCount: number = 1): Promise<void> {
    this.localBlobsByModelId.delete(modelId);
    for (let i = 0; i < Math.max(1, shardCount); i++) {
      await smartModelStorageBackend.delete(`local-gguf::${modelId}::${i}`).catch(() => {});
    }
    if (!downloadUrl) return;
    try {
      const wllama = this.ensureInstance();
      const models = await wllama.modelManager.getModels({ includeInvalid: true });
      const found = models.find((m) => m.url === downloadUrl);
      if (found) await found.remove();
      await wllama.modelManager.cacheManager.delete(downloadUrl).catch(() => {});
    } catch {
      // Ignore cache delete failure
    }
  }

  async loadModel(model: LocalModelEntry, initConfig: LlamaInitConfig): Promise<void> {
    const wllama = this.ensureInstance();
    if (wllama.isModelLoaded()) {
      await wllama.exit();
    }

    this.setState({
      status: 'loading',
      loadedModel: model,
      progressPercent: 5,
      progressStage: `تهيئة محرك llama.cpp (${model.name})`,
      error: null,
    });

    const threads =
      initConfig.nThreads > 0
        ? initConfig.nThreads
        : Math.max(1, Math.min(8, Math.floor((typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4) / 2)));

    const gpuLayers =
      initConfig.hardwareBackend === 'cpu'
        ? 0
        : initConfig.hardwareBackend === 'webgpu'
          ? 999
          : initConfig.nGpuLayers;

    const draftBlob = this.draftBlobsByModelId.get(model.id);
    const loadParams = {
      n_ctx: initConfig.nCtx || 2048,
      n_threads: threads,
      n_batch: initConfig.nBatch || 512,
      n_gpu_layers: gpuLayers,
      cache_type_k: initConfig.kvCacheType,
      cache_type_v: initConfig.kvCacheType,
      flash_attn: initConfig.flashAttn,
      moe_disk: initConfig.moeDiskStreaming || undefined,
      moe_cache_mib: initConfig.moeDiskStreaming ? 256 : undefined,
      spec_draft_model: draftBlob,
      spec_type: !draftBlob && initConfig.distributedStrategy === 'speculative_draft' ? ('ngram-simple' as const) : undefined,
      jinja: true,
    };

    try {
      let localBlobs = await this.restoreLocalBlobs(model);

      if (localBlobs && localBlobs.length > 0) {
        this.setState({
          progressPercent: 35,
          progressStage: 'تحميل الطبقات المطلوبة عبر File.slice / SAF...',
        });
        await wllama.loadModel(localBlobs, loadParams);
      } else if (model.downloadUrl) {
        // Ensure model is cached cleanly (with automatic proxy fallback if direct CDN/HF fetch fails)
        const existingCached = await wllama.modelManager.getModels();
        const isAlreadyCached = existingCached.some((m) => m.url === model.downloadUrl);
        if (!isAlreadyCached) {
          await this.downloadHuggingFaceModel(model);
        }
        this.setState({
          status: 'loading',
          loadedModel: model,
          progressPercent: 60,
          progressStage: `تجهيز طبقات ${model.name}...`,
        });
        await wllama.loadModelFromUrl(model.downloadUrl, {
          ...loadParams,
          useCache: true,
          progressCallback: ({ loaded, total }) => {
            const pct = total > 0 ? Math.min(98, Math.round((loaded / total) * 100)) : 75;
            this.setState({
              progressPercent: pct,
              progressStage: `${(loaded / (1024 * 1024)).toFixed(1)} MB / ${(total / (1024 * 1024)).toFixed(1)} MB`,
            });
          },
        });
      } else {
        throw new Error(
          `يرجى إعادة تحديد ملف (${model.fileName}) من هاتفك لربطه بمحرك llama.cpp.`
        );
      }

      const ctxInfo = wllama.getLoadedContextInfo();
      const meta = wllama.getModelMetadata();
      const enrichedModel: LocalModelEntry = {
        ...model,
        layerCount: model.layerCount ?? ctxInfo.n_layer ?? meta.hparams.nLayer,
        contextLength: model.contextLength ?? ctxInfo.n_ctx_train ?? meta.hparams.nCtxTrain,
        embeddingLength: model.embeddingLength ?? ctxInfo.n_embd ?? meta.hparams.nEmbd,
        lastLoadedAt: Date.now(),
      };

      this.setState({
        status: 'ready',
        loadedModel: enrichedModel,
        progressPercent: 100,
        progressStage: null,
        error: null,
        isMultithread: wllama.isMultithread(),
        threadsUsed: wllama.getNumThreads(),
        webGpuUsed: gpuLayers !== 0 && this.isWebGpuSupported(),
        nCtxLoaded: ctxInfo.n_ctx,
        nLayerLoaded: ctxInfo.n_layer || meta.hparams.nLayer || 0,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.setState({
        status: 'error',
        loadedModel: null,
        progressPercent: null,
        progressStage: null,
        error: message,
      });
      throw err;
    }
  }

  async unloadModel(): Promise<void> {
    if (this.wllama?.isModelLoaded()) {
      await this.wllama.exit();
    }
    this.setState({
      status: 'idle',
      loadedModel: null,
      progressPercent: null,
      progressStage: null,
      error: null,
      nCtxLoaded: 0,
      nLayerLoaded: 0,
    });
  }

  isLoaded(modelId?: string): boolean {
    if (!this.wllama?.isModelLoaded() || !this.state.loadedModel) return false;
    return modelId ? this.state.loadedModel.id === modelId : true;
  }

  async *streamChat(params: {
    messages: ChatMessage[];
    systemPrompt?: string;
    genConfig: LlamaGenerationConfig;
    signal: AbortSignal;
  }): AsyncGenerator<{ text: string; promptTokPerSec?: number; decodeTokPerSec?: number }, void, unknown> {
    const wllama = this.ensureInstance();
    if (!wllama.isModelLoaded()) {
      throw new Error('لم يتم تحميل أي نموذج محلي بعد. افتح صفحة النماذج واختر ملف GGUF أو نزّل نموذجاً.');
    }

    this.setState({ status: 'generating' });

    const formattedMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
    if (params.systemPrompt?.trim()) {
      formattedMessages.push({ role: 'system', content: params.systemPrompt.trim() });
    }
    for (const msg of params.messages) {
      if (msg.isError || !msg.content.trim()) continue;
      formattedMessages.push({
        role: msg.role === 'assistant' ? 'assistant' : msg.role === 'system' ? 'system' : 'user',
        content: msg.content,
      });
    }

    try {
      const stream = await wllama.createChatCompletion({
        messages: formattedMessages,
        stream: true,
        abortSignal: params.signal,
        temperature: params.genConfig.temperature,
        top_p: params.genConfig.topP,
        top_k: params.genConfig.topK,
        min_p: params.genConfig.minP,
        penalty_repeat: params.genConfig.repeatPenalty,
        max_tokens: params.genConfig.maxTokens,
        timings_per_token: true,
        cache_prompt: true,
      });

      let lastPromptSpeed: number | undefined;
      let lastDecodeSpeed: number | undefined;

      for await (const chunk of stream) {
        if (params.signal.aborted) break;
        const delta = chunk.choices?.[0]?.delta?.content ?? '';
        if (chunk.timings) {
          lastPromptSpeed = Number(chunk.timings.prompt_per_second?.toFixed(2)) || lastPromptSpeed;
          lastDecodeSpeed = Number(chunk.timings.predicted_per_second?.toFixed(2)) || lastDecodeSpeed;
        }
        if (delta) {
          yield {
            text: delta,
            promptTokPerSec: lastPromptSpeed,
            decodeTokPerSec: lastDecodeSpeed,
          };
        }
      }

      if (lastPromptSpeed || lastDecodeSpeed) {
        this.setState({
          lastPromptTokPerSec: lastPromptSpeed ?? this.state.lastPromptTokPerSec,
          lastDecodeTokPerSec: lastDecodeSpeed ?? this.state.lastDecodeTokPerSec,
        });
      }
    } finally {
      this.setState({ status: wllama.isModelLoaded() ? 'ready' : 'idle' });
    }
  }

  async completeRaw(params: {
    prompt: string;
    maxTokens: number;
    temperature?: number;
    signal?: AbortSignal;
  }): Promise<{ text: string; promptTokPerSec: number; decodeTokPerSec: number }> {
    const wllama = this.ensureInstance();
    if (!wllama.isModelLoaded()) {
      throw new Error('Local llama.cpp model is not loaded.');
    }
    const res = await wllama.createCompletion({
      prompt: params.prompt,
      max_tokens: params.maxTokens,
      temperature: params.temperature ?? 0.2,
      stream: false,
      abortSignal: params.signal,
    });
    const text = res.choices?.[0]?.text ?? '';
    const promptTokPerSec = res.timings?.prompt_per_second ?? 0;
    const decodeTokPerSec = res.timings?.predicted_per_second ?? 0;
    return { text, promptTokPerSec, decodeTokPerSec };
  }

  async runBenchmark(initConfig: LlamaInitConfig, genConfig: LlamaGenerationConfig): Promise<BenchmarkRunRecord> {
    const wllama = this.ensureInstance();
    if (!wllama.isModelLoaded() || !this.state.loadedModel) {
      throw new Error('حمّل نموذجاً محلياً أولاً قبل تشغيل اختبار الأداء.');
    }

    const benchPrompt =
      'Summarize the principles of memory-efficient quantized transformer inference on mobile ARM CPUs in three technical sentences.';
    const started = performance.now();
    const res = await wllama.createCompletion({
      prompt: benchPrompt,
      max_tokens: 48,
      temperature: 0.1,
      top_k: genConfig.topK,
      top_p: genConfig.topP,
      stream: false,
    });
    const elapsed = Math.round(performance.now() - started);
    const pp = Number((res.timings?.prompt_per_second ?? 0).toFixed(2));
    const tg = Number((res.timings?.predicted_per_second ?? 0).toFixed(2));

    this.setState({
      lastPromptTokPerSec: pp || this.state.lastPromptTokPerSec,
      lastDecodeTokPerSec: tg || this.state.lastDecodeTokPerSec,
    });

    return {
      id: crypto.randomUUID(),
      modelId: this.state.loadedModel.id,
      modelName: this.state.loadedModel.name,
      mode: 'single_device',
      nodesCount: 1,
      promptTokensPerSec: pp,
      generationTokensPerSec: tg,
      totalTimeMs: elapsed,
      contextSize: this.state.nCtxLoaded || initConfig.nCtx,
      threads: this.state.threadsUsed,
      kvCacheType: initConfig.kvCacheType,
      deviceSummary: `${typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || '?' : '?'} cores · ${
        this.state.webGpuUsed ? 'WebGPU' : 'WASM CPU'
      }`,
      createdAt: Date.now(),
    };
  }
}

export const localLlamaRuntime = new LocalLlamaRuntimeService();
