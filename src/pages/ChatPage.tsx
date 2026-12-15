import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  Copy,
  FileText,
  FolderOpen,
  Paperclip,
  RefreshCw,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { MarkdownMessage } from '@/src/components/MarkdownMessage';
import { ThinkingBlock } from '@/src/components/ThinkingBlock';
import { ToolActivityBlock } from '@/src/components/ToolActivityBlock';
import { FileOutputCard } from '@/src/downloads/FileOutputCard';
import { InteractiveMessageRenderer } from '@/src/interactive/renderer/InteractiveMessageRenderer';
import type { InteractiveAction } from '@/src/interactive/schemas/protocol';
import { formatUserErrorMessage } from '@/src/utils/errorTranslator';
import { liveClusterClient } from '@/src/realtime/LiveStateManager';
import { taskManager } from '@/src/tasks/TaskManager';
import { pickFilesWithSafOrWeb } from '@/src/services/safBridge';
import { getModelById } from '@/src/providers/orchestrator';
import { t } from '@/src/utils/i18n';

export function ChatPage() {
  const {
    settings,
    conversations,
    activeConversationId,
    messagesByConversation,
    files,
    draftAttachmentIds,
    isGenerating,
    isSummarizing,
    statusBanner,
    sendMessage,
    stopGeneration,
    regenerateLastResponse,
    summarizeActiveContext,
    addDraftAttachment,
    removeDraftAttachment,
    importFiles,
    setStatusBanner,
    setActivePage,
  } = useAppStore();

  const lang = settings.language;
  const [input, setInput] = useState('');
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [savedPickerOpen, setSavedPickerOpen] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeConv = conversations.find((c) => c.id === activeConversationId);
  const messages = activeConversationId ? messagesByConversation[activeConversationId] ?? [] : [];
  const attachedFiles = files.filter((f) => draftAttachmentIds.includes(f.id));
  const modelMeta = getModelById(activeConv?.modelId ?? settings.defaultModelId);
  const contextLimit = modelMeta?.contextWindowTokens ?? 128_000;
  const estimatedTokens = activeConv?.estimatedTokens ?? 0;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isGenerating]);

  const handleResizeTextarea = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  };

  const handleSubmit = async () => {
    if ((!input.trim() && draftAttachmentIds.length === 0) || isGenerating) return;
    const textToSend = input;
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    await sendMessage(textToSend);
  };

  const handleUploadFromDevice = async () => {
    setAttachMenuOpen(false);
    const picked = await pickFilesWithSafOrWeb(true);
    if (picked.length === 0) return;
    const saved = await importFiles(picked);
    for (const item of saved) {
      addDraftAttachment(item.id);
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleInteractiveAction = async (action: InteractiveAction) => {
    switch (action.type) {
      case 'send_prompt':
      case 'submit_form':
        if (action.prompt) {
          await sendMessage(action.prompt);
        }
        break;
      case 'run_cluster_action':
        if (action.clusterCommand) {
          await liveClusterClient.executeClusterCommand(action.clusterCommand, action.clusterParams);
        }
        break;
      case 'navigate_page':
        if (action.page) {
          setActivePage(action.page);
        }
        break;
      case 'retry_last':
        await regenerateLastResponse();
        break;
      case 'cancel_task':
        if (action.taskId) {
          await taskManager.cancelTask(action.taskId);
        }
        break;
      case 'copy_text':
        if (action.text) {
          try {
            await navigator.clipboard.writeText(action.text);
          } catch {}
        }
        break;
      case 'open_url':
        if (action.url) {
          window.open(action.url, '_blank', 'noopener,noreferrer');
        }
        break;
    }
  };

  const starters = [t(lang, 'starter1'), t(lang, 'starter2'), t(lang, 'starter3')];

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Subtle Context & Rotation Banner (only when active) */}
      {(statusBanner || isSummarizing || activeConv?.contextSummary) && (
        <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {isSummarizing && <span>{t(lang, 'summarizingContext')}</span>}
              {!isSummarizing && statusBanner && <span>{statusBanner}</span>}
              {!isSummarizing && !statusBanner && activeConv?.contextSummary && (
                <span>{t(lang, 'contextSummarizedBadge')}</span>
              )}
            </div>
            <div className="flex items-center gap-3">
              {activeConv && (
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                  {t(lang, 'contextUsage')}: ~{estimatedTokens.toLocaleString()} / {contextLimit.toLocaleString()}
                </span>
              )}
              {statusBanner && (
                <button
                  type="button"
                  onClick={() => setStatusBanner(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Message Area */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-6">
          {messages.length === 0 ? (
            <div className="flex min-h-[55vh] flex-col items-center justify-center text-center">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
                {t(lang, 'emptyChatTitle')}
              </h1>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-slate-600 dark:text-slate-400 sm:text-base">
                {t(lang, 'emptyChatSubtitle')}
              </p>
              <div className="mt-8 grid w-full max-w-xl gap-2.5 sm:grid-cols-1">
                {starters.map((promptText, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={() => void sendMessage(promptText)}
                    className="min-h-[48px] rounded-2xl border border-slate-200 bg-white px-4 py-3 text-start text-sm text-slate-700 transition-colors hover:border-teal-600/40 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:border-teal-500/40 dark:hover:bg-slate-800/80"
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              const isLastAssistant =
                !isUser && idx === messages.length - 1;

              if (isUser) {
                return (
                  <div key={msg.id} className="flex flex-col items-end gap-1.5">
                    <div className="max-w-[88%] rounded-2xl border border-slate-200 bg-slate-100 px-4 py-3 text-[15px] leading-7 text-slate-900 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-100 sm:max-w-[78%]">
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-2 text-xs text-slate-600 dark:text-slate-300">
                          {msg.attachments.map((att) => (
                            <span
                              key={att.fileId}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 dark:border-slate-700 dark:bg-slate-900"
                            >
                              <FileText className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                              <span className="max-w-[160px] truncate">{att.name}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex flex-col gap-2">
                  <div className="rounded-2xl px-1 py-1">
                    {msg.isError ? (
                      <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-sm leading-relaxed text-rose-900 shadow-xs dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200">
                        <div className="mt-0.5 shrink-0 rounded-full bg-rose-200/80 p-1.5 text-rose-800 dark:bg-rose-900/80 dark:text-rose-200">
                          <AlertTriangle className="h-4 w-4" />
                        </div>
                        <div className="flex-1 space-y-2">
                          <div className="font-semibold">{lang === 'ar' ? 'تنبيه في الخدمة' : 'Service Notice'}</div>
                          <p className="whitespace-pre-wrap">{formatUserErrorMessage(msg.content, lang, msg.errorCode)}</p>
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => void regenerateLastResponse()}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-900 shadow-xs transition hover:bg-rose-100 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-200 dark:hover:bg-slate-800"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>{lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        {(settings.showThinkingProcess || msg.thinkingContent) && (
                          <ThinkingBlock
                            thinkingContent={msg.thinkingContent}
                            thinkingDurationMs={msg.thinkingDurationMs}
                            isCurrentlyThinking={isGenerating && isLastAssistant}
                            hasAnswerStarted={Boolean(msg.content)}
                          />
                        )}

                        {msg.toolActivities && msg.toolActivities.length > 0 && (
                          <ToolActivityBlock
                            activities={msg.toolActivities}
                            isStreaming={isGenerating && isLastAssistant}
                          />
                        )}

                        {msg.content ? (
                          <MarkdownMessage content={msg.content} />
                        ) : (
                          isGenerating &&
                          isLastAssistant &&
                          !settings.showThinkingProcess && (
                            <div className="flex items-center gap-2 py-2 text-sm text-slate-500 dark:text-slate-400">
                              <span className="inline-block h-4 w-1.5 animate-pulse bg-teal-600 dark:bg-teal-400" />
                            </div>
                          )
                        )}

                        {msg.uiBlocks && msg.uiBlocks.length > 0 && (
                          <div className="mt-3">
                            <InteractiveMessageRenderer
                              blocks={msg.uiBlocks}
                              onAction={handleInteractiveAction}
                            />
                          </div>
                        )}

                        {msg.generatedArtifacts && msg.generatedArtifacts.length > 0 && (
                          <div className="mt-3">
                            <FileOutputCard artifacts={msg.generatedArtifacts} />
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Action row & quiet metadata */}
                  {(!isGenerating || !isLastAssistant) && msg.content && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg.id, msg.content)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedMsgId === msg.id ? t(lang, 'copied') : t(lang, 'copy')}</span>
                        </button>

                        {isLastAssistant && (
                          <button
                            type="button"
                            onClick={() => void regenerateLastResponse()}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>{t(lang, 'regenerate')}</span>
                          </button>
                        )}
                      </div>

                      {msg.modelId && (
                        <span className="tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                          {msg.modelId}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Saved Files Picker Modal */}
      {savedPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="w-full max-w-lg rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {t(lang, 'selectSavedFiles')}
              </h3>
              <button
                type="button"
                onClick={() => setSavedPickerOpen(false)}
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {files.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {t(lang, 'noFilesYet')}
              </p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {files.map((f) => {
                  const selected = draftAttachmentIds.includes(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        if (selected) removeDraftAttachment(f.id);
                        else addDraftAttachment(f.id);
                      }}
                      className={`flex min-h-[48px] w-full items-center justify-between rounded-xl border px-3.5 py-2 text-start text-sm transition-colors ${
                        selected
                          ? 'border-teal-600 bg-teal-50/70 text-teal-900 dark:border-teal-500 dark:bg-teal-950/40 dark:text-teal-200'
                          : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{f.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {f.category} · {(f.sizeBytes / 1024).toFixed(1)} KB
                        </div>
                      </div>
                      {selected && <Check className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom Composer */}
      <div className="shrink-0 border-t border-slate-200 bg-white px-3 pb-4 pt-3 dark:border-slate-800 dark:bg-[#0B0F17] sm:px-6">
        <div className="mx-auto max-w-3xl">
          {/* Manual context summarize bar for long chats */}
          {messages.length >= 6 && !isGenerating && (
            <div className="mb-2 flex items-center justify-between px-1 text-xs text-slate-500 dark:text-slate-400">
              <span className="tabular-nums">
                {t(lang, 'contextUsage')}: ~{estimatedTokens.toLocaleString()} / {contextLimit.toLocaleString()}
              </span>
              <button
                type="button"
                onClick={() => void summarizeActiveContext()}
                disabled={isSummarizing}
                className="font-medium text-teal-700 hover:underline disabled:opacity-50 dark:text-teal-400"
              >
                {t(lang, 'summarizeNow')}
              </button>
            </div>
          )}

          {/* Draft Attachments Preview */}
          {attachedFiles.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {attachedFiles.map((file) => (
                <div
                  key={file.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <FileText className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span className="max-w-[160px] truncate">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => removeDraftAttachment(file.id)}
                    aria-label={t(lang, 'delete')}
                    className="rounded p-0.5 text-slate-400 hover:text-slate-800 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Input Container */}
          <div className="relative flex items-end gap-2 rounded-2xl border border-slate-300 bg-slate-50/70 p-2 focus-within:border-teal-600 focus-within:bg-white dark:border-slate-700 dark:bg-slate-900 dark:focus-within:border-teal-500">
            {/* Attach Trigger */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setAttachMenuOpen((v) => !v)}
                aria-label={t(lang, 'attachFile')}
                title={t(lang, 'attachFile')}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Paperclip className="h-5 w-5" />
              </button>

              {attachMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setAttachMenuOpen(false)}
                  />
                  <div className="absolute bottom-14 start-0 z-50 w-60 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => void handleUploadFromDevice()}
                      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Upload className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      <span>{t(lang, 'uploadFromDevice')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        setSavedPickerOpen(true);
                      }}
                      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <FolderOpen className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      <span>{t(lang, 'selectSavedFiles')}</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                handleResizeTextarea();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder={t(lang, 'messagePlaceholder')}
              className="max-h-44 min-h-[44px] flex-1 resize-none bg-transparent py-2.5 text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-500"
            />

            {isGenerating ? (
              <button
                type="button"
                onClick={stopGeneration}
                aria-label={t(lang, 'stop')}
                title={t(lang, 'stop')}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white transition-colors hover:bg-rose-700"
              >
                <Square className="h-4 w-4 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={!input.trim() && draftAttachmentIds.length === 0}
                aria-label={t(lang, 'send')}
                title={t(lang, 'send')}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <ArrowUp className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
