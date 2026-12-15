import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CircleDot,
  Download,
  GitMerge,
  GitPullRequest,
  Plus,
  RefreshCw,
  Tag,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { useGitHubStore } from '@/src/stores/useGitHubStore';
import {
  GitHubActivityService,
  GitHubDownloadService,
  GitHubIssueService,
  GitHubPullRequestService,
  GitHubReleaseService,
} from '@/src/services/github/services';
import type {
  GitHubComment,
  GitHubDiffFile,
  GitHubIssue,
  GitHubPullRequest,
  GitHubRelease,
} from '@/src/services/github/types';
import { notificationManager } from '@/src/notifications/NotificationManager';

interface GitHubCollabSectionProps {
  mode: 'issues' | 'pulls' | 'releases';
}

export function GitHubCollabSection({ mode }: GitHubCollabSectionProps) {
  const lang = useAppStore((s) => s.settings.language);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const setActivePage = useAppStore((s) => s.setActivePage);
  const { selectedRepo, selectedBranch, selectedSafFolder } = useGitHubStore();

  // Shared filter/loading
  const [stateFilter, setStateFilter] = useState<'open' | 'closed' | 'all'>('open');
  const [loading, setLoading] = useState(false);

  // Issues state
  const [issues, setIssues] = useState<GitHubIssue[]>([]);
  const [selectedIssue, setSelectedIssue] = useState<GitHubIssue | null>(null);
  const [issueComments, setIssueComments] = useState<GitHubComment[]>([]);
  const [newIssueTitle, setNewIssueTitle] = useState('');
  const [newIssueBody, setNewIssueBody] = useState('');
  const [issueCommentInput, setIssueCommentInput] = useState('');
  const [showNewIssue, setShowNewIssue] = useState(false);

  // PR state
  const [pulls, setPulls] = useState<GitHubPullRequest[]>([]);
  const [selectedPr, setSelectedPr] = useState<GitHubPullRequest | null>(null);
  const [prFiles, setPrFiles] = useState<GitHubDiffFile[]>([]);
  const [showNewPr, setShowNewPr] = useState(false);
  const [newPrTitle, setNewPrTitle] = useState('');
  const [newPrBody, setNewPrBody] = useState('');
  const [newPrHead, setNewPrHead] = useState('');
  const [newPrBase, setNewPrBase] = useState('main');
  const [reviewBody, setReviewBody] = useState('');
  const [confirmMergePr, setConfirmMergePr] = useState<GitHubPullRequest | null>(null);
  const [mergeMethod, setMergeMethod] = useState<'merge' | 'squash' | 'rebase'>('squash');

  // Releases state
  const [releases, setReleases] = useState<GitHubRelease[]>([]);
  const [showNewRelease, setShowNewRelease] = useState(false);
  const [relTag, setRelTag] = useState('');
  const [relName, setRelName] = useState('');
  const [relBody, setRelBody] = useState('');
  const [relDraft, setRelDraft] = useState(false);
  const [relPrerelease, setRelPrerelease] = useState(false);
  const [confirmDeleteRelease, setConfirmDeleteRelease] = useState<GitHubRelease | null>(null);
  const [compareRelA, setCompareRelA] = useState<number>(0);
  const [compareRelB, setCompareRelB] = useState<number>(0);

  const loadModeData = async () => {
    if (!selectedRepo) return;
    setLoading(true);
    try {
      if (mode === 'issues') {
        const list = await GitHubIssueService.listIssues(selectedRepo.fullName, stateFilter);
        setIssues(list);
      } else if (mode === 'pulls') {
        const list = await GitHubPullRequestService.listPullRequests(selectedRepo.fullName, stateFilter);
        setPulls(list);
        setNewPrBase(selectedRepo.defaultBranch || 'main');
        setNewPrHead(selectedBranch || '');
      } else {
        const list = await GitHubReleaseService.listReleases(selectedRepo.fullName);
        setReleases(list);
        if (list.length >= 2) {
          setCompareRelA(list[0].id);
          setCompareRelB(list[1].id);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedIssue(null);
    setSelectedPr(null);
    if (selectedRepo) {
      void loadModeData();
    }
  }, [selectedRepo?.fullName, mode, stateFilter]);

  if (!selectedRepo) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
        {lang === 'ar' ? 'اختر مستودعاً أولاً.' : 'Select a repository first.'}
      </div>
    );
  }

  // ---------------- ISSUES ----------------
  if (mode === 'issues') {
    const openIssue = async (iss: GitHubIssue) => {
      setSelectedIssue(iss);
      const cmts = await GitHubIssueService.listComments(selectedRepo.fullName, iss.number);
      setIssueComments(cmts);
    };

    const handleCreateIssue = async () => {
      if (!newIssueTitle.trim()) return;
      const res = await GitHubIssueService.createIssue({
        repoFullName: selectedRepo.fullName,
        title: newIssueTitle.trim(),
        body: newIssueBody,
      });
      if (res.ok) {
        setShowNewIssue(false);
        setNewIssueTitle('');
        setNewIssueBody('');
        await loadModeData();
        notificationManager.notify({
          level: 'success',
          title: lang === 'ar' ? `تم إنشاء Issue #${res.number}` : `Created Issue #${res.number}`,
        });
      } else {
        notificationManager.notify({ level: 'error', title: res.error || 'Create issue failed' });
      }
    };

    const handleToggleIssueState = async (iss: GitHubIssue) => {
      const next = iss.state === 'open' ? 'closed' : 'open';
      const res = await GitHubIssueService.updateIssue({
        repoFullName: selectedRepo.fullName,
        issueNumber: iss.number,
        patch: { state: next },
      });
      if (res.ok) {
        await loadModeData();
        setSelectedIssue({ ...iss, state: next });
      }
    };

    const handleAddIssueComment = async () => {
      if (!selectedIssue || !issueCommentInput.trim()) return;
      const res = await GitHubIssueService.addComment(
        selectedRepo.fullName,
        selectedIssue.number,
        issueCommentInput.trim()
      );
      if (res.ok) {
        setIssueCommentInput('');
        const cmts = await GitHubIssueService.listComments(selectedRepo.fullName, selectedIssue.number);
        setIssueComments(cmts);
      }
    };

    return (
      <div className="space-y-4">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="me-auto flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <CircleDot className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>{lang === 'ar' ? 'المشاكل (Issues)' : 'Issues'}</span>
            </h2>
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value as 'open' | 'closed' | 'all')}
              className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="open">open</option>
              <option value="closed">closed</option>
              <option value="all">all</option>
            </select>
            <button
              type="button"
              onClick={() => void loadModeData()}
              className="min-h-[38px] rounded-xl border border-slate-200 px-3 text-xs dark:border-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setShowNewIssue((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-teal-700 px-3 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{lang === 'ar' ? 'مشكلة جديدة' : 'New Issue'}</span>
            </button>
          </div>

          {showNewIssue && (
            <div className="mt-3 space-y-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3 dark:border-teal-900/60 dark:bg-teal-950/20">
              <input
                type="text"
                value={newIssueTitle}
                onChange={(e) => setNewIssueTitle(e.target.value)}
                placeholder={lang === 'ar' ? 'عنوان المشكلة' : 'Issue title'}
                className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <textarea
                value={newIssueBody}
                onChange={(e) => setNewIssueBody(e.target.value)}
                rows={3}
                placeholder={lang === 'ar' ? 'التفاصيل...' : 'Description...'}
                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleCreateIssue()}
                  disabled={!newIssueTitle.trim()}
                  className="min-h-[38px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white disabled:opacity-45"
                >
                  {lang === 'ar' ? 'نشر المشكلة' : 'Create Issue'}
                </button>
              </div>
            </div>
          )}

          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {issues.map((iss) => (
              <button
                key={iss.id}
                type="button"
                onClick={() => void openIssue(iss)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 py-2.5 text-start text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    #{iss.number} {iss.title}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    @{iss.userLogin} · {iss.state} · {iss.commentsCount} comments
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {selectedIssue && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                #{selectedIssue.number}: {selectedIssue.title}
              </h3>
              <button
                type="button"
                onClick={() => void handleToggleIssueState(selectedIssue)}
                className="min-h-[36px] rounded-xl border border-slate-200 px-3 text-xs font-medium dark:border-slate-700"
              >
                {selectedIssue.state === 'open'
                  ? lang === 'ar'
                    ? 'إغلاق المشكلة'
                    : 'Close Issue'
                  : lang === 'ar'
                  ? 'إعادة فتح'
                  : 'Reopen'}
              </button>
            </div>
            {selectedIssue.body && (
              <p className="mt-2 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-xs text-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
                {selectedIssue.body}
              </p>
            )}
            <div className="mt-3 space-y-2">
              {issueComments.map((c) => (
                <div key={c.id} className="rounded-xl border border-slate-100 p-2.5 text-xs dark:border-slate-800">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    @{c.userLogin} · {new Date(c.createdAt).toLocaleString()}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-slate-600 dark:text-slate-400">{c.body}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={issueCommentInput}
                onChange={(e) => setIssueCommentInput(e.target.value)}
                placeholder={lang === 'ar' ? 'أضف تعليقاً...' : 'Write a comment...'}
                className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="button"
                onClick={() => void handleAddIssueComment()}
                disabled={!issueCommentInput.trim()}
                className="min-h-[40px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white disabled:opacity-45"
              >
                {lang === 'ar' ? 'تعليق' : 'Comment'}
              </button>
            </div>
          </section>
        )}
      </div>
    );
  }

  // ---------------- PULL REQUESTS ----------------
  if (mode === 'pulls') {
    const inspectPr = async (pr: GitHubPullRequest) => {
      const det = await GitHubPullRequestService.getPullRequestDetails(selectedRepo.fullName, pr.number);
      setSelectedPr(det.pr || pr);
      setPrFiles(det.files);
    };

    const handleCreatePr = async () => {
      if (!newPrTitle.trim() || !newPrHead.trim() || !newPrBase.trim()) return;
      const res = await GitHubPullRequestService.createPullRequest({
        repoFullName: selectedRepo.fullName,
        title: newPrTitle.trim(),
        body: newPrBody,
        head: newPrHead.trim(),
        base: newPrBase.trim(),
      });
      if (res.ok) {
        setShowNewPr(false);
        setNewPrTitle('');
        setNewPrBody('');
        await loadModeData();
        notificationManager.notify({ level: 'success', title: 'Pull Request created' });
      } else {
        notificationManager.notify({ level: 'error', title: res.error || 'Failed to create PR' });
      }
    };

    const handleSubmitReview = async (event: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES') => {
      if (!selectedPr) return;
      const res = await GitHubPullRequestService.submitReview({
        repoFullName: selectedRepo.fullName,
        pullNumber: selectedPr.number,
        event,
        body: reviewBody.trim() || `Review (${event}) via AetherNet AI`,
      });
      if (res.ok) {
        setReviewBody('');
        notificationManager.notify({ level: 'success', title: `Review submitted (${event})` });
      } else {
        notificationManager.notify({ level: 'error', title: res.error || 'Review failed' });
      }
    };

    const handleConfirmMerge = async () => {
      if (!confirmMergePr) return;
      const act = GitHubActivityService.start({
        operation: `Merge PR #${confirmMergePr.number}`,
        repository: selectedRepo.fullName,
      });
      const res = await GitHubPullRequestService.mergePullRequest({
        repoFullName: selectedRepo.fullName,
        pullNumber: confirmMergePr.number,
        mergeMethod,
      });
      setConfirmMergePr(null);
      if (res.ok) {
        GitHubActivityService.update(act.id, { status: 'completed', completedAt: Date.now() });
        notificationManager.notify({ level: 'success', title: `Merged PR #${confirmMergePr.number}` });
        await loadModeData();
      } else {
        GitHubActivityService.update(act.id, { status: 'failed', error: res.error });
        notificationManager.notify({ level: 'error', title: res.error || 'Merge failed' });
      }
    };

    const handleAiReviewPr = async () => {
      if (!selectedPr) return;
      setActivePage('chat');
      await sendMessage(
        lang === 'ar'
          ? `قم بمراجعة طلب السحب PR #${selectedPr.number} في المستودع ${selectedRepo.fullName} باستخدام أداة github_get_pull_request_diff، وابحث عن الأخطاء والمخاطر والثغرات الأمنية بدون دمجه تلقائياً.`
          : `Review Pull Request #${selectedPr.number} in ${selectedRepo.fullName} using github_get_pull_request_diff for bugs, risks, and security issues. Do not approve or merge automatically.`
      );
    };

    return (
      <div className="space-y-4">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="me-auto flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <GitPullRequest className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>{lang === 'ar' ? 'طلبات السحب والمراجعة (Pull Requests)' : 'Pull Requests & Review'}</span>
            </h2>
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value as 'open' | 'closed' | 'all')}
              className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="open">open</option>
              <option value="closed">closed</option>
              <option value="all">all</option>
            </select>
            <button
              type="button"
              onClick={() => setShowNewPr((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-teal-700 px-3 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{lang === 'ar' ? 'PR جديد' : 'New PR'}</span>
            </button>
          </div>

          {showNewPr && (
            <div className="mt-3 space-y-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3 dark:border-teal-900/60 dark:bg-teal-950/20">
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={newPrHead}
                  onChange={(e) => setNewPrHead(e.target.value)}
                  placeholder="head branch"
                  className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  type="text"
                  value={newPrBase}
                  onChange={(e) => setNewPrBase(e.target.value)}
                  placeholder="base branch (main)"
                  className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <input
                type="text"
                value={newPrTitle}
                onChange={(e) => setNewPrTitle(e.target.value)}
                placeholder={lang === 'ar' ? 'عنوان طلب السحب' : 'PR title'}
                className="min-h-[38px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <textarea
                value={newPrBody}
                onChange={(e) => setNewPrBody(e.target.value)}
                rows={3}
                placeholder={lang === 'ar' ? 'الوصف...' : 'Description...'}
                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <button
                type="button"
                onClick={() => void handleCreatePr()}
                className="min-h-[38px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white"
              >
                {lang === 'ar' ? 'إنشاء PR' : 'Create PR'}
              </button>
            </div>
          )}

          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {pulls.map((pr) => (
              <button
                key={pr.id}
                type="button"
                onClick={() => void inspectPr(pr)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 py-2.5 text-start text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    #{pr.number} {pr.title}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {pr.headRef} → {pr.baseRef} · @{pr.userLogin} · {pr.merged ? 'merged' : pr.state}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {selectedPr && (
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  PR #{selectedPr.number}: {selectedPr.title}
                </h3>
                <p className="font-mono text-xs text-slate-500">
                  {selectedPr.headRef} → {selectedPr.baseRef} · +{selectedPr.additions ?? 0}/-{selectedPr.deletions ?? 0}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleAiReviewPr()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 text-xs font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
                >
                  <Bot className="h-4 w-4" />
                  <span>{lang === 'ar' ? 'مراجعة الكود بالذكاء الاصطناعي' : 'AI Code Review'}</span>
                </button>
                {selectedPr.state === 'open' && !selectedPr.merged && (
                  <button
                    type="button"
                    onClick={() => setConfirmMergePr(selectedPr)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white"
                  >
                    <GitMerge className="h-4 w-4" />
                    <span>{lang === 'ar' ? 'دمج (Merge)' : 'Merge PR'}</span>
                  </button>
                )}
              </div>
            </div>

            {selectedPr.mergeable === false && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {lang === 'ar'
                    ? 'يوجد تعارض دمج (Merge Conflict) — حل التعارض قبل الدمج.'
                    : 'Merge conflicts detected. Resolve conflicts before merging.'}
                </span>
              </div>
            )}

            <div className="space-y-2">
              {prFiles.map((f) => (
                <details key={f.filename} className="rounded-xl border border-slate-200 p-2.5 text-xs dark:border-slate-800">
                  <summary className="cursor-pointer font-mono font-medium">
                    {f.filename} ({f.status} · +{f.additions}/-{f.deletions})
                  </summary>
                  {f.patch && (
                    <pre dir="ltr" className="mt-2 max-h-56 overflow-auto rounded-lg bg-slate-950 p-2 font-mono text-[11px] text-slate-100">
                      {f.patch}
                    </pre>
                  )}
                </details>
              ))}
            </div>

            <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
              <textarea
                value={reviewBody}
                onChange={(e) => setReviewBody(e.target.value)}
                rows={2}
                placeholder={lang === 'ar' ? 'ملاحظات المراجعة (Code Review)...' : 'Review comment...'}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleSubmitReview('COMMENT')}
                  className="min-h-[36px] rounded-xl border border-slate-200 px-3 text-xs dark:border-slate-700"
                >
                  Comment
                </button>
                <button
                  type="button"
                  onClick={() => void handleSubmitReview('APPROVE')}
                  className="min-h-[36px] rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => void handleSubmitReview('REQUEST_CHANGES')}
                  className="min-h-[36px] rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                >
                  Request Changes
                </button>
              </div>
            </div>
          </section>
        )}

        {confirmMergePr && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? `تأكيد دمج PR #${confirmMergePr.number}` : `Confirm Merge PR #${confirmMergePr.number}`}
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {confirmMergePr.headRef} → {confirmMergePr.baseRef}
              </p>
              <select
                value={mergeMethod}
                onChange={(e) => setMergeMethod(e.target.value as 'merge' | 'squash' | 'rebase')}
                className="mt-3 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="squash">Squash and merge</option>
                <option value="merge">Create a merge commit</option>
                <option value="rebase">Rebase and merge</option>
              </select>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmMergePr(null)}
                  className="min-h-[38px] rounded-xl border border-slate-200 px-4 text-xs dark:border-slate-700"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmMerge()}
                  className="min-h-[38px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white"
                >
                  {lang === 'ar' ? 'تأكيد الدمج' : 'Confirm Merge'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------------- RELEASES & BUILD DISTRIBUTION ----------------
  const handleCreateRelease = async () => {
    if (!relTag.trim()) return;
    const res = await GitHubReleaseService.createRelease({
      repoFullName: selectedRepo.fullName,
      tagName: relTag.trim(),
      name: relName.trim() || relTag.trim(),
      body: relBody,
      targetCommitish: selectedBranch,
      draft: relDraft,
      prerelease: relPrerelease,
    });
    if (res.ok) {
      setShowNewRelease(false);
      setRelTag('');
      setRelName('');
      setRelBody('');
      await loadModeData();
      notificationManager.notify({ level: 'success', title: `Release ${relTag.trim()} created` });
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Create release failed' });
    }
  };

  const handleDownloadAsset = async (assetId: number, assetName: string) => {
    const act = GitHubActivityService.start({
      operation: `Download Release Asset ${assetName}`,
      repository: selectedRepo.fullName,
    });
    try {
      const saved = await GitHubDownloadService.downloadAndSaveReleaseAsset({
        repoFullName: selectedRepo.fullName,
        assetId,
        assetName,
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
        title: `Saved ${saved.filename}`,
        message: saved.location,
      });
    } catch (err) {
      GitHubActivityService.update(act.id, {
        status: 'failed',
        error: err instanceof Error ? err.message : 'Download failed',
      });
    }
  };

  const handleDeleteRelease = async () => {
    if (!confirmDeleteRelease) return;
    const res = await GitHubReleaseService.deleteRelease(selectedRepo.fullName, confirmDeleteRelease.id);
    setConfirmDeleteRelease(null);
    if (res.ok) {
      await loadModeData();
      notificationManager.notify({ level: 'success', title: 'Release deleted' });
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Delete release failed' });
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="me-auto flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Tag className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>
              {lang === 'ar'
                ? 'الإصدارات وتوزيع النسخ (Releases — منفصلة عن Artifacts)'
                : 'Releases & Build Distribution (Distinct from Actions Artifacts)'}
            </span>
          </h2>
          <button
            type="button"
            onClick={() => void loadModeData()}
            className="min-h-[38px] rounded-xl border border-slate-200 px-3 text-xs dark:border-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowNewRelease((v) => !v)}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-teal-700 px-3 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{lang === 'ar' ? 'إصدار جديد' : 'New Release'}</span>
          </button>
        </div>

        {showNewRelease && (
          <div className="mt-3 space-y-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3 text-xs dark:border-teal-900/60 dark:bg-teal-950/20">
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={relTag}
                onChange={(e) => setRelTag(e.target.value)}
                placeholder="v1.0.0"
                className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 font-mono dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                type="text"
                value={relName}
                onChange={(e) => setRelName(e.target.value)}
                placeholder={lang === 'ar' ? 'اسم الإصدار' : 'Release title'}
                className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <textarea
              value={relBody}
              onChange={(e) => setRelBody(e.target.value)}
              rows={3}
              placeholder={lang === 'ar' ? 'ملاحظات الإصدار...' : 'Release notes...'}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-4">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={relDraft} onChange={(e) => setRelDraft(e.target.checked)} />
                  <span>Draft</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={relPrerelease} onChange={(e) => setRelPrerelease(e.target.checked)} />
                  <span>Pre-release</span>
                </label>
              </div>
              <button
                type="button"
                onClick={() => void handleCreateRelease()}
                className="min-h-[38px] rounded-xl bg-teal-700 px-4 font-semibold text-white"
              >
                {lang === 'ar' ? 'نشر / حفظ مسودة' : 'Create Release'}
              </button>
            </div>
          </div>
        )}

        <div className="mt-3 space-y-3">
          {releases.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              {lang === 'ar' ? 'لا توجد إصدارات منشورة بعد.' : 'No releases published yet.'}
            </p>
          ) : (
            releases.map((rel) => (
              <div key={rel.id} className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {rel.name} <span className="font-mono text-teal-700 dark:text-teal-400">({rel.tagName})</span>
                      {rel.draft ? ' · Draft' : ''}
                      {rel.prerelease ? ' · Pre-release' : ''}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {new Date(rel.createdAt).toLocaleString()} · {rel.assets.length} assets
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteRelease(rel)}
                    className="inline-flex min-h-[32px] items-center rounded-lg border border-rose-200 px-2.5 text-rose-600 hover:bg-rose-50 dark:border-rose-900/60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {rel.body && <p className="mt-2 whitespace-pre-wrap text-slate-600 dark:text-slate-300">{rel.body}</p>}

                {rel.assets.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    {rel.assets.map((as) => (
                      <div key={as.id} className="flex items-center justify-between gap-2">
                        <span className="font-mono text-slate-800 dark:text-slate-200">
                          {as.name} ({(as.size / (1024 * 1024)).toFixed(2)} MB · {as.downloadCount} downloads)
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleDownloadAsset(as.id, as.name)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-teal-700 px-3 font-medium text-white hover:bg-teal-800"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>{lang === 'ar' ? 'تنزيل' : 'Download'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {releases.length >= 2 && (() => {
          const rA = releases.find((r) => r.id === compareRelA) || releases[0];
          const rB = releases.find((r) => r.id === compareRelB) || releases[1];
          const sizeA = rA.assets.filter((a) => /\.apk$/i.test(a.name)).reduce((s, a) => s + a.size, 0);
          const sizeB = rB.assets.filter((a) => /\.apk$/i.test(a.name)).reduce((s, a) => s + a.size, 0);
          const diffBytes = sizeA - sizeB;
          return (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/40">
              <div className="font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'مقارنة ملفات APK بين إصدارين' : 'Compare Release APK Builds'}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  value={rA.id}
                  onChange={(e) => setCompareRelA(Number(e.target.value))}
                  className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 font-mono dark:border-slate-700 dark:bg-slate-900"
                >
                  {releases.map((r) => (
                    <option key={r.id} value={r.id}>{r.tagName}</option>
                  ))}
                </select>
                <span>vs</span>
                <select
                  value={rB.id}
                  onChange={(e) => setCompareRelB(Number(e.target.value))}
                  className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 font-mono dark:border-slate-700 dark:bg-slate-900"
                >
                  {releases.map((r) => (
                    <option key={r.id} value={r.id}>{r.tagName}</option>
                  ))}
                </select>
                <span className="font-mono text-slate-600 dark:text-slate-300">
                  {rA.tagName}: {(sizeA / (1024 * 1024)).toFixed(2)} MB · {rB.tagName}: {(sizeB / (1024 * 1024)).toFixed(2)} MB
                  {sizeA > 0 && sizeB > 0 ? ` (Δ ${diffBytes >= 0 ? '+' : ''}${(diffBytes / 1024).toFixed(1)} KB)` : ''}
                </span>
              </div>
            </div>
          );
        })()}
      </section>

      {confirmDeleteRelease && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl dark:border-rose-900/60 dark:bg-slate-900">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? `تأكيد حذف الإصدار ${confirmDeleteRelease.tagName}` : `Confirm Delete Release ${confirmDeleteRelease.tagName}`}
            </h3>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteRelease(null)}
                className="min-h-[38px] rounded-xl border border-slate-200 px-4 text-xs dark:border-slate-700"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteRelease()}
                className="min-h-[38px] rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white"
              >
                {lang === 'ar' ? 'حذف الإصدار' : 'Delete Release'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
