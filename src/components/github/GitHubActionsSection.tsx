import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileCode2,
  Loader2,
  PackageCheck,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { useGitHubStore } from '@/src/stores/useGitHubStore';
import {
  GitHubActivityService,
  GitHubArtifactService,
  GitHubBranchService,
  GitHubContentsService,
  GitHubJobService,
  GitHubLogsService,
  GitHubWorkflowRunService,
  GitHubWorkflowService,
  parseWorkflowDispatchInputs,
} from '@/src/services/github/services';
import type {
  GitHubArtifact,
  GitHubBranch,
  GitHubLogsBundle,
  GitHubWorkflow,
  GitHubWorkflowInputSpec,
  GitHubWorkflowJob,
  GitHubWorkflowRun,
} from '@/src/services/github/types';
import { saveBlobToSafOrDownloads } from '@/src/services/androidStorageBridge';
import { notificationManager } from '@/src/notifications/NotificationManager';

function formatDuration(start?: string, end?: string): string {
  if (!start) return '-';
  const s = Date.parse(start);
  const e = end ? Date.parse(end) : Date.now();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return '-';
  const sec = Math.floor((e - s) / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  return `${min}m ${sec % 60}s`;
}

export function GitHubActionsSection() {
  const lang = useAppStore((s) => s.settings.language);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const setActivePage = useAppStore((s) => s.setActivePage);

  const {
    selectedRepo,
    selectedBranch,
    selectedWorkflowId,
    selectedRunId,
    selectedSafFolder,
    setSelectedWorkflowId,
    setSelectedRunId,
    setActiveSection,
  } = useGitHubStore();

  const [workflows, setWorkflows] = useState<GitHubWorkflow[]>([]);
  const [branches, setBranches] = useState<GitHubBranch[]>([]);
  const [runs, setRuns] = useState<GitHubWorkflowRun[]>([]);
  const [jobs, setJobs] = useState<GitHubWorkflowJob[]>([]);
  const [logsBundle, setLogsBundle] = useState<GitHubLogsBundle | null>(null);
  const [latestSuccess, setLatestSuccess] = useState<{
    run: GitHubWorkflowRun | null;
    artifacts: GitHubArtifact[];
  } | null>(null);

  // Filters & Auto-refresh
  const [filterBranch, setFilterBranch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterEvent, setFilterEvent] = useState('');
  const [autoPoll, setAutoPoll] = useState(false);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logSearch, setLogSearch] = useState('');

  // Workflow YAML & Dispatch modal
  const [dispatchTarget, setDispatchTarget] = useState<GitHubWorkflow | null>(null);
  const [dispatchRef, setDispatchRef] = useState(selectedBranch || 'main');
  const [dispatchInputsSpec, setDispatchInputsSpec] = useState<GitHubWorkflowInputSpec[]>([]);
  const [dispatchValues, setDispatchValues] = useState<Record<string, string>>({});
  const [dispatchYamlPreview, setDispatchYamlPreview] = useState<string>('');
  const [dispatching, setDispatching] = useState(false);

  const refreshWorkflowsAndRuns = async () => {
    if (!selectedRepo) return;
    setLoadingRuns(true);
    try {
      const [wfList, brList, runList] = await Promise.all([
        GitHubWorkflowService.listWorkflows(selectedRepo.fullName),
        GitHubBranchService.listBranches(selectedRepo.fullName),
        GitHubWorkflowRunService.listRuns({
          repoFullName: selectedRepo.fullName,
          workflowId: selectedWorkflowId ?? undefined,
          branch: filterBranch || undefined,
          status: filterStatus || undefined,
          event: filterEvent || undefined,
          perPage: 25,
        }),
      ]);
      setWorkflows(wfList);
      setBranches(brList);
      setRuns(runList);
    } finally {
      setLoadingRuns(false);
    }
  };

  useEffect(() => {
    setJobs([]);
    setLogsBundle(null);
    setLatestSuccess(null);
    if (selectedRepo) {
      setDispatchRef(selectedBranch || selectedRepo.defaultBranch || 'main');
      void refreshWorkflowsAndRuns();
    }
  }, [selectedRepo?.fullName, selectedWorkflowId, filterBranch, filterStatus, filterEvent]);

  useEffect(() => {
    if (!autoPoll || !selectedRepo) return;
    const timer = window.setInterval(() => {
      void refreshWorkflowsAndRuns();
      if (selectedRunId) {
        void GitHubJobService.listRunJobs(selectedRepo.fullName, selectedRunId).then(setJobs);
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [autoPoll, selectedRepo?.fullName, selectedRunId]);

  const handleSelectRun = async (run: GitHubWorkflowRun) => {
    if (!selectedRepo) return;
    setSelectedRunId(run.id);
    setLogsBundle(null);
    const list = await GitHubJobService.listRunJobs(selectedRepo.fullName, run.id);
    setJobs(list);
  };

  const handleOpenDispatchModal = async (wf: GitHubWorkflow) => {
    if (!selectedRepo) return;
    setDispatchTarget(wf);
    setDispatchYamlPreview('');
    setDispatchInputsSpec([]);
    setDispatchValues({});
    const read = await GitHubContentsService.readFile(selectedRepo.fullName, wf.path, selectedBranch);
    if (read.ok && read.file) {
      setDispatchYamlPreview(read.file.content);
      const parsed = parseWorkflowDispatchInputs(read.file.content);
      setDispatchInputsSpec(parsed.inputs);
      const defaults: Record<string, string> = {};
      for (const inp of parsed.inputs) {
        if (inp.defaultValue !== undefined) defaults[inp.name] = inp.defaultValue;
        else if (inp.type === 'boolean') defaults[inp.name] = 'false';
        else if (inp.options?.length) defaults[inp.name] = inp.options[0];
        else defaults[inp.name] = '';
      }
      setDispatchValues(defaults);
    }
  };

  const handleConfirmDispatch = async () => {
    if (!selectedRepo || !dispatchTarget) return;
    for (const spec of dispatchInputsSpec) {
      if (spec.required && !String(dispatchValues[spec.name] || '').trim()) {
        notificationManager.notify({
          level: 'warning',
          title: lang === 'ar' ? `الحقل "${spec.name}" مطلوب` : `Input "${spec.name}" is required`,
        });
        return;
      }
    }
    setDispatching(true);
    const act = GitHubActivityService.start({
      operation: `Dispatch ${dispatchTarget.name}`,
      repository: selectedRepo.fullName,
      workflow: dispatchTarget.path,
    });
    const res = await GitHubWorkflowService.triggerWorkflowDispatch({
      repoFullName: selectedRepo.fullName,
      workflowId: dispatchTarget.id,
      ref: dispatchRef,
      inputs: dispatchValues,
    });
    setDispatching(false);
    if (res.ok) {
      GitHubActivityService.update(act.id, { status: 'completed', completedAt: Date.now() });
      setDispatchTarget(null);
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم تشغيل ${dispatchTarget.name}` : `Dispatched ${dispatchTarget.name}`,
      });
      setTimeout(() => void refreshWorkflowsAndRuns(), 1800);
    } else {
      GitHubActivityService.update(act.id, { status: 'failed', error: res.error });
      notificationManager.notify({ level: 'error', title: res.error || 'Dispatch failed' });
    }
  };

  const handleToggleWorkflow = async (wf: GitHubWorkflow) => {
    if (!selectedRepo) return;
    const enable = wf.state !== 'active';
    const res = await GitHubWorkflowService.setWorkflowEnabled(selectedRepo.fullName, wf.id, enable);
    if (res.ok) {
      notificationManager.notify({
        level: 'success',
        title: enable
          ? lang === 'ar'
            ? `تم تفعيل ${wf.name}`
            : `Enabled ${wf.name}`
          : lang === 'ar'
          ? `تم تعطيل ${wf.name}`
          : `Disabled ${wf.name}`,
      });
      await refreshWorkflowsAndRuns();
    } else {
      notificationManager.notify({ level: 'error', title: res.error || 'Workflow state toggle failed' });
    }
  };

  const handleRunAction = async (run: GitHubWorkflowRun, mode: 'cancel' | 'rerun' | 'rerun-failed') => {
    if (!selectedRepo) return;
    const act = GitHubActivityService.start({
      operation: `${mode} Run #${run.runNumber}`,
      repository: selectedRepo.fullName,
      runId: run.id,
    });
    const res =
      mode === 'cancel'
        ? await GitHubWorkflowRunService.cancelRun(selectedRepo.fullName, run.id)
        : await GitHubWorkflowRunService.rerunRun(selectedRepo.fullName, run.id, mode === 'rerun-failed');
    if (res.ok) {
      GitHubActivityService.update(act.id, { status: 'completed', completedAt: Date.now() });
      notificationManager.notify({
        level: 'success',
        title: lang === 'ar' ? `تم تنفيذ ${mode} للتشغيل #${run.runNumber}` : `${mode} succeeded for #${run.runNumber}`,
      });
      await refreshWorkflowsAndRuns();
    } else {
      GitHubActivityService.update(act.id, { status: 'failed', error: res.error });
      notificationManager.notify({ level: 'error', title: res.error || `${mode} failed` });
    }
  };

  const handleLoadLogs = async (opts: { runId?: number; jobId?: number }) => {
    if (!selectedRepo) return;
    setLoadingLogs(true);
    try {
      const bundle = await GitHubLogsService.fetchRunOrJobLogs({
        repoFullName: selectedRepo.fullName,
        runId: opts.runId,
        jobId: opts.jobId,
      });
      setLogsBundle(bundle);
    } catch (err) {
      notificationManager.notify({
        level: 'error',
        title: err instanceof Error ? err.message : 'Failed to fetch logs',
      });
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleFindLatestSuccessfulBuild = async () => {
    if (!selectedRepo) return;
    const found = await GitHubArtifactService.findLatestSuccessfulBuild({
      repoFullName: selectedRepo.fullName,
      workflowId: selectedWorkflowId ?? undefined,
    });
    setLatestSuccess(found);
    if (!found.run) {
      notificationManager.notify({
        level: 'warning',
        title: lang === 'ar' ? 'لا يوجد بناء ناجح مسجل بعد' : 'No successful workflow run found yet',
      });
    }
  };

  const handleSendToAgentFix = async () => {
    if (!selectedRepo || !selectedRunId) return;
    const summary = logsBundle?.diagnosis.issues
      .map((i) => `- [${i.category}] ${i.title}: ${i.rootCause} (${i.location})`)
      .join('\n');
    const prompt =
      lang === 'ar'
        ? `افحص فشل GitHub Actions Run #${selectedRunId} في المستودع ${selectedRepo.fullName}، واقرأ السجلات والملفات المتأثرة ثم حضّر رقعة إصلاح للموافقة:\n${summary || ''}`
        : `Diagnose failed GitHub Actions Run #${selectedRunId} in ${selectedRepo.fullName}, inspect logs and source files, and prepare a patch for approval:\n${summary || ''}`;
    setActivePage('chat');
    await sendMessage(prompt);
  };

  const filteredLogLines = useMemo(() => {
    if (!logsBundle) return [];
    const lines = logsBundle.rawText.split(/\r?\n/);
    const q = logSearch.trim().toLowerCase();
    if (!q) return lines.slice(-500);
    return lines.filter((l) => l.toLowerCase().includes(q)).slice(0, 500);
  }, [logSearch, logsBundle]);

  if (!selectedRepo) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
        {lang === 'ar' ? 'اختر مستودعاً أولاً للتحكم في GitHub Actions.' : 'Select a repository first.'}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* LATEST SUCCESSFUL BUILD Shortcut Banner */}
      <section className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4 dark:border-teal-900/60 dark:bg-teal-950/30">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-teal-900 dark:text-teal-200">
              <PackageCheck className="h-4 w-4" />
              <span>
                {lang === 'ar'
                  ? 'أحدث بناء ناجح (LATEST SUCCESSFUL BUILD)'
                  : 'LATEST SUCCESSFUL BUILD'}
              </span>
            </h2>
            <p className="mt-0.5 text-xs text-teal-800/80 dark:text-teal-300/80">
              {lang === 'ar'
                ? 'اعثر فوراً على آخر Run ناجح ومعه ملفات البناء (Artifacts / APK) الجاهزة للتنزيل.'
                : 'Locate the most recent successful run and its downloadable build artifacts in one step.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleFindLatestSuccessfulBuild()}
              className="min-h-[40px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
            >
              {lang === 'ar' ? 'جلب آخر بناء ناجح' : 'Find Latest Successful'}
            </button>
          </div>
        </div>

        {latestSuccess?.run && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-white p-3 text-xs dark:border-teal-900 dark:bg-slate-900">
            <div>
              <div className="font-semibold text-slate-900 dark:text-white">
                {latestSuccess.run.name} · #{latestSuccess.run.runNumber} (ID {latestSuccess.run.id})
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                {latestSuccess.run.headBranch} · {latestSuccess.artifacts.length}{' '}
                {lang === 'ar' ? 'ملفات Artifacts' : 'artifacts'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedRunId(latestSuccess.run!.id);
                setActiveSection('artifacts');
              }}
              className="min-h-[38px] rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              {lang === 'ar' ? 'فتح وتنزيل الـ APK / Artifacts' : 'Open & Download Artifacts'}
            </button>
          </div>
        )}
      </section>

      {/* Workflows List */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'مسارات العمل (Workflows)' : 'Workflows'}
          </h3>
          <div className="flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={autoPoll}
                onChange={(e) => setAutoPoll(e.target.checked)}
              />
              <span>{lang === 'ar' ? 'تحديث تلقائي' : 'Auto-poll (8s)'}</span>
            </label>
            <button
              type="button"
              onClick={() => void refreshWorkflowsAndRuns()}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingRuns ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="mt-3 space-y-2">
          {workflows.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar' ? 'لا توجد ملفات Workflows في هذا المستودع.' : 'No workflows found in this repository.'}
            </p>
          ) : (
            workflows.map((wf) => {
              const selected = selectedWorkflowId === wf.id;
              return (
                <div
                  key={wf.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs ${
                    selected
                      ? 'border-teal-600 bg-teal-50/50 dark:border-teal-500 dark:bg-teal-950/30'
                      : 'border-slate-100 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedWorkflowId(selected ? null : wf.id)}
                    className="text-start"
                  >
                    <div className="font-semibold text-slate-900 dark:text-white">{wf.name}</div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {wf.path} · {wf.state}
                    </div>
                  </button>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleOpenDispatchModal(wf)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-teal-700 px-3 font-medium text-white hover:bg-teal-800 dark:bg-teal-600"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{lang === 'ar' ? 'تشغيل يدوي' : 'Run'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleWorkflow(wf)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Power className="h-3.5 w-3.5" />
                      <span>{wf.state === 'active' ? (lang === 'ar' ? 'تعطيل' : 'Disable') : (lang === 'ar' ? 'تفعيل' : 'Enable')}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Runs Filter & List */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="me-auto text-sm font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'التشغيلات (Workflow Runs)' : 'Workflow Runs'}
          </h3>
          <select
            value={filterBranch}
            onChange={(e) => setFilterBranch(e.target.value)}
            className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">{lang === 'ar' ? 'كل الفروع' : 'All branches'}</option>
            {branches.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">{lang === 'ar' ? 'كل الحالات' : 'All statuses'}</option>
            <option value="success">success</option>
            <option value="failure">failure</option>
            <option value="in_progress">in_progress</option>
            <option value="queued">queued</option>
            <option value="cancelled">cancelled</option>
          </select>
          <select
            value={filterEvent}
            onChange={(e) => setFilterEvent(e.target.value)}
            className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">{lang === 'ar' ? 'كل الأحداث' : 'All events'}</option>
            <option value="push">push</option>
            <option value="workflow_dispatch">workflow_dispatch</option>
            <option value="pull_request">pull_request</option>
          </select>
        </div>

        <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {runs.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              {lang === 'ar' ? 'لا توجد تشغيلات مطابقة.' : 'No workflow runs match current filters.'}
            </p>
          ) : (
            runs.map((run) => {
              const isSelected = selectedRunId === run.id;
              const isFailed = run.conclusion === 'failure' || run.conclusion === 'timed_out';
              const isSuccess = run.conclusion === 'success';
              const isRunning = run.status === 'in_progress' || run.status === 'queued' || run.status === 'waiting';

              return (
                <div
                  key={run.id}
                  className={`flex flex-wrap items-center justify-between gap-2 py-3 text-xs ${
                    isSelected ? 'bg-teal-50/40 px-2 rounded-xl dark:bg-teal-950/25' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleSelectRun(run)}
                    className="min-w-0 flex-1 text-start"
                  >
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                      {isSuccess ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      ) : isFailed ? (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      ) : isRunning ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-600" />
                      ) : (
                        <Clock className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <span className="truncate">
                        {run.name} #{run.runNumber}
                      </span>
                      <span className="font-mono text-[11px] font-normal text-slate-400">
                        ({run.conclusion || run.status})
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {[
                        run.headBranch,
                        run.headSha.slice(0, 7),
                        run.event,
                        run.actorLogin ? `@${run.actorLogin}` : null,
                        formatDuration(run.runStartedAt || run.createdAt, run.status === 'completed' ? run.updatedAt : undefined),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isRunning && (
                      <button
                        type="button"
                        onClick={() => void handleRunAction(run, 'cancel')}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-rose-200 px-2.5 text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300"
                      >
                        <Square className="h-3 w-3" />
                        <span>{lang === 'ar' ? 'إيقاف' : 'Cancel'}</span>
                      </button>
                    )}
                    {isFailed && (
                      <button
                        type="button"
                        onClick={() => void handleRunAction(run, 'rerun-failed')}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-200 px-2.5 text-amber-800 hover:bg-amber-50 dark:border-amber-900/60 dark:text-amber-300"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>{lang === 'ar' ? 'إعادة الفاشلة' : 'Re-run failed'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleRunAction(run, 'rerun')}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{lang === 'ar' ? 'إعادة الكل' : 'Re-run'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRunId(run.id);
                        setActiveSection('artifacts');
                      }}
                      className="min-h-[34px] rounded-lg border border-teal-200 bg-teal-50 px-2.5 font-medium text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-300"
                    >
                      Artifacts
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Selected Run Jobs & Steps + Logs */}
      {selectedRunId && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? `تفاصيل المهام والسجلات — Run #${selectedRunId}` : `Jobs, Steps & Logs — Run #${selectedRunId}`}
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleLoadLogs({ runId: selectedRunId })}
                disabled={loadingLogs}
                className="min-h-[38px] rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45"
              >
                {loadingLogs ? '...' : lang === 'ar' ? 'جلب وتحليل السجلات كاملة' : 'Fetch & Diagnose Run Logs'}
              </button>
              <button
                type="button"
                onClick={() => void handleSendToAgentFix()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
              >
                <Bot className="h-4 w-4" />
                <span>{lang === 'ar' ? 'تشخيص وإصلاح بالذكاء الاصطناعي' : 'AI Diagnose & Prepare Fix'}</span>
              </button>
            </div>
          </div>

          <div className="mt-3 space-y-3">
            {jobs.map((job) => (
              <div key={job.id} className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-white">{job.name}</span>
                    <span className="ms-2 text-slate-500 dark:text-slate-400">
                      {job.conclusion || job.status} · {formatDuration(job.startedAt, job.completedAt)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLoadLogs({ jobId: job.id })}
                    className="min-h-[32px] rounded-lg border border-slate-200 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    {lang === 'ar' ? 'سجل هذه المهمة' : 'Job Logs'}
                  </button>
                </div>

                <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                  {job.steps.map((st) => (
                    <div
                      key={st.number}
                      className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${
                        st.conclusion === 'failure'
                          ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                          : st.conclusion === 'skipped'
                          ? 'text-slate-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="truncate">
                        {st.number}. {st.name}
                      </span>
                      <span className="shrink-0 font-mono text-[11px]">
                        {st.conclusion || st.status} · {formatDuration(st.startedAt, st.completedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Logs + Diagnosis Viewer */}
          {logsBundle && (
            <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              {logsBundle.diagnosis.issues.length > 0 && (
                <div className="space-y-2">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-400">
                    <AlertTriangle className="h-4 w-4" />
                    <span>
                      {lang === 'ar'
                        ? `التشخيص التلقائي للأخطاء (${logsBundle.diagnosis.issues.length})`
                        : `Automated Error Diagnosis (${logsBundle.diagnosis.issues.length})`}
                    </span>
                  </h4>
                  {logsBundle.diagnosis.issues.map((iss) => (
                    <div
                      key={iss.id}
                      className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-xs dark:border-rose-900/60 dark:bg-rose-950/30"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-rose-900 dark:text-rose-200">
                        <span>{iss.title}</span>
                        <span className="font-mono text-[11px]">
                          {iss.category} · confidence: {iss.confidence} · risk: {iss.riskAssessment}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {iss.location}
                      </div>
                      <p className="mt-1 text-slate-800 dark:text-slate-200">{iss.suggestedSolution}</p>
                      <pre dir="ltr" className="mt-2 max-h-32 overflow-auto rounded-lg bg-slate-950 p-2 font-mono text-[11px] text-rose-200">
                        {iss.logExcerpt}
                      </pre>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 start-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder={lang === 'ar' ? 'بحث داخل السجل (error, failed, TS...)' : 'Filter log lines...'}
                    className="min-h-[38px] w-full rounded-xl border border-slate-200 bg-slate-50 ps-8 pe-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Errors: {logsBundle.diagnosis.errorLinesCount} · Warnings: {logsBundle.diagnosis.warningLinesCount}
                </span>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(logsBundle.rawText)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs dark:border-slate-700"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'نسخ' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void saveBlobToSafOrDownloads({
                      blob: new Blob([logsBundle.rawText], { type: 'text/plain;charset=utf-8' }),
                      filename: `run-${selectedRunId}.log`,
                      folder: selectedSafFolder,
                    })
                  }
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs dark:border-slate-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'حفظ السجل' : 'Download Log'}</span>
                </button>
              </div>

              <pre
                dir="ltr"
                className="max-h-96 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100"
              >
                {filteredLogLines.map((line, idx) => {
                  const errLine = /\b(error|failed|exception|fatal)\b/i.test(line);
                  const warnLine = !errLine && /\bwarn(ing)?\b/i.test(line);
                  return (
                    <div
                      key={idx}
                      className={errLine ? 'text-rose-400 font-semibold' : warnLine ? 'text-amber-300' : undefined}
                    >
                      {line}
                    </div>
                  );
                })}
              </pre>
            </div>
          )}
        </section>
      )}

      {/* Workflow Dispatch Confirmation & Inputs Modal */}
      {dispatchTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? `تشغيل: ${dispatchTarget.name}` : `Dispatch: ${dispatchTarget.name}`}
              </h3>
              <p className="font-mono text-[11px] text-slate-500">{dispatchTarget.path}</p>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
              <div>
                <label className="font-medium text-slate-700 dark:text-slate-300">
                  {lang === 'ar' ? 'الفرع / المرجع (ref)' : 'Branch / Ref'}
                </label>
                <select
                  value={dispatchRef}
                  onChange={(e) => setDispatchRef(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono dark:border-slate-700 dark:bg-slate-800"
                >
                  {branches.map((b) => (
                    <option key={b.name} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              {dispatchInputsSpec.map((inp) => (
                <div key={inp.name}>
                  <label className="font-medium text-slate-700 dark:text-slate-300">
                    {inp.name} {inp.required ? '*' : ''}
                    {inp.description ? ` — ${inp.description}` : ''}
                  </label>
                  {inp.type === 'boolean' ? (
                    <div className="mt-1">
                      <input
                        type="checkbox"
                        checked={dispatchValues[inp.name] === 'true'}
                        onChange={(e) =>
                          setDispatchValues((prev) => ({
                            ...prev,
                            [inp.name]: e.target.checked ? 'true' : 'false',
                          }))
                        }
                      />
                    </div>
                  ) : inp.type === 'choice' && inp.options?.length ? (
                    <select
                      value={dispatchValues[inp.name] ?? ''}
                      onChange={(e) =>
                        setDispatchValues((prev) => ({ ...prev, [inp.name]: e.target.value }))
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {inp.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={inp.type === 'number' ? 'number' : 'text'}
                      value={dispatchValues[inp.name] ?? ''}
                      onChange={(e) =>
                        setDispatchValues((prev) => ({ ...prev, [inp.name]: e.target.value }))
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-slate-700 dark:bg-slate-800"
                    />
                  )}
                </div>
              ))}

              {dispatchYamlPreview && (
                <details className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                  <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                    <FileCode2 className="h-3.5 w-3.5" />
                    <span>{lang === 'ar' ? 'معاينة ملف YAML' : 'Preview Workflow YAML'}</span>
                  </summary>
                  <pre dir="ltr" className="mt-2 max-h-48 overflow-auto rounded-lg bg-slate-950 p-2 font-mono text-[11px] text-slate-100">
                    {dispatchYamlPreview}
                  </pre>
                </details>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDispatchTarget(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDispatch()}
                disabled={dispatching}
                className="min-h-[40px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45"
              >
                {dispatching ? '...' : lang === 'ar' ? 'تأكيد وتشغيل Workflow' : 'Confirm & Trigger'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
