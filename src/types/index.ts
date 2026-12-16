import type { InteractiveBlock } from '@/src/interactive/schemas/protocol';

export type ProviderId = 'gemini' | 'grok' | 'local';

export type AppPage =
  | 'chat'
  | 'chats'
  | 'models'
  | 'pals'
  | 'benchmark'
  | 'github'
  | 'multi-device'
  | 'tasks'
  | 'api-keys'
  | 'files'
  | 'settings';

export type AppLanguage = 'ar' | 'en';
export type AppTheme = 'light' | 'dark';

export type KeyStatus = 'untested' | 'valid' | 'quota_exceeded' | 'invalid' | 'error';

export interface ApiKeyEntry {
  id: string;
  providerId: Exclude<ProviderId, 'local'>;
  label: string;
  secretKey: string;
  maskedPreview: string;
  enabled: boolean;
  priority: number;
  status: KeyStatus;
  lastError?: string;
  lastTestedAt?: number;
  lastUsedAt?: number;
  createdAt: number;
}

export interface ModelInfo {
  id: string;
  providerId: ProviderId;
  name: string;
  contextWindowTokens: number;
  supportsStreaming: boolean;
  supportsVision: boolean;
  phaseAvailable: boolean;
  descriptionAr: string;
  descriptionEn: string;
}

export type LocalModelFamily = 'Gemma' | 'Qwen3.5' | 'LFM2.5' | 'Llama' | 'Local';
export type LocalModelSourceKind = 'local_file' | 'huggingface' | 'remote_peer';

export interface LocalModelEntry {
  id: string;
  name: string;
  family: LocalModelFamily;
  sourceKind: LocalModelSourceKind;
  repoId?: string;
  fileName: string;
  downloadUrl?: string;
  sizeBytes: number;
  quantization?: string;
  architecture?: string;
  layerCount?: number;
  contextLength?: number;
  embeddingLength?: number;
  isDownloaded: boolean;
  isCatalogPreset?: boolean;
  localFileRef?: 'indexeddb' | 'opfs' | 'picker_handle' | 'saf_uri';
  safUri?: string;
  shardCount?: number;
  descriptionAr?: string;
  descriptionEn?: string;
  createdAt: number;
  lastLoadedAt?: number;
}

export interface PalPersona {
  id: string;
  name: string;
  roleTitle: string;
  systemPrompt: string;
  preferredModelId?: string;
  preferredProviderId?: ProviderId;
  enableWebSearch?: boolean;
  voiceRate?: number;
  colorTone: 'blue' | 'emerald' | 'indigo' | 'amber' | 'rose';
  createdAt: number;
}

export interface BenchmarkRunRecord {
  id: string;
  modelId: string;
  modelName: string;
  mode: 'single_device' | 'distributed_cluster';
  nodesCount: number;
  promptTokensPerSec: number;
  generationTokensPerSec: number;
  totalTimeMs: number;
  contextSize: number;
  threads: number;
  kvCacheType: string;
  deviceSummary: string;
  createdAt: number;
}

export interface MessageAttachment {
  fileId: string;
  name: string;
  mimeType: string;
  category: FileCategory;
  sizeBytes: number;
}

export interface ToolActivityItem {
  id: string;
  toolName: string;
  label: string;
  detail?: string;
  status: 'running' | 'completed' | 'error';
}

export interface GeneratedArtifact {
  id: string;
  fileId?: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  format?: string;
  source: 'ai_created' | 'web_download' | 'archive_extract';
  sourceUrl?: string;
  downloadUrl?: string;
  createdAt: number;
}

export type TaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface AppTaskStep {
  id: string;
  label: string;
  status: TaskStatus;
  detail?: string;
  startedAt?: number;
  endedAt?: number;
}

export interface AppTaskEvent {
  timestamp: number;
  level: 'info' | 'warning' | 'error' | 'success';
  message: string;
}

export interface AppTask {
  taskId: string;
  name: string;
  kind:
    | 'api_request'
    | 'file_analysis'
    | 'archive_extract'
    | 'file_create'
    | 'web_browse'
    | 'cluster_discover'
    | 'cluster_connect'
    | 'cluster_task'
    | 'model_process';
  deviceId: string;
  deviceName: string;
  status: TaskStatus;
  startedAt: number;
  endedAt?: number;
  progressPercent: number | null;
  estimatedRemainingMs: number | null;
  currentStageLabel?: string;
  details?: string;
  error?: string;
  cancellable: boolean;
  conversationId?: string;
  messageId?: string;
  steps: AppTaskStep[];
  events: AppTaskEvent[];
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  thinkingContent?: string;
  thinkingDurationMs?: number;
  toolActivities?: ToolActivityItem[];
  generatedArtifacts?: GeneratedArtifact[];
  uiBlocks?: InteractiveBlock[];
  taskId?: string;
  createdAt: number;
  providerId?: ProviderId;
  modelId?: string;
  attachments?: MessageAttachment[];
  isError?: boolean;
  errorCode?: string;
  tokenEstimate?: number;
  usedKeyId?: string;
  generationMetrics?: {
    promptTokensPerSec?: number;
    tokensPerSec?: number;
    distributedNodes?: number;
    executionMode?: 'single_device' | 'speculative_cluster' | 'chunk_parallel' | 'cloud';
  };
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  providerId: ProviderId;
  modelId: string;
  palId?: string;
  contextSummary?: string;
  summarizedUpToIndex?: number;
  estimatedTokens: number;
}

export type FileCategory =
  | 'document'
  | 'code'
  | 'data'
  | 'image'
  | 'archive'
  | 'unknown';

export type FileParseStatus =
  | 'parsed'
  | 'partial'
  | 'unsupported'
  | 'blocked_security'
  | 'error';

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  sizeBytes?: number;
  compressedSizeBytes?: number;
  extension?: string;
  children?: FileTreeNode[];
}

export interface ProjectAnalysis {
  detectedLanguages: string[];
  primaryLanguage?: string;
  configFiles: string[];
  dependencyFiles: string[];
  totalFiles: number;
  totalDirs: number;
}

export interface StoredFile {
  id: string;
  name: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  category: FileCategory;
  parseStatus: FileParseStatus;
  parseMessage?: string;
  extractedText?: string;
  imageDataUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  archiveTree?: FileTreeNode[];
  projectAnalysis?: ProjectAnalysis;
  rawBlob?: Blob;
  createdAt: number;
}

export interface LlamaInitConfig {
  hardwareBackend: 'auto' | 'cpu' | 'webgpu' | 'distributed_cluster';
  nCtx: number;
  nThreads: number;
  nBatch: number;
  nGpuLayers: number;
  kvCacheType: 'f16' | 'q8_0' | 'q4_0';
  flashAttn: boolean;
  useMmap: boolean;
  useMlock: boolean;
  repackWeights: boolean;
  moeDiskStreaming: boolean;
  autoOffloadBackground: boolean;
  autoNavigateToChat: boolean;
  distributedStrategy: 'auto' | 'single_only' | 'speculative_draft' | 'chunk_parallel' | 'ggml_rpc';
}

export interface LlamaGenerationConfig {
  temperature: number;
  topP: number;
  topK: number;
  minP: number;
  repeatPenalty: number;
  maxTokens: number;
}

export interface VoiceAndServerConfig {
  ttsEnabled: boolean;
  sttEnabled: boolean;
  handsFreeEnabled: boolean;
  spokenLanguage: 'auto' | 'ar-SA' | 'en-US';
  selectedAsrPreset: 'base' | 'small' | 'large-turbo';
  localApiServerEnabled: boolean;
  localApiPort: number;
  localApiAllowLan: boolean;
  localApiKey: string;
  webSearchEnabled: boolean;
  webSearchProvider: 'duckduckgo' | 'brave' | 'google';
}

export interface AppSettings {
  language: AppLanguage;
  theme: AppTheme;
  defaultProviderId: ProviderId;
  defaultModelId: string;
  activePalId?: string;
  systemPrompt: string;
  streamingEnabled: boolean;
  showThinkingProcess: boolean;
  autoSummarizeContext: boolean;
  contextThresholdRatio: number;
  useServerGeminiFallback: boolean;
  llamaInit: LlamaInitConfig;
  llamaGen: LlamaGenerationConfig;
  voiceAndServer: VoiceAndServerConfig;
}

export interface StreamEvent {
  type:
    | 'thought_delta'
    | 'delta'
    | 'tool_start'
    | 'tool_end'
    | 'artifact_created'
    | 'ui_blocks'
    | 'done'
    | 'error'
    | 'key_rotated';
  text?: string;
  toolCallId?: string;
  toolName?: string;
  toolLabel?: string;
  toolDetail?: string;
  toolStatus?: 'running' | 'completed' | 'error';
  artifact?: GeneratedArtifact & { base64?: string };
  uiBlocks?: InteractiveBlock[];
  error?: string;
  errorCode?: 'QUOTA_EXCEEDED' | 'INVALID_KEY' | 'NETWORK' | 'BAD_REQUEST' | 'PROVIDER_ERROR' | 'ABORTED';
  rotatedFromKeyId?: string;
  rotatedToKeyId?: string;
  usedKeyId?: string;
  generationMetrics?: ChatMessage['generationMetrics'];
}
