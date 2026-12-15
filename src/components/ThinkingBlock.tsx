import { useEffect, useState } from 'react';
import { Brain, ChevronDown, ChevronUp } from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { MarkdownMessage } from '@/src/components/MarkdownMessage';
import { t } from '@/src/utils/i18n';

interface ThinkingBlockProps {
  thinkingContent?: string;
  thinkingDurationMs?: number;
  isCurrentlyThinking: boolean;
  hasAnswerStarted: boolean;
}

export function ThinkingBlock({
  thinkingContent,
  thinkingDurationMs,
  isCurrentlyThinking,
  hasAnswerStarted,
}: ThinkingBlockProps) {
  const lang = useAppStore((s) => s.settings.language);
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const [liveElapsedMs, setLiveElapsedMs] = useState(0);

  useEffect(() => {
    if (!isCurrentlyThinking || hasAnswerStarted) return;
    const start = Date.now();
    const timer = setInterval(() => {
      setLiveElapsedMs(Date.now() - start);
    }, 100);
    return () => clearInterval(timer);
  }, [isCurrentlyThinking, hasAnswerStarted]);

  // Auto-expand while actively thinking before answer arrives; auto-collapse when answer starts unless user toggled
  const isExpanded =
    userExpanded !== null
      ? userExpanded
      : isCurrentlyThinking && !hasAnswerStarted && Boolean(thinkingContent);

  if ((!isCurrentlyThinking && !thinkingContent) || (hasAnswerStarted && !thinkingContent)) {
    return null;
  }

  const displaySeconds = (
    ((isCurrentlyThinking && !hasAnswerStarted ? liveElapsedMs : thinkingDurationMs ?? liveElapsedMs) || 0) /
    1000
  ).toFixed(1);

  const label = isCurrentlyThinking && !hasAnswerStarted
    ? thinkingContent
      ? t(lang, 'thinkingNow')
      : t(lang, 'thinkingWaiting')
    : `${t(lang, 'thoughtForSeconds')} ${displaySeconds} ${t(lang, 'secondsUnit')}`;

  return (
    <div className="mb-3 rounded-2xl border border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/60">
      <button
        type="button"
        onClick={() => setUserExpanded((prev) => !(prev ?? isExpanded))}
        disabled={!thinkingContent}
        className="flex min-h-[40px] w-full items-center justify-between gap-2 px-3.5 py-2 text-start text-xs font-medium text-slate-600 transition-colors hover:text-slate-900 disabled:cursor-default dark:text-slate-300 dark:hover:text-white"
      >
        <div className="flex items-center gap-2">
          <Brain
            className={`h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400 ${
              isCurrentlyThinking && !hasAnswerStarted ? 'animate-pulse' : ''
            }`}
          />
          <span>{label}</span>
          {isCurrentlyThinking && !hasAnswerStarted && (
            <span className="tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
              {displaySeconds} {t(lang, 'secondsUnit')}
            </span>
          )}
        </div>

        {thinkingContent && (
          isExpanded ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          )
        )}
      </button>

      {isExpanded && thinkingContent && (
        <div className="border-t border-slate-200 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
          <div
            dir="auto"
            className="max-h-72 overflow-y-auto [&_.prose-container]:text-[13px] [&_.prose-container]:leading-6 [&_.prose-container]:text-slate-600 dark:[&_.prose-container]:text-slate-300"
          >
            <MarkdownMessage content={thinkingContent} />
          </div>
        </div>
      )}
    </div>
  );
}
