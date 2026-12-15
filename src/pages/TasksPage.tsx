import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cpu,
  Layers,
  RotateCcw,
  StopCircle,
  Trash2,
} from 'lucide-react';
import { useTaskStore, taskManager } from '@/src/tasks/TaskManager';
import { progressManager } from '@/src/realtime/ProgressManager';
import { getTaskKindLabel } from '@/src/tasks/TaskRegistry';
import { useAppStore } from '@/src/stores/useAppStore';
import { t } from '@/src/utils/i18n';

export function TasksPage() {
  const lang = useAppStore((s) => s.settings.language);
  const tasks = useTaskStore((s) => s.tasks);
  const [filter, setFilter] = useState<'all' | 'running' | 'completed' | 'failed' | 'cancelled'>('all');
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);

  const filteredTasks = useMemo(() => {
    if (filter === 'all') return tasks;
    return tasks.filter((t) => t.status === filter);
  }, [tasks, filter]);

  const runningCount = tasks.filter((t) => t.status === 'running' || t.status === 'queued').length;

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                {t(lang, 'tasksMonitor')}
              </h1>
              {runningCount > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-teal-600" />
                  <span>
                    {runningCount} {lang === 'ar' ? 'جارية' : 'running'}
                  </span>
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {t(lang, 'tasksSubtitle')}
            </p>
          </div>

          <button
            type="button"
            onClick={() => useTaskStore.getState().clearFinished()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Trash2 className="h-3.5 w-3.5 text-slate-400" />
            <span>{t(lang, 'clearCompletedTasks')}</span>
          </button>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
          {(
            [
              ['all', lang === 'ar' ? 'الكل' : 'All'],
              ['running', t(lang, 'taskRunning')],
              ['completed', t(lang, 'taskCompleted')],
              ['failed', t(lang, 'taskFailed')],
              ['cancelled', t(lang, 'taskCancelled')],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                filter === key
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Task Cards List */}
        {filteredTasks.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
            {t(lang, 'noTasksYet')}
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredTasks.map((task) => {
              const isExpanded = expandedTaskId === task.taskId;
              const elapsed = progressManager.computeElapsedMs(task);
              const remaining = task.estimatedRemainingMs;
              const kindLabel = getTaskKindLabel(task.kind, lang);

              const statusBadge =
                task.status === 'running' ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-teal-600" />
                    <span>{t(lang, 'taskRunning')}</span>
                  </span>
                ) : task.status === 'completed' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{t(lang, 'taskCompleted')}</span>
                  </span>
                ) : task.status === 'failed' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400">
                    <AlertCircle className="h-3.5 w-3.5" />
                    <span>{t(lang, 'taskFailed')}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <StopCircle className="h-3.5 w-3.5" />
                    <span>{t(lang, 'taskCancelled')}</span>
                  </span>
                );

              return (
                <div
                  key={task.taskId}
                  className="rounded-2xl border border-slate-200 bg-white p-4.5 dark:border-slate-800 dark:bg-slate-900/80"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
                          {task.name}
                        </h3>
                        {statusBadge}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                          ID: {task.taskId.slice(0, 8)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{kindLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Cpu className="h-3 w-3" />
                          <span>{task.deviceName}</span>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {task.status === 'running' && task.cancellable && (
                        <button
                          type="button"
                          onClick={() => void taskManager.cancelTask(task.taskId)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                        >
                          <StopCircle className="h-3.5 w-3.5" />
                          <span>{t(lang, 'stop')}</span>
                        </button>
                      )}

                      {task.status === 'failed' && useTaskStore.getState().hasRetryHandler(task.taskId) && (
                        <button
                          type="button"
                          onClick={() => void taskManager.retryTask(task.taskId)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{t(lang, 'retryTask')}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setExpandedTaskId(isExpanded ? null : task.taskId)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span>{isExpanded ? (lang === 'ar' ? 'إخفاء التفاصيل' : 'Hide') : (lang === 'ar' ? 'عرض التفاصيل' : 'Details')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Real Deterministic Progress Bar (strictly when percent is not null) */}
                  {task.progressPercent !== null && (
                    <div className="mt-3.5 space-y-1">
                      <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                        <span dir="auto">{task.currentStageLabel || kindLabel}</span>
                        <span className="tabular-nums font-mono font-semibold text-teal-700 dark:text-teal-400">
                          {task.progressPercent}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full bg-teal-600 transition-all duration-300 dark:bg-teal-500"
                          style={{ width: `${task.progressPercent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Stage Timeline */}
                  {task.steps.length > 0 && (
                    <div className="mt-3.5 flex flex-wrap items-center gap-2">
                      {task.steps.map((st, sIdx) => {
                        const isStepDone = st.status === 'completed';
                        const isStepRunning = st.status === 'running';
                        const isStepFailed = st.status === 'failed';
                        return (
                          <div
                            key={st.id || sIdx}
                            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition-colors ${
                              isStepDone
                                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : isStepRunning
                                  ? 'bg-teal-50 font-medium text-teal-900 ring-1 ring-teal-600/30 dark:bg-teal-950/60 dark:text-teal-200'
                                  : isStepFailed
                                    ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            <span className="tabular-nums text-[11px] font-semibold opacity-70">
                              {sIdx + 1}
                            </span>
                            <span dir="auto">{st.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Duration row */}
                  <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3 w-3" />
                      <span>{t(lang, 'elapsedTime')}:</span>
                      <span className="tabular-nums font-mono text-slate-700 dark:text-slate-300">
                        {progressManager.formatDuration(elapsed, lang)}
                      </span>
                    </span>

                    {remaining !== null && (
                      <span className="inline-flex items-center gap-1.5">
                        <span>{t(lang, 'remainingTime')}:</span>
                        <span className="tabular-nums font-mono text-teal-700 dark:text-teal-400">
                          ~{progressManager.formatDuration(remaining, lang)}
                        </span>
                      </span>
                    )}

                    {task.error && (
                      <span className="text-rose-600 dark:text-rose-400" dir="auto">
                        {task.error}
                      </span>
                    )}
                  </div>

                  {/* Expanded Event Log */}
                  {isExpanded && (
                    <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {t(lang, 'eventsLog')}
                      </div>
                      <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl bg-slate-50 p-3 font-mono text-xs leading-5 text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                        {task.events.length === 0 ? (
                          <div>{lang === 'ar' ? 'لا توجد أحداث مسجلة' : 'No events logged.'}</div>
                        ) : (
                          task.events.map((evt, eIdx) => (
                            <div key={eIdx} className="flex gap-2">
                              <span className="tabular-nums text-slate-400">
                                {new Date(evt.timestamp).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-US')}
                              </span>
                              <span
                                className={
                                  evt.level === 'error'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : evt.level === 'success'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : evt.level === 'warning'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-slate-700 dark:text-slate-300'
                                }
                                dir="auto"
                              >
                                {evt.message}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
