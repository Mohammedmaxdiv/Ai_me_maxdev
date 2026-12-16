export type DeviceRole = 'coordinator' | 'worker';
export type DeviceConnectionState = 'discovered' | 'connected' | 'ready' | 'executing' | 'offline';

export interface LocalResourceSnapshot {
  timestamp: number;
  cpuLogicalCores: number | null;
  cpuUsagePercent: number | null;
  deviceMemoryApproxGb: number | null;
  ramTotalMb: number | null;
  ramAvailableMb: number | null;
  ramUsedMb: number | null;
  jsHeapUsedMb: number | null;
  jsHeapLimitMb: number | null;
  batteryLevelPercent: number | null;
  batteryCharging: boolean | null;
  thermalCelsius: number | null;
  thermalStatusLabel?: string | null;
  wifiIpAddress?: string | null;
  platformLabel: string;
  llamaWasmSupported?: boolean;
  webGpuSupported?: boolean;
  nativeLlamaLoaded?: boolean;
  nativeRpcPort?: number | null;
  loadedLocalModelName?: string | null;
}

export interface NetworkSnapshot {
  online: boolean;
  effectiveType: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
  transportMode: 'web' | 'capacitor-android';
}

export interface ClusterNode {
  nodeId: string;
  deviceName: string;
  role: DeviceRole;
  host: string | null;
  port: number | null;
  state: DeviceConnectionState;
  workerStatus: 'idle' | 'busy' | 'paused' | 'offline';
  currentTaskId: string | null;
  currentTaskLabel: string | null;
  consentGranted: boolean;
  authenticated: boolean;
  resources: LocalResourceSnapshot;
  network?: NetworkSnapshot;
  lastHeartbeatAt: number;
  isLocalDevice: boolean;
  workerSoftwareVerified: boolean;
  rpcEndpoint?: string | null;
  loadedModelId?: string | null;
  measuredTokensPerSec?: number | null;
}

export interface ClusterTask {
  taskId: string;
  title: string;
  kind:
    | 'hash_sha256'
    | 'text_stats'
    | 'json_validate'
    | 'archive_audit'
    | 'echo_benchmark'
    | 'llama_spec_draft'
    | 'llama_chunk_eval'
    | 'llama_shard_sync';
  payloadSummary: string;
  targetNodeId: string;
  targetNodeName?: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progressPercent: number | null;
  resultSummary?: string;
  resultData?: Record<string, unknown>;
  error?: string;
  createdAt: number;
  completedAt?: number;
}

export interface ClusterEventEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'warning' | 'error' | 'success';
  message: string;
}

export interface ClusterServerState {
  running: boolean;
  pairingCode: string | null;
  coordinatorNodeId: string | null;
  port: number | null;
  wsConnected: boolean;
  nodes: ClusterNode[];
  tasks: ClusterTask[];
  events: ClusterEventEntry[];
}
