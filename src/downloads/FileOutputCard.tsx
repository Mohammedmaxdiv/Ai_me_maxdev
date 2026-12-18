import { useEffect, useState } from 'react';
import {
  Archive,
  BookmarkCheck,
  Check,
  Download,
  Eye,
  FileText,
  Globe,
  Paperclip,
  X,
} from 'lucide-react';
import type { GeneratedArtifact } from '@/src/types';
import { useAppStore } from '@/src/stores/useAppStore';
import { fileOutputManager } from '@/src/downloads/FileOutputManager';
import { formatUserErrorMessage } from '@/src/utils/errorTranslator';
import { t } from '@/src/utils/i18n';

interface FileOutputCardProps {
  artifacts?: GeneratedArtifact[];
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getExtension(name: string, format?: string): string {
  if (format) return format.toUpperCase();
  const parts = name.split('.');
  return parts.length > 1 ? parts[parts.length - 1].toUpperCase() : 'FILE';
}

export function FileOutputCard({ artifacts }: FileOutputCardProps) {
  const { settings, files, addDraftAttachment, importFiles } = useAppStore();
  const lang = settings.language;

  const [downloadedIds, setDownloadedIds] = useState<Record<string, boolean>>({});
  const [downloadedSavedIds, setSavedLocalFileIds] = useState<Record<string, string>>({});
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, boolean>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{
    name: string;
    kind: 'text' | 'image' | 'tree' | 'binary';
    text?: string;
    imageUrl?: string;
  } | null>(null);

  useEffect(() => {
    if (!artifacts || artifacts.length === 0) return;
    let active = true;
    void (async () => {
      const updates: Record<string, boolean> = {};
      for (const art of artifacts) {
        const resolvedId = art.fileId || downloadedSavedIds[art.id];
        const saved = resolvedId ? files.find((f) => f.id === resolvedId) : undefined;
        const check = await fileOutputManager.verifyArtifactAvailable(art, saved);
        updates[art.id] = check.available;
      }
      if (active) setAvailabilityMap(updates);
    })();
    return () => {
      active = false;
    };
  }, [artifacts, files, downloadedSavedIds]);

  if (!artifacts || artifacts.length === 0) return null;

  const findSavedFile = (artifact: GeneratedArtifact) => {
    const resolvedId = artifact.fileId || downloadedSavedIds[artifact.id];
    return resolvedId ? files.find((f) => f.id === resolvedId) : undefined;
  };

  const handleDownload = async (artifact: GeneratedArtifact) => {
    setErrorMsg(null);
    setDownloadingId(artifact.id);
    try {
      const saved = findSavedFile(artifact);
      await fileOutputManager.downloadVerified(artifact, saved);
      setDownloadedIds((prev) => ({ ...prev, [artifact.id]: true }));
    } catch (err) {
      setErrorMsg(formatUserErrorMessage(err, lang));
    } finally {
      setDownloadingId(null);
    }
  };

  const handleSaveToLibrary = async (artifact: GeneratedArtifact) => {
    setErrorMsg(null);
    if (findSavedFile(artifact)) return;
    if (!artifact.downloadUrl) return;
    try {
      const res = await fetch(artifact.downloadUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const fileObj = new File([blob], artifact.name, { type: artifact.mimeType || blob.type });
      const imported = await importFiles([fileObj]);
      if (imported[0]) {
        setSavedLocalFileIds((prev) => ({ ...prev, [artifact.id]: imported[0].id }));
      }
    } catch (err) {
      setErrorMsg(formatUserErrorMessage(err, lang));
    }
  };

  const handlePreview = async (artifact: GeneratedArtifact) => {
    setErrorMsg(null);
    try {
      const saved = findSavedFile(artifact);
      const loaded = await fileOutputManager.loadPreviewContent(artifact, saved);
      setPreviewData({ name: artifact.name, ...loaded });
    } catch (err) {
      setErrorMsg(formatUserErrorMessage(err, lang));
    }
  };

  return (
    <div className="mt-3 space-y-2.5">
      {artifacts.map((art) => {
        const isDone = downloadedIds[art.id];
        const saved = findSavedFile(art);
        const isAvailable = availabilityMap[art.id] !== false;
        const ext = getExtension(art.name, art.format);
        const createdTime = new Date(art.createdAt || Date.now()).toLocaleTimeString(
          lang === 'ar' ? 'ar-EG' : 'en-US',
          { hour: '2-digit', minute: '2-digit' }
        );
        const sourceText =
          art.source === 'web_download'
            ? t(lang, 'webDownloadedFile')
            : art.source === 'archive_extract'
              ? t(lang, 'archiveExtractedFile')
              : t(lang, 'aiCreatedFile');

        return (
          <div
            key={art.id}
            data-testid="artifact-download-card"
            className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900/80 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                {art.source === 'web_download' ? (
                  <Globe className="h-5 w-5" />
                ) : art.source === 'archive_extract' ? (
                  <Archive className="h-5 w-5" />
                ) : (
                  <FileText className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
                  {art.name}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <span>{ext}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatSize(art.sizeBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{createdTime}</span>
                  <span aria-hidden="true">·</span>
                  <span>{sourceText}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handlePreview(art)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{t(lang, 'previewFile')}</span>
              </button>

              {saved ? (
                <button
                  type="button"
                  onClick={() => addDraftAttachment(saved.id)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Paperclip className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span>{t(lang, 'reuseInChat')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSaveToLibrary(art)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <BookmarkCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span>{t(lang, 'saveToLibrary')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleDownload(art)}
                disabled={!isAvailable || downloadingId === art.id}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                {isDone ? <Check className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                <span>
                  {isAvailable
                    ? t(lang, 'downloadToDevice')
                    : lang === 'ar'
                      ? 'غير متوفر حالياً'
                      : 'Unavailable'}
                </span>
              </button>
            </div>
          </div>
        );
      })}

      {errorMsg && <p className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>}

      {previewData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
                {previewData.name}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewData(null)}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {previewData.kind === 'image' && previewData.imageUrl ? (
                <img
                  src={previewData.imageUrl}
                  alt={previewData.name}
                  className="mx-auto max-h-[60vh] rounded-xl object-contain"
                />
              ) : previewData.kind === 'text' && previewData.text ? (
                <pre
                  dir="auto"
                  className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-4 font-mono text-xs leading-6 text-slate-800 dark:bg-slate-950 dark:text-slate-200"
                >
                  {previewData.text}
                </pre>
              ) : (
                <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'المعاينة المباشرة غير مدعومة لهذه الصيغة الثنائية؛ يمكنك تنزيل الملف وفتحه على جهازك.'
                    : 'Direct inline preview is not available for this binary format. Download the file to open it locally.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
