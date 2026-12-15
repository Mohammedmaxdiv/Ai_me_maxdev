import { useEffect, useState } from 'react';
import { GitBranch, GitCommit, GitCompare, Plus, RefreshCw, Tag, Trash2 } from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { useGitHubStore } from '@/src/stores/useGitHubStore';
import {
  GitHubBranchService,
  GitHubCommitService,
  GitHubDiffService,
} from '@/src/services/github/services';
import type {
  GitHubBranch,
  GitHubCommitDetail,
  GitHubCommitSummary,
  GitHubDiffFile,
  GitHubTag,
} from '@/src/services/github/types';
import { notificationManager } from '@/src/notifications/NotificationManager';

export function GitHubGitSection() {
  const lang = useAppStore((s) => s.settings.language);
  const { selectedRepo, selectedBranch, setSelectedBranch } = useGitHubStore();

  const [branches, setBranches] = useState<GitHubBranch[]>([]);
  const [commits, setCommits] = useState<GitHubCommitSummary[]>([]);
  const [tags, setTags] = useState<GitHubTag[]>([]);
  const [selectedCommit, setSelectedCommit] = useState<GitHubCommitDetail | null>(null);
  const [loading, setLoading] = useState(false);

  // Branch create
  const [newBranchName, setNewBranchName] = useState('');
  const [sourceBranch, setSourceBranch] = useState('');

  // Tag create
  const [newTagName, setNewTagName] = useState('');

  // Compare
  const [compareBase, setCompareBase] = useState('');
  const [compareHead, setCompareHead] = useState('');
  const [compareResult, setCompareResult] = useState<{
    status?: string;
    aheadBy?: number;
    behindBy?: number;
    files: GitHubDiffFile[];
  } | null>(null);

  const loadGitData = async () => {
    if (!selectedRepo) return;
    setLoading(true);
    try {
      const [br, cm, tg] = await Promise.all([
        GitHubBranchService.listBranches(selectedRepo.fullName),
        GitHubCommitService.listCommits({
          repoFullName: selectedRepo.fullName,
          sha: selectedBranch,
          perPage: 25,
        }),
        GitHubCommitService.listTags(selectedRepo.fullName),
      ]);
      setBranches(br);
      setCommits(cm);
      setTags(tg);
      if (!sourceBranch && br.length > 0) setSourceBranch(selectedRepo.defaultBranch || br[0].name);
      if (!compareBase && br.length > 0) setCompareBase(selectedRepo.defaultBranch || br[0].name);
      if (!compareHead && br.length > 0) setCompareHead(selectedBranch || br[0].name);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedCommit(null);
    setCompareResult(null);
    if (selectedRepo) {
      void loadGitData();
    }
  }, [selectedRepo?.fullName, selectedBranch]);

  const handleCreateBranch = async () => {
    if (!selectedRepo || !newBranchName.trim()) return;
    const src = branches.find((b) => b.name === (sourceBranch || selectedBranch));
    if (!src) return;
    const res = await GitHubBranchService.createBranch({
      repoFullName: selectedRepo.fullName,
      newBranchName: newBranchName.trim(),
      sourceSha: src.commitSha,
    });
    if (res.ok) {
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم إنشاء الفرع ${newBranchName.trim()}` : `Created branch ${newBranchName.trim()}`,
      });
      setNewBranchName('');
      await loadGitData();
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Create branch failed' });
    }
  };

  const handleDeleteBranch = async (branchName: string) => {
    if (!selectedRepo) return;
    const res = await GitHubBranchService.deleteBranch(selectedRepo.fullName, branchName);
    if (res.ok) {
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم حذف الفرع ${branchName}` : `Deleted branch ${branchName}`,
      });
      await loadGitData();
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Delete branch failed' });
    }
  };

  const handleCreateTag = async () => {
    if (!selectedRepo || !newTagName.trim() || commits.length === 0) return;
    const res = await GitHubCommitService.createTag({
      repoFullName: selectedRepo.fullName,
      tagName: newTagName.trim(),
      targetSha: commits[0].sha,
    });
    if (res.ok) {
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم إنشاء الوسم ${newTagName.trim()}` : `Created tag ${newTagName.trim()}`,
      });
      setNewTagName('');
      await loadGitData();
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Create tag failed' });
    }
  };

  const handleCompare = async () => {
    if (!selectedRepo || !compareBase.trim() || !compareHead.trim()) return;
    const res = await GitHubDiffService.compareRefs(selectedRepo.fullName, compareBase, compareHead);
    if (res.ok) {
      setCompareResult({
        status: res.status,
        aheadBy: res.aheadBy,
        behindBy: res.behindBy,
        files: res.files,
      });
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Compare failed' });
    }
  };

  const handleInspectCommit = async (sha: string) => {
    if (!selectedRepo) return;
    const detail = await GitHubCommitService.getCommit(selectedRepo.fullName, sha);
    setSelectedCommit(detail);
  };

  if (!selectedRepo) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
        {lang === 'ar' ? 'اختر مستودعاً أولاً لإدارة الفروع والالتزامات.' : 'Select a repository first.'}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Branches Management */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <GitBranch className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>{lang === 'ar' ? 'الفروع (Branches)' : 'Branches'}</span>
          </h2>
          <button
            type="button"
            onClick={() => void loadGitData()}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="text"
            value={newBranchName}
            onChange={(e) => setNewBranchName(e.target.value)}
            placeholder={lang === 'ar' ? 'اسم الفرع الجديد...' : 'New branch name...'}
            className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <select
            value={sourceBranch}
            onChange={(e) => setSourceBranch(e.target.value)}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          >
            {branches.map((b) => (
              <option key={b.name} value={b.name}>
                from: {b.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleCreateBranch()}
            disabled={!newBranchName.trim()}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{lang === 'ar' ? 'إنشاء فرع' : 'Create'}</span>
          </button>
        </div>

        <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-100 dark:divide-slate-800 dark:border-slate-800">
          {branches.map((b) => {
            const active = b.name === selectedBranch;
            const isDefault = b.name === selectedRepo.defaultBranch;
            return (
              <div key={b.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                <div className="flex items-center gap-2 font-mono">
                  <span className={active ? 'font-bold text-teal-700 dark:text-teal-400' : 'text-slate-800 dark:text-slate-200'}>
                    {b.name}
                  </span>
                  <span className="text-[11px] text-slate-400">{b.commitSha.slice(0, 7)}</span>
                  {isDefault && <span className="text-[11px] text-teal-600 dark:text-teal-400">· default</span>}
                  {b.protected && <span className="text-[11px] text-amber-600 dark:text-amber-400">· protected</span>}
                </div>
                <div className="flex items-center gap-1.5">
                  {!active && (
                    <button
                      type="button"
                      onClick={() => setSelectedBranch(b.name)}
                      className="min-h-[32px] rounded-lg border border-slate-200 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      {lang === 'ar' ? 'تفعيل' : 'Switch'}
                    </button>
                  )}
                  {!isDefault && !b.protected && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteBranch(b.name)}
                      className="inline-flex min-h-[32px] items-center rounded-lg border border-rose-200 px-2 text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Branch / Commit Compare */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <GitCompare className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span>{lang === 'ar' ? 'مقارنة الفروع والالتزامات (Diff)' : 'Compare Branches / Commits'}</span>
        </h3>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={compareBase}
            onChange={(e) => setCompareBase(e.target.value)}
            placeholder="base"
            className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <span className="text-xs text-slate-400">...</span>
          <input
            type="text"
            value={compareHead}
            onChange={(e) => setCompareHead(e.target.value)}
            placeholder="head"
            className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <button
            type="button"
            onClick={() => void handleCompare()}
            className="min-h-[40px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
          >
            {lang === 'ar' ? 'مقارنة' : 'Compare'}
          </button>
        </div>

        {compareResult && (
          <div className="mt-3 space-y-2">
            <div className="text-xs text-slate-600 dark:text-slate-400">
              {`Status: ${compareResult.status} · Ahead by ${compareResult.aheadBy} · Behind by ${compareResult.behindBy} · ${compareResult.files.length} changed files`}
            </div>
            {compareResult.files.map((f) => (
              <details key={f.filename} className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                <summary className="cursor-pointer font-mono font-medium text-slate-800 dark:text-slate-200">
                  {f.filename} ({f.status} · +{f.additions} / -{f.deletions})
                </summary>
                {f.patch && (
                  <pre dir="ltr" className="mt-2 max-h-56 overflow-auto rounded-lg bg-slate-950 p-2.5 font-mono text-[11px] text-slate-100">
                    {f.patch}
                  </pre>
                )}
              </details>
            ))}
          </div>
        )}
      </section>

      {/* Commit History & Single Commit Diff */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <GitCommit className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span>{lang === 'ar' ? `سجل الالتزامات (${selectedBranch})` : `Commit History (${selectedBranch})`}</span>
        </h3>

        <div className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {commits.map((c) => (
            <button
              key={c.sha}
              type="button"
              onClick={() => void handleInspectCommit(c.sha)}
              className="flex min-h-[44px] w-full items-center justify-between gap-3 py-2 text-start text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <div className="min-w-0">
                <div className="truncate font-medium text-slate-900 dark:text-white">{c.message.split('\n')[0]}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {c.authorName} · {new Date(c.date).toLocaleString()}
                </div>
              </div>
              <span className="shrink-0 font-mono text-xs text-teal-700 dark:text-teal-400">{c.shortSha}</span>
            </button>
          ))}
        </div>

        {selectedCommit && (
          <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/40 p-4 dark:border-teal-900/60 dark:bg-teal-950/20">
            <div className="font-mono text-xs font-bold text-slate-900 dark:text-white">
              {selectedCommit.shortSha}: {selectedCommit.message}
            </div>
            {selectedCommit.stats && (
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                +{selectedCommit.stats.additions} / -{selectedCommit.stats.deletions} ({selectedCommit.files.length} files)
              </div>
            )}
            <div className="mt-3 space-y-2">
              {selectedCommit.files.map((f) => (
                <details key={f.filename} className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900">
                  <summary className="cursor-pointer font-mono text-slate-800 dark:text-slate-200">
                    {f.filename} (+{f.additions}/-{f.deletions})
                  </summary>
                  {f.patch && (
                    <pre dir="ltr" className="mt-2 max-h-48 overflow-auto rounded bg-slate-950 p-2 font-mono text-[11px] text-slate-100">
                      {f.patch}
                    </pre>
                  )}
                </details>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Tags */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Tag className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span>{lang === 'ar' ? 'الوسوم (Tags)' : 'Tags'}</span>
        </h3>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="text"
            value={newTagName}
            onChange={(e) => setNewTagName(e.target.value)}
            placeholder="v1.0.0"
            className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <button
            type="button"
            onClick={() => void handleCreateTag()}
            disabled={!newTagName.trim() || commits.length === 0}
            className="min-h-[40px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45"
          >
            {lang === 'ar' ? 'إنشاء Tag على آخر Commit' : 'Tag Latest Commit'}
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {tags.length === 0 ? (
            <span className="text-xs text-slate-400">{lang === 'ar' ? 'لا توجد وسوم بعد.' : 'No tags found.'}</span>
          ) : (
            tags.map((tg) => (
              <span
                key={tg.name}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {tg.name} · {tg.commitSha.slice(0, 7)}
              </span>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
