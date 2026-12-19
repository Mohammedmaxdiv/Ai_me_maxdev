import { Wllama, type AssetsPathConfig, type LoadModelParams, CacheManager } from '@wllama/wllama';
import type {
  BenchmarkRunRecord,
  ChatMessage,
  LlamaGenerationConfig,
  LlamaInitConfig,
  LocalModelEntry,
} from '@/src/types';
import { inspectGgufBlobHeader, type GgufParsedHeader } from '@/src/inference/ggufParser';
import { smartModelStorageBackend } from '@/src/inference/modelCacheBackend';
import { createSafBackedGgufBlob, SafBackedGgufBlob } from '@/src/services/safBridge';

const WLLAMA_ASSETS: AssetsPathConfig = {
  default: '/wllama/wllama.wasm',
};

const MAX_PERSISTABLE_LOCAL_GGUF_BYTES = 512 * 1024 * 1024; // 512 MB cap for browser IndexedDB local file copy
const WASM_SINGLE_SHARD_LIMIT_BYTES = 4 * 1024 * 1024 * 1024; // 4 GB limit for single unsplit GGUF in WASM32

export interface LlamaLoadAttemptProfile {
  label: string;
  stageAr: string;
  params: LoadModelParams;
  webGpuAttempted: boolean;
}

export interface LoadModelOptions {
  forceSafeCpu?: boolean;
}

export function detectIsMoeModel(header?: GgufParsedHeader, model?: LocalModelEntry): boolean {
  const arch = (header?.architecture || model?.architecture || '').toLowerCase();
  if (arch.includes('moe') || arch.includes('mixtral') || arch.includes('deepseek2') || arch.includes('qwen2moe') || arch.includes('qwen3moe')) {
    return true;
  }
  if (header?.tensors?.some((t) => t.name.includes('ffn_gate_exps') || t.name.includes('ffn_up_exps'))) {
    return true;
  }
  return false;
}

export function buildLlamaLoadProfiles(
  model: LocalModelEntry,
  initConfig: LlamaInitConfig,
  opts: {
    threads: number;
    header?: GgufParsedHeader;
    draftBlob?: Blob;
    forceSafeCpu?: boolean;
  }
): LlamaLoadAttemptProfile[] {
  if (opts.forceSafeCpu) {
    return [
      {
        label: 'forced_minimal_cpu',
        stageAr: 'تشغيل وضع CPU الآمن (سياق 512، F16، مسار واحد، بدون WebGPU أو Jinja)...',
        params: {
          n_ctx: 512,
          n_threads: 1,
          n_batch: 64,
          n_parallel: 1,
          n_gpu_layers: 0,
          cache_type_k: 'f16',
          cache_type_v: 'f16',
          flash_attn: false,
          jinja: false,
        },
        webGpuAttempted: false,
      },
    ];
  }

  const isMoe = detectIsMoeModel(opts.header, model);
  const requestedGpuLayers =
    initConfig.hardwareBackend === 'cpu'
      ? 0
      : initConfig.hardwareBackend === 'webgpu'
        ? 999
        : initConfig.nGpuLayers;

  const baseCtx = Math.max(512, initConfig.nCtx || 2048);
  const baseBatch = Math.max(64, Math.min(512, initConfig.nBatch || 256));
  // llama.cpp rejects moe_disk when no GPU backend is active (n_gpu_layers === 0)
  const useMoeDisk = Boolean(initConfig.moeDiskStreaming && isMoe && requestedGpuLayers !== 0);
  // llama.cpp rejects quantized K/V cache (q8_0/q4_0) when flash_attn is disabled
  const quantizedKv = initConfig.kvCacheType !== 'f16';
  const effectiveFlashAttn = quantizedKv ? true : Boolean(initConfig.flashAttn);

  const primaryParams: LoadModelParams = {
    n_ctx: baseCtx,
    n_threads: opts.threads,
    n_batch: baseBatch,
    n_parallel: 1,
    n_gpu_layers: requestedGpuLayers,
    cache_type_k: initConfig.kvCacheType,
    cache_type_v: initConfig.kvCacheType,
    flash_attn: effectiveFlashAttn,
    moe_disk: useMoeDisk || undefined,
    moe_cache_mib: useMoeDisk ? 256 : undefined,
    spec_draft_model: opts.draftBlob,
    spec_type:
      !opts.draftBlob && initConfig.distributedStrategy === 'speculative_draft'
        ? ('ngram-simple' as const)
        : undefined,
    jinja: true,
  };

  const profiles: LlamaLoadAttemptProfile[] = [
    {
      label: 'configured',
      stageAr: 'تحميل الطبقات المطلوبة عبر File.slice / SAF...',
      params: primaryParams,
      webGpuAttempted: requestedGpuLayers !== 0,
    },
  ];

  // Safe CPU / standard F16 KV compatibility profile if WebGPU, q8_0/q4_0 KV, flash_attn, or MoE flags fail
  const needsSafeCpuFallback =
    requestedGpuLayers !== 0 ||
    initConfig.kvCacheType !== 'f16' ||
    effectiveFlashAttn ||
    useMoeDisk ||
    Boolean(primaryParams.spec_type);

  if (needsSafeCpuFallback) {
    profiles.push({
      label: 'safe_cpu_compat',
      stageAr: 'إعادة المحاولة بوضع التوافق الآمن على المعالج (CPU / F16)...',
      params: {
        n_ctx: baseCtx,
        n_threads: opts.threads,
        n_batch: Math.min(baseBatch, 256),
        n_parallel: 1,
        n_gpu_layers: 0,
        cache_type_k: 'f16',
        cache_type_v: 'f16',
        flash_attn: false,
        jinja: true,
      },
      webGpuAttempted: false,
    });
  }

  // Low-RAM phone rescue profile if context buffer / worker thread pool / jinja template fails
  if (baseCtx > 1024 || opts.threads > 2) {
    profiles.push({
      label: 'low_ram_rescue',
      stageAr: 'تقليل حجم السياق لتوفير الذاكرة على الهاتف (n_ctx: 1024)...',
      params: {
        n_ctx: 1024,
        n_threads: Math.min(opts.threads, 2),
        n_batch: 128,
        n_parallel: 1,
        n_gpu_layers: 0,
        cache_type_k: 'f16',
        cache_type_v: 'f16',
        flash_attn: false,
        jinja: false,
      },
      webGpuAttempted: false,
    });
  }

  return profiles;
}

export interface LocalRuntimeState {
  status: 'idle' | 'downloading' | 'loading' | 'ready' | 'generating' | 'error';
  loadedModel: LocalModelEntry | null;
  lastAttemptedModel: LocalModelEntry | null;
  downloadingModelId: string | null;
  progressPercent: number | null;
  progressStage: string | null;
  error: string | null;
  lastNativeError: string | null;
  lastAttemptLogs: string[];
  lastAttemptProfile: string | null;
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
  private nativeLogs: string[] = [];
  private isActivelyLoading = false;
  private activeDownloadAbort: AbortController | null = null;
  private listeners = new Set<(state: LocalRuntimeState) => void>();

  private state: LocalRuntimeState = {
    status: 'idle',
    loadedModel: null,
    lastAttemptedModel: null,
    downloadingModelId: null,
    progressPercent: null,
    progressStage: null,
    error: null,
    lastNativeError: null,
    lastAttemptLogs: [],
    lastAttemptProfile: null,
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

  private updateProgressFromNativeLog(line: string) {
    if (!this.isActivelyLoading) return;
    const current = this.state.progressPercent ?? 0;
    const bump = (pct: number, stage: string) => {
      if (pct >= current) {
        this.setState({ progressPercent: pct, progressStage: stage });
      }
    };
    if (/Multithread enabled/i.test(line)) {
      bump(18, 'تهيئة WebAssembly Worker...');
    } else if (/Calling wllamaStart/i.test(line)) {
      bump(26, 'بدء نواة llama.cpp...');
    } else if (/Using async file read/i.test(line)) {
      bump(38, 'تفعيل قراءة GGUF الجزئية (Async Slice)...');
    } else if (/Loading model\.\.\./i.test(line)) {
      bump(46, 'قراءة ترويسة النموذج...');
    } else if (/llama_model_loader:\s*loaded meta data/i.test(line)) {
      bump(56, 'تحليل المعمارية والطبقات...');
    } else if (/load_tensors|model size\s*=/i.test(line)) {
      bump(68, 'تحميل أوزان الطبقات المطلوبة...');
    } else if (/llama_init_from_model|llama_context:/i.test(line)) {
      bump(78, 'إنشاء سياق الاستدلال...');
    } else if (/llama_kv_cache/i.test(line)) {
      bump(86, 'تهيئة ذاكرة السياق KV Cache...');
    } else if (/sched_reserve|reserve took/i.test(line)) {
      bump(94, 'حجز ذاكرة الحساب...');
    }
  }

  private pushNativeLog(level: string, args: unknown[]) {
    const line = args
      .map((a) => {
        if (typeof a === 'string') return a;
        if (a instanceof Error) return a.message;
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      })
      .join(' ')
      .trim();
    if (!line) return;
    const formatted = `[${level}] ${line}`;
    this.nativeLogs.push(formatted);
    if (this.nativeLogs.length > 80) {
      this.nativeLogs.shift();
    }
    if (level === 'error') {
      console.error('[wllama]', line);
    } else if (level === 'warn') {
      console.warn('[wllama]', line);
    }
    this.updateProgressFromNativeLog(line);
  }

  private getRecentNativeFailureHint(): string | null {
    const clean = this.nativeLogs.filter((l) => !/\[object Object\]/i.test(l));
    const rev = [...clean].reverse();
    // Prefer specific root-cause errors over generic wrapper lines like "srv load_model: failed to load model"
    const specificCause = rev.find(
      (line) =>
        /unknown model architecture|error loading model|key not found in model|requires flash_attn|requires a gpu|does not divide|out of memory|cannot allocate|std::bad_alloc|memory access out of bounds|saf_permission_revoked|saf_read_failed|failed to fetch wasm|does not contain the js code|version_mismatch|invalid magic|truncated|unexpected eof|tensor.*missing|not supported/i.test(
          line
        ) && !/Profile ".*" failed:/i.test(line)
    );
    if (specificCause) return specificCause;

    const generalError = rev.find(
      (line) =>
        /error|failed|oom|abort|exit\(/i.test(line) &&
        !/Profile ".*" failed:/i.test(line)
    );
    return generalError ?? clean[clean.length - 1] ?? null;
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
      const capturingLogger = {
        debug: (...args: unknown[]) => this.pushNativeLog('debug', args),
        log: (...args: unknown[]) => this.pushNativeLog('log', args),
        warn: (...args: unknown[]) => this.pushNativeLog('warn', args),
        error: (...args: unknown[]) => this.pushNativeLog('error', args),
      };
      this.wllama = new Wllama(WLLAMA_ASSETS, {
        suppressNativeLog: false,
        logger: capturingLogger,
        parallelDownloads: 2,
        allowOffline: true,
        cacheManager,
      });
      // Always serve compat WASM from local bundle so offline/mobile never touches external CDNs
      this.wllama.setCompat({ wasm: '/wllama/wllama-compat.wasm' });
    }
    return this.wllama;
  }

  private async forceResetWllamaInstance(): Promise<void> {
    if (this.wllama) {
      try {
        await this.wllama.exit();
      } catch {
        // Ignore cleanup errors on half-initialized/crashed worker
      }
      this.wllama = null;
    }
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
      if (model.sizeBytes <= 0) return undefined;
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
    if (model.safUri && model.sizeBytes > 0) return true;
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
    if (files.some((f) => f.size <= 0)) {
      throw new Error('ملف GGUF المختار فارغ (0 بايت) أو تعذر قراءة حجمه من الهاتف.');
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

  async loadModel(
    model: LocalModelEntry,
    initConfig: LlamaInitConfig,
    options?: LoadModelOptions
  ): Promise<void> {
    await this.forceResetWllamaInstance();
    this.nativeLogs = [];
    this.isActivelyLoading = true;

    const forceSafeCpu = Boolean(options?.forceSafeCpu);

    this.setState({
      status: 'loading',
      loadedModel: null,
      lastAttemptedModel: model,
      progressPercent: 5,
      progressStage: forceSafeCpu
        ? `تهيئة وضع CPU الآمن (${model.name})`
        : `تهيئة محرك llama.cpp (${model.name})`,
      error: null,
      lastNativeError: null,
      lastAttemptLogs: [],
      lastAttemptProfile: null,
    });

    const threads =
      initConfig.nThreads > 0
        ? initConfig.nThreads
        : Math.max(1, Math.min(8, Math.floor((typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4) / 2)));

    const draftBlob = this.draftBlobsByModelId.get(model.id);
    const header = this.parsedHeaderByModelId.get(model.id);
    const profiles = buildLlamaLoadProfiles(model, initConfig, {
      threads,
      header,
      draftBlob,
      forceSafeCpu,
    });

    let activeWebGpuUsed = false;
    let lastAttemptProfileLabel: string | null = null;

    try {
      const localBlobs = await this.restoreLocalBlobs(model);

      if (localBlobs && localBlobs.length > 0) {
        if (localBlobs.some((b) => b.size <= 0)) {
          throw new Error(
            `حجم ملف (${model.fileName}) يساوي 0 بايت أو انتهت صلاحية قراءته. يرجى إعادة اختياره.`
          );
        }

        const hasSafBlob = localBlobs.some((b) => b instanceof SafBackedGgufBlob);
        if (
          hasSafBlob &&
          typeof navigator !== 'undefined' &&
          /Firefox/i.test(navigator.userAgent) &&
          typeof WebAssembly !== 'undefined' &&
          !('Suspending' in WebAssembly)
        ) {
          throw new Error(
            'متصفح Firefox بدون دعم JSPI لا يدعم قراءة GGUF غير المتزامنة عبر SAF. يرجى استخدام Chrome أو WebView أندرويد.'
          );
        }
        if (
          hasSafBlob &&
          localBlobs.length === 1 &&
          localBlobs[0].size >= WASM_SINGLE_SHARD_LIMIT_BYTES
        ) {
          throw new Error(
            `حجم ملف (${model.fileName}) يتجاوز حد 4 جيجابايت للقرص الواحد عبر Android SAF WASM. استخدم نسخة مقسمة (split GGUF <= 3.5 GB لكل جزء) أو نسخة أصغر (Q4_K_M / 0.5B–3B).`
          );
        }

        let lastAttemptErr: unknown = null;
        let loadedOk = false;

        for (let i = 0; i < profiles.length; i++) {
          const profile = profiles[i];
          lastAttemptProfileLabel = profile.label;
          const pct = forceSafeCpu ? 12 : i === 0 ? 12 : i === 1 ? 10 : 8;
          this.setState({
            status: 'loading',
            progressPercent: pct,
            progressStage: profile.stageAr,
            lastAttemptProfile: profile.label,
          });

          const wllama = this.ensureInstance();
          try {
            await wllama.loadModel(localBlobs, profile.params);
            activeWebGpuUsed = profile.webGpuAttempted && this.isWebGpuSupported();
            loadedOk = true;
            break;
          } catch (attemptErr) {
            lastAttemptErr = attemptErr;
            const hint = this.getRecentNativeFailureHint();
            this.pushNativeLog(
              'warn',
              [`Profile "${profile.label}" failed: ${attemptErr instanceof Error ? attemptErr.message : String(attemptErr)}${hint ? ` | ${hint}` : ''}`]
            );
            await this.forceResetWllamaInstance();
            const rawMsg = attemptErr instanceof Error ? attemptErr.message : String(attemptErr);
            if (/SAF_PERMISSION_REVOKED|non-empty Blob|bigger than 4GB|already initialized|Failed to fetch wasm|does not contain the JS code|version_mismatch/i.test(rawMsg)) {
              break;
            }
          }
        }

        if (!loadedOk) {
          throw lastAttemptErr instanceof Error
            ? lastAttemptErr
            : new Error(String(lastAttemptErr || 'Failed to load model'));
        }
      } else if (model.downloadUrl) {
        const wllamaForCache = this.ensureInstance();
        const existingCached = await wllamaForCache.modelManager.getModels();
        const isAlreadyCached = existingCached.some((m) => m.url === model.downloadUrl);
        if (!isAlreadyCached) {
          this.isActivelyLoading = false;
          await this.downloadHuggingFaceModel(model);
          this.isActivelyLoading = true;
        }

        let lastAttemptErr: unknown = null;
        let loadedOk = false;

        for (let i = 0; i < profiles.length; i++) {
          const profile = profiles[i];
          lastAttemptProfileLabel = profile.label;
          const basePct = forceSafeCpu ? 15 : i === 0 ? 15 : i === 1 ? 12 : 10;
          this.setState({
            status: 'loading',
            progressPercent: basePct,
            progressStage: profile.stageAr,
            lastAttemptProfile: profile.label,
          });

          const wllama = this.ensureInstance();
          try {
            await wllama.loadModelFromUrl(model.downloadUrl, {
              ...profile.params,
              useCache: true,
              progressCallback: ({ loaded, total }) => {
                const pct = total > 0 ? Math.min(98, Math.round((loaded / total) * 100)) : basePct;
                this.setState({
                  progressPercent: pct,
                  progressStage: `${(loaded / (1024 * 1024)).toFixed(1)} MB / ${(total / (1024 * 1024)).toFixed(1)} MB`,
                });
              },
            });
            activeWebGpuUsed = profile.webGpuAttempted && this.isWebGpuSupported();
            loadedOk = true;
            break;
          } catch (attemptErr) {
            lastAttemptErr = attemptErr;
            await this.forceResetWllamaInstance();
            const rawMsg = attemptErr instanceof Error ? attemptErr.message : String(attemptErr);
            if (/Failed to fetch wasm|does not contain the JS code|version_mismatch/i.test(rawMsg)) {
              break;
            }
          }
        }

        if (!loadedOk) {
          throw lastAttemptErr instanceof Error
            ? lastAttemptErr
            : new Error(String(lastAttemptErr || 'Failed to load model'));
        }
      } else {
        throw new Error(
          `يرجى إعادة تحديد ملف (${model.fileName}) من هاتفك لربطه بمحرك llama.cpp.`
        );
      }

      const wllama = this.ensureInstance();
      const ctxInfo = wllama.getLoadedContextInfo();
      const meta = wllama.getModelMetadata();
      const enrichedModel: LocalModelEntry = {
        ...model,
        layerCount: model.layerCount ?? ctxInfo.n_layer ?? meta.hparams.nLayer,
        contextLength: model.contextLength ?? ctxInfo.n_ctx_train ?? meta.hparams.nCtxTrain,
        embeddingLength: model.embeddingLength ?? ctxInfo.n_embd ?? meta.hparams.nEmbd,
        lastLoadedAt: Date.now(),
      };

      this.isActivelyLoading = false;
      this.setState({
        status: 'ready',
        loadedModel: enrichedModel,
        lastAttemptedModel: enrichedModel,
        progressPercent: 100,
        progressStage: null,
        error: null,
        lastNativeError: null,
        lastAttemptProfile: lastAttemptProfileLabel,
        isMultithread: wllama.isMultithread(),
        threadsUsed: wllama.getNumThreads(),
        webGpuUsed: activeWebGpuUsed,
        nCtxLoaded: ctxInfo.n_ctx,
        nLayerLoaded: ctxInfo.n_layer || meta.hparams.nLayer || 0,
      });
    } catch (err) {
      this.isActivelyLoading = false;
      await this.forceResetWllamaInstance();
      const baseMsg = err instanceof Error ? err.message : String(err);
      const nativeHint = this.getRecentNativeFailureHint();
      const diagnosticMessage =
        nativeHint && !baseMsg.includes(nativeHint)
          ? `${baseMsg} (${nativeHint})`
          : baseMsg;

      this.setState({
        status: 'error',
        loadedModel: null,
        lastAttemptedModel: model,
        progressPercent: null,
        progressStage: null,
        error: diagnosticMessage,
        lastNativeError: nativeHint ?? baseMsg,
        lastAttemptLogs: this.nativeLogs.slice(-15),
        lastAttemptProfile: lastAttemptProfileLabel,
      });
      throw new Error(diagnosticMessage);
    }
  }

  async unloadModel(): Promise<void> {
    await this.forceResetWllamaInstance();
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
