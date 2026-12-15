import { useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import type { InteractiveAction, InteractiveBlock } from '@/src/interactive/schemas/protocol';
import { renderRegisteredBlock } from '@/src/interactive/registry/componentRegistry';
import type { NestedBlockRenderer } from '@/src/interactive/components/StructuredBlocks';
import { useAppStore } from '@/src/stores/useAppStore';
import { useTaskStore } from '@/src/tasks/TaskManager';
import { liveClusterClient } from '@/src/realtime/LiveStateManager';
import { notificationManager } from '@/src/notifications/NotificationManager';
import {
  GitHubActivityService,
  GitHubContentsService,
  GitHubWorkflowService,
} from '@/src/services/github/services';

interface InteractiveMessageRendererProps {
  blocks?: InteractiveBlock[];
  onAction?: (action: InteractiveAction) => void | Promise<void>;
}

export function InteractiveMessageRenderer({ blocks, onAction }: InteractiveMessageRendererProps) {
  const {
    settings,
    sendMessage,
    regenerateLastResponse,
    setActivePage,
    addDraftAttachment,
  } = useAppStore();
  const lang = settings.language;

  const [modalState, setModalState] = useState<{
    title: string;
    blocks: InteractiveBlock[];
  } | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<InteractiveAction | null>(null);

  if (!blocks || blocks.length === 0) return null;

  const executeConfirmedAction = async (action: InteractiveAction) => {
    if (onAction) {
      await onAction(action);
    }
    switch (action.type) {
      case 'send_prompt':
      case 'submit_form':
        if (action.prompt) {
          await sendMessage(action.prompt);
        }
        break;
      case 'retry_last':
        await regenerateLastResponse();
        break;
      case 'cancel_task':
        if (action.taskId) {
          await useTaskStore.getState().cancelTask(action.taskId);
        }
        break;
      case 'navigate_page':
        if (action.page) {
          setActivePage(action.page);
        }
        break;
      case 'attach_file':
        if (action.fileId) {
          addDraftAttachment(action.fileId);
          notificationManager.notify({
            level: 'info',
            title: lang === 'ar' ? 'تم إرفاق الملف بالمحادثة' : 'File attached to chat',
          });
        }
        break;
      case 'open_file':
        setActivePage('files');
        break;
      case 'copy_text':
        if (action.text) {
          await navigator.clipboard.writeText(action.text).catch(() => {});
          notificationManager.notify({
            level: 'success',
            title: lang === 'ar' ? 'تم النسخ للحافظة' : 'Copied to clipboard',
          });
        }
        break;
      case 'open_modal':
        if (action.modalBlocks && action.modalBlocks.length > 0) {
          setModalState({
            title: action.modalTitle || action.label || (lang === 'ar' ? 'التفاصيل' : 'Details'),
            blocks: action.modalBlocks,
          });
        }
        break;
      case 'run_cluster_action':
        await liveClusterClient.executeClusterCommand(
          action.clusterCommand || 'discover',
          action.clusterParams
        );
        break;
      case 'github_commit_patch': {
        const p = action.githubPayload;
        if (!p?.repoFullName || !p.path || p.content === undefined) break;
        const act = GitHubActivityService.start({
          operation: `AI Commit ${p.path}`,
          repository: p.repoFullName,
        });
        const res = await GitHubContentsService.commitFile({
          repoFullName: p.repoFullName,
          path: p.path,
          content: p.content,
          message: p.message || `chore: update ${p.path}`,
          branch: p.branch || 'main',
          expectedSha: p.expectedSha,
        });
        if (res.ok) {
          GitHubActivityService.update(act.id, {
            status: 'completed',
            completedAt: Date.now(),
            progressPercent: 100,
            outputLabel: res.commitSha?.slice(0, 7),
          });
          notificationManager.notify({
            level: 'success',
            title: lang === 'ar' ? `تم حفظ التعديل: ${p.path}` : `Committed ${p.path}`,
            message: res.commitSha ? `SHA ${res.commitSha.slice(0, 7)}` : undefined,
          });
        } else {
          GitHubActivityService.update(act.id, { status: 'failed', error: res.error });
          notificationManager.notify({
            level: 'error',
            title: lang === 'ar' ? 'فشل تنفيذ Commit على GitHub' : 'GitHub commit failed',
            message: res.error,
          });
        }
        break;
      }
      case 'github_trigger_workflow': {
        const p = action.githubPayload;
        if (!p?.repoFullName || !p.workflowIdOrFile) break;
        const act = GitHubActivityService.start({
          operation: `Trigger ${p.workflowIdOrFile}`,
          repository: p.repoFullName,
          workflow: p.workflowIdOrFile,
        });
        const res = await GitHubWorkflowService.triggerWorkflowDispatch({
          repoFullName: p.repoFullName,
          workflowId: p.workflowIdOrFile,
          ref: p.ref || p.branch || 'main',
          inputs: p.inputs,
        });
        if (res.ok) {
          GitHubActivityService.update(act.id, {
            status: 'completed',
            completedAt: Date.now(),
            progressPercent: 100,
          });
          notificationManager.notify({
            level: 'success',
            title: lang === 'ar' ? 'تم تشغيل سير العمل على GitHub Actions' : 'Workflow dispatch triggered',
          });
        } else {
          GitHubActivityService.update(act.id, { status: 'failed', error: res.error });
          notificationManager.notify({
            level: 'error',
            title: lang === 'ar' ? 'فشل تشغيل سير العمل' : 'Workflow trigger failed',
            message: res.error,
          });
        }
        break;
      }
      case 'confirm':
        if (action.prompt) await sendMessage(action.prompt);
        break;
      case 'cancel':
        notificationManager.notify({
          level: 'info',
          title: lang === 'ar' ? 'تم إلغاء الإجراء' : 'Action cancelled',
        });
        break;
      default:
        break;
    }
  };

  const dispatchAction = async (action: InteractiveAction) => {
    // Enforce explicit user confirmation before executing sensitive cluster/GitHub commands
    const isSensitiveCluster =
      action.type === 'run_cluster_action' &&
      (action.requireConfirm ||
        action.clusterCommand === 'start_server' ||
        action.clusterCommand === 'stop_server' ||
        action.clusterCommand === 'dispatch_task' ||
        action.clusterCommand === 'disconnect');

    const isSensitiveGitHub =
      action.type === 'github_commit_patch' || action.type === 'github_trigger_workflow';

    if (action.requireConfirm || isSensitiveCluster || isSensitiveGitHub) {
      setPendingConfirm(action);
      return;
    }
    await executeConfirmedAction(action);
  };

  const renderNested: NestedBlockRenderer = (nestedBlocks, actionHandler, openModalHandler) =>
    nestedBlocks.map((b, idx) =>
      renderRegisteredBlock({
        block: b,
        index: idx,
        onAction: actionHandler,
        onOpenModal: openModalHandler,
        renderNested,
      })
    );

  return (
    <div className="mt-3 space-y-3">
      {blocks.map((block, index) =>
        renderRegisteredBlock({
          block,
          index,
          onAction: dispatchAction,
          onOpenModal: (title, modalBlocks) => setModalState({ title, blocks: modalBlocks }),
          renderNested,
        })
      )}

      {/* Safe Nested Modal */}
      {modalState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
                {modalState.title}
              </h3>
              <button
                type="button"
                onClick={() => setModalState(null)}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {renderNested(
                modalState.blocks,
                dispatchAction,
                (t, b) => setModalState({ title: t, blocks: b })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Guard for Sensitive Actions */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {pendingConfirm.confirmTitle ||
                    (lang === 'ar' ? 'تأكيد تنفيذ العملية' : 'Confirm Action')}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {pendingConfirm.confirmMessage ||
                    (lang === 'ar'
                      ? 'يتطلب هذا الإجراء موافقتك الصريحة قبل التنفيذ على الشبكة أو الجهاز.'
                      : 'This sensitive operation requires your explicit confirmation before running.')}
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="min-h-[38px] rounded-xl border border-slate-200 px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = pendingConfirm;
                  setPendingConfirm(null);
                  void executeConfirmedAction(act);
                }}
                className="min-h-[38px] rounded-xl bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                {lang === 'ar' ? 'موافق وتنفيذ' : 'Confirm & Execute'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
