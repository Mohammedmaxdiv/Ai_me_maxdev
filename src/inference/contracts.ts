import type { GgufByteRange, GgufParsedHeader } from '@/src/inference/ggufParser';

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
  deviceName: string;
  role: 'coordinator' | 'worker';
  startLayer: number;
  endLayer: number;
  layerCount: number;
  estimatedRamMb: number;
  computeScore: number;
  byteRanges: GgufByteRange[];
  totalRequiredBytes: number;
  rpcEndpoint?: string | null;
}

export interface ClusterNodeCapacityInput {
  nodeId: string;
  deviceName?: string;
  role?: 'coordinator' | 'worker';
  freeRamMb: number | null;
  cpuLogicalCores?: number | null;
  thermalCelsius?: number | null;
  batteryCharging?: boolean | null;
  measuredTokensPerSec?: number | null;
  rpcEndpoint?: string | null;
}

export interface ModelShardCache {
  hasShard(modelId: string, shardId: string): Promise<boolean>;
  evictAll(): Promise<void>;
}

export interface LayerScheduler {
  planLayers(
    totalLayers: number,
    availableNodes: ClusterNodeCapacityInput[],
    modelSizeBytes?: number,
    parsedHeader?: GgufParsedHeader
  ): LayerAssignment[];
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
  readonly phaseReady: boolean;
  generate(prompt: string): AsyncGenerator<string, void, unknown>;
  stop(): Promise<void>;
}
