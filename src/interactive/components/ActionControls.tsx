import { useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  PanelTopOpen,
  RotateCcw,
  X,
} from 'lucide-react';
import type { InteractiveAction, InteractiveBlock } from '@/src/interactive/schemas/protocol';
import { sanitizeExternalHref } from '@/src/interactive/schemas/protocol';
import { useAppStore } from '@/src/stores/useAppStore';

export type ActionDispatcher = (action: InteractiveAction) => void | Promise<void>;

function buttonVariantClass(variant?: 'primary' | 'secondary' | 'danger' | 'ghost') {
  if (variant === 'primary') {
    return 'bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500';
  }
  if (variant === 'danger') {
    return 'bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-700 dark:hover:bg-rose-600';
  }
  if (variant === 'ghost') {
    return 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800';
  }
  return 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800';
}

export function InteractiveButtonView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'button' }>;
  onAction: ActionDispatcher;
}) {
  return (
    <button
      type="button"
      disabled={block.disabled}
      onClick={() => void onAction(block.action)}
      className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${buttonVariantClass(
        block.variant
      )}`}
    >
      {block.label}
    </button>
  );
}

export function InteractiveButtonGroupView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'button_group' }>;
  onAction: ActionDispatcher;
}) {
  return (
    <div className="space-y-2">
      {block.title && (
        <div className="text-xs font-medium text-slate-600 dark:text-slate-400" dir="auto">
          {block.title}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {block.buttons.map((btn, idx) => (
          <button
            key={btn.id || idx}
            type="button"
            onClick={() => void onAction(btn.action)}
            className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${buttonVariantClass(
              btn.variant
            )}`}
          >
            {btn.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ConfirmActionsView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'confirm_actions' }>;
  onAction: ActionDispatcher;
}) {
  const lang = useAppStore((s) => s.settings.language);
  const [resolved, setResolved] = useState<'confirmed' | 'cancelled' | null>(null);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
            {block.title}
          </h4>
          {block.description && (
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400" dir="auto">
              {block.description}
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setResolved('confirmed');
            void onAction(block.confirmAction);
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
        >
          <Check className="h-3.5 w-3.5" />
          <span>{block.confirmLabel || (lang === 'ar' ? 'تأكيد التنفيذ' : 'Confirm')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setResolved('cancelled');
            if (block.cancelAction) void onAction(block.cancelAction);
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <X className="h-3.5 w-3.5" />
          <span>{block.cancelLabel || (lang === 'ar' ? 'إلغاء' : 'Cancel')}</span>
        </button>

        {block.retryAction && (
          <button
            type="button"
            onClick={() => {
              setResolved(null);
              void onAction(block.retryAction!);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{block.retryLabel || (lang === 'ar' ? 'إعادة المحاولة' : 'Retry')}</span>
          </button>
        )}

        {resolved && (
          <span className="self-center text-xs text-slate-500 dark:text-slate-400">
            {resolved === 'confirmed'
              ? lang === 'ar'
                ? 'تم إرسال التأكيد'
                : 'Confirmed'
              : lang === 'ar'
                ? 'تم الإلغاء'
                : 'Cancelled'}
          </span>
        )}
      </div>
    </div>
  );
}

export function CopyTextButtonView({
  block,
}: {
  block: Extract<InteractiveBlock, { type: 'copy_button' }>;
}) {
  const lang = useAppStore((s) => s.settings.language);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(block.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" /> : <Copy className="h-3.5 w-3.5" />}
      <span>{copied ? (lang === 'ar' ? 'تم النسخ' : 'Copied') : block.label}</span>
    </button>
  );
}

export function SafeLinkView({
  block,
}: {
  block: Extract<InteractiveBlock, { type: 'link' }>;
}) {
  const safeHref = sanitizeExternalHref(block.url);
  if (!safeHref) return null;

  return (
    <a
      href={safeHref}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-start transition-colors hover:border-teal-600/50 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-teal-500/50 dark:hover:bg-slate-800/70"
    >
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-teal-700 dark:text-teal-400" dir="auto">
          {block.label}
        </div>
        {block.description && (
          <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400" dir="auto">
            {block.description}
          </div>
        )}
      </div>
      <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" />
    </a>
  );
}

export function ModalTriggerView({
  block,
  onOpenModal,
}: {
  block: Extract<InteractiveBlock, { type: 'modal_trigger' }>;
  onOpenModal: (title: string, blocks: InteractiveBlock[]) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpenModal(block.modalTitle, block.blocks)}
      className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
    >
      <PanelTopOpen className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
      <span>{block.label}</span>
    </button>
  );
}
