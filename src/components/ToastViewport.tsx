import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useNotificationStore } from '@/src/notifications/NotificationManager';

export function ToastViewport() {
  const { notifications, dismiss } = useNotificationStore();
  if (notifications.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-16 z-50 flex flex-col items-center gap-2 px-4 sm:items-end sm:px-6"
      aria-live="polite"
    >
      {notifications.map((item) => {
        const toneClasses =
          item.level === 'success'
            ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/95 dark:text-emerald-100'
            : item.level === 'error'
              ? 'border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-800 dark:bg-rose-950/95 dark:text-rose-100'
              : item.level === 'warning'
                ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/95 dark:text-amber-100'
                : 'border-slate-300 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

        const Icon =
          item.level === 'success'
            ? CheckCircle2
            : item.level === 'error'
              ? XCircle
              : item.level === 'warning'
                ? AlertTriangle
                : Info;

        return (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-2xl border p-3.5 shadow-xl transition-all ${toneClasses}`}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold leading-snug">{item.title}</div>
              {item.message && (
                <div className="mt-0.5 text-[11px] opacity-85 break-words">{item.message}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Dismiss notification"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
