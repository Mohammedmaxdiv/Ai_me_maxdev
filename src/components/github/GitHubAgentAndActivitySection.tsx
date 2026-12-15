import { useState } from 'react';
import { Activity, Bot, CheckCircle2, Loader2, ShieldAlert, Sparkles, Trash2, XCircle } from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { useGitHubStore } from '@/src/stores/useGitHubStore';
import { GitHubActivityService } from '@/src/services/github/services';

interface GitHubAgentAndActivitySectionProps {
  mode: 'agent' | 'activity';
}

export function GitHubAgentAndActivitySection({ mode }: GitHubAgentAndActivitySectionProps) {
  const lang = useAppStore((s) => s.settings.language);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const setActivePage = useAppStore((s) => s.setActivePage);
  const { selectedRepo, selectedBranch, selectedRunId, activity } = useGitHubStore();
  const [customPrompt, setCustomPrompt] = useState('');

  const launchAgentPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean) return;
    setActivePage('chat');
    await sendMessage(clean);
  };

  if (mode === 'agent') {
    const repoLabel = selectedRepo?.fullName || (lang === 'ar' ? 'المستودع المحدد' : 'active repository');
    const presets = [
      {
        title: lang === 'ar' ? 'تشخيص آخر بناء فاشل وتحضير الإصلاح' : 'Diagnose Latest Failed Build & Prepare Fix',
        prompt:
          lang === 'ar'
            ? `افحص أحدث تشغيل فاشل في ${repoLabel}${selectedRunId ? ` (أو Run #${selectedRunId})` : ''}، واجلب السجلات وحلل سبب الفشل بدقة، ثم حضّر رقعة التعديل للمراجعة والموافقة.`
            : `Inspect the latest failed GitHub Actions run in ${repoLabel}${selectedRunId ? ` (or Run #${selectedRunId})` : ''}, read logs & affected files, explain the root cause, and prepare a patch for approval.`,
      },
      {
        title: lang === 'ar' ? 'مراجعة شاملة للمشروع والاعتماديات (Gradle / Vite / TS)' : 'Full Project & Dependency Audit',
        prompt:
          lang === 'ar'
            ? `نفذ فحصاً شاملاً للمستودع ${repoLabel} على الفرع ${selectedBranch} باستخدام github_project_audit وتأكد من توافق الاعتماديات وإعدادات Android APK.`
            : `Run github_project_audit on ${repoLabel} branch ${selectedBranch} and inspect dependencies, Vite/TypeScript config, and Android APK workflow readiness.`,
      },
      {
        title: lang === 'ar' ? 'جلب وتنزيل أحدث APK ناجح' : 'Find & Download Latest Successful APK',
        prompt:
          lang === 'ar'
            ? `ابحث عن أحدث تشغيل ناجح في ${repoLabel} وجلب ملفات الـ Artifacts ثم استخرج ملف الـ APK كزر تحميل مباشر.`
            : `Find the latest successful workflow run in ${repoLabel}, inspect its artifacts, and extract any APK file with a direct download card.`,
      },
      {
        title: lang === 'ar' ? 'مراجعة طلبات السحب والمشاكل المفتوحة' : 'Review Open PRs & Issues',
        prompt:
          lang === 'ar'
            ? `اعرض طلبات السحب والمشاكل المفتوحة في ${repoLabel} ولخّص الأولويات والمخاطر.`
            : `List open Pull Requests and Issues in ${repoLabel} and summarize priorities and potential risks.`,
      },
    ];

    return (
      <div className="space-y-4">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Bot className="h-5 w-5 text-teal-600 dark:text-teal-400" />
            <span>{lang === 'ar' ? 'وكيل تطوير GitHub الذكي (AI Agent)' : 'AI GitHub Development Agent'}</span>
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {lang === 'ar'
              ? 'يتصل الوكيل مباشرة بأدوات GitHub الحقيقية (فحص الشيفرة، قراءة السجلات، تشخيص Gradle/Vite/TS، استخراج APK، وتحضير الرقع).'
              : 'Uses real authenticated GitHub tools to inspect code, diagnose build logs, prepare unified diffs, and extract downloadable APKs.'}
          </p>

          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {lang === 'ar'
                ? 'حماية صارمة: لن يقوم الذكاء الاصطناعي بتنفيذ Commit أو Push أو تشغيل Workflow أو دمج PR إلا بعد عرض التغييرات وموافقتك الصريحة.'
                : 'Safety guard: AI never commits, pushes, triggers workflows, or merges PRs without showing diffs and receiving your explicit confirmation.'}
            </span>
          </div>

          <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {presets.map((p) => (
              <button
                key={p.title}
                type="button"
                disabled={!selectedRepo}
                onClick={() => void launchAgentPrompt(p.prompt)}
                className="flex flex-col items-start rounded-xl border border-slate-200 p-3.5 text-start transition hover:border-teal-600 hover:bg-teal-50/40 disabled:opacity-45 dark:border-slate-800 dark:hover:border-teal-500 dark:hover:bg-teal-950/30"
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                  <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  {p.title}
                </span>
                <span className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {p.prompt}
                </span>
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <input
              type="text"
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'اطلب من الوكيل أي مهمة برمجية على المستودع المحدد...'
                  : 'Ask the AI agent to inspect, diagnose, or prepare a patch...'
              }
              className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <button
              type="button"
              disabled={!customPrompt.trim()}
              onClick={() => void launchAgentPrompt(customPrompt)}
              className="min-h-[44px] rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45"
            >
              {lang === 'ar' ? 'إرسال للوكيل' : 'Send to Agent'}
            </button>
          </div>
        </section>
      </div>
    );
  }

  // Real-time activity & history
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Activity className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span>{lang === 'ar' ? 'سجل العمليات والمراقبة الحية' : 'Real-Time Activity & Operation History'}</span>
        </h2>
        <button
          type="button"
          onClick={() => GitHubActivityService.clearFinished()}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>{lang === 'ar' ? 'مسح المنتهية' : 'Clear Finished'}</span>
        </button>
      </div>

      <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {activity.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400">
            {lang === 'ar'
              ? 'لا توجد عمليات مسجلة بعد. ستظهر هنا كل عمليات المزامنة والـ Commit وتشغيل Actions والتنزيلات.'
              : 'No GitHub operations recorded yet.'}
          </p>
        ) : (
          activity.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
              <div className="flex items-start gap-2.5">
                {item.status === 'running' ? (
                  <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-teal-600" />
                ) : item.status === 'completed' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 text-rose-600" />
                )}
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">{item.operation}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {[
                      item.repository,
                      item.device,
                      new Date(item.startedAt).toLocaleTimeString(),
                      item.outputLabel,
                      item.error,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
              </div>
              {item.progressPercent !== null && (
                <span className="font-mono text-xs tabular-nums text-teal-700 dark:text-teal-400">
                  {item.progressPercent}%
                </span>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
