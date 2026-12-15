import type {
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

export class Phase1ModelShardCache implements ModelShardCache {
  async hasShard(): Promise<boolean> {
    return false;
  }
  async evictAll(): Promise<void> {
    // No cached shards in Phase 1
  }
}

export class Phase1LayerScheduler implements LayerScheduler {
  planLayers(): LayerAssignment[] {
    // Real layer distribution requires Phase 2 transport + Phase 3 llama.cpp engine
    return [];
  }
}

export class Phase1TensorPartitioner implements TensorPartitioner {
  canPartitionAcrossNodes(): boolean {
    return false;
  }
}

export class Phase1ModelLoader implements ModelLoader {
  inspectGgufHeader(buffer: ArrayBuffer): GgufHeaderSummary {
    if (buffer.byteLength < 24) {
      return { validMagic: false, version: null, tensorCount: null, metadataKvCount: null };
    }
    const view = new DataView(buffer);
    const magic =
      String.fromCharCode(view.getUint8(0)) +
      String.fromCharCode(view.getUint8(1)) +
      String.fromCharCode(view.getUint8(2)) +
      String.fromCharCode(view.getUint8(3));

    if (magic !== 'GGUF') {
      return { validMagic: false, version: null, tensorCount: null, metadataKvCount: null };
    }

    const version = view.getUint32(4, true);
    const tensorCount = Number(view.getBigUint64(8, true));
    const metadataKvCount = Number(view.getBigUint64(16, true));

    return {
      validMagic: true,
      version,
      tensorCount,
      metadataKvCount,
    };
  }

  async loadModel(): Promise<ModelLoadResult> {
    return {
      loaded: false,
      reason: 'Native llama.cpp GGUF loading activates in Phase 3.',
    };
  }

  async unloadModel(): Promise<void> {
    // No-op in Phase 1
  }
}

export class Phase1MmapManager implements MmapManager {
  readonly mapsStorageAsVirtualPagesOnly = true as const;
  isMmapSupported(): boolean {
    return false; // Native POSIX mmap requires Android NDK / llama.cpp JNI in Phase 3
  }
}

export class Phase1ModelShardManager implements ModelShardManager {
  listCachedShards(): string[] {
    return [];
  }
}

export class Phase1InferenceEngine implements InferenceEngine {
  readonly backendName = 'llama.cpp' as const;
  readonly phaseReady = false as const;

  async *generate(): AsyncGenerator<string, void, unknown> {
    throw new Error('Local llama.cpp inference activates in Phase 3.');
  }

  async stop(): Promise<void> {
    // No-op in Phase 1
  }
}

export class DistributedInferenceCoordinator {
  readonly shardCache: ModelShardCache = new Phase1ModelShardCache();
  readonly layerScheduler: LayerScheduler = new Phase1LayerScheduler();
  readonly tensorPartitioner: TensorPartitioner = new Phase1TensorPartitioner();
  readonly modelLoader: ModelLoader = new Phase1ModelLoader();
  readonly mmapManager: MmapManager = new Phase1MmapManager();
  readonly shardManager: ModelShardManager = new Phase1ModelShardManager();
  readonly engine: InferenceEngine = new Phase1InferenceEngine();

  getModuleStatus() {
    return [
      { name: 'ModelShardCache', phase: 'Phase 3', status: 'architected' as const },
      { name: 'LayerScheduler', phase: 'Phase 3', status: 'architected' as const },
      { name: 'TensorPartitioner', phase: 'Phase 3', status: 'architected' as const },
      { name: 'ModelLoader', phase: 'Phase 3', status: 'gguf_header_ready' as const },
      { name: 'MmapManager', phase: 'Phase 3', status: 'architected' as const },
      { name: 'ModelShardManager', phase: 'Phase 3', status: 'architected' as const },
      { name: 'InferenceEngine (llama.cpp)', phase: 'Phase 3', status: 'architected' as const },
      { name: 'DistributedInferenceCoordinator', phase: 'Phase 3', status: 'architected' as const },
    ];
  }
}

export const distributedInferenceCoordinator = new DistributedInferenceCoordinator();
