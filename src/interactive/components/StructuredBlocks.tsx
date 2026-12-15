import { useState } from 'react';
import { ChevronDown, ChevronUp, Code2, FileSearch, FolderGit2 } from 'lucide-react';
import type { InteractiveBlock } from '@/src/interactive/schemas/protocol';
import type { ActionDispatcher } from '@/src/interactive/components/ActionControls';
import { DataChartView } from '@/src/visualization/DataChartView';
import { InteractiveDataTable } from '@/src/visualization/InteractiveDataTable';
import { useAppStore } from '@/src/stores/useAppStore';

export type NestedBlockRenderer = (
  blocks: InteractiveBlock[],
  onAction: ActionDispatcher,
  onOpenModal: (title: string, modalBlocks: InteractiveBlock[]) => void
) => React.ReactNode;

export function CardBlockView({
  card,
  onAction,
}: {
  card: {
    title: string;
    subtitle?: string;
    description?: string;
    metrics?: Array<{ label: string; value: string }>;
    actions?: Array<{
      label: string;
      variant?: 'primary' | 'secondary' | 'danger';
      action: InteractiveBlock extends never ? never : Parameters<ActionDispatcher>[0];
    }>;
  };
  onAction: ActionDispatcher;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
      <h4 className="text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
        {card.title}
      </h4>
      {card.subtitle && (
        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400" dir="auto">
          {card.subtitle}
        </div>
      )}
      {card.description && (
        <p className="mt-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300" dir="auto">
          {card.description}
        </p>
      )}
      {card.metrics && card.metrics.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800 sm:grid-cols-3">
          {card.metrics.map((m, idx) => (
            <div key={idx}>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
              <div className="tabular-nums text-sm font-semibold text-slate-900 dark:text-white">
                {m.value}
              </div>
            </div>
          ))}
        </div>
      )}
      {card.actions && card.actions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {card.actions.map((act, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => void onAction(act.action)}
              className={`inline-flex min-h-[36px] items-center rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors ${
                act.variant === 'primary'
                  ? 'bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600'
                  : act.variant === 'danger'
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {act.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ListBlockView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'list' }>;
  onAction: ActionDispatcher;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/80">
      {block.title && (
        <div className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-white" dir="auto">
          {block.title}
        </div>
      )}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
        {block.items.map((item, idx) => (
          <li
            key={idx}
            className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
          >
            <div className="min-w-0 flex-1">
              <div className="font-medium text-slate-800 dark:text-slate-200" dir="auto">
                {block.ordered ? `${idx + 1}. ` : ''}
                {item.title}
              </div>
              {item.subtitle && (
                <div className="text-xs text-slate-500 dark:text-slate-400" dir="auto">
                  {item.subtitle}
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {item.value && (
                <span className="tabular-nums text-xs font-medium text-slate-600 dark:text-slate-300">
                  {item.value}
                </span>
              )}
              {item.action && (
                <button
                  type="button"
                  onClick={() => void onAction(item.action!)}
                  className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-slate-50 dark:border-slate-700 dark:text-teal-400 dark:hover:bg-slate-800"
                >
                  {item.action.label || 'فتح'}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TabsBlockView({
  block,
  onAction,
  onOpenModal,
  renderNested,
}: {
  block: Extract<InteractiveBlock, { type: 'tabs' }>;
  onAction: ActionDispatcher;
  onOpenModal: (title: string, modalBlocks: InteractiveBlock[]) => void;
  renderNested: NestedBlockRenderer;
}) {
  const [activeId, setActiveId] = useState(block.tabs[0]?.id ?? '');
  const currentTab = block.tabs.find((t) => t.id === activeId) ?? block.tabs[0];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
        {block.tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveId(tab.id)}
            className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab.id === currentTab?.id
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {currentTab && <div className="mt-3 space-y-3">{renderNested(currentTab.blocks, onAction, onOpenModal)}</div>}
    </div>
  );
}

export function CollapsibleBlockView({
  block,
  onAction,
  onOpenModal,
  renderNested,
}: {
  block: Extract<InteractiveBlock, { type: 'collapsible' }>;
  onAction: ActionDispatcher;
  onOpenModal: (title: string, modalBlocks: InteractiveBlock[]) => void;
  renderNested: NestedBlockRenderer;
}) {
  const [open, setOpen] = useState(Boolean(block.defaultOpen));

  return (
    <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/80">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2.5 text-start text-sm font-medium text-slate-800 dark:text-slate-200"
      >
        <span dir="auto">{block.title}</span>
        {open ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-800">
          {renderNested(block.blocks, onAction, onOpenModal)}
        </div>
      )}
    </div>
  );
}

export function MediaPreviewView({
  block,
}: {
  block:
    | Extract<InteractiveBlock, { type: 'image' }>
    | Extract<InteractiveBlock, { type: 'image_gallery' }>
    | Extract<InteractiveBlock, { type: 'video' }>;
}) {
  const [failedSrcs, setFailedSrcs] = useState<Record<string, boolean>>({});

  if (block.type === 'image') {
    return (
      <figure className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/80">
        {block.title && (
          <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200" dir="auto">
            {block.title}
          </div>
        )}
        {!failedSrcs[block.src] ? (
          <img
            src={block.src}
            alt={block.alt || block.title || 'Image'}
            referrerPolicy="no-referrer"
            onError={() => setFailedSrcs((p) => ({ ...p, [block.src]: true }))}
            className="max-h-80 w-full rounded-xl object-contain bg-slate-50 dark:bg-slate-950"
          />
        ) : (
          <div className="flex h-36 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-500 dark:bg-slate-950 dark:text-slate-400">
            تعذر تحميل الصورة ({block.alt || block.title || 'صورة'})
          </div>
        )}
        {block.caption && (
          <figcaption className="mt-2 text-xs text-slate-500 dark:text-slate-400" dir="auto">
            {block.caption}
          </figcaption>
        )}
      </figure>
    );
  }

  if (block.type === 'image_gallery') {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/80">
        {block.title && (
          <h4 className="mb-2.5 text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
            {block.title}
          </h4>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {block.images.map((img, idx) => (
            <figure key={idx} className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
              {!failedSrcs[img.src] ? (
                <img
                  src={img.src}
                  alt={img.alt || `Image ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  onError={() => setFailedSrcs((p) => ({ ...p, [img.src]: true }))}
                  className="h-44 w-full object-cover"
                />
              ) : (
                <div className="flex h-44 items-center justify-center px-3 text-center text-xs text-slate-500">
                  {img.alt || 'صورة غير متوفرة'}
                </div>
              )}
              {img.caption && (
                <figcaption className="px-2.5 py-2 text-xs text-slate-600 dark:text-slate-400" dir="auto">
                  {img.caption}
                </figcaption>
              )}
            </figure>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/80">
      {block.title && (
        <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200" dir="auto">
          {block.title}
        </div>
      )}
      <video
        src={block.src}
        poster={block.poster}
        controls
        playsInline
        className="max-h-80 w-full rounded-xl bg-black"
      />
      {block.caption && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400" dir="auto">
          {block.caption}
        </p>
      )}
    </div>
  );
}

export function ProjectAndFileAnalysisView({
  block,
}: {
  block:
    | Extract<InteractiveBlock, { type: 'project_preview' }>
    | Extract<InteractiveBlock, { type: 'file_analysis' }>;
}) {
  const lang = useAppStore((s) => s.settings.language);

  if (block.type === 'project_preview') {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex items-center gap-2.5">
          <FolderGit2 className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
            {block.projectName}
          </h4>
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-600 dark:text-slate-400">
          {block.primaryLanguage && (
            <span>
              <Code2 className="me-1 inline h-3.5 w-3.5" />
              {block.primaryLanguage}
            </span>
          )}
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {block.totalFiles} {lang === 'ar' ? 'ملف' : 'files'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {block.totalDirs} {lang === 'ar' ? 'مجلد' : 'dirs'}
          </span>
        </div>
        {block.languages.length > 0 && (
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {lang === 'ar' ? 'اللغات:' : 'Languages:'} {block.languages.join(' · ')}
          </div>
        )}
        {block.configFiles.length > 0 && (
          <div className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">
            {block.configFiles.join(' · ')}
          </div>
        )}
        {block.highlights && block.highlights.length > 0 && (
          <ul className="mt-2.5 list-disc space-y-1 ps-5 text-xs text-slate-700 dark:text-slate-300">
            {block.highlights.map((h, i) => (
              <li key={i} dir="auto">
                {h}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileSearch className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
            {block.fileName}
          </h4>
        </div>
        <span className="tabular-nums text-xs text-slate-500 dark:text-slate-400">
          {block.extension.toUpperCase()} · {(block.sizeBytes / 1024).toFixed(1)} KB
        </span>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300" dir="auto">
        {block.summary}
      </p>
      {block.stats && block.stats.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-4 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
          {block.stats.map((s, idx) => (
            <div key={idx} className="tabular-nums">
              <span className="text-slate-500 dark:text-slate-400">{s.label}: </span>
              <span className="font-semibold text-slate-900 dark:text-white">{s.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export { DataChartView, InteractiveDataTable };
