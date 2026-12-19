import { create } from 'zustand';
import type {
  ApiKeyEntry,
  AppLanguage,
  AppPage,
  AppSettings,
  AppTheme,
  BenchmarkRunRecord,
  ChatMessage,
  Conversation,
  GeneratedArtifact,
  KeyStatus,
  LlamaGenerationConfig,
  LlamaInitConfig,
  LocalModelEntry,
  PalPersona,
  ProviderId,
  StoredFile,
  ToolActivityItem,
  VoiceAndServerConfig,
} from '@/src/types';
import { dbStorage } from '@/src/storage/indexedDb';
import { maskApiKey, secureKeyStorage } from '@/src/storage/secureStorage';
import {
  getModelById,
  getProvider,
  streamWithKeyRotation,
  summarizeConversationWithProvider,
} from '@/src/providers/orchestrator';
import {
  buildContextMessages,
  createDeterministicContextSummary,
  estimateMessagesTokens,
  estimateTokens,
} from '@/src/utils/tokens';
import { extractArchiveEntryAsFile, parseImportedFile } from '@/src/services/fileParser';
import { liveClusterClient } from '@/src/realtime/LiveStateManager';
import { taskManager } from '@/src/tasks/TaskManager';
import { formatUserErrorMessage } from '@/src/utils/errorTranslator';
import { extractUiBlocksFromMarkdown } from '@/src/interactive/schemas/protocol';
import { CURATED_LOCAL_CATALOG, detectFamilyFromName, extractQuantLabel } from '@/src/services/huggingFaceService';
import { localLlamaRuntime } from '@/src/inference/LocalLlamaRuntime';
import { resolveSpeechLanguage, speakText } from '@/src/services/voiceService';
import { notificationManager } from '@/src/notifications/NotificationManager';

export const DEFAULT_LLAMA_INIT: LlamaInitConfig = {
  hardwareBackend: 'auto',
  nCtx: 2048,
  nThreads: 4,
  nBatch: 256,
  nGpuLayers: 99,
  kvCacheType: 'f16',
  flashAttn: false,
  useMmap: true,
  useMlock: false,
  repackWeights: true,
  moeDiskStreaming: false,
  autoOffloadBackground: true,
  autoNavigateToChat: true,
  distributedStrategy: 'auto',
};

export const DEFAULT_LLAMA_GEN: LlamaGenerationConfig = {
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  minP: 0.05,
  repeatPenalty: 1.1,
  maxTokens: 1024,
};

export const DEFAULT_VOICE_SERVER: VoiceAndServerConfig = {
  ttsEnabled: false,
  sttEnabled: true,
  handsFreeEnabled: false,
  spokenLanguage: 'auto',
  selectedAsrPreset: 'base',
  localApiServerEnabled: false,
  localApiPort: 8080,
  localApiAllowLan: false,
  localApiKey: '',
  webSearchEnabled: false,
  webSearchProvider: 'duckduckgo',
};

const DEFAULT_SETTINGS: AppSettings = {
  language: 'ar',
  theme: 'light',
  defaultProviderId: 'gemini',
  defaultModelId: 'gemini-4-hydrogen',
  activePalId: undefined,
  systemPrompt: '',
  streamingEnabled: true,
  showThinkingProcess: true,
  autoSummarizeContext: true,
  contextThresholdRatio: 0.78,
  useServerGeminiFallback: true,
  llamaInit: DEFAULT_LLAMA_INIT,
  llamaGen: DEFAULT_LLAMA_GEN,
  voiceAndServer: DEFAULT_VOICE_SERVER,
};

const DEFAULT_PALS: PalPersona[] = [
  {
    id: 'pal-general-assistant',
    name: 'المساعد الذكي الشامل',
    roleTitle: 'مساعد عام سريع بالعربية والإنجليزية',
    systemPrompt: 'أنت مساعد ذكي دقيق وعملي. قدّم إجابات مباشرة ومنظمة ومختصرة دون حشو غير ضروري.',
    enableWebSearch: false,
    voiceRate: 1.0,
    colorTone: 'blue',
    createdAt: 1700000001000,
  },
  {
    id: 'pal-local-coder',
    name: 'مهندس البرمجيات المحلي',
    roleTitle: 'مراجعة الأكواد وتطوير Android/TypeScript',
    systemPrompt: 'You are a senior software architect and Android engineer. Deliver clean, production-grade code and concise technical explanations.',
    enableWebSearch: false,
    voiceRate: 1.05,
    colorTone: 'emerald',
    createdAt: 1700000002000,
  },
  {
    id: 'pal-voice-tutor',
    name: 'المتحدث الصوتي المباشر',
    roleTitle: 'مُحاور صوتي متفاعل للمحادثة بدون استخدام اليدين',
    systemPrompt: 'أجب بأسلوب طبيعي واضح ومناسب للقراءة الصوتية دون جداول معقدة أو رموز برمجية طويلة إلا إذا طُلب منك.',
    enableWebSearch: false,
    voiceRate: 1.0,
    colorTone: 'indigo',
    createdAt: 1700000003000,
  },
];

interface AppState {
  initialized: boolean;
  activePage: AppPage;
  sidebarOpen: boolean;

  settings: AppSettings;
  conversations: Conversation[];
  activeConversationId: string | null;
  messagesByConversation: Record<string, ChatMessage[]>;
  files: StoredFile[];
  apiKeys: ApiKeyEntry[];
  draftAttachmentIds: string[];

  // Local llama.cpp models, Pals, Benchmarks
  localModels: LocalModelEntry[];
  loadedLocalModelId: string | null;
  pals: PalPersona[];
  benchmarks: BenchmarkRunRecord[];

  isGenerating: boolean;
  isSummarizing: boolean;
  abortController: AbortController | null;
  statusBanner: string | null;
  serverHasGeminiKey: boolean;

  // Lifecycle
  initializeApp: () => Promise<void>;
  setActivePage: (page: AppPage) => void;
  setSidebarOpen: (open: boolean) => void;
  setStatusBanner: (msg: string | null) => void;

  // Settings
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  updateLlamaInit: (partial: Partial<LlamaInitConfig>) => Promise<void>;
  updateLlamaGen: (partial: Partial<LlamaGenerationConfig>) => Promise<void>;
  updateVoiceAndServer: (partial: Partial<VoiceAndServerConfig>) => Promise<void>;
  setLanguage: (lang: AppLanguage) => Promise<void>;
  setTheme: (theme: AppTheme) => Promise<void>;

  // Local GGUF Models & Benchmarking
  importLocalGgufFiles: (
    rawFiles: Blob[],
    opts?: { safUri?: string; names?: string[]; reattachForModelId?: string }
  ) => Promise<LocalModelEntry | null>;
  addCatalogOrHfModel: (entry: LocalModelEntry) => Promise<void>;
  downloadHfModel: (model: LocalModelEntry) => Promise<void>;
  cancelDownloadHfModel: () => void;
  loadLocalModel: (model: LocalModelEntry, opts?: { forceSafeCpu?: boolean }) => Promise<void>;
  unloadLocalModel: () => Promise<void>;
  deleteLocalModel: (modelId: string) => Promise<void>;
  runLocalBenchmark: () => Promise<BenchmarkRunRecord>;
  clearBenchmarkHistory: () => Promise<void>;

  // Pals
  savePal: (pal: PalPersona) => Promise<void>;
  deletePal: (id: string) => Promise<void>;
  activatePal: (id?: string) => Promise<void>;

  // Conversations & Chat
  createConversation: (title?: string) => Promise<string>;
  selectConversation: (id: string) => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  clearAllConversations: () => Promise<void>;
  exportConversationsJson: () => string;
  switchModelOrProvider: (providerId: ProviderId, modelId: string) => Promise<void>;

  // Attachments
  addDraftAttachment: (fileId: string) => void;
  removeDraftAttachment: (fileId: string) => void;
  clearDraftAttachments: () => void;
  importFiles: (rawFiles: File[]) => Promise<StoredFile[]>;
  extractArchiveEntryToLibrary: (fileId: string, entryPath: string) => Promise<StoredFile | null>;
  deleteStoredFile: (fileId: string) => Promise<void>;
  clearAllFiles: () => Promise<void>;

  // Messaging & Streaming
  sendMessage: (content: string) => Promise<void>;
  stopGeneration: () => void;
  regenerateLastResponse: () => Promise<void>;
  summarizeActiveContext: () => Promise<void>;

  // API Keys
  addApiKey: (input: {
    providerId: Exclude<ProviderId, 'local'>;
    label: string;
    secretKey: string;
    priority: number;
  }) => Promise<void>;
  updateApiKey: (
    id: string,
    patch: Partial<Pick<ApiKeyEntry, 'label' | 'secretKey' | 'enabled' | 'priority'>>
  ) => Promise<void>;
  deleteApiKey: (id: string) => Promise<void>;
  testApiKeyConnection: (id: string) => Promise<void>;
}

function applyDocumentPreferences(settings: AppSettings) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = settings.language;
  document.documentElement.dir = settings.language === 'ar' ? 'rtl' : 'ltr';
  if (settings.theme === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
}

async function syncLocalApiServerConfig(settings: AppSettings, activeModelId?: string) {
  const { localApiServerEnabled, localApiAllowLan, localApiKey, localApiPort } = settings.voiceAndServer;
  liveClusterClient.setLocalApiServingEnabled(localApiServerEnabled);

  if (typeof window !== 'undefined') {
    const cap = (window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        Plugins?: {
          AetherLlama?: {
            startLocalOpenAIServer: (opts: { port: number; allowLan: boolean }) => Promise<unknown>;
            stopLocalOpenAIServer: () => Promise<unknown>;
          };
        };
      };
    }).Capacitor;
    if (cap?.isNativePlatform?.() && cap.Plugins?.AetherLlama) {
      if (localApiServerEnabled) {
        void cap.Plugins.AetherLlama.startLocalOpenAIServer({
          port: localApiPort || 8080,
          allowLan: localApiAllowLan,
        }).catch(() => {});
      } else {
        void cap.Plugins.AetherLlama.stopLocalOpenAIServer().catch(() => {});
      }
    }
  }

  try {
    await fetch('/api/local-server/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: localApiServerEnabled,
        allowLan: localApiAllowLan,
        apiKey: localApiKey,
        activeModelId: activeModelId || settings.defaultModelId,
      }),
    });
  } catch {
    // Offline or non-server mode
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  activePage: 'chat',
  sidebarOpen: false,

  settings: DEFAULT_SETTINGS,
  conversations: [],
  activeConversationId: null,
  messagesByConversation: {},
  files: [],
  apiKeys: [],
  draftAttachmentIds: [],

  localModels: CURATED_LOCAL_CATALOG,
  loadedLocalModelId: null,
  pals: DEFAULT_PALS,
  benchmarks: [],

  isGenerating: false,
  isSummarizing: false,
  abortController: null,
  statusBanner: null,
  serverHasGeminiKey: false,

  async initializeApp() {
    if (get().initialized) return;
    const [savedSettings, conversations, files, apiKeys, savedLocalModels, savedPals, benchmarks, cachedOpfs] =
      await Promise.all([
        dbStorage.getSettings(),
        dbStorage.listConversations(),
        dbStorage.listFiles(),
        secureKeyStorage.loadAllKeys(),
        dbStorage.listLocalModels(),
        dbStorage.listPals(),
        dbStorage.listBenchmarks(),
        localLlamaRuntime.listCachedDownloads(),
      ]);

    const mergedSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...(savedSettings ?? {}),
      llamaInit: {
        ...DEFAULT_LLAMA_INIT,
        ...(savedSettings?.llamaInit ?? {}),
      },
      llamaGen: {
        ...DEFAULT_LLAMA_GEN,
        ...(savedSettings?.llamaGen ?? {}),
      },
      voiceAndServer: {
        ...DEFAULT_VOICE_SERVER,
        ...(savedSettings?.voiceAndServer ?? {}),
      },
    };
    applyDocumentPreferences(mergedSettings);

    const cachedUrls = new Set(cachedOpfs.map((c) => c.url));
    const byId = new Map<string, LocalModelEntry>();
    for (const preset of CURATED_LOCAL_CATALOG) {
      byId.set(preset.id, {
        ...preset,
        isDownloaded: Boolean(preset.downloadUrl && cachedUrls.has(preset.downloadUrl)),
      });
    }
    for (const custom of savedLocalModels) {
      const existing = byId.get(custom.id);
      let isReady = Boolean(custom.downloadUrl && cachedUrls.has(custom.downloadUrl));
      if (custom.sourceKind === 'local_file') {
        isReady = await localLlamaRuntime.hasPersistedLocalBlobs(custom);
      }
      byId.set(custom.id, {
        ...(existing ?? {}),
        ...custom,
        isDownloaded: isReady,
      });
    }

    const activePals = savedPals.length > 0 ? savedPals : DEFAULT_PALS;

    let activeConvId: string | null = conversations[0]?.id ?? null;
    const initialMessages: Record<string, ChatMessage[]> = {};
    if (activeConvId) {
      initialMessages[activeConvId] = await dbStorage.listMessages(activeConvId);
    }

    let serverHasGeminiKey = false;
    try {
      const capRes = await fetch('/api/health');
      if (capRes.ok) {
        const data = (await capRes.json()) as { geminiServerKeyAvailable?: boolean };
        serverHasGeminiKey = Boolean(data.geminiServerKeyAvailable);
      }
    } catch {
      serverHasGeminiKey = false;
    }

    localLlamaRuntime.subscribe((rt) => {
      set({ loadedLocalModelId: rt.loadedModel?.id ?? null });
    });

    set({
      initialized: true,
      settings: mergedSettings,
      conversations,
      activeConversationId: activeConvId,
      messagesByConversation: initialMessages,
      files,
      apiKeys,
      localModels: Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt),
      pals: activePals,
      benchmarks,
      serverHasGeminiKey,
    });

    void syncLocalApiServerConfig(mergedSettings);

    try {
      liveClusterClient.connect();
    } catch {
      // Ignore background WS initialization error
    }
  },

  setActivePage(page) {
    set({ activePage: page, sidebarOpen: false });
  },

  setSidebarOpen(open) {
    set({ sidebarOpen: open });
  },

  setStatusBanner(msg) {
    set({ statusBanner: msg });
  },

  async updateSettings(partial) {
    const next: AppSettings = { ...get().settings, ...partial };
    applyDocumentPreferences(next);
    await dbStorage.saveSettings(next);
    set({ settings: next });
    void syncLocalApiServerConfig(next, localLlamaRuntime.getState().loadedModel?.id);
  },

  async updateLlamaInit(partial) {
    const nextInit = { ...get().settings.llamaInit, ...partial };
    await get().updateSettings({ llamaInit: nextInit });
  },

  async updateLlamaGen(partial) {
    const nextGen = { ...get().settings.llamaGen, ...partial };
    await get().updateSettings({ llamaGen: nextGen });
  },

  async updateVoiceAndServer(partial) {
    const nextVoice = { ...get().settings.voiceAndServer, ...partial };
    await get().updateSettings({ voiceAndServer: nextVoice });
  },

  async setLanguage(language) {
    await get().updateSettings({ language });
  },

  async setTheme(theme) {
    await get().updateSettings({ theme });
  },

  async importLocalGgufFiles(rawFiles, opts) {
    if (rawFiles.length === 0) return null;
    const getName = (b: Blob, idx: number) =>
      opts?.names?.[idx] || ('name' in b && typeof (b as File).name === 'string' ? (b as File).name : `model-${idx}.gguf`);

    const named = rawFiles.map((blob, idx) => ({ blob, name: getName(blob, idx) }));
    named.sort((a, b) => a.name.localeCompare(b.name));
    const sortedBlobs = named.map((x) => x.blob);
    const firstName = named[0].name;

    const header = await localLlamaRuntime.inspectLocalFiles(sortedBlobs);
    const totalSize = sortedBlobs.reduce((sum, f) => sum + f.size, 0);
    const cleanBaseName = firstName.replace(/-\d+-of-\d+\.gguf$/i, '.gguf');
    const existingTarget = opts?.reattachForModelId
      ? get().localModels.find((m) => m.id === opts.reattachForModelId)
      : undefined;
    const modelId =
      existingTarget?.id ?? `local-${cleanBaseName.replace(/[^a-zA-Z0-9._-]/g, '_')}-${sortedBlobs[0].size}`;

    const lang = get().settings.language;
    const persisted = opts?.safUri
      ? false
      : await localLlamaRuntime.persistLocalBlobs(modelId, sortedBlobs);

    const entry: LocalModelEntry = {
      id: modelId,
      name: header.modelName || cleanBaseName.replace(/\.gguf$/i, ''),
      family: detectFamilyFromName(header.modelName || header.architecture || cleanBaseName),
      sourceKind: 'local_file',
      fileName: cleanBaseName,
      sizeBytes: totalSize,
      quantization: extractQuantLabel(cleanBaseName),
      architecture: header.architecture ?? undefined,
      layerCount: header.layerCount ?? undefined,
      contextLength: header.contextLength ?? undefined,
      embeddingLength: header.embeddingLength ?? undefined,
      isDownloaded: Boolean(opts?.safUri || persisted),
      localFileRef: opts?.safUri ? 'saf_uri' : persisted ? 'indexeddb' : 'picker_handle',
      safUri: opts?.safUri,
      shardCount: sortedBlobs.length,
      descriptionAr: `ملف محلي على جهازك (${header.architecture ?? 'gguf'} · ${header.layerCount ?? '?'} طبقة)`,
      descriptionEn: `Local GGUF on device (${header.architecture ?? 'gguf'} · ${header.layerCount ?? '?'} layers)`,
      createdAt: existingTarget?.createdAt ?? Date.now(),
    };

    localLlamaRuntime.registerLocalBlobs(entry.id, sortedBlobs, header);
    await dbStorage.saveLocalModel(entry);
    const updatedList = [entry, ...get().localModels.filter((m) => m.id !== entry.id)];
    set({ localModels: updatedList });
    notificationManager.notify({
      level: 'success',
      title: lang === 'ar' ? `تمت إضافة النموذج المحلي: ${entry.name}` : `Added local model: ${entry.name}`,
      message: persisted
        ? (lang === 'ar' ? 'تم حفظ نسخة محلية للتشغيل المباشر لاحقاً.' : 'Saved locally for offline loading.')
        : opts?.safUri
          ? (lang === 'ar' ? 'مرتبط عبر SAF FileChannel لقراءة الأجزاء المطلوبة فقط.' : 'Linked via Android SAF FileChannel.')
          : undefined,
    });
    return entry;
  },

  async addCatalogOrHfModel(entry) {
    await dbStorage.saveLocalModel(entry);
    const next = [entry, ...get().localModels.filter((m) => m.id !== entry.id)];
    set({ localModels: next });
  },

  cancelDownloadHfModel() {
    localLlamaRuntime.cancelActiveDownload();
  },

  async downloadHfModel(model) {
    const lang = get().settings.language;
    const downloadAbort = new AbortController();
    const task = taskManager.createTask({
      kind: 'model_process',
      name: lang === 'ar' ? `تنزيل نموذج GGUF: ${model.name}` : `Download GGUF: ${model.name}`,
      cancellable: true,
      onCancel: () => {
        downloadAbort.abort();
        localLlamaRuntime.cancelActiveDownload();
      },
    });

    try {
      await localLlamaRuntime.downloadHuggingFaceModel(
        model,
        (loaded, total) => {
          if (total > 0) {
            taskManager.setProgress(task.taskId, Math.round((loaded / total) * 100), model.fileName);
          }
        },
        downloadAbort.signal
      );

      const updated: LocalModelEntry = {
        ...model,
        isDownloaded: true,
        localFileRef: 'indexeddb',
      };
      await dbStorage.saveLocalModel(updated);
      set({
        localModels: get().localModels.map((m) => (m.id === updated.id ? updated : m)),
      });
      const doneMsg =
        lang === 'ar'
          ? `تم تنزيل ${model.name} إلى التخزين المحلي بنجاح.`
          : `Downloaded ${model.name} to local cache.`;
      taskManager.completeTask(task.taskId, doneMsg);
      notificationManager.notify({
        level: 'success',
        title: doneMsg,
      });
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (isAbort) {
        void taskManager.cancelTask(task.taskId);
        notificationManager.notify({
          level: 'info',
          title: lang === 'ar' ? `تم إلغاء تنزيل ${model.name}` : `Cancelled download: ${model.name}`,
        });
        return;
      }
      const errMsg = err instanceof Error ? err.message : 'Download failed';
      taskManager.failTask(task.taskId, errMsg);
      notificationManager.notify({
        level: 'error',
        title: lang === 'ar' ? `تعذر تنزيل ${model.name}` : `Failed to download ${model.name}`,
        message: errMsg,
      });
      throw err;
    }
  },

  async loadLocalModel(model, opts) {
    const lang = get().settings.language;
    const task = taskManager.createTask({
      kind: 'model_process',
      name:
        opts?.forceSafeCpu
          ? lang === 'ar'
            ? `تحميل CPU آمن: ${model.name}`
            : `Safe CPU load: ${model.name}`
          : lang === 'ar'
            ? `تحميل نموذج llama.cpp: ${model.name}`
            : `Load llama.cpp: ${model.name}`,
      cancellable: false,
    });
    try {
      await localLlamaRuntime.loadModel(model, get().settings.llamaInit, opts);
      const updated: LocalModelEntry = {
        ...model,
        isDownloaded: true,
        lastLoadedAt: Date.now(),
      };
      await dbStorage.saveLocalModel(updated);
      set({
        localModels: get().localModels.map((m) => (m.id === updated.id ? updated : m)),
        loadedLocalModelId: updated.id,
      });

      await get().switchModelOrProvider('local', updated.id);
      if (get().settings.llamaInit.autoNavigateToChat) {
        set({ activePage: 'chat', sidebarOpen: false });
      }
      taskManager.completeTask(task.taskId);
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم تشغيل النموذج: ${updated.name}` : `Loaded model: ${updated.name}`,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Load failed';
      taskManager.failTask(task.taskId, errMsg);
      notificationManager.notify({
        level: 'error',
        title: lang === 'ar' ? 'تعذر تشغيل النموذج المحلي' : 'Failed to load local model',
        message: errMsg,
      });
      throw err;
    }
  },

  async unloadLocalModel() {
    await localLlamaRuntime.unloadModel();
    set({ loadedLocalModelId: null });
  },

  async deleteLocalModel(modelId) {
    const target = get().localModels.find((m) => m.id === modelId);
    if (!target) return;
    if (localLlamaRuntime.isLoaded(modelId)) {
      await localLlamaRuntime.unloadModel();
    }
    await localLlamaRuntime.removeCachedModel(target.id, target.downloadUrl, target.shardCount);

    if (target.isCatalogPreset) {
      const reset: LocalModelEntry = { ...target, isDownloaded: false };
      await dbStorage.saveLocalModel(reset);
      set({
        localModels: get().localModels.map((m) => (m.id === modelId ? reset : m)),
      });
    } else {
      await dbStorage.deleteLocalModel(modelId);
      set({
        localModels: get().localModels.filter((m) => m.id !== modelId),
      });
    }
  },

  async runLocalBenchmark() {
    const { llamaInit, llamaGen } = get().settings;
    const record = await localLlamaRuntime.runBenchmark(llamaInit, llamaGen);
    const activeNodes = liveClusterClient
      .getState()
      .nodes.filter((n) => n.authenticated && n.consentGranted && n.state !== 'offline');
    if (llamaInit.distributedStrategy !== 'single_only' && activeNodes.length > 1) {
      record.mode = 'distributed_cluster';
      record.nodesCount = activeNodes.length;
    }
    await dbStorage.saveBenchmark(record);
    set({ benchmarks: [record, ...get().benchmarks] });
    return record;
  },

  async clearBenchmarkHistory() {
    await dbStorage.clearBenchmarks();
    set({ benchmarks: [] });
  },

  async savePal(pal) {
    await dbStorage.savePal(pal);
    const exists = get().pals.some((p) => p.id === pal.id);
    set({
      pals: exists ? get().pals.map((p) => (p.id === pal.id ? pal : p)) : [pal, ...get().pals],
    });
  },

  async deletePal(id) {
    await dbStorage.deletePal(id);
    const next = get().pals.filter((p) => p.id !== id);
    set({ pals: next });
    if (get().settings.activePalId === id) {
      await get().updateSettings({ activePalId: undefined });
    }
  },

  async activatePal(id) {
    await get().updateSettings({ activePalId: id });
    const pal = get().pals.find((p) => p.id === id);
    if (pal?.preferredProviderId && pal.preferredModelId) {
      await get().switchModelOrProvider(pal.preferredProviderId, pal.preferredModelId);
    }
    if (id) {
      set({ activePage: 'chat', sidebarOpen: false });
    }
  },

  async createConversation(title) {
    const { settings, conversations } = get();
    const id = crypto.randomUUID();
    const now = Date.now();
    const defaultTitle =
      title || (settings.language === 'ar' ? 'محادثة جديدة' : 'New Conversation');

    const conv: Conversation = {
      id,
      title: defaultTitle,
      createdAt: now,
      updatedAt: now,
      providerId: settings.defaultProviderId,
      modelId: settings.defaultModelId,
      palId: settings.activePalId,
      estimatedTokens: 0,
    };

    await dbStorage.saveConversation(conv);
    set({
      conversations: [conv, ...conversations],
      activeConversationId: id,
      messagesByConversation: { ...get().messagesByConversation, [id]: [] },
      activePage: 'chat',
      sidebarOpen: false,
    });
    return id;
  },

  async selectConversation(id) {
    const existing = get().messagesByConversation[id];
    const msgs = existing ?? (await dbStorage.listMessages(id));
    set({
      activeConversationId: id,
      messagesByConversation: { ...get().messagesByConversation, [id]: msgs },
      activePage: 'chat',
      sidebarOpen: false,
    });
  },

  async renameConversation(id, title) {
    const trimmed = title.trim();
    if (!trimmed) return;
    const convs = get().conversations.map((c) =>
      c.id === id ? { ...c, title: trimmed, updatedAt: Date.now() } : c
    );
    const updated = convs.find((c) => c.id === id);
    if (updated) await dbStorage.saveConversation(updated);
    set({ conversations: convs });
  },

  async deleteConversation(id) {
    await dbStorage.deleteConversation(id);
    const remaining = get().conversations.filter((c) => c.id !== id);
    const nextMap = { ...get().messagesByConversation };
    delete nextMap[id];

    let nextActive = get().activeConversationId;
    if (nextActive === id) {
      nextActive = remaining[0]?.id ?? null;
      if (nextActive && !nextMap[nextActive]) {
        nextMap[nextActive] = await dbStorage.listMessages(nextActive);
      }
    }

    set({
      conversations: remaining,
      activeConversationId: nextActive,
      messagesByConversation: nextMap,
    });
  },

  async clearAllConversations() {
    await dbStorage.clearAllConversations();
    set({
      conversations: [],
      activeConversationId: null,
      messagesByConversation: {},
    });
  },

  exportConversationsJson() {
    const { conversations, messagesByConversation } = get();
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        app: 'AetherNet AI',
        conversations: conversations.map((c) => ({
          ...c,
          messages: messagesByConversation[c.id] ?? [],
        })),
      },
      null,
      2
    );
  },

  async switchModelOrProvider(providerId, modelId) {
    await get().updateSettings({ defaultProviderId: providerId, defaultModelId: modelId });
    const activeId = get().activeConversationId;
    if (!activeId) return;

    const convs = get().conversations.map((c) =>
      c.id === activeId ? { ...c, providerId, modelId, updatedAt: Date.now() } : c
    );
    const updated = convs.find((c) => c.id === activeId);
    if (updated) await dbStorage.saveConversation(updated);
    set({ conversations: convs });
  },

  addDraftAttachment(fileId) {
    const current = get().draftAttachmentIds;
    if (!current.includes(fileId)) {
      set({ draftAttachmentIds: [...current, fileId] });
    }
  },

  removeDraftAttachment(fileId) {
    set({ draftAttachmentIds: get().draftAttachmentIds.filter((id) => id !== fileId) });
  },

  clearDraftAttachments() {
    set({ draftAttachmentIds: [] });
  },

  async importFiles(rawFiles) {
    if (rawFiles.length === 0) return [];
    const lang = get().settings.language;
    const task = taskManager.createTask({
      kind: 'file_analysis',
      name:
        lang === 'ar'
          ? `استيراد وفحص ${rawFiles.length} ملفات`
          : `Import & inspect ${rawFiles.length} file(s)`,
      cancellable: false,
    });

    const parsed: StoredFile[] = [];
    for (let i = 0; i < rawFiles.length; i++) {
      const file = rawFiles[i];
      taskManager.setProgress(
        task.taskId,
        Math.round(((i + 1) / rawFiles.length) * 100),
        file.name
      );
      const record = await parseImportedFile(file);
      await dbStorage.saveFile(record);
      parsed.push(record);
    }
    const allFiles = await dbStorage.listFiles();
    set({ files: allFiles });
    taskManager.completeTask(
      task.taskId,
      lang === 'ar'
        ? `اكتمل استيراد ${parsed.length} ملفات بنجاح.`
        : `Successfully imported ${parsed.length} file(s).`
    );
    return parsed;
  },

  async extractArchiveEntryToLibrary(fileId, entryPath) {
    const sourceFile = get().files.find((f) => f.id === fileId);
    if (!sourceFile) return null;
    const lang = get().settings.language;
    const task = taskManager.createTask({
      kind: 'archive_extract',
      name:
        lang === 'ar'
          ? `استخراج ملف من الأرشيف: ${entryPath}`
          : `Extract archive entry: ${entryPath}`,
      cancellable: false,
    });

    const extractedFile = await extractArchiveEntryAsFile(sourceFile, entryPath);
    if (!extractedFile) {
      taskManager.failTask(
        task.taskId,
        lang === 'ar' ? 'تعذر استخراج الملف من الأرشيف.' : 'Failed to extract archive entry.'
      );
      return null;
    }
    const [saved] = await get().importFiles([extractedFile]);
    taskManager.completeTask(task.taskId);
    return saved ?? null;
  },

  async deleteStoredFile(fileId) {
    await dbStorage.deleteFile(fileId);
    set({
      files: get().files.filter((f) => f.id !== fileId),
      draftAttachmentIds: get().draftAttachmentIds.filter((id) => id !== fileId),
    });
  },

  async clearAllFiles() {
    await dbStorage.clearAllFiles();
    set({ files: [], draftAttachmentIds: [] });
  },

  async summarizeActiveContext() {
    const { activeConversationId, conversations, messagesByConversation, apiKeys, settings } = get();
    if (!activeConversationId) return;
    const conv = conversations.find((c) => c.id === activeConversationId);
    const msgs = messagesByConversation[activeConversationId] ?? [];
    if (!conv || msgs.length < 4) return;

    const keepRecentCount = 4;
    const summarizeEndIdx = Math.max(0, msgs.length - keepRecentCount);
    const startIdx = conv.summarizedUpToIndex ?? 0;
    if (summarizeEndIdx <= startIdx) return;

    const sliceToSummarize = msgs.slice(startIdx, summarizeEndIdx);
    set({ isSummarizing: true });

    let summaryText = '';
    try {
      const controller = new AbortController();
      summaryText = await summarizeConversationWithProvider({
        providerId: conv.providerId,
        modelId: conv.modelId,
        messagesToSummarize: sliceToSummarize,
        previousSummary: conv.contextSummary,
        apiKeys,
        useServerGeminiFallback: settings.useServerGeminiFallback,
        signal: controller.signal,
      });
    } catch {
      summaryText = '';
    }

    if (!summaryText) {
      summaryText = createDeterministicContextSummary(sliceToSummarize, conv.contextSummary);
    }

    const updatedConv: Conversation = {
      ...conv,
      contextSummary: summaryText,
      summarizedUpToIndex: summarizeEndIdx,
      estimatedTokens: estimateMessagesTokens(msgs.slice(summarizeEndIdx), settings.systemPrompt, summaryText),
      updatedAt: Date.now(),
    };
    await dbStorage.saveConversation(updatedConv);
    set({
      isSummarizing: false,
      conversations: get().conversations.map((c) => (c.id === updatedConv.id ? updatedConv : c)),
    });
  },

  async sendMessage(content) {
    const trimmed = content.trim();
    const { draftAttachmentIds, files, settings, isGenerating } = get();
    if ((!trimmed && draftAttachmentIds.length === 0) || isGenerating) return;

    let convId = get().activeConversationId;
    if (!convId) {
      const autoTitle = trimmed.slice(0, 46) || files.find((f) => f.id === draftAttachmentIds[0])?.name || 'Chat';
      convId = await get().createConversation(autoTitle);
    }

    const attachedFiles = files.filter((f) => draftAttachmentIds.includes(f.id));
    const conv = get().conversations.find((c) => c.id === convId)!;
    const existingMsgs = get().messagesByConversation[convId] ?? [];

    let nextTitle = conv.title;
    if (existingMsgs.length === 0 && trimmed) {
      nextTitle = trimmed.slice(0, 48) + (trimmed.length > 48 ? '...' : '');
    }

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      conversationId: convId,
      role: 'user',
      content: trimmed || (settings.language === 'ar' ? 'تحليل الملفات المرفقة' : 'Analyze attached files'),
      createdAt: Date.now(),
      attachments: attachedFiles.map((f) => ({
        fileId: f.id,
        name: f.name,
        mimeType: f.mimeType,
        category: f.category,
        sizeBytes: f.sizeBytes,
      })),
      tokenEstimate: estimateTokens(trimmed),
    };

    const msgsAfterUser = [...existingMsgs, userMsg];
    await dbStorage.saveMessage(userMsg);

    const modelMeta = getModelById(conv.modelId);
    const localModelMeta = get().localModels.find((m) => m.id === conv.modelId);
    const contextLimit =
      localModelMeta?.contextLength ??
      modelMeta?.contextWindowTokens ??
      settings.llamaInit.nCtx ??
      32_000;
    const activeSlice = buildContextMessages(msgsAfterUser, conv.contextSummary, conv.summarizedUpToIndex);
    const currentTokens = estimateMessagesTokens(activeSlice, settings.systemPrompt);

    let updatedConv: Conversation = {
      ...conv,
      title: nextTitle,
      updatedAt: Date.now(),
      estimatedTokens: currentTokens,
    };
    await dbStorage.saveConversation(updatedConv);

    set({
      conversations: get()
        .conversations.map((c) => (c.id === convId ? updatedConv : c))
        .sort((a, b) => b.updatedAt - a.updatedAt),
      messagesByConversation: {
        ...get().messagesByConversation,
        [convId]: msgsAfterUser,
      },
      draftAttachmentIds: [],
    });

    if (
      settings.autoSummarizeContext &&
      msgsAfterUser.length >= 6 &&
      currentTokens >= contextLimit * settings.contextThresholdRatio
    ) {
      await get().summarizeActiveContext();
      updatedConv = get().conversations.find((c) => c.id === convId) ?? updatedConv;
    }

    await runAssistantStream(convId, attachedFiles);
  },

  stopGeneration() {
    const controller = get().abortController;
    if (controller) {
      controller.abort();
    }
    set({ isGenerating: false, abortController: null });
  },

  async regenerateLastResponse() {
    const { activeConversationId, messagesByConversation, isGenerating, files } = get();
    if (!activeConversationId || isGenerating) return;
    const msgs = messagesByConversation[activeConversationId] ?? [];
    if (msgs.length === 0) return;

    const lastUserIdx = [...msgs].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return;
    const actualUserIdx = msgs.length - 1 - lastUserIdx;
    const userMsg = msgs[actualUserIdx];

    const firstToRemove = msgs[actualUserIdx + 1];
    if (firstToRemove) {
      await dbStorage.deleteMessagesAfter(activeConversationId, firstToRemove.createdAt);
    }

    const truncated = msgs.slice(0, actualUserIdx + 1);
    set({
      messagesByConversation: {
        ...get().messagesByConversation,
        [activeConversationId]: truncated,
      },
    });

    const attachedIds = new Set((userMsg.attachments ?? []).map((a) => a.fileId));
    const attachedFiles = files.filter((f) => attachedIds.has(f.id));
    await runAssistantStream(activeConversationId, attachedFiles);
  },

  async addApiKey(input) {
    const entry: ApiKeyEntry = {
      id: crypto.randomUUID(),
      providerId: input.providerId,
      label: input.label.trim() || `${input.providerId.toUpperCase()} Key`,
      secretKey: input.secretKey.trim(),
      maskedPreview: maskApiKey(input.secretKey),
      enabled: true,
      priority: input.priority,
      status: 'untested',
      createdAt: Date.now(),
    };
    const next = [...get().apiKeys, entry].sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);
    await secureKeyStorage.saveAllKeys(next);
    set({ apiKeys: next });
  },

  async updateApiKey(id, patch) {
    const next = get()
      .apiKeys.map((k) => {
        if (k.id !== id) return k;
        const secretKey = patch.secretKey !== undefined ? patch.secretKey.trim() : k.secretKey;
        return {
          ...k,
          ...patch,
          secretKey,
          maskedPreview: patch.secretKey !== undefined ? maskApiKey(secretKey) : k.maskedPreview,
          status: patch.secretKey !== undefined ? ('untested' as KeyStatus) : k.status,
        };
      })
      .sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);

    await secureKeyStorage.saveAllKeys(next);
    set({ apiKeys: next });
  },

  async deleteApiKey(id) {
    const next = get().apiKeys.filter((k) => k.id !== id);
    await secureKeyStorage.saveAllKeys(next);
    set({ apiKeys: next });
  },

  async testApiKeyConnection(id) {
    const entry = get().apiKeys.find((k) => k.id === id);
    if (!entry) return;
    const provider = getProvider(entry.providerId);
    const result = await provider.testKey(entry.secretKey);
    const next = get().apiKeys.map((k) =>
      k.id === id
        ? {
            ...k,
            status: result.status,
            lastError: result.valid ? undefined : result.message,
            lastTestedAt: Date.now(),
          }
        : k
    );
    await secureKeyStorage.saveAllKeys(next);
    set({ apiKeys: next });
  },
}));

async function runAssistantStream(conversationId: string, attachedFiles: StoredFile[]) {
  const state = useAppStore.getState();
  const conv = state.conversations.find((c) => c.id === conversationId);
  if (!conv) return;

  const msgs = state.messagesByConversation[conversationId] ?? [];
  const contextMessages = buildContextMessages(msgs, conv.contextSummary, conv.summarizedUpToIndex);
  const lang = state.settings.language;

  const activePal = state.pals.find((p) => p.id === (conv.palId || state.settings.activePalId));
  const combinedSystemPrompt = [activePal?.systemPrompt, state.settings.systemPrompt]
    .filter((s) => Boolean(s && s.trim()))
    .join('\n\n');

  const assistantMsgId = crypto.randomUUID();
  const controller = new AbortController();

  const task = taskManager.createTask({
    kind: 'api_request',
    name:
      lang === 'ar'
        ? `توليد الرد (${conv.modelId})`
        : `AI Generation (${conv.modelId})`,
    conversationId,
    messageId: assistantMsgId,
    cancellable: true,
    onCancel: () => {
      controller.abort();
    },
    onRetry: () => {
      void useAppStore.getState().regenerateLastResponse();
    },
  });

  const assistantMsg: ChatMessage = {
    id: assistantMsgId,
    conversationId,
    role: 'assistant',
    content: '',
    createdAt: Date.now(),
    providerId: conv.providerId,
    modelId: conv.modelId,
    taskId: task.taskId,
  };

  useAppStore.setState({
    isGenerating: true,
    abortController: controller,
    statusBanner: null,
    messagesByConversation: {
      ...useAppStore.getState().messagesByConversation,
      [conversationId]: [...msgs, assistantMsg],
    },
  });

  let accumulated = '';
  let accumulatedThoughts = '';
  let thinkingDurationMs: number | undefined;
  let toolActivities: ToolActivityItem[] = [];
  let generatedArtifacts: GeneratedArtifact[] = [];
  let liveUiBlocks: ChatMessage['uiBlocks'] = undefined;
  let generationMetrics: ChatMessage['generationMetrics'] = undefined;
  const pendingArtifactSaves: Promise<void>[] = [];
  const streamStartedAt = Date.now();
  let usedKeyId: string | undefined;

  const updateLiveMessage = (patch: Partial<ChatMessage>) => {
    const currentList = useAppStore.getState().messagesByConversation[conversationId] ?? [];
    useAppStore.setState({
      messagesByConversation: {
        ...useAppStore.getState().messagesByConversation,
        [conversationId]: currentList.map((m) =>
          m.id === assistantMsgId ? { ...m, ...patch } : m
        ),
      },
    });
  };

  const handleKeyStatus = (keyId: string, status: KeyStatus, errorMessage?: string) => {
    const nextKeys = useAppStore.getState().apiKeys.map((k) =>
      k.id === keyId
        ? {
            ...k,
            status,
            lastError: errorMessage,
            lastUsedAt: Date.now(),
          }
        : k
    );
    useAppStore.setState({ apiKeys: nextKeys });
    void secureKeyStorage.saveAllKeys(nextKeys);
  };

  try {
    for await (const event of streamWithKeyRotation({
      providerId: conv.providerId,
      modelId: conv.modelId,
      messages: contextMessages,
      attachedFiles,
      savedFiles: useAppStore.getState().files,
      systemPrompt: combinedSystemPrompt || undefined,
      apiKeys: useAppStore.getState().apiKeys,
      useServerGeminiFallback: useAppStore.getState().settings.useServerGeminiFallback,
      includeThoughts: useAppStore.getState().settings.showThinkingProcess,
      enableTools: conv.providerId !== 'local',
      signal: controller.signal,
      onKeyStatusChange: handleKeyStatus,
    })) {
      if (event.generationMetrics) {
        generationMetrics = event.generationMetrics;
      }

      if (event.type === 'key_rotated') {
        const curLang = useAppStore.getState().settings.language;
        useAppStore.setState({
          statusBanner:
            curLang === 'ar'
              ? 'تم تدوير مفتاح API تلقائياً بعد بلوغ حد الحصة للمفتاح السابق.'
              : 'Automatically rotated API key after quota limit on previous key.',
        });
      } else if (event.type === 'thought_delta' && event.text) {
        accumulatedThoughts += event.text;
        thinkingDurationMs = Date.now() - streamStartedAt;
        usedKeyId = event.usedKeyId ?? usedKeyId;
        updateLiveMessage({
          thinkingContent: accumulatedThoughts,
          thinkingDurationMs,
          usedKeyId,
        });
      } else if (event.type === 'tool_start' && event.toolCallId) {
        toolActivities = [
          ...toolActivities,
          {
            id: event.toolCallId,
            toolName: event.toolName || 'tool',
            label: event.toolLabel || event.toolName || 'Tool',
            detail: event.toolDetail,
            status: 'running',
          },
        ];
        updateLiveMessage({ toolActivities });
      } else if (event.type === 'tool_end' && event.toolCallId) {
        toolActivities = toolActivities.map((item) =>
          item.id === event.toolCallId
            ? {
                ...item,
                status: event.toolStatus === 'error' ? 'error' : 'completed',
                detail: event.toolDetail ?? item.detail,
              }
            : item
        );
        updateLiveMessage({ toolActivities });
      } else if (event.type === 'artifact_created' && event.artifact) {
        const incoming = event.artifact;
        generatedArtifacts = [...generatedArtifacts, incoming];
        updateLiveMessage({ generatedArtifacts });

        if (incoming.downloadUrl) {
          const savePromise = (async () => {
            try {
              const dlRes = await fetch(incoming.downloadUrl!);
              if (!dlRes.ok) return;
              const blob = await dlRes.blob();
              const fileObj = new File([blob], incoming.name, {
                type: incoming.mimeType || blob.type || 'application/octet-stream',
              });
              const [saved] = await useAppStore.getState().importFiles([fileObj]);
              if (saved) {
                generatedArtifacts = generatedArtifacts.map((a) =>
                  a.id === incoming.id ? { ...a, fileId: saved.id } : a
                );
                updateLiveMessage({ generatedArtifacts });
              }
            } catch {
              // Keep direct downloadUrl
            }
          })();
          pendingArtifactSaves.push(savePromise);
        }
      } else if (event.type === 'delta' && event.text) {
        if (accumulated === '' && accumulatedThoughts && thinkingDurationMs === undefined) {
          thinkingDurationMs = Date.now() - streamStartedAt;
        }
        accumulated += event.text;
        usedKeyId = event.usedKeyId ?? usedKeyId;

        const { parsedBlocks } = extractUiBlocksFromMarkdown(accumulated);
        liveUiBlocks = parsedBlocks.length > 0 ? parsedBlocks : undefined;

        taskManager.setProgress(
          task.taskId,
          Math.min(95, Math.max(10, Math.floor(accumulated.length / 25))),
          lang === 'ar' ? 'جارٍ تدفق الرد...' : 'Streaming response...'
        );

        updateLiveMessage({
          content: accumulated,
          thinkingContent: accumulatedThoughts || undefined,
          thinkingDurationMs,
          toolActivities: toolActivities.length > 0 ? toolActivities : undefined,
          generatedArtifacts: generatedArtifacts.length > 0 ? generatedArtifacts : undefined,
          uiBlocks: liveUiBlocks,
          usedKeyId,
          generationMetrics,
        });
      } else if (event.type === 'error') {
        await Promise.allSettled(pendingArtifactSaves);
        const curLang = useAppStore.getState().settings.language;
        const friendlyError = formatUserErrorMessage(event.error, curLang, event.errorCode);
        taskManager.failTask(task.taskId, friendlyError);

        const { parsedBlocks } = extractUiBlocksFromMarkdown(accumulated);
        const errMsg: ChatMessage = {
          ...assistantMsg,
          content: accumulated ? `${accumulated}\n\n⚠️ ${friendlyError}` : friendlyError,
          thinkingContent: accumulatedThoughts || undefined,
          thinkingDurationMs,
          toolActivities: toolActivities.length > 0 ? toolActivities : undefined,
          generatedArtifacts: generatedArtifacts.length > 0 ? generatedArtifacts : undefined,
          uiBlocks: parsedBlocks.length > 0 ? parsedBlocks : liveUiBlocks,
          isError: !accumulated,
          errorCode: event.errorCode,
          usedKeyId,
          generationMetrics,
          taskId: task.taskId,
        };
        await dbStorage.saveMessage(errMsg);
        const currentList = useAppStore.getState().messagesByConversation[conversationId] ?? [];
        useAppStore.setState({
          isGenerating: false,
          abortController: null,
          messagesByConversation: {
            ...useAppStore.getState().messagesByConversation,
            [conversationId]: currentList.map((m) => (m.id === assistantMsgId ? errMsg : m)),
          },
        });
        return;
      }
    }

    await Promise.allSettled(pendingArtifactSaves);

    const curSettings = useAppStore.getState().settings;
    const curLang = curSettings.language;
    taskManager.completeTask(
      task.taskId,
      curLang === 'ar' ? 'اكتمل توليد الرد بنجاح.' : 'Response generated successfully.'
    );

    const { parsedBlocks } = extractUiBlocksFromMarkdown(accumulated);
    const finalMsg: ChatMessage = {
      ...assistantMsg,
      content: accumulated,
      thinkingContent: accumulatedThoughts || undefined,
      thinkingDurationMs,
      toolActivities: toolActivities.length > 0 ? toolActivities : undefined,
      generatedArtifacts: generatedArtifacts.length > 0 ? generatedArtifacts : undefined,
      uiBlocks: parsedBlocks.length > 0 ? parsedBlocks : liveUiBlocks,
      usedKeyId,
      generationMetrics,
      tokenEstimate: estimateTokens(accumulated),
      taskId: task.taskId,
    };
    await dbStorage.saveMessage(finalMsg);
    updateLiveMessage({
      toolActivities: finalMsg.toolActivities,
      generatedArtifacts: finalMsg.generatedArtifacts,
      uiBlocks: finalMsg.uiBlocks,
      generationMetrics: finalMsg.generationMetrics,
    });

    if (curSettings.voiceAndServer.ttsEnabled && accumulated.trim()) {
      void speakText(accumulated, {
        language: resolveSpeechLanguage(curSettings.voiceAndServer.spokenLanguage, curLang),
        rate: activePal?.voiceRate ?? 1.0,
      });
    }

    const latestConv = useAppStore.getState().conversations.find((c) => c.id === conversationId);
    if (latestConv) {
      const updatedConv: Conversation = {
        ...latestConv,
        updatedAt: Date.now(),
        estimatedTokens:
          (latestConv.estimatedTokens ?? 0) + estimateTokens(accumulated),
      };
      await dbStorage.saveConversation(updatedConv);
      useAppStore.setState({
        conversations: useAppStore
          .getState()
          .conversations.map((c) => (c.id === conversationId ? updatedConv : c)),
      });
    }
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    const currentList = useAppStore.getState().messagesByConversation[conversationId] ?? [];
    if (isAbort) {
      void taskManager.cancelTask(task.taskId);
      if (accumulated.trim()) {
        const { parsedBlocks } = extractUiBlocksFromMarkdown(accumulated);
        const partialMsg: ChatMessage = {
          ...assistantMsg,
          content: accumulated,
          uiBlocks: parsedBlocks.length > 0 ? parsedBlocks : liveUiBlocks,
          usedKeyId,
          generationMetrics,
          taskId: task.taskId,
        };
        await dbStorage.saveMessage(partialMsg);
      } else {
        const filtered = currentList.filter((m) => m.id !== assistantMsgId);
        useAppStore.setState({
          messagesByConversation: {
            ...useAppStore.getState().messagesByConversation,
            [conversationId]: filtered,
          },
        });
      }
    } else {
      const curLang = useAppStore.getState().settings.language;
      const friendlyError = formatUserErrorMessage(err, curLang, 'NETWORK');
      taskManager.failTask(task.taskId, friendlyError);

      const errMsg: ChatMessage = {
        ...assistantMsg,
        content: friendlyError,
        isError: true,
        errorCode: 'NETWORK',
        taskId: task.taskId,
      };
      await dbStorage.saveMessage(errMsg);
      useAppStore.setState({
        messagesByConversation: {
          ...useAppStore.getState().messagesByConversation,
          [conversationId]: currentList.map((m) => (m.id === assistantMsgId ? errMsg : m)),
        },
      });
    }
  } finally {
    useAppStore.setState({ isGenerating: false, abortController: null });
  }
}
