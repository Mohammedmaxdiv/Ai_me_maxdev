import { useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FolderOpen,
  HardDrive,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { useGitHubStore } from '@/src/stores/useGitHubStore';
import {
  GitHubActivityService,
  GitHubArtifactService,
  GitHubDownloadService,
  GitHubWorkflowRunService,
} from '@/src/services/github/services';
import type { GitHubArtifact, GitHubWorkflowRun } from '@/src/services/github/types';
import {
  getDeviceStorageSpace,
  pickDestinationFolder,
} from '@/src/services/androidStorageBridge';
import { notificationManager } from '@/src/notifications/NotificationManager';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function GitHubArtifactsSection() {
  const lang = useAppStore((s) => s.settings.language);
  const {
    selectedRepo,
    selectedBranch,
    selectedRunId,
    selectedSafFolder,
    setSelectedRunId,
    setSelectedSafFolder,
  } = useGitHubStore();

  const [runs, setRuns] = useState<GitHubWorkflowRun[]>([]);
  const [artifacts, setArtifacts] = useState<GitHubArtifact[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [extractApk, setExtractApk] = useState(true);
  const [loading, setLoading] = useState(false);
  const [storageSpace, setStorageSpace] = useState<{ availableBytes: number; totalBytes: number } | null>(null);

  const [downloadProgress, setDownloadProgress] = useState<{
    artifactId: number;
    name: string;
    loadedBytes: number;
    totalBytes: number | null;
  } | null>(null);
  const [failedArtifact, setFailedArtifact] = useState<GitHubArtifact | null>(null);
  const [lastZipEntries, setLastZipEntries] = useState<Array<{ path: string; sizeBytes: number }>>([]);
  const [sourceFormat, setSourceFormat] = useState<'zip' | 'tar'>('zip');

  useEffect(() => {
    void getDeviceStorageSpace().then(setStorageSpace);
  }, []);

  const loadRunsAndArtifacts = async (targetRunId?: number) => {
    if (!selectedRepo) return;
    setLoading(true);
    try {
      const rList = await GitHubWorkflowRunService.listRuns({
        repoFullName: selectedRepo.fullName,
        perPage: 20,
      });
      setRuns(rList);
      const effectiveRunId = targetRunId || selectedRunId || rList[0]?.id || null;
      if (effectiveRunId) {
        setSelectedRunId(effectiveRunId);
        const arts = await GitHubArtifactService.listRunArtifacts(selectedRepo.fullName, effectiveRunId);
        setArtifacts(arts);
        setSelectedIds(new Set());
      } else {
        setArtifacts([]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setArtifacts([]);
    setLastZipEntries([]);
    if (selectedRepo) {
      void loadRunsAndArtifacts(selectedRunId ?? undefined);
    }
  }, [selectedRepo?.fullName, selectedRunId]);

  const handleFindLatestSuccess = async () => {
    if (!selectedRepo) return;
    setLoading(true);
    try {
      const latest = await GitHubArtifactService.findLatestSuccessfulBuild({
        repoFullName: selectedRepo.fullName,
      });
      if (latest.run) {
        setSelectedRunId(latest.run.id);
        setArtifacts(latest.artifacts);
        notificationManager.notify({
          level: 'info',
          title:
            lang === 'ar'
              ? `أحدث بناء ناجح #${latest.run.runNumber} (${latest.artifacts.length} Artifacts)`
              : `Latest successful run #${latest.run.runNumber} (${latest.artifacts.length} artifacts)`,
        });
      } else {
        notificationManager.notify({
          level: 'warning',
          title: lang === 'ar' ? 'لا يوجد بناء ناجح يحتوي على Artifacts' : 'No successful build found',
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePickFolder = async () => {
    const picked = await pickDestinationFolder();
    if (picked) {
      setSelectedSafFolder(picked);
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `مجلد الحفظ: ${picked.name}` : `Save folder: ${picked.name}`,
      });
    } else {
      notificationManager.notify({
        level: 'info',
        title:
          lang === 'ar'
            ? 'سيتم الحفظ مباشرة في مجلد Downloads الافتراضي'
            : 'Using default Downloads folder',
      });
    }
  };

  const downloadOneArtifact = async (art: GitHubArtifact) => {
    if (!selectedRepo) return;
    setFailedArtifact(null);
    const act = GitHubActivityService.start({
      operation: `Download Artifact: ${art.name}`,
      repository: selectedRepo.fullName,
      runId: art.workflowRunId,
    });
    setDownloadProgress({
      artifactId: art.id,
      name: art.name,
      loadedBytes: 0,
      totalBytes: art.sizeInBytes || null,
    });

    try {
      const res = await GitHubDownloadService.downloadAndSaveArtifact({
        repoFullName: selectedRepo.fullName,
        artifact: art,
        extractInnerApkOrFiles: extractApk,
        folder: selectedSafFolder,
        onProgress: (loadedBytes, totalBytes) => {
          setDownloadProgress({
            artifactId: art.id,
            name: art.name,
            loadedBytes,
            totalBytes: totalBytes || art.sizeInBytes || null,
          });
          if (totalBytes) {
            GitHubActivityService.update(act.id, {
              progressPercent: Math.min(99, Math.round((loadedBytes / totalBytes) * 100)),
            });
          }
        },
      });
      setLastZipEntries(res.archiveEntries);
      const savedNames = res.savedFiles.map((f) => f.filename).join(', ');
      GitHubActivityService.update(act.id, {
        status: 'completed',
        completedAt: Date.now(),
        progressPercent: 100,
        outputLabel: savedNames,
      });
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم تنزيل وحفظ: ${savedNames}` : `Saved: ${savedNames}`,
        message: res.savedFiles[0]?.location,
      });
    } catch (err) {
      setFailedArtifact(art);
      const msg = err instanceof Error ? err.message : 'Download failed';
      GitHubActivityService.update(act.id, { status: 'failed', error: msg });
      notificationManager.notify({ level: 'error', title: msg });
    } finally {
      setDownloadProgress(null);
    }
  };

  const handleDownloadMultiple = async (list: GitHubArtifact[]) => {
    for (const art of list) {
      if (art.expired) continue;
      await downloadOneArtifact(art);
    }
  };

  const handleDownloadSourceArchive = async () => {
    if (!selectedRepo) return;
    const act = GitHubActivityService.start({
      operation: `Download Source Archive (${sourceFormat})`,
      repository: selectedRepo.fullName,
    });
    try {
      const saved = await GitHubDownloadService.downloadAndSaveSourceArchive({
        repoFullName: selectedRepo.fullName,
        ref: selectedBranch || selectedRepo.defaultBranch,
        format: sourceFormat,
        folder: selectedSafFolder,
      });
      GitHubActivityService.update(act.id, {
        status: 'completed',
        completedAt: Date.now(),
        progressPercent: 100,
        outputLabel: saved.filename,
      });
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم حفظ أرشيف الكود: ${saved.filename}` : `Saved source archive: ${saved.filename}`,
        message: saved.location,
      });
    } catch (err) {
      GitHubActivityService.update(act.id, {
        status: 'failed',
        error: err instanceof Error ? err.message : 'Source archive failed',
      });
      notificationManager.notify({
        level: 'error',
        title: err instanceof Error ? err.message : 'Source archive failed',
      });
    }
  };

  if (!selectedRepo) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
        {lang === 'ar' ? 'اختر مستودعاً أولاً لتنزيل مخرجات البناء (Artifacts / APK).' : 'Select a repository first.'}
      </div>
    );
  }

  const validSelected = artifacts.filter((a) => !a.expired && selectedIds.has(a.id));
  const validAll = artifacts.filter((a) => !a.expired);

  return (
    <div className="space-y-4">
      {/* Destination Folder + Safe APK Save Reminder */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Package className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>{lang === 'ar' ? 'مدير مخرجات GitHub Actions (Artifacts)' : 'GitHub Actions Artifact Manager'}</span>
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {selectedSafFolder
                ? `${lang === 'ar' ? 'مجلد الحفظ المحدد:' : 'Destination:'} ${selectedSafFolder.name}`
                : lang === 'ar'
                ? 'الوجهة: مجلد Downloads/AetherNet (على أندرويد) أو التنزيلات الافتراضية'
                : 'Destination: Downloads/AetherNet (Android) or Browser Downloads'}
              {storageSpace ? ` · ${lang === 'ar' ? 'المتاح:' : 'Free:'} ${formatBytes(storageSpace.availableBytes)}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handlePickFolder()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              <FolderOpen className="h-4 w-4" />
              <span>{lang === 'ar' ? 'تغيير مجلد الحفظ (SAF)' : 'Choose Folder (SAF)'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleFindLatestSuccess()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{lang === 'ar' ? 'أحدث بناء ناجح' : 'Latest Successful Build'}</span>
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>
              {lang === 'ar'
                ? 'يتم حفظ ملفات APK بأمان في جهازك دون تثبيت تلقائي أبداً، ومع حماية كاملة لتفادي تسريب التوكن عند إعادة التوجيه.'
                : 'APKs are saved safely without auto-install, and redirect downloads never leak your token.'}
            </span>
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 font-medium">
            <input
              type="checkbox"
              checked={extractApk}
              onChange={(e) => setExtractApk(e.target.checked)}
            />
            <span>{lang === 'ar' ? 'استخراج APK/AAB من الـ ZIP تلقائياً' : 'Auto-extract APK/AAB from ZIP'}</span>
          </label>
        </div>
      </section>

      {/* Run Selector & Artifacts List */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedRunId ?? ''}
            onChange={(e) => setSelectedRunId(e.target.value ? Number(e.target.value) : null)}
            className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">{lang === 'ar' ? 'اختر Run...' : 'Select Workflow Run...'}</option>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                #{r.runNumber} · {r.name} ({r.conclusion || r.status}) — {r.headBranch}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadRunsAndArtifacts(selectedRunId ?? undefined)}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs dark:border-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {validSelected.length > 0 && (
            <button
              type="button"
              onClick={() => void handleDownloadMultiple(validSelected)}
              className="min-h-[40px] rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white"
            >
              {lang === 'ar' ? `تنزيل المحدد (${validSelected.length})` : `Download Selected (${validSelected.length})`}
            </button>
          )}
          {validAll.length > 1 && (
            <button
              type="button"
              onClick={() => void handleDownloadMultiple(validAll)}
              className="min-h-[40px] rounded-xl border border-teal-300 px-3 text-xs font-semibold text-teal-800 dark:border-teal-800 dark:text-teal-300"
            >
              {lang === 'ar' ? 'تنزيل الكل' : 'Download All'}
            </button>
          )}
        </div>

        {downloadProgress && (
          <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3 text-xs dark:border-teal-900/60 dark:bg-teal-950/30">
            <div className="flex items-center justify-between font-medium text-teal-900 dark:text-teal-200">
              <span>
                {lang === 'ar' ? `جاري تنزيل ${downloadProgress.name}...` : `Downloading ${downloadProgress.name}...`}
              </span>
              <span className="font-mono tabular-nums">
                {formatBytes(downloadProgress.loadedBytes)}
                {downloadProgress.totalBytes ? ` / ${formatBytes(downloadProgress.totalBytes)}` : ''}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-teal-100 dark:bg-teal-900">
              <div
                className="h-full bg-teal-600 transition-all"
                style={{
                  width: downloadProgress.totalBytes
                    ? `${Math.min(100, Math.round((downloadProgress.loadedBytes / downloadProgress.totalBytes) * 100))}%`
                    : '45%',
                }}
              />
            </div>
          </div>
        )}

        {failedArtifact && (
          <div className="mt-3 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
            <span>{lang === 'ar' ? `تعذر تنزيل ${failedArtifact.name}` : `Failed downloading ${failedArtifact.name}`}</span>
            <button
              type="button"
              onClick={() => void downloadOneArtifact(failedArtifact)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-rose-600 px-3 font-semibold text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}</span>
            </button>
          </div>
        )}

        <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {artifacts.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              {loading
                ? lang === 'ar'
                  ? 'جاري جلب المخرجات...'
                  : 'Loading artifacts...'
                : lang === 'ar'
                ? 'لا توجد ملفات Artifacts مرتبطة بهذا الـ Run.'
                : 'No GitHub Actions artifacts for this run.'}
            </p>
          ) : (
            artifacts.map((art) => {
              const checked = selectedIds.has(art.id);
              return (
                <div key={art.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      disabled={art.expired}
                      checked={checked}
                      onChange={(e) => {
                        const next = new Set(selectedIds);
                        if (e.target.checked) next.add(art.id);
                        else next.delete(art.id);
                        setSelectedIds(next);
                      }}
                      className="mt-1"
                    />
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900 dark:text-white">
                        {art.name}{' '}
                        {art.expired && (
                          <span className="text-rose-600 dark:text-rose-400">
                            ({lang === 'ar' ? 'منتهي الصلاحية' : 'Expired'})
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        ID {art.id} · {formatBytes(art.sizeInBytes)} · {new Date(art.createdAt).toLocaleString()} · Expires {new Date(art.expiresAt).toLocaleDateString()}
                      </div>
                    </div>
                  </label>
                  <button
                    type="button"
                    disabled={art.expired || Boolean(downloadProgress)}
                    onClick={() => void downloadOneArtifact(art)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45 dark:bg-teal-600"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{lang === 'ar' ? 'تنزيل' : 'Download'}</span>
                  </button>
                </div>
              );
            })
          )}
        </div>

        {lastZipEntries.length > 0 && (
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40">
            <div className="mb-1.5 font-semibold text-slate-800 dark:text-slate-200">
              {lang === 'ar' ? `محتويات حزمة ZIP المستخرجة (${lastZipEntries.length})` : `Extracted ZIP Contents (${lastZipEntries.length})`}
            </div>
            <div className="space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
              {lastZipEntries.map((entry) => (
                <div key={entry.path} className="flex justify-between gap-2">
                  <span className="truncate">{entry.path}</span>
                  <span className="shrink-0">{formatBytes(entry.sizeBytes)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Distinct Section: Repository Source Archive */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <Archive className="h-4 w-4 text-slate-500" />
              <span>
                {lang === 'ar'
                  ? 'أرشيف الشيفرة المصدرية (Source Archive — منفصل عن Artifacts)'
                  : 'Repository Source Code Archive (Separate from Actions Artifacts)'}
              </span>
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {`${selectedRepo.fullName} @ ${selectedBranch || selectedRepo.defaultBranch}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={sourceFormat}
              onChange={(e) => setSourceFormat(e.target.value as 'zip' | 'tar')}
              className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="zip">.zip</option>
              <option value="tar">.tar.gz</option>
            </select>
            <button
              type="button"
              onClick={() => void handleDownloadSourceArchive()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              <HardDrive className="h-3.5 w-3.5" />
              <span>{lang === 'ar' ? 'تنزيل الكود المصدري' : 'Download Source'}</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
