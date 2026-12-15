import { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  Eye,
  FileText,
  Folder,
  Image as ImageIcon,
  Paperclip,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import type { FileTreeNode, StoredFile } from '@/src/types';
import { pickFilesWithSafOrWeb } from '@/src/services/safBridge';
import { triggerDeviceDownload } from '@/src/services/fileCreator';
import { t } from '@/src/utils/i18n';

function FileTreeBranch({
  nodes,
  depth = 0,
  onExtractEntry,
}: {
  nodes: FileTreeNode[];
  depth?: number;
  onExtractEntry?: (entryPath: string) => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  return (
    <ul className="space-y-0.5 text-xs font-mono" dir="ltr">
      {nodes.slice(0, 120).map((node) => {
        const isDir = node.type === 'directory';
        const isOpen = expanded[node.path] ?? depth < 1;
        return (
          <li key={node.path}>
            <div
              style={{ paddingLeft: `${depth * 14}px` }}
              className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
            >
              {isDir ? (
                <button
                  type="button"
                  onClick={() => setExpanded((s) => ({ ...s, [node.path]: !isOpen }))}
                  className="flex flex-1 items-center gap-1.5 text-start"
                >
                  {isOpen ? <ChevronDown className="h-3.5 w-3.5 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                  <Folder className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span className="truncate font-medium">{node.name}</span>
                </button>
              ) : (
                <>
                  <span className="w-3.5" />
                  <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="flex-1 truncate">{node.name}</span>
                  {typeof node.sizeBytes === 'number' && (
                    <span className="tabular-nums text-[11px] text-slate-400">
                      {node.sizeBytes < 1024
                        ? `${node.sizeBytes} B`
                        : `${(node.sizeBytes / 1024).toFixed(1)} KB`}
                    </span>
                  )}
                  {onExtractEntry && (
                    <button
                      type="button"
                      onClick={() => onExtractEntry(node.path)}
                      title="Extract & Download"
                      className="rounded-md p-1 text-teal-700 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950/60"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  )}
                </>
              )}
            </div>
            {isDir && isOpen && node.children && node.children.length > 0 && (
              <FileTreeBranch
                nodes={node.children}
                depth={depth + 1}
                onExtractEntry={onExtractEntry}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function FilesPage() {
  const {
    settings,
    files,
    draftAttachmentIds,
    importFiles,
    extractArchiveEntryToLibrary,
    deleteStoredFile,
    addDraftAttachment,
    removeDraftAttachment,
    setActivePage,
  } = useAppStore();

  const lang = settings.language;
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [inspectedFile, setInspectedFile] = useState<StoredFile | null>(null);

  const handleImport = async (rawFiles: File[]) => {
    if (rawFiles.length === 0) return;
    setIsImporting(true);
    try {
      await importFiles(rawFiles);
    } finally {
      setIsImporting(false);
    }
  };

  const handleBrowse = async () => {
    const picked = await pickFilesWithSafOrWeb(true);
    await handleImport(picked);
  };

  const renderCategoryIcon = (category: StoredFile['category']) => {
    switch (category) {
      case 'image':
        return <ImageIcon className="h-5 w-5 text-teal-600 dark:text-teal-400" />;
      case 'archive':
        return <Archive className="h-5 w-5 text-amber-600 dark:text-amber-400" />;
      case 'code':
        return <Code2 className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />;
      default:
        return <FileText className="h-5 w-5 text-slate-500 dark:text-slate-400" />;
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            {t(lang, 'filesTitle')}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t(lang, 'filesSubtitle')}
          </p>
        </div>

        {/* Upload / SAF Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const dropped = Array.from(e.dataTransfer.files);
            void handleImport(dropped);
          }}
          className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
            isDragging
              ? 'border-teal-600 bg-teal-50/50 dark:border-teal-400 dark:bg-teal-950/30'
              : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900/60'
          }`}
        >
          <Upload className="h-8 w-8 text-teal-700 dark:text-teal-400" />
          <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
            {isImporting ? '...' : t(lang, 'dropOrSelectFiles')}
          </p>
          <p className="mt-1 max-w-xl text-xs text-slate-500 dark:text-slate-400">
            {t(lang, 'supportedFormatsHintAll')}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
            {t(lang, 'safNotice')}
          </p>
          <button
            type="button"
            onClick={() => void handleBrowse()}
            disabled={isImporting}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Upload className="h-4 w-4" />
            <span>{t(lang, 'uploadFromDevice')}</span>
          </button>
        </div>

        {/* Stored Files List */}
        {files.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900/60">
            <p className="text-sm text-slate-500 dark:text-slate-400">{t(lang, 'noFilesYet')}</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/70">
            {files.map((file) => {
              const isAttached = draftAttachmentIds.includes(file.id);
              return (
                <div key={file.id} className="p-4 sm:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div className="mt-0.5 shrink-0">{renderCategoryIcon(file.category)}</div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {file.name}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span>{file.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {file.sizeBytes < 1024
                              ? `${file.sizeBytes} B`
                              : `${(file.sizeBytes / 1024).toFixed(1)} KB`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{file.parseStatus}</span>
                          {file.projectAnalysis?.primaryLanguage && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{file.projectAnalysis.primaryLanguage}</span>
                            </>
                          )}
                        </div>

                        {file.parseStatus === 'unsupported' && (
                          <div className="mt-2 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{file.parseMessage || t(lang, 'unparsedWarning')}</span>
                          </div>
                        )}

                        {file.parseStatus === 'blocked_security' && (
                          <div className="mt-2 flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-400">
                            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{file.parseMessage || t(lang, 'securityBlocked')}</span>
                          </div>
                        )}

                        {file.parseStatus === 'error' && file.parseMessage && (
                          <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
                            {file.parseMessage}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {file.rawBlob && (
                        <button
                          type="button"
                          onClick={() => triggerDeviceDownload(file.rawBlob!, file.name)}
                          title={t(lang, 'downloadToDevice')}
                          aria-label={t(lang, 'downloadToDevice')}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setInspectedFile(file)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>{t(lang, 'inspectFile')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isAttached) {
                            removeDraftAttachment(file.id);
                          } else {
                            addDraftAttachment(file.id);
                            setActivePage('chat');
                          }
                        }}
                        className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                          isAttached
                            ? 'border border-teal-600 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-300'
                            : 'bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
                        }`}
                      >
                        {isAttached ? <Check className="h-3.5 w-3.5" /> : <Paperclip className="h-3.5 w-3.5" />}
                        <span>
                          {isAttached ? t(lang, 'attachedToChat') : t(lang, 'attachToCurrentChat')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void deleteStoredFile(file.id)}
                        aria-label={t(lang, 'delete')}
                        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* File Inspector Modal */}
        {inspectedFile && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
            <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-slate-900 dark:text-white">
                    {inspectedFile.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {inspectedFile.mimeType} · {inspectedFile.parseStatus}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedFile(null)}
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto p-5">
                {inspectedFile.imageDataUrl && (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-3 text-center dark:border-slate-800 dark:bg-slate-950">
                    <img
                      src={inspectedFile.imageDataUrl}
                      alt={inspectedFile.name}
                      referrerPolicy="no-referrer"
                      className="mx-auto max-h-72 rounded-lg object-contain"
                    />
                    {inspectedFile.imageWidth && inspectedFile.imageHeight && (
                      <div className="mt-2 tabular-nums text-xs text-slate-500">
                        {inspectedFile.imageWidth} × {inspectedFile.imageHeight} px
                      </div>
                    )}
                  </div>
                )}

                {inspectedFile.projectAnalysis && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {t(lang, 'projectDetection')}
                    </h4>
                    <div className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                      <div>
                        <span className="font-medium">{t(lang, 'detectedLanguages')}: </span>
                        {inspectedFile.projectAnalysis.detectedLanguages.join(', ') || '—'}
                      </div>
                      <div>
                        <span className="font-medium">{t(lang, 'configFiles')}: </span>
                        {inspectedFile.projectAnalysis.configFiles.join(', ') || '—'}
                      </div>
                    </div>
                  </div>
                )}

                {inspectedFile.archiveTree && inspectedFile.archiveTree.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                    <h4 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {t(lang, 'archiveTree')}
                    </h4>
                    <FileTreeBranch
                      nodes={inspectedFile.archiveTree}
                      onExtractEntry={(entryPath) => {
                        void extractArchiveEntryToLibrary(inspectedFile.id, entryPath).then((saved) => {
                          if (saved?.rawBlob) {
                            triggerDeviceDownload(saved.rawBlob, saved.name);
                          }
                        });
                      }}
                    />
                  </div>
                )}

                {inspectedFile.extractedText && (
                  <div>
                    <pre
                      dir="ltr"
                      className="max-h-96 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
                    >
                      {inspectedFile.extractedText}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
