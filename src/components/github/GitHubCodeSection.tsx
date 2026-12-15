import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Download,
  Edit3,
  FileCode2,
  Folder,
  FolderPlus,
  History,
  MoveRight,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { useGitHubStore } from '@/src/stores/useGitHubStore';
import {
  computeUnifiedDiff,
  GitHubActivityService,
  GitHubBranchService,
  GitHubCommitService,
  GitHubContentsService,
} from '@/src/services/github/services';
import type { GitHubBranch, GitHubCommitSummary, GitHubTreeEntry } from '@/src/services/github/types';
import { saveBlobToSafOrDownloads } from '@/src/services/androidStorageBridge';
import { notificationManager } from '@/src/notifications/NotificationManager';

export function GitHubCodeSection() {
  const lang = useAppStore((s) => s.settings.language);
  const { selectedRepo, selectedBranch, setSelectedBranch, selectedSafFolder } = useGitHubStore();

  const [branches, setBranches] = useState<GitHubBranch[]>([]);
  const [tree, setTree] = useState<GitHubTreeEntry[]>([]);
  const [currentDir, setCurrentDir] = useState('');
  const [filterText, setFilterText] = useState('');
  const [codeSearchQuery, setCodeSearchQuery] = useState('');
  const [codeSearchHits, setCodeSearchHits] = useState<Array<{ path: string; name: string; sha: string }>>([]);
  const [loadingTree, setLoadingTree] = useState(false);

  // Active File viewer/editor state
  const [activePath, setActivePath] = useState<string | null>(null);
  const [originalContent, setOriginalContent] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [fileSha, setFileSha] = useState<string | undefined>(undefined);
  const [fileSize, setFileSize] = useState(0);
  const [isBinary, setIsBinary] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileHistory, setFileHistory] = useState<GitHubCommitSummary[]>([]);

  // Commit Diff Review Modal
  const [showDiffModal, setShowDiffModal] = useState(false);
  const [commitMessage, setCommitMessage] = useState('');
  const [committing, setCommitting] = useState(false);

  // Create file / Rename / Delete modals
  const [showNewFileModal, setShowNewFileModal] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameTargetPath, setRenameTargetPath] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const loadTreeAndBranches = async () => {
    if (!selectedRepo) return;
    setLoadingTree(true);
    try {
      const [br, tr] = await Promise.all([
        GitHubBranchService.listBranches(selectedRepo.fullName),
        GitHubContentsService.getTree(selectedRepo.fullName, selectedBranch || selectedRepo.defaultBranch),
      ]);
      setBranches(br);
      setTree(tr);
    } finally {
      setLoadingTree(false);
    }
  };

  useEffect(() => {
    setActivePath(null);
    setCurrentDir('');
    setCodeSearchHits([]);
    if (selectedRepo) {
      void loadTreeAndBranches();
    }
  }, [selectedRepo?.fullName, selectedBranch]);

  const openFile = async (filePath: string) => {
    if (!selectedRepo) return;
    setLoadingFile(true);
    setIsEditing(false);
    setFileHistory([]);
    try {
      const res = await GitHubContentsService.readFile(selectedRepo.fullName, filePath, selectedBranch);
      if (!res.ok || !res.file) {
        notificationManager.notify({ level: 'error', title: res.error || 'Failed to read file' });
        return;
      }
      setActivePath(res.file.path);
      setOriginalContent(res.file.content);
      setDraftContent(res.file.content);
      setFileSha(res.file.sha);
      setFileSize(res.file.size);
      setIsBinary(Boolean(res.file.isBinary));
      setCommitMessage(`update ${res.file.path}`);

      void GitHubCommitService.listCommits({
        repoFullName: selectedRepo.fullName,
        sha: selectedBranch,
        path: res.file.path,
        perPage: 10,
      }).then(setFileHistory);
    } finally {
      setLoadingFile(false);
    }
  };

  const handleCodeSearch = async () => {
    if (!selectedRepo || !codeSearchQuery.trim()) {
      setCodeSearchHits([]);
      return;
    }
    const hits = await GitHubContentsService.searchCode(selectedRepo.fullName, codeSearchQuery);
    setCodeSearchHits(hits);
  };

  // Compute current directory items cleanly
  const visibleEntries = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (q) {
      return tree
        .filter((e) => e.path.toLowerCase().includes(q))
        .slice(0, 120);
    }
    const prefix = currentDir ? `${currentDir}/` : '';
    return tree
      .filter((e) => {
        if (!e.path.startsWith(prefix)) return false;
        const rest = e.path.slice(prefix.length);
        return rest.length > 0 && !rest.includes('/');
      })
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [currentDir, filterText, tree]);

  const unifiedDiff = useMemo(() => {
    if (!activePath) return '';
    return computeUnifiedDiff(originalContent, draftContent, activePath);
  }, [activePath, draftContent, originalContent]);

  const handleCommitConfirmed = async () => {
    if (!selectedRepo || !activePath) return;
    setCommitting(true);
    const act = GitHubActivityService.start({
      operation: `Commit ${activePath}`,
      repository: selectedRepo.fullName,
    });
    const res = await GitHubContentsService.commitFile({
      repoFullName: selectedRepo.fullName,
      path: activePath,
      content: draftContent,
      message: commitMessage.trim() || `chore: update ${activePath}`,
      branch: selectedBranch,
      expectedSha: fileSha,
    });
    setCommitting(false);
    if (res.ok) {
      GitHubActivityService.update(act.id, {
        status: 'completed',
        completedAt: Date.now(),
        progressPercent: 100,
        outputLabel: res.commitSha?.slice(0, 7),
      });
      setShowDiffModal(false);
      setIsEditing(false);
      setOriginalContent(draftContent);
      setFileSha(res.fileSha);
      await loadTreeAndBranches();
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم تنفيذ Commit على ${selectedBranch}` : `Committed to ${selectedBranch}`,
        message: res.commitSha ? `Commit ${res.commitSha.slice(0, 7)}` : undefined,
      });
    } else {
      GitHubActivityService.update(act.id, { status: 'failed', error: res.error });
      notificationManager.notify({
        level: 'error',
        title: res.conflict
          ? lang === 'ar'
            ? 'تعارض في النسخة (Conflict) — حدّث الملف أولاً'
            : 'Conflict detected — refresh file first'
          : lang === 'ar'
          ? 'فشل رفع التعديل'
          : 'Commit failed',
        message: res.error,
      });
    }
  };

  const handleCreateNewFile = async () => {
    if (!selectedRepo || !newFilePath.trim()) return;
    const clean = newFilePath.replace(/^\/+/, '').trim();
    setShowNewFileModal(false);
    setActivePath(clean);
    setOriginalContent('');
    setDraftContent('');
    setFileSha(undefined);
    setIsBinary(false);
    setIsEditing(true);
    setCommitMessage(`feat: create ${clean}`);
    setNewFilePath('');
  };

  const handleRenameMove = async () => {
    if (!selectedRepo || !activePath || !renameTargetPath.trim()) return;
    const target = renameTargetPath.replace(/^\/+/, '').trim();
    if (target === activePath) return;
    setLoadingFile(true);
    const res = await GitHubContentsService.renameOrMoveFile({
      repoFullName: selectedRepo.fullName,
      oldPath: activePath,
      newPath: target,
      branch: selectedBranch,
      message: `refactor: move ${activePath} to ${target}`,
    });
    setLoadingFile(false);
    setShowRenameModal(false);
    if (res.ok) {
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم نقل الملف إلى ${target}` : `Moved to ${target}`,
      });
      await loadTreeAndBranches();
      await openFile(target);
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Move failed' });
    }
  };

  const handleDeleteFile = async () => {
    if (!selectedRepo || !activePath) return;
    setLoadingFile(true);
    const res = await GitHubContentsService.deleteFile({
      repoFullName: selectedRepo.fullName,
      path: activePath,
      branch: selectedBranch,
      sha: fileSha,
      message: `chore: delete ${activePath}`,
    });
    setLoadingFile(false);
    setShowDeleteConfirm(false);
    if (res.ok) {
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم حذف ${activePath}` : `Deleted ${activePath}`,
      });
      setActivePath(null);
      await loadTreeAndBranches();
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Delete failed' });
    }
  };

  const handleUploadLocalFile = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file || !selectedRepo) return;
    const targetPath = currentDir ? `${currentDir}/${file.name}` : file.name;
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const base64 = btoa(bin);
    const res = await GitHubContentsService.commitFile({
      repoFullName: selectedRepo.fullName,
      path: targetPath,
      content: base64,
      isBase64Already: true,
      branch: selectedBranch,
      message: `chore: upload ${file.name}`,
    });
    if (res.ok) {
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم رفع ${targetPath}` : `Uploaded ${targetPath}`,
      });
      await loadTreeAndBranches();
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Upload failed' });
    }
  };

  const handleDownloadCurrentFile = async () => {
    if (!activePath) return;
    const blob = new Blob([draftContent], { type: 'text/plain;charset=utf-8' });
    const name = activePath.split('/').pop() || 'file.txt';
    const saved = await saveBlobToSafOrDownloads({
      blob,
      filename: name,
      folder: selectedSafFolder,
    });
    notificationManager.notify({
      level: 'success',
      title: lang === 'ar' ? `تم حفظ ${name}` : `Saved ${name}`,
      message: saved.location,
    });
  };

  if (!selectedRepo) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
        {lang === 'ar' ? 'اختر مستودعاً أولاً لتصفح وتعديل ملفاته.' : 'Select a repository to browse and edit code.'}
      </div>
    );
  }

  const dirParts = currentDir ? currentDir.split('/') : [];

  return (
    <div className="space-y-4">
      {/* Toolbar: Branch switcher, search, create/upload */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedBranch}
            onChange={(e) => setSelectedBranch(e.target.value)}
            className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          >
            {branches.length === 0 && <option value={selectedBranch}>{selectedBranch}</option>}
            {branches.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>

          <div className="relative min-w-[160px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 start-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder={lang === 'ar' ? 'تصفية اسم الملف...' : 'Filter filenames...'}
              className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 ps-8 pe-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <button
            type="button"
            onClick={() => void loadTreeAndBranches()}
            disabled={loadingTree}
            className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingTree ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              setNewFilePath(currentDir ? `${currentDir}/` : '');
              setShowNewFileModal(true);
            }}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>{lang === 'ar' ? 'ملف / مجلد جديد' : 'New File'}</span>
          </button>

          <button
            type="button"
            onClick={() => uploadInputRef.current?.click()}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{lang === 'ar' ? 'رفع ملف' : 'Upload'}</span>
          </button>
          <input
            ref={uploadInputRef}
            type="file"
            className="hidden"
            onChange={(e) => void handleUploadLocalFile(e.target.files)}
          />
        </div>

        {/* GitHub Code Search */}
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={codeSearchQuery}
            onChange={(e) => setCodeSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCodeSearch();
            }}
            placeholder={lang === 'ar' ? 'بحث في محتوى الأكواد داخل المستودع...' : 'Search code contents inside repo...'}
            className="min-h-[38px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <button
            type="button"
            onClick={() => void handleCodeSearch()}
            className="min-h-[38px] rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            {lang === 'ar' ? 'بحث بالكود' : 'Search Code'}
          </button>
        </div>

        {codeSearchHits.length > 0 && (
          <div className="mt-2 rounded-xl border border-teal-200 bg-teal-50/40 p-2.5 text-xs dark:border-teal-900/50 dark:bg-teal-950/20">
            <div className="mb-1 flex items-center justify-between font-medium text-slate-700 dark:text-slate-300">
              <span>{lang === 'ar' ? `نتائج البحث (${codeSearchHits.length})` : `Code Search Results (${codeSearchHits.length})`}</span>
              <button type="button" onClick={() => setCodeSearchHits([])} className="text-slate-400 hover:text-slate-600">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {codeSearchHits.map((h) => (
                <button
                  key={`${h.path}-${h.sha}`}
                  type="button"
                  onClick={() => void openFile(h.path)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] text-teal-800 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-900 dark:text-teal-300"
                >
                  {h.path}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Directory Tree Panel */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-3 py-2.5 text-xs dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCurrentDir('')}
              className="font-mono font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              {selectedRepo.name}
            </button>
            {dirParts.map((part, i) => {
              const target = dirParts.slice(0, i + 1).join('/');
              return (
                <span key={target} className="flex items-center gap-1">
                  <ChevronRight className="h-3 w-3 text-slate-400" />
                  <button
                    type="button"
                    onClick={() => setCurrentDir(target)}
                    className="font-mono text-slate-700 hover:text-teal-700 dark:text-slate-300"
                  >
                    {part}
                  </button>
                </span>
              );
            })}
          </div>

          <div className="max-h-[460px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {currentDir && !filterText.trim() && (
              <button
                type="button"
                onClick={() => {
                  const idx = currentDir.lastIndexOf('/');
                  setCurrentDir(idx > -1 ? currentDir.slice(0, idx) : '');
                }}
                className="flex min-h-[40px] w-full items-center gap-2 px-3 py-2 text-start font-mono text-xs text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <Folder className="h-4 w-4" />
                <span>..</span>
              </button>
            )}
            {visibleEntries.map((entry) => (
              <button
                key={`${entry.type}-${entry.path}`}
                type="button"
                onClick={() => {
                  if (entry.type === 'dir') {
                    setCurrentDir(entry.path);
                    setFilterText('');
                  } else {
                    void openFile(entry.path);
                  }
                }}
                className={`flex min-h-[40px] w-full items-center justify-between gap-2 px-3 py-2 text-start text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                  activePath === entry.path ? 'bg-teal-50/70 font-semibold text-teal-800 dark:bg-teal-950/40 dark:text-teal-300' : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2 font-mono">
                  {entry.type === 'dir' ? (
                    <Folder className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <FileCode2 className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span className="truncate">{filterText.trim() ? entry.path : entry.name}</span>
                </span>
                {entry.size !== undefined && (
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                    {entry.size > 1024 ? `${(entry.size / 1024).toFixed(1)}KB` : `${entry.size}B`}
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>

        {/* File Viewer / Editor Panel */}
        <section className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900/80">
          {!activePath ? (
            <div className="flex flex-1 items-center justify-center p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'اختر ملفاً من الشجرة لقراءته أو تعديله بأمان مع معاينة الفروقات (Diff).'
                : 'Select any file to view, edit, rename, download, or review diffs before committing.'}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-white">
                    {activePath}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {[
                      `${fileSize} bytes`,
                      fileSha ? `SHA ${fileSha.slice(0, 7)}` : lang === 'ar' ? 'ملف جديد' : 'New file',
                    ].join(' · ')}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {!isBinary && (
                    <button
                      type="button"
                      onClick={() => setIsEditing((v) => !v)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>{isEditing ? (lang === 'ar' ? 'معاينة' : 'Preview') : (lang === 'ar' ? 'تعديل' : 'Edit')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRenameTargetPath(activePath);
                      setShowRenameModal(true);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    title={lang === 'ar' ? 'نقل / إعادة تسمية' : 'Rename / Move'}
                  >
                    <MoveRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadCurrentFile()}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    title={lang === 'ar' ? 'تنزيل' : 'Download'}
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                  {fileSha && (
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(true)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-200 px-2.5 text-xs text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300"
                      title={lang === 'ar' ? 'حذف الملف' : 'Delete file'}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {(isEditing || draftContent !== originalContent || !fileSha) && !isBinary && (
                    <button
                      type="button"
                      onClick={() => setShowDiffModal(true)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{lang === 'ar' ? 'مراجعة Diff والالتزام' : 'Review & Commit'}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 p-3">
                {loadingFile ? (
                  <p className="py-12 text-center text-xs text-slate-400">Loading...</p>
                ) : isEditing ? (
                  <textarea
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    dir="ltr"
                    spellCheck={false}
                    className="h-[360px] w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 focus:border-teal-600 focus:outline-hidden dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                ) : (
                  <pre
                    dir="ltr"
                    className="max-h-[360px] overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100"
                  >
                    <code>{draftContent}</code>
                  </pre>
                )}

                {fileHistory.length > 0 && (
                  <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <History className="h-3.5 w-3.5" />
                      <span>{lang === 'ar' ? 'آخر تعديلات هذا الملف' : 'Recent File Commits'}</span>
                    </div>
                    <div className="space-y-1">
                      {fileHistory.slice(0, 4).map((c) => (
                        <div key={c.sha} className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                          <span className="truncate">{c.message.split('\n')[0]}</span>
                          <span className="shrink-0 font-mono text-slate-400">{c.shortSha}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Unified Diff Review & Commit Approval Modal */}
      {showDiffModal && activePath && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? `مراجعة الفروقات قبل الدفع (${selectedBranch})` : `Review Diff Before Commit (${selectedBranch})`}
              </h3>
              <button type="button" onClick={() => setShowDiffModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              <pre
                dir="ltr"
                className="max-h-64 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100"
              >
                {unifiedDiff}
              </pre>
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {lang === 'ar' ? 'رسالة الالتزام (Commit Message)' : 'Commit Message'}
                </label>
                <input
                  type="text"
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowDiffModal(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => void handleCommitConfirmed()}
                disabled={committing || !commitMessage.trim()}
                className="min-h-[40px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45"
              >
                {committing ? '...' : lang === 'ar' ? 'اعتماد وتنفيذ Commit' : 'Approve & Commit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New File Modal */}
      {showNewFileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'إنشاء ملف أو مجلد جديد' : 'Create New File / Folder'}
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar' ? 'اكتب المسار كاملاً مثل src/utils/helper.ts لإنشاء المجلدات تلقائياً.' : 'Include folder path (e.g. src/utils/helper.ts) to create nested folders.'}
            </p>
            <input
              type="text"
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="src/example.ts"
              className="mt-3 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewFileModal(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => void handleCreateNewFile()}
                disabled={!newFilePath.trim()}
                className="min-h-[40px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white"
              >
                {lang === 'ar' ? 'فتح المحرر' : 'Open Editor'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename / Move Modal */}
      {showRenameModal && activePath && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'إعادة تسمية أو نقل الملف' : 'Rename or Move File'}
            </h3>
            <input
              type="text"
              value={renameTargetPath}
              onChange={(e) => setRenameTargetPath(e.target.value)}
              className="mt-3 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRenameModal(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => void handleRenameMove()}
                className="min-h-[40px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white"
              >
                {lang === 'ar' ? 'نقل وتثبيت' : 'Move & Commit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete File Confirmation Modal */}
      {showDeleteConfirm && activePath && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl dark:border-rose-900/60 dark:bg-slate-900">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'تأكيد حذف الملف' : 'Confirm File Deletion'}
            </h3>
            <p className="mt-1.5 font-mono text-xs text-slate-600 dark:text-slate-400">
              {activePath} ({selectedBranch})
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteFile()}
                className="min-h-[40px] rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700"
              >
                {lang === 'ar' ? 'حذف من المستودع' : 'Delete File'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
