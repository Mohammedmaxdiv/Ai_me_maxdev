/**
 * Phase 3 Inference Architecture Contracts.
 *
 * Architectural invariants:
 * 1. Physical Memory Isolation: Each Android device retains its own physical RAM.
 *    RAM is NEVER pooled across devices into unified memory.
 * 2. mmap Semantics: Memory mapping (mmap) maps file pages from storage into virtual
 *    address space on demand; it does NOT convert flash storage into physical RAM.
 * 3. Honest Readiness: Native llama.cpp GGUF execution and distributed layer
 *    scheduling are implemented and verified in Phase 3, not claimed in Phase 1.
 */

export interface GgufHeaderSummary {
  validMagic: boolean;
  version: number | null;
  tensorCount: number | null;
  metadataKvCount: number | null;
}

export interface ModelLoadResult {
  loaded: boolean;
  reason: string;
  header?: GgufHeaderSummary;
}

export interface LayerAssignment {
  nodeId: string;
  startLayer: number;
  endLayer: number;
}

export interface ModelShardCache {
  hasShard(modelId: string, shardId: string): Promise<boolean>;
  evictAll(): Promise<void>;
}

export interface LayerScheduler {
  planLayers(totalLayers: number, availableNodes: { nodeId: string; freeRamMb: number | null }[]): LayerAssignment[];
}

export interface TensorPartitioner {
  canPartitionAcrossNodes(nodeCount: number): boolean;
}

export interface ModelLoader {
  inspectGgufHeader(buffer: ArrayBuffer): GgufHeaderSummary;
  loadModel(pathOrUri: string): Promise<ModelLoadResult>;
  unloadModel(): Promise<void>;
}

export interface MmapManager {
  readonly mapsStorageAsVirtualPagesOnly: true;
  isMmapSupported(): boolean;
}

export interface ModelShardManager {
  listCachedShards(): string[];
}

export interface InferenceEngine {
  readonly backendName: 'llama.cpp';
  readonly phaseReady: false;
  generate(prompt: string): AsyncGenerator<string, void, unknown>;
  stop(): Promise<void>;
}
