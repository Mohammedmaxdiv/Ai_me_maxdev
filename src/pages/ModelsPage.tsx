import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Cloud,
  Cpu,
  Download,
  FolderPlus,
  HardDrive,
  Layers,
  Loader2,
  Play,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { localLlamaRuntime, type LocalRuntimeState } from '@/src/inference/LocalLlamaRuntime';
import { computeSelectiveLayerByteRanges, type GgufByteRange } from '@/src/inference/ggufParser';
import {
  detectFamilyFromName,
  evaluateRamFit,
  listRepoGgufFiles,
  searchHuggingFaceGgufModels,
  type HfGgufFileCandidate,
  type HfModelSearchResult,
} from '@/src/services/huggingFaceService';
import { isAndroidNativeGgufSafAvailable, pickGgufFilesWithSafOrWeb } from '@/src/services/safBridge';
import { HuggingFaceLogo, ModelFamilyLogo } from '@/src/components/BrandLogos';
import { notificationManager } from '@/src/notifications/NotificationManager';
import type { LocalModelEntry, LocalModelFamily } from '@/src/types';
import { t } from '@/src/utils/i18n';

const FAMILY_ORDER: LocalModelFamily[] = ['Gemma', 'Qwen3.5', 'LFM2.5', 'Llama', 'Local'];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
}

export function ModelsPage() {
  const {
    settings,
    localModels,
    importLocalGgufFiles,
    addCatalogOrHfModel,
    downloadHfModel,
    cancelDownloadHfModel,
    loadLocalModel,
    unloadLocalModel,
    deleteLocalModel,
    updateLlamaInit,
    setActivePage,
  } = useAppStore();

  const lang = settings.language;
  const [rtState, setRtState] = useState<LocalRuntimeState>(localLlamaRuntime.getState());
  const [expandedFamilies, setExpandedFamilies] = useState<Record<string, boolean>>({
    Gemma: true,
    'Qwen3.5': true,
    'LFM2.5': false,
    Llama: false,
    Local: true,
  });

  const [fabOpen, setFabOpen] = useState(false);
  const [hfModalOpen, setHfModalOpen] = useState(false);
  const [hfQuery, setHfQuery] = useState('Qwen2.5 GGUF');
  const [hfLoading, setHfLoading] = useState(false);
  const [hfResults, setHfResults] = useState<HfModelSearchResult[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<string | null>(null);
  const [repoFiles, setRepoFiles] = useState<HfGgufFileCandidate[]>([]);
  const [repoLoading, setRepoLoading] = useState(false);
  const [hfError, setHfError] = useState<string | null>(null);

  const [busyModelId, setBusyModelId] = useState<string | null>(null);
  const [retryingCpu, setRetryingCpu] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [importingLocal, setImportingLocal] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [inspectedModel, setInspectedModel] = useState<{
    model: LocalModelEntry;
    slices: GgufByteRange[];
  } | null>(null);

  const ggufInputRef = useRef<HTMLInputElement | null>(null);
  const reattachTargetModelIdRef = useRef<string | null>(null);
  const lastAttemptedModelRef = useRef<LocalModelEntry | null>(null);
  const approxDeviceRamGb =
    typeof navigator !== 'undefined' && 'deviceMemory' in navigator
      ? Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory || 0) || null
      : null;

  useEffect(() => {
    return localLlamaRuntime.subscribe(setRtState);
  }, []);

  const toggleFamily = (fam: string) => {
    setExpandedFamilies((prev) => ({ ...prev, [fam]: !prev[fam] }));
  };

  const handleImportedBlobs = async (
    blobs: Blob[],
    opts?: { safUri?: string; names?: string[] }
  ) => {
    const reattachId = reattachTargetModelIdRef.current ?? undefined;
    reattachTargetModelIdRef.current = null;
    if (blobs.length === 0) return;
    setActionError(null);
    setImportingLocal(true);
    try {
      const entry = await importLocalGgufFiles(blobs, {
        ...opts,
        reattachForModelId: reattachId,
      });
      if (entry) {
        setExpandedFamilies((prev) => ({ ...prev, [entry.family]: true, Local: true }));
        if (reattachId) {
          lastAttemptedModelRef.current = entry;
          setBusyModelId(entry.id);
          try {
            await loadLocalModel(entry);
          } finally {
            setBusyModelId(null);
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر قراءة ملف GGUF.';
      setActionError(msg);
      notificationManager.notify({
        level: 'error',
        title: lang === 'ar' ? 'تعذر إضافة النموذج المحلي' : 'Failed to import local model',
        message: msg,
      });
    } finally {
      setImportingLocal(false);
    }
  };

  const triggerLocalGgufPick = async (reattachForModelId?: string) => {
    setActionError(null);
    reattachTargetModelIdRef.current = reattachForModelId ?? null;
    if (isAndroidNativeGgufSafAvailable()) {
      try {
        const picked = await pickGgufFilesWithSafOrWeb();
        if (picked.blobs.length > 0) {
          await handleImportedBlobs(picked.blobs, {
            safUri: picked.safUri,
            names: picked.names,
          });
        } else {
          reattachTargetModelIdRef.current = null;
        }
      } catch (err) {
        reattachTargetModelIdRef.current = null;
        const msg = err instanceof Error ? err.message : 'تعذر فتح منتقي الملفات SAF.';
        setActionError(msg);
      }
      return;
    }

    // Trigger synchronous user-gesture input click on Web / Mobile Browser
    ggufInputRef.current?.click();
  };

  const handleSafeCpuRetry = async () => {
    const target = lastAttemptedModelRef.current ?? rtState.lastAttemptedModel;
    if (!target) {
      setActionError(
        lang === 'ar'
          ? 'اختر ملف النموذج (.gguf) أولاً لتشغيله بوضع CPU الآمن.'
          : 'Select a .gguf model first to run Safe CPU mode.'
      );
      return;
    }
    if (target.sourceKind === 'local_file') {
      const canRestore = await localLlamaRuntime.hasPersistedLocalBlobs(target);
      if (!canRestore) {
        notificationManager.notify({
          level: 'info',
          title:
            lang === 'ar'
              ? `أعد اختيار ${target.fileName} لتشغيله بوضع CPU الآمن`
              : `Re-select ${target.fileName} to retry in Safe CPU mode`,
        });
        await triggerLocalGgufPick(target.id);
        return;
      }
    }
    setRetryingCpu(true);
    setActionError(null);
    setBusyModelId(target.id);
    try {
      await updateLlamaInit({
        hardwareBackend: 'cpu',
        nGpuLayers: 0,
        kvCacheType: 'f16',
        flashAttn: false,
        moeDiskStreaming: false,
        nCtx: 512,
        nBatch: 64,
        nThreads: 1,
      });
      await loadLocalModel(target, { forceSafeCpu: true });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Load error');
    } finally {
      setBusyModelId(null);
      setRetryingCpu(false);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);
    const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (dropped.length === 0) return;
    await handleImportedBlobs(dropped, { names: dropped.map((f) => f.name) });
  };

  const handleSearchHf = async () => {
    setHfLoading(true);
    setHfError(null);
    setSelectedRepo(null);
    setRepoFiles([]);
    try {
      const results = await searchHuggingFaceGgufModels(hfQuery);
      setHfResults(results);
    } catch (err) {
      setHfError(err instanceof Error ? err.message : 'Hugging Face search failed');
    } finally {
      setHfLoading(false);
    }
  };

  const handleInspectHfRepo = async (repoId: string) => {
    setSelectedRepo(repoId);
    setRepoLoading(true);
    setHfError(null);
    try {
      const files = await listRepoGgufFiles(repoId);
      setRepoFiles(files);
    } catch (err) {
      setHfError(err instanceof Error ? err.message : 'Failed to list GGUF files');
    } finally {
      setRepoLoading(false);
    }
  };

  const handleAddAndDownloadHfFile = async (repoId: string, candidate: HfGgufFileCandidate) => {
    const newEntry: LocalModelEntry = {
      id: `hf-${repoId.replace(/[^a-zA-Z0-9._-]/g, '_')}-${candidate.fileName}`,
      name: `${repoId.split('/').pop()} (${candidate.quantization})`,
      family: detectFamilyFromName(repoId + ' ' + candidate.fileName),
      sourceKind: 'huggingface',
      repoId,
      fileName: candidate.fileName,
      downloadUrl: candidate.downloadUrl,
      sizeBytes: candidate.sizeBytes,
      quantization: candidate.quantization,
      isDownloaded: false,
      createdAt: Date.now(),
    };
    await addCatalogOrHfModel(newEntry);
    setExpandedFamilies((prev) => ({ ...prev, [newEntry.family]: true }));
    setHfModalOpen(false);
    setBusyModelId(newEntry.id);
    setActionError(null);
    try {
      await downloadHfModel(newEntry);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setActionError(err instanceof Error ? err.message : 'Download failed');
      }
    } finally {
      setBusyModelId(null);
    }
  };

  const handleInspectLayers = (model: LocalModelEntry) => {
    const header = localLlamaRuntime.getParsedHeader(model.id);
    const layerCount = model.layerCount || header?.layerCount || 24;
    let slices: GgufByteRange[] = [];
    if (header && header.tensors.length > 0) {
      slices = computeSelectiveLayerByteRanges(header, 0, Math.max(0, layerCount - 1));
    } else if (model.sizeBytes > 0) {
      const perLayer = Math.max(1024 * 1024, Math.floor(model.sizeBytes / layerCount));
      slices = Array.from({ length: layerCount }, (_, idx) => ({
        label: `blk.${idx}`,
        startByte: idx * perLayer,
        endByte: Math.min(model.sizeBytes, (idx + 1) * perLayer),
        layerIndex: idx,
      }));
    }
    setInspectedModel({ model, slices });
  };

  const ramFitBadge = (sizeBytes: number) => {
    const fit = evaluateRamFit(sizeBytes, approxDeviceRamGb);
    if (fit === 'fits') {
      return (
        <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
          {lang === 'ar' ? 'مناسب لذاكرة جهازك' : 'Fits RAM'}
        </span>
      );
    }
    if (fit === 'tight') {
      return (
        <span className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
          {lang === 'ar' ? 'ضغط ذاكرة متوسط' : 'Tight RAM'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
        {lang === 'ar' ? 'يُفضّل التوزيع على الهواتف' : 'Best Split Multi-Phone'}
      </span>
    );
  };

  return (
    <div
      className="relative flex-1 overflow-y-auto px-4 pb-28 pt-5 sm:px-8"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
    >
      <div className="mx-auto max-w-3xl space-y-5">
        {/* Header Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              {t(lang, 'modelsTitle')}
            </h1>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {lang === 'ar'
                ? 'تشغيل النماذج المحلية GGUF عبر llama.cpp (قراءة الأجزاء المطلوبة فقط بالـ Slice على هاتف واحد أو بالتوزيع).'
                : 'Run local GGUF models via llama.cpp with demand-paged slice reading on one phone or distributed across peers.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActivePage('settings')}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <Cpu className="h-4 w-4 text-teal-600" />
            <span>{lang === 'ar' ? 'إعدادات العتاد والسياق' : 'Hardware Config'}</span>
          </button>
        </div>

        {/* Drag-and-Drop / Tap Local GGUF Import Zone */}
        <div
          onClick={() => void triggerLocalGgufPick()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              void triggerLocalGgufPick();
            }
          }}
          className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-dashed p-4 transition-colors ${
            isDraggingFile
              ? 'border-teal-600 bg-teal-50 dark:border-teal-400 dark:bg-teal-950/40'
              : 'border-slate-300 bg-white hover:border-teal-500 hover:bg-teal-50/40 dark:border-slate-700 dark:bg-slate-900/70 dark:hover:border-teal-600'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
              {importingLocal ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <UploadCloud className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'ar'
                  ? 'اسحب ملف نموذج .gguf هنا أو اضغط للاختيار من الهاتف'
                  : 'Drag & drop a .gguf model here or tap to pick from device'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'يدعم GGUF مقسم أو مفرد، ويقرأ الطبقات المطلوبة فقط دون تحميل كامل الملف في الرام.'
                  : 'Supports single or sharded GGUF with demand-paged slice loading.'}
              </div>
            </div>
          </div>
          <span className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white">
            <FolderPlus className="h-4 w-4" />
            <span>{lang === 'ar' ? 'اختيار من الهاتف' : 'Browse GGUF'}</span>
          </span>
        </div>

        {/* Active Loaded Model Banner */}
        {rtState.loadedModel && (
          <div className="rounded-2xl border border-teal-300 bg-teal-50 p-4 dark:border-teal-800 dark:bg-teal-950/40">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <ModelFamilyLogo family={rtState.loadedModel.family} size={34} />
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-teal-800 dark:text-teal-300">
                    <Sparkles className="h-4 w-4" />
                    <span>{t(lang, 'modelReadyForChat')}</span>
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {rtState.loadedModel.name}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                    <span>
                      {rtState.threadsUsed} {lang === 'ar' ? 'مسار معالجة' : 'threads'}
                    </span>
                    <span>n_ctx: {rtState.nCtxLoaded}</span>
                    <span>
                      {rtState.nLayerLoaded} {lang === 'ar' ? 'طبقة' : 'layers'}
                    </span>
                    <span>KV: {settings.llamaInit.kvCacheType.toUpperCase()}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActivePage('chat')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'فتح الدردشة' : 'Open Chat'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void unloadLocalModel()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>{t(lang, 'unloadModelBtn')}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Global progress bar when downloading / loading */}
        {(rtState.status === 'downloading' || rtState.status === 'loading') && (
          <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/30">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-blue-900 dark:text-blue-200">
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {rtState.progressStage || t(lang, 'modelLoadingNow')}
              </span>
              <div className="flex items-center gap-2">
                <span className="tabular-nums">{rtState.progressPercent ?? 0}%</span>
                {rtState.status === 'downloading' && (
                  <button
                    type="button"
                    onClick={() => cancelDownloadHfModel()}
                    className="inline-flex min-h-[28px] items-center gap-1 rounded-lg bg-rose-600 px-2.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                  >
                    <X className="h-3 w-3" />
                    <span>{t(lang, 'cancel')}</span>
                  </button>
                )}
              </div>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-blue-200 dark:bg-slate-800">
              <div
                className="h-full bg-blue-600 transition-all duration-300"
                style={{ width: `${rtState.progressPercent ?? 10}%` }}
              />
            </div>
          </div>
        )}

        {(actionError || rtState.error) && (
          <div className="space-y-2.5 rounded-2xl border border-rose-300 bg-rose-50 p-3.5 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="min-w-0 flex-1 break-words">{actionError || rtState.error}</span>
              {(lastAttemptedModelRef.current || rtState.lastAttemptedModel) && (
                <button
                  type="button"
                  disabled={retryingCpu || rtState.status === 'loading'}
                  onClick={() => void handleSafeCpuRetry()}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                >
                  {retryingCpu || rtState.status === 'loading' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Cpu className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {retryingCpu
                      ? lang === 'ar'
                        ? 'جارٍ التشغيل بوضع CPU...'
                        : 'Retrying CPU...'
                      : lang === 'ar'
                        ? 'إعادة المحاولة بوضع CPU الآمن (512)'
                        : 'Retry Minimal CPU (512)'}
                  </span>
                </button>
              )}
            </div>
            {(rtState.lastNativeError || rtState.lastAttemptLogs.length > 0) && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowDiagnostics((v) => !v)}
                  className="text-[11px] font-semibold underline decoration-rose-400 underline-offset-2"
                >
                  {showDiagnostics
                    ? lang === 'ar'
                      ? 'إخفاء تفاصيل خطأ llama.cpp'
                      : 'Hide llama.cpp diagnostics'
                    : lang === 'ar'
                      ? 'عرض تفاصيل خطأ llama.cpp'
                      : 'Show llama.cpp diagnostics'}
                </button>
                {showDiagnostics && (
                  <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-950/90 p-2.5 font-mono text-[10px] leading-relaxed text-rose-100" dir="ltr">
                    {[
                      rtState.lastAttemptProfile ? `profile: ${rtState.lastAttemptProfile}` : null,
                      rtState.lastNativeError ? `cause: ${rtState.lastNativeError}` : null,
                      ...rtState.lastAttemptLogs,
                    ]
                      .filter(Boolean)
                      .join('\n')}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        {/* Family Accordion Groups with crisp vector logos */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900/90">
          {FAMILY_ORDER.map((family) => {
            const groupModels = localModels.filter((m) => m.family === family);
            const isOpen = expandedFamilies[family];
            const familyLabel =
              family === 'Local' ? (lang === 'ar' ? 'محلي' : 'Local') : family;

            return (
              <div key={family} className="border-b border-slate-200 last:border-b-0 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => toggleFamily(family)}
                  className="flex min-h-[58px] w-full items-center justify-between px-5 py-3.5 text-start transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <div className="flex items-center gap-3">
                    <ModelFamilyLogo family={family} size={28} />
                    <span className="text-base font-bold text-slate-900 dark:text-white">
                      {familyLabel}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {groupModels.length}
                    </span>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-5 w-5 text-slate-500" />
                  ) : (
                    <ChevronDown className="h-5 w-5 text-slate-500" />
                  )}
                </button>

                {isOpen && (
                  <div className="divide-y divide-slate-100 bg-slate-50/70 px-4 py-2 dark:divide-slate-800 dark:bg-slate-950/40">
                    {groupModels.length === 0 ? (
                      <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                        {family === 'Local' ? (
                          <button
                            type="button"
                            onClick={() => void triggerLocalGgufPick()}
                            className="inline-flex items-center gap-1.5 font-semibold text-teal-700 hover:underline dark:text-teal-400"
                          >
                            <FolderPlus className="h-4 w-4" />
                            <span>
                              {lang === 'ar'
                                ? 'لم يتم استيراد ملف .gguf من هاتفك بعد. اضغط لاختيار ملف محلي.'
                                : 'No local GGUF imported yet. Tap to select a file from your phone.'}
                            </span>
                          </button>
                        ) : lang === 'ar' ? (
                          'لا توجد نماذج في هذه الفئة.'
                        ) : (
                          'No models in this group yet.'
                        )}
                      </div>
                    ) : (
                      groupModels.map((model) => {
                        const isLoaded = rtState.loadedModel?.id === model.id;
                        const isDownloadingThis =
                          rtState.status === 'downloading' && rtState.downloadingModelId === model.id;
                        const isBusy = busyModelId === model.id || isDownloadingThis;
                        const hasLocalBlob = Boolean(
                          localLlamaRuntime.getLocalBlobs(model.id) ||
                            (model.safUri && model.sizeBytes > 0) ||
                            model.localFileRef === 'indexeddb' ||
                            (model.sourceKind === 'huggingface' && model.isDownloaded)
                        );

                        return (
                          <div key={model.id} className="space-y-3 py-3.5">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                <ModelFamilyLogo family={model.family} size={24} />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                                      {model.name}
                                    </span>
                                    {model.quantization && (
                                      <span className="rounded-md bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                                        {model.quantization}
                                      </span>
                                    )}
                                    {ramFitBadge(model.sizeBytes)}
                                  </div>

                                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                    {lang === 'ar'
                                      ? model.descriptionAr || model.fileName
                                      : model.descriptionEn || model.fileName}
                                  </div>

                                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                    <span className="inline-flex items-center gap-1">
                                      <HardDrive className="h-3.5 w-3.5" />
                                      {formatBytes(model.sizeBytes)}
                                    </span>
                                    {model.layerCount && (
                                      <span>
                                        {model.layerCount} {lang === 'ar' ? 'طبقة' : 'layers'}
                                      </span>
                                    )}
                                    <span>
                                      {model.isDownloaded || hasLocalBlob
                                        ? lang === 'ar'
                                          ? 'جاهز على الجهاز'
                                          : 'Ready Offline'
                                        : 'Hugging Face GGUF'}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex flex-wrap items-center gap-2">
                              {isLoaded ? (
                                <button
                                  type="button"
                                  onClick={() => void unloadLocalModel()}
                                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-rose-700"
                                >
                                  <Square className="h-3.5 w-3.5" />
                                  <span>{t(lang, 'unloadModelBtn')}</span>
                                </button>
                              ) : isDownloadingThis ? (
                                <button
                                  type="button"
                                  onClick={() => cancelDownloadHfModel()}
                                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-rose-700"
                                >
                                  <X className="h-3.5 w-3.5" />
                                  <span>
                                    {lang === 'ar'
                                      ? `إلغاء (${rtState.progressPercent ?? 0}%)`
                                      : `Cancel (${rtState.progressPercent ?? 0}%)`}
                                  </span>
                                </button>
                              ) : (
                                <>
                                  {!model.isDownloaded && model.downloadUrl && !hasLocalBlob && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={async () => {
                                        setBusyModelId(model.id);
                                        setActionError(null);
                                        try {
                                          await downloadHfModel(model);
                                        } catch (err) {
                                          if (!(err instanceof DOMException && err.name === 'AbortError')) {
                                            setActionError(
                                              err instanceof Error ? err.message : 'Download error'
                                            );
                                          }
                                        } finally {
                                          setBusyModelId(null);
                                        }
                                      }}
                                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Download className="h-3.5 w-3.5" />
                                      )}
                                      <span>{lang === 'ar' ? 'تنزيل' : 'Download'}</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      lastAttemptedModelRef.current = model;
                                      if (model.sourceKind === 'local_file') {
                                        const canRestore =
                                          await localLlamaRuntime.hasPersistedLocalBlobs(model);
                                        if (!canRestore) {
                                          notificationManager.notify({
                                            level: 'info',
                                            title:
                                              lang === 'ar'
                                                ? `أعد اختيار ${model.fileName} من جهازك`
                                                : `Re-select ${model.fileName} from device`,
                                          });
                                          await triggerLocalGgufPick(model.id);
                                          return;
                                        }
                                      }
                                      setBusyModelId(model.id);
                                      setActionError(null);
                                      try {
                                        await loadLocalModel(model);
                                      } catch (err) {
                                        setActionError(err instanceof Error ? err.message : 'Load error');
                                      } finally {
                                        setBusyModelId(null);
                                      }
                                    }}
                                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 disabled:opacity-50"
                                  >
                                    <Play className="h-3.5 w-3.5" />
                                    <span>
                                      {!hasLocalBlob && model.sourceKind === 'local_file'
                                        ? lang === 'ar'
                                          ? 'اختر الملف للتحميل'
                                          : 'Re-select & Load'
                                        : t(lang, 'loadModelBtn')}
                                    </span>
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => handleInspectLayers(model)}
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                              >
                                <Layers className="h-3.5 w-3.5 text-blue-600" />
                                <span>{lang === 'ar' ? 'أجزاء GGUF' : 'Slices'}</span>
                              </button>

                              {(model.isDownloaded || !model.isCatalogPreset) && (
                                <button
                                  type="button"
                                  onClick={() => void deleteLocalModel(model.id)}
                                  aria-label={t(lang, 'delete')}
                                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-300 bg-white text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-900 dark:text-rose-400"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Accessible off-screen file input without MIME filter so Android WebViews never grey out .gguf */}
      <input
        ref={ggufInputRef}
        type="file"
        multiple
        className="sr-only"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          if (files.length > 0) {
            void handleImportedBlobs(files, { names: files.map((f) => f.name) });
          }
        }}
      />

      {/* Expandable '+' Speed Dial FAB */}
      {fabOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/30 backdrop-blur-[1px]"
          onClick={() => setFabOpen(false)}
        />
      )}

      <div className="fixed bottom-6 end-5 z-40 flex flex-col items-end gap-3">
        {fabOpen && (
          <div className="flex flex-col items-end gap-3">
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                setHfModalOpen(true);
                if (hfResults.length === 0) void handleSearchHf();
              }}
              className="flex items-center gap-3"
            >
              <span className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-md dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                {t(lang, 'addFromHuggingFace')}
              </span>
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-300 bg-amber-50 shadow-lg dark:border-amber-700 dark:bg-amber-950/80">
                <HuggingFaceLogo size={28} />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                void triggerLocalGgufPick();
              }}
              className="flex items-center gap-3"
            >
              <span className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-md dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                {t(lang, 'addLocalModel')}
              </span>
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-300 bg-white text-slate-800 shadow-lg dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                <FolderPlus className="h-5 w-5 text-teal-600" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                setActivePage('multi-device');
              }}
              className="flex items-center gap-3"
            >
              <span className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-md dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                {t(lang, 'addRemoteModel')}
              </span>
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-300 bg-white text-slate-800 shadow-lg dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                <Cloud className="h-5 w-5 text-blue-600" />
              </span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setFabOpen((v) => !v)}
          aria-label="Add Model"
          className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
        >
          {fabOpen ? <X className="h-6 w-6" /> : <Plus className="h-6 w-6" />}
        </button>
      </div>

      {/* Hugging Face GGUF Search Modal */}
      {hfModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <HuggingFaceLogo size={24} />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {t(lang, 'addFromHuggingFace')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setHfModalOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="border-b border-slate-200 p-4 dark:border-slate-800">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={hfQuery}
                  onChange={(e) => setHfQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSearchHf();
                  }}
                  placeholder={lang === 'ar' ? 'ابحث مثل: gemma 3, qwen2.5, lfm2...' : 'Search GGUF repos...'}
                  className="min-h-[42px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleSearchHf()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Search className="h-4 w-4" />
                  <span>{lang === 'ar' ? 'بحث' : 'Search'}</span>
                </button>
              </div>
              {hfError && (
                <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{hfError}</p>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {selectedRepo ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setSelectedRepo(null)}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    ← {lang === 'ar' ? 'العودة لنتائج البحث' : 'Back to search results'}
                  </button>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">{selectedRepo}</div>

                  {repoLoading ? (
                    <div className="flex items-center gap-2 py-8 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{lang === 'ar' ? 'جارٍ قراءة قائمة ملفات GGUF...' : 'Loading GGUF files...'}</span>
                    </div>
                  ) : repoFiles.length === 0 ? (
                    <p className="py-6 text-xs text-slate-500">
                      {lang === 'ar' ? 'لم يُعثر على ملفات GGUF في هذا المستودع.' : 'No .gguf files found.'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {repoFiles.map((file) => (
                        <div
                          key={file.path}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {file.fileName}
                            </div>
                            <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                              <span>{file.quantization}</span>
                              <span>·</span>
                              <span>{formatBytes(file.sizeBytes)}</span>
                              {ramFitBadge(file.sizeBytes)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleAddAndDownloadHfFile(selectedRepo, file)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>{lang === 'ar' ? 'تنزيل' : 'Download'}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : hfLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{lang === 'ar' ? 'جارٍ البحث في Hugging Face...' : 'Searching Hugging Face...'}</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {hfResults.map((repo) => (
                    <button
                      key={repo.id}
                      type="button"
                      onClick={() => void handleInspectHfRepo(repo.id)}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-3 text-start transition hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ModelFamilyLogo family={detectFamilyFromName(repo.id)} size={24} />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {repo.id}
                          </div>
                          <div className="mt-1 text-xs text-slate-500">
                            ⬇ {repo.downloads.toLocaleString()} · ❤ {repo.likes}
                          </div>
                        </div>
                      </div>
                      <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                        GGUF
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Demand-Paged GGUF Slice Inspector Modal */}
      {inspectedModel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[82vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <ModelFamilyLogo family={inspectedModel.model.family} size={26} />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {lang === 'ar'
                      ? 'خريطة قراءة الأجزاء المطلوبة (GGUF Slices)'
                      : 'Selective GGUF Layer Byte Ranges'}
                  </h3>
                  <p className="text-xs text-slate-500">{inspectedModel.model.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedModel(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-4 text-xs">
              <div className="rounded-xl bg-teal-50 p-3 text-teal-900 dark:bg-teal-950/40 dark:text-teal-200">
                {lang === 'ar'
                  ? 'يقوم llama.cpp بقراءة نطاقات البايت المطلوبة فقط عند الحاجة عبر File.slice / Android SAF FileChannel دون تحميل الملف كاملاً في الذاكرة.'
                  : 'llama.cpp reads only required tensor byte intervals via File.slice / Android SAF FileChannel on demand.'}
              </div>
              {inspectedModel.slices.slice(0, 32).map((slice, idx) => (
                <div
                  key={`${slice.label}-${idx}`}
                  className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-800"
                >
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {slice.layerIndex !== null ? `Layer #${slice.layerIndex}` : slice.label}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {(slice.startByte / (1024 * 1024)).toFixed(1)}–{(slice.endByte / (1024 * 1024)).toFixed(1)} MB
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
