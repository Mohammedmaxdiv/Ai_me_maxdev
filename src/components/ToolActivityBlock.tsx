import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  FolderOpen,
  Globe,
  Loader2,
  XCircle,
} from 'lucide-react';
import type { ToolActivityItem } from '@/src/types';
import { useAppStore } from '@/src/stores/useAppStore';
import { t } from '@/src/utils/i18n';

interface ToolActivityBlockProps {
  activities?: ToolActivityItem[];
  isStreaming: boolean;
}

function getToolIcon(toolName: string) {
  if (toolName.startsWith('browser_')) {
    return <Globe className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />;
  }
  if (toolName === 'open_saved_file' || toolName === 'extract_archive_entry') {
    return <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />;
  }
  return <FilePlus2 className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />;
}

export function ToolActivityBlock({ activities, isStreaming }: ToolActivityBlockProps) {
  const lang = useAppStore((s) => s.settings.language);
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);

  if (!activities || activities.length === 0) return null;

  const runningItem = activities.find((a) => a.status === 'running');
  const isExpanded = userExpanded !== null ? userExpanded : Boolean(isStreaming && runningItem);

  const summaryLabel = runningItem
    ? `${runningItem.label}...`
    : `${t(lang, 'toolActivityTitle')} (${activities.length})`;

  return (
    <div className="mb-3 rounded-2xl border border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/60">
      <button
        type="button"
        onClick={() => setUserExpanded((prev) => !(prev ?? isExpanded))}
        className="flex min-h-[40px] w-full items-center justify-between gap-2 px-3.5 py-2 text-start text-xs font-medium text-slate-700 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
      >
        <div className="flex min-w-0 items-center gap-2">
          {runningItem ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-teal-700 dark:text-teal-400" />
          ) : (
            getToolIcon(activities[activities.length - 1].toolName)
          )}
          <span className="truncate">{summaryLabel}</span>
        </div>

        {isExpanded ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        )}
      </button>

      {isExpanded && (
        <ul className="divide-y divide-slate-200/70 border-t border-slate-200 px-3.5 py-1.5 dark:divide-slate-800/80 dark:border-slate-800">
          {activities.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                {getToolIcon(item.toolName)}
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {item.label}
                </span>
                {item.detail && (
                  <span
                    dir="auto"
                    className="max-w-[200px] truncate text-slate-500 dark:text-slate-400 sm:max-w-xs"
                  >
                    {item.detail}
                  </span>
                )}
              </div>

              <span className="shrink-0">
                {item.status === 'running' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600 dark:text-teal-400" />
                ) : item.status === 'error' ? (
                  <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
