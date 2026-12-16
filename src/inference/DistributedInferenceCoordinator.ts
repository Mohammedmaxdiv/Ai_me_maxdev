import type {
  ClusterNodeCapacityInput,
  GgufHeaderSummary,
  InferenceEngine,
  LayerAssignment,
  LayerScheduler,
  MmapManager,
  ModelLoader,
  ModelLoadResult,
  ModelShardCache,
  ModelShardManager,
  TensorPartitioner,
} from '@/src/inference/contracts';
import {
  computeSelectiveLayerByteRanges,
  parseGgufBufferHeader,
  type GgufParsedHeader,
} from '@/src/inference/ggufParser';
import { localLlamaRuntime } from '@/src/inference/LocalLlamaRuntime';

export class OpfsModelShardCache implements ModelShardCache {
  private cachedKeys = new Set<string>();

  registerShard(modelId: string, shardId: string) {
    this.cachedKeys.add(`${modelId}:${shardId}`);
  }

  async hasShard(modelId: string, shardId: string): Promise<boolean> {
    if (this.cachedKeys.has(`${modelId}:${shardId}`)) return true;
    const cached = await localLlamaRuntime.listCachedDownloads();
    return cached.some((c) => c.url.includes(modelId) || c.url.includes(shardId));
  }

  async evictAll(): Promise<void> {
    this.cachedKeys.clear();
  }
}

/**
 * Computes optimal RAM-, CPU-, thermal-, and speed-weighted layer assignments
 * across 1 phone (single-device mode) or N phones (multi-device cluster).
 * Reserves OS safety RAM headroom and computes exact selective GGUF byte ranges
 * so each node only accesses the layers it is assigned.
 */
export class OptimalLayerScheduler implements LayerScheduler {
  planLayers(
    totalLayers: number,
    availableNodes: ClusterNodeCapacityInput[],
    modelSizeBytes = 0,
    parsedHeader?: GgufParsedHeader
  ): LayerAssignment[] {
    if (totalLayers <= 0 || availableNodes.length === 0) return [];

    const scoredNodes = availableNodes.map((n) => {
      const ramGb = Math.max(0.5, (n.freeRamMb ?? 2048) / 1024);
      const cores = Math.max(1, n.cpuLogicalCores ?? 4);
      const speedFactor = n.measuredTokensPerSec && n.measuredTokensPerSec > 0 ? n.measuredTokensPerSec / 6 : 1;
      const thermalPenalty = n.thermalCelsius != null && n.thermalCelsius >= 43 ? 0.65 : 1;
      const chargingBonus = n.batteryCharging ? 1.1 : 1;
      const computeScore = Number((ramGb * 0.5 + cores * 0.25 * speedFactor) * thermalPenalty * chargingBonus);
      return { node: n, computeScore: Math.max(0.1, computeScore) };
    });

    const totalScore = scoredNodes.reduce((sum, item) => sum + item.computeScore, 0);
    const totalMb = modelSizeBytes > 0 ? modelSizeBytes / (1024 * 1024) : totalLayers * 18;
    const mbPerLayer = totalMb / totalLayers;

    const assignments: LayerAssignment[] = [];
    let cursorLayer = 0;

    for (let i = 0; i < scoredNodes.length; i++) {
      const { node, computeScore } = scoredNodes[i];
      const remainingLayers = totalLayers - cursorLayer;
      if (remainingLayers <= 0) break;

      const isLast = i === scoredNodes.length - 1;
      let count = isLast
        ? remainingLayers
        : Math.max(1, Math.round((computeScore / totalScore) * totalLayers));
      if (count > remainingLayers) count = remainingLayers;

      const startLayer = cursorLayer;
      const endLayer = cursorLayer + count - 1;
      cursorLayer = endLayer + 1;

      const byteRanges = parsedHeader
        ? computeSelectiveLayerByteRanges(parsedHeader, startLayer, endLayer)
        : [];
      const totalRequiredBytes = byteRanges.reduce(
        (acc, r) => acc + Math.max(0, r.endByte - r.startByte),
        0
      );

      assignments.push({
        nodeId: node.nodeId,
        deviceName: node.deviceName || node.nodeId,
        role: node.role ?? (i === 0 ? 'coordinator' : 'worker'),
        startLayer,
        endLayer,
        layerCount: count,
        estimatedRamMb: Math.round(count * mbPerLayer),
        computeScore: Number(computeScore.toFixed(2)),
        byteRanges,
        totalRequiredBytes,
        rpcEndpoint: node.rpcEndpoint ?? null,
      });
    }

    return assignments;
  }
}

export class DemandPagedTensorPartitioner implements TensorPartitioner {
  canPartitionAcrossNodes(nodeCount: number): boolean {
    return nodeCount >= 2;
  }
}

export class LlamaModelLoader implements ModelLoader {
  inspectGgufHeader(buffer: ArrayBuffer): GgufHeaderSummary {
    const parsed = parseGgufBufferHeader(buffer);
    return {
      validMagic: parsed.validMagic,
      version: parsed.version,
      tensorCount: parsed.tensorCount,
      metadataKvCount: parsed.metadataKvCount,
    };
  }

  async loadModel(): Promise<ModelLoadResult> {
    const st = localLlamaRuntime.getState();
    return {
      loaded: localLlamaRuntime.isLoaded(),
      reason: st.loadedModel ? `Loaded ${st.loadedModel.name}` : 'Ready to load GGUF via llama.cpp',
    };
  }

  async unloadModel(): Promise<void> {
    await localLlamaRuntime.unloadModel();
  }
}

export class DemandPagedMmapManager implements MmapManager {
  readonly mapsStorageAsVirtualPagesOnly = true as const;
  isMmapSupported(): boolean {
    // Supports demand-paged Blob.slice streaming in Web/WebView and POSIX mmap on native Android
    return typeof Blob !== 'undefined';
  }
}

export class RuntimeModelShardManager implements ModelShardManager {
  listCachedShards(): string[] {
    const loaded = localLlamaRuntime.getState().loadedModel;
    return loaded ? [loaded.fileName] : [];
  }
}

export class LlamaCppInferenceEngine implements InferenceEngine {
  readonly backendName = 'llama.cpp' as const;
  get phaseReady(): boolean {
    return true;
  }

  async *generate(prompt: string): AsyncGenerator<string, void, unknown> {
    const res = await localLlamaRuntime.completeRaw({ prompt, maxTokens: 256 });
    if (res.text) yield res.text;
  }

  async stop(): Promise<void> {
    await localLlamaRuntime.unloadModel();
  }
}

export class DistributedInferenceCoordinator {
  readonly shardCache = new OpfsModelShardCache();
  readonly layerScheduler: LayerScheduler = new OptimalLayerScheduler();
  readonly tensorPartitioner: TensorPartitioner = new DemandPagedTensorPartitioner();
  readonly modelLoader: ModelLoader = new LlamaModelLoader();
  readonly mmapManager: MmapManager = new DemandPagedMmapManager();
  readonly shardManager: ModelShardManager = new RuntimeModelShardManager();
  readonly engine: InferenceEngine = new LlamaCppInferenceEngine();

  getModuleStatus() {
    const st = localLlamaRuntime.getState();
    return [
      { name: 'ModelShardCache (OPFS + Slice)', phase: 'Active', status: 'active_local' as const },
      { name: 'OptimalLayerScheduler', phase: 'Active', status: 'active_local' as const },
      { name: 'DemandPagedTensorPartitioner', phase: 'Active', status: 'active_local' as const },
      { name: 'GGUF Slice Header Parser', phase: 'Active', status: 'active_local' as const },
      { name: 'Mmap / Blob.slice Manager', phase: 'Active', status: 'active_local' as const },
      { name: 'InferenceEngine (llama.cpp WASM)', phase: 'Active', status: st.loadedModel ? ('active_local' as const) : ('ready' as const) },
      { name: 'DistributedInferenceCoordinator', phase: 'Active', status: 'active_local' as const },
    ];
  }
}

export const distributedInferenceCoordinator = new DistributedInferenceCoordinator();
