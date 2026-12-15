import { useState } from 'react';
import { Archive, Check, Download, FileText, Globe } from 'lucide-react';
import type { GeneratedArtifact } from '@/src/types';
import { useAppStore } from '@/src/stores/useAppStore';
import { downloadArtifactFromServerOrBlob } from '@/src/services/fileCreator';
import { t } from '@/src/utils/i18n';

interface ArtifactDownloadCardProps {
  artifacts?: GeneratedArtifact[];
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ArtifactDownloadCard({ artifacts }: ArtifactDownloadCardProps) {
  const { settings, files } = useAppStore();
  const lang = settings.language;
  const [downloadedIds, setDownloadedIds] = useState<Record<string, boolean>>({});
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!artifacts || artifacts.length === 0) return null;

  const handleDownload = async (artifact: GeneratedArtifact) => {
    setErrorMsg(null);
    setDownloadingId(artifact.id);
    try {
      const saved = artifact.fileId ? files.find((f) => f.id === artifact.fileId) : undefined;
      await downloadArtifactFromServerOrBlob({
        rawBlob: saved?.rawBlob,
        downloadUrl: artifact.downloadUrl,
        filename: artifact.name,
      });
      setDownloadedIds((prev) => ({ ...prev, [artifact.id]: true }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="mt-3 space-y-2">
      {artifacts.map((art) => {
        const isDone = downloadedIds[art.id];
        const sourceText =
          art.source === 'web_download'
            ? t(lang, 'webDownloadedFile')
            : art.source === 'archive_extract'
              ? t(lang, 'archiveExtractedFile')
              : t(lang, 'aiCreatedFile');

        return (
          <div
            key={art.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900/80"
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
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{sourceText}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatSize(art.sizeBytes)}</span>
                  {art.fileId && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-teal-700 dark:text-teal-400">
                        {t(lang, 'savedInFiles')}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleDownload(art)}
              disabled={downloadingId === art.id}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              {isDone ? <Check className="h-4 w-4" /> : <Download className="h-4 w-4" />}
              <span>{t(lang, 'downloadToDevice')}</span>
            </button>
          </div>
        );
      })}
      {errorMsg && (
        <p className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>
      )}
    </div>
  );
}
