import { useEffect, useState } from 'react';
import { Cpu, Gauge, LayoutGrid, Loader2, Play, Trash2, Zap } from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { localLlamaRuntime, type LocalRuntimeState } from '@/src/inference/LocalLlamaRuntime';
import { t } from '@/src/utils/i18n';

export function BenchmarkPage() {
  const {
    settings,
    benchmarks,
    runLocalBenchmark,
    clearBenchmarkHistory,
    setActivePage,
  } = useAppStore();

  const lang = settings.language;
  const [rtState, setRtState] = useState<LocalRuntimeState>(localLlamaRuntime.getState());
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return localLlamaRuntime.subscribe(setRtState);
  }, []);

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    try {
      await runLocalBenchmark();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Benchmark failed');
    } finally {
      setRunning(false);
    }
  };

  const latest = benchmarks[0];

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              {t(lang, 'benchmark')}
            </h1>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {lang === 'ar'
                ? 'قياس سرعة المعالجة المسبقة (Prefill tok/s) وتوليد التوكنات (Decode tok/s) الفعلية لمحرك llama.cpp.'
                : 'Measure actual llama.cpp prefill (pp tok/s) and token generation (tg tok/s) throughput.'}
            </p>
          </div>

          {rtState.loadedModel ? (
            <button
              type="button"
              disabled={running}
              onClick={() => void handleRun()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-teal-800 disabled:opacity-50"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              <span>{running ? (lang === 'ar' ? 'جارٍ القياس...' : 'Running...') : (lang === 'ar' ? 'بدء اختبار الأداء' : 'Run Benchmark')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActivePage('models')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600"
            >
              <LayoutGrid className="h-4 w-4" />
              <span>{lang === 'ar' ? 'اختر نموذجاً محلياً أولاً' : 'Load a Local Model First'}</span>
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-300 bg-rose-50 p-3.5 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            {error}
          </div>
        )}

        {/* Active Configuration Summary */}
        <section className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Zap className="h-4 w-4 text-blue-600" />
              <span>{lang === 'ar' ? 'سرعة التوليد (TG)' : 'Generation Speed'}</span>
            </div>
            <div className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
              {latest ? `${latest.generationTokensPerSec} tok/s` : rtState.lastDecodeTokPerSec ? `${rtState.lastDecodeTokPerSec} tok/s` : '—'}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Gauge className="h-4 w-4 text-teal-600" />
              <span>{lang === 'ar' ? 'معالجة السياق (PP)' : 'Prompt Processing'}</span>
            </div>
            <div className="mt-2 tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
              {latest ? `${latest.promptTokensPerSec} tok/s` : rtState.lastPromptTokPerSec ? `${rtState.lastPromptTokPerSec} tok/s` : '—'}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Cpu className="h-4 w-4 text-indigo-600" />
              <span>{lang === 'ar' ? 'الإعداد الحالي' : 'Active Config'}</span>
            </div>
            <div className="mt-2 text-sm font-bold text-slate-900 dark:text-white">
              {rtState.loadedModel ? rtState.loadedModel.name : (lang === 'ar' ? 'لا يوجد نموذج محمّل' : 'No Model Loaded')}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              KV: {settings.llamaInit.kvCacheType.toUpperCase()} · n_ctx: {settings.llamaInit.nCtx} · {rtState.threadsUsed || settings.llamaInit.nThreads} threads
            </div>
          </div>
        </section>

        {/* History List */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'سجل اختبارات الأداء' : 'Benchmark History'}
            </h2>
            {benchmarks.length > 0 && (
              <button
                type="button"
                onClick={() => void clearBenchmarkHistory()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'مسح السجل' : 'Clear'}</span>
              </button>
            )}
          </div>

          {benchmarks.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'لم تُسجّل اختبارات أداء بعد. حمّل نموذجاً محلياً واضغط «بدء اختبار الأداء».'
                : 'No benchmark runs recorded yet.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {benchmarks.map((run) => (
                <div key={run.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{run.modelName}</div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {run.deviceSummary} · KV {run.kvCacheType.toUpperCase()} · {run.threads}T · n_ctx {run.contextSize} ·{' '}
                      {run.mode === 'distributed_cluster'
                        ? `${run.nodesCount} ${lang === 'ar' ? 'أجهزة' : 'nodes'}`
                        : lang === 'ar'
                          ? 'هاتف واحد'
                          : 'Single Device'}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-end tabular-nums">
                    <div>
                      <div className="font-bold text-teal-700 dark:text-teal-400">{run.generationTokensPerSec} tg/s</div>
                      <div className="text-[11px] text-slate-500">{run.promptTokensPerSec} pp/s · {run.totalTimeMs} ms</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
