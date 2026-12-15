import { create } from 'zustand';
import type { AppTask, AppTaskEvent, AppTaskStep, TaskStatus } from '@/src/types';
import { eventBus } from '@/src/realtime/EventBus';
import { progressManager } from '@/src/realtime/ProgressManager';
import { getTaskKindDescriptor } from '@/src/tasks/TaskRegistry';

interface TaskStoreState {
  tasks: AppTask[];
  createTask: (input: {
    taskId?: string;
    name: string;
    kind: AppTask['kind'];
    deviceId?: string;
    deviceName?: string;
    steps?: string[];
    cancellable?: boolean;
    conversationId?: string;
    messageId?: string;
    initialProgress?: number | null;
    onCancel?: () => void | Promise<void>;
    onRetry?: () => void | Promise<void>;
  }) => AppTask;
  startStep: (taskId: string, stepIndexOrId: number | string, detail?: string) => void;
  completeStep: (taskId: string, stepIndexOrId: number | string, detail?: string) => void;
  addDynamicStep: (taskId: string, label: string, status?: TaskStatus, detail?: string) => string;
  updateDynamicStep: (taskId: string, stepId: string, status: TaskStatus, detail?: string) => void;
  setProgress: (taskId: string, percent: number | null, stageLabel?: string) => void;
  logEvent: (taskId: string, message: string, level?: AppTaskEvent['level']) => void;
  completeTask: (taskId: string, details?: string) => void;
  failTask: (taskId: string, errorMessage: string) => void;
  cancelTask: (taskId: string) => Promise<void>;
  retryTask: (taskId: string) => Promise<void>;
  hasRetryHandler: (taskId: string) => boolean;
  clearFinished: () => void;
  getTaskById: (taskId: string) => AppTask | undefined;
}

const cancelHandlers = new Map<string, () => void | Promise<void>>();
const retryHandlers = new Map<string, () => void | Promise<void>>();

export const useTaskStore = create<TaskStoreState>((set, get) => ({
  tasks: [],

  createTask(input) {
    const taskId = input.taskId || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `task-${Date.now()}`);
    const desc = getTaskKindDescriptor(input.kind);
    const stepLabels = input.steps ?? desc.defaultStepsAr;
    const now = Date.now();

    const steps: AppTaskStep[] = stepLabels.map((label, idx) => ({
      id: `step-${idx + 1}`,
      label,
      status: idx === 0 ? 'running' : 'queued',
      startedAt: idx === 0 ? now : undefined,
    }));

    const task: AppTask = {
      taskId,
      name: input.name,
      kind: input.kind,
      deviceId: input.deviceId || 'local-device',
      deviceName: input.deviceName || 'الجهاز المحلي',
      status: 'running',
      startedAt: now,
      progressPercent: input.initialProgress !== undefined ? input.initialProgress : null,
      estimatedRemainingMs: null,
      currentStageLabel: steps[0]?.label,
      cancellable: input.cancellable ?? desc.cancellableByDefault,
      conversationId: input.conversationId,
      messageId: input.messageId,
      steps,
      events: [
        {
          timestamp: now,
          level: 'info',
          message: `بدء العملية: ${input.name}`,
        },
      ],
    };

    if (input.onCancel) cancelHandlers.set(taskId, input.onCancel);
    if (input.onRetry) retryHandlers.set(taskId, input.onRetry);

    set((state) => ({
      tasks: [task, ...state.tasks].slice(0, 80),
    }));
    eventBus.emit('task:updated', task);
    return task;
  },

  startStep(taskId, stepIndexOrId, detail) {
    const now = Date.now();
    set((state) => {
      const tasks = state.tasks.map((task) => {
        if (task.taskId !== taskId || task.status !== 'running') return task;
        const steps = task.steps.map((s, idx) => {
          const match = typeof stepIndexOrId === 'number' ? idx === stepIndexOrId : s.id === stepIndexOrId;
          if (match) {
            return { ...s, status: 'running' as const, detail: detail ?? s.detail, startedAt: s.startedAt ?? now };
          }
          if (s.status === 'running') {
            return { ...s, status: 'completed' as const, endedAt: now };
          }
          return s;
        });
        const activeStep = steps.find((s) => s.status === 'running');
        const nextProgress =
          task.progressPercent !== null
            ? task.progressPercent
            : progressManager.computeDeterministicPercent(steps);
        const updated: AppTask = {
          ...task,
          steps,
          currentStageLabel: activeStep?.label ?? task.currentStageLabel,
          progressPercent: nextProgress,
          estimatedRemainingMs: progressManager.estimateRemainingMs(task.startedAt, nextProgress, task.status),
        };
        eventBus.emit('task:updated', updated);
        return updated;
      });
      return { tasks };
    });
  },

  completeStep(taskId, stepIndexOrId, detail) {
    const now = Date.now();
    set((state) => {
      const tasks = state.tasks.map((task) => {
        if (task.taskId !== taskId) return task;
        let nextRunningIndex = -1;
        const steps = task.steps.map((s, idx) => {
          const match = typeof stepIndexOrId === 'number' ? idx === stepIndexOrId : s.id === stepIndexOrId;
          if (match) {
            nextRunningIndex = idx + 1;
            return { ...s, status: 'completed' as const, detail: detail ?? s.detail, endedAt: now };
          }
          return s;
        });
        if (nextRunningIndex >= 0 && nextRunningIndex < steps.length && steps[nextRunningIndex].status === 'queued') {
          steps[nextRunningIndex] = {
            ...steps[nextRunningIndex],
            status: 'running',
            startedAt: now,
          };
        }
        const activeStep = steps.find((s) => s.status === 'running');
        const nextProgress = progressManager.computeDeterministicPercent(steps);
        const updated: AppTask = {
          ...task,
          steps,
          currentStageLabel: activeStep?.label ?? task.currentStageLabel,
          progressPercent: nextProgress,
          estimatedRemainingMs: progressManager.estimateRemainingMs(task.startedAt, nextProgress, task.status),
        };
        eventBus.emit('task:updated', updated);
        return updated;
      });
      return { tasks };
    });
  },

  addDynamicStep(taskId, label, status = 'running', detail) {
    const stepId = `dyn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = Date.now();
    set((state) => {
      const tasks = state.tasks.map((task) => {
        if (task.taskId !== taskId) return task;
        const steps: AppTaskStep[] = [
          ...task.steps,
          { id: stepId, label, status, detail, startedAt: now },
        ];
        const updated: AppTask = {
          ...task,
          steps,
          currentStageLabel: status === 'running' ? label : task.currentStageLabel,
          events: [
            ...task.events,
            { timestamp: now, level: 'info' as const, message: detail ? `${label}: ${detail}` : label },
          ].slice(-50),
        };
        eventBus.emit('task:updated', updated);
        return updated;
      });
      return { tasks };
    });
    return stepId;
  },

  updateDynamicStep(taskId, stepId, status, detail) {
    const now = Date.now();
    set((state) => {
      const tasks = state.tasks.map((task) => {
        if (task.taskId !== taskId) return task;
        const steps = task.steps.map((s) =>
          s.id === stepId
            ? {
                ...s,
                status,
                detail: detail ?? s.detail,
                endedAt: status === 'completed' || status === 'failed' || status === 'cancelled' ? now : s.endedAt,
              }
            : s
        );
        const updated: AppTask = {
          ...task,
          steps,
          events:
            detail || status !== 'running'
              ? [
                  ...task.events,
                  {
                    timestamp: now,
                    level: (status === 'failed' ? 'error' : status === 'completed' ? 'success' : 'info') as AppTaskEvent['level'],
                    message: detail || steps.find((s) => s.id === stepId)?.label || status,
                  },
                ].slice(-50)
              : task.events,
        };
        eventBus.emit('task:updated', updated);
        return updated;
      });
      return { tasks };
    });
  },

  setProgress(taskId, percent, stageLabel) {
    set((state) => {
      const tasks = state.tasks.map((task) => {
        if (task.taskId !== taskId) return task;
        const clamped = percent === null ? null : Math.min(100, Math.max(0, Math.round(percent)));
        const updated: AppTask = {
          ...task,
          progressPercent: clamped,
          currentStageLabel: stageLabel ?? task.currentStageLabel,
          estimatedRemainingMs: progressManager.estimateRemainingMs(task.startedAt, clamped, task.status),
        };
        eventBus.emit('task:updated', updated);
        return updated;
      });
      return { tasks };
    });
  },

  logEvent(taskId, message, level = 'info') {
    const now = Date.now();
    set((state) => {
      const tasks = state.tasks.map((task) => {
        if (task.taskId !== taskId) return task;
        const updated: AppTask = {
          ...task,
          events: [...task.events, { timestamp: now, level, message }].slice(-50),
        };
        eventBus.emit('task:updated', updated);
        return updated;
      });
      return { tasks };
    });
  },

  completeTask(taskId, details) {
    const now = Date.now();
    set((state) => {
      const tasks = state.tasks.map((task) => {
        if (task.taskId !== taskId) return task;
        if (task.status === 'cancelled' || task.status === 'failed') return task;
        const steps = task.steps.map((s) =>
          s.status === 'queued' || s.status === 'running'
            ? { ...s, status: 'completed' as const, endedAt: s.endedAt ?? now }
            : s
        );
        const updated: AppTask = {
          ...task,
          status: 'completed',
          endedAt: now,
          progressPercent: 100,
          estimatedRemainingMs: 0,
          details: details ?? task.details,
          steps,
          events: [
            ...task.events,
            { timestamp: now, level: 'success' as const, message: details || 'اكتملت العملية بنجاح.' },
          ].slice(-50),
        };
        eventBus.emit('task:updated', updated);
        return updated;
      });
      return { tasks };
    });
    cancelHandlers.delete(taskId);
  },

  failTask(taskId, errorMessage) {
    const now = Date.now();
    set((state) => {
      const tasks = state.tasks.map((task) => {
        if (task.taskId !== taskId) return task;
        if (task.status === 'cancelled') return task;
        const steps = task.steps.map((s) =>
          s.status === 'running' ? { ...s, status: 'failed' as const, endedAt: now, detail: errorMessage } : s
        );
        const updated: AppTask = {
          ...task,
          status: 'failed',
          endedAt: now,
          estimatedRemainingMs: null,
          error: errorMessage,
          steps,
          events: [
            ...task.events,
            { timestamp: now, level: 'error' as const, message: errorMessage },
          ].slice(-50),
        };
        eventBus.emit('task:updated', updated);
        return updated;
      });
      return { tasks };
    });
    cancelHandlers.delete(taskId);
  },

  async cancelTask(taskId) {
    const handler = cancelHandlers.get(taskId);
    if (handler) {
      try {
        await handler();
      } catch {
        // Ignore handler abort error
      }
      cancelHandlers.delete(taskId);
    }
    const now = Date.now();
    set((state) => {
      const tasks = state.tasks.map((task) => {
        if (task.taskId !== taskId) return task;
        const steps = task.steps.map((s) =>
          s.status === 'running' || s.status === 'queued'
            ? { ...s, status: 'cancelled' as const, endedAt: now }
            : s
        );
        const updated: AppTask = {
          ...task,
          status: 'cancelled',
          endedAt: now,
          estimatedRemainingMs: null,
          steps,
          events: [
            ...task.events,
            { timestamp: now, level: 'warning' as const, message: 'تم إيقاف العملية بناءً على طلب المستخدم.' },
          ].slice(-50),
        };
        eventBus.emit('task:updated', updated);
        return updated;
      });
      return { tasks };
    });
  },

  async retryTask(taskId) {
    const handler = retryHandlers.get(taskId);
    if (handler) {
      await handler();
    }
  },

  hasRetryHandler(taskId) {
    return retryHandlers.has(taskId);
  },

  clearFinished() {
    const runningOnly = get().tasks.filter((t) => t.status === 'running' || t.status === 'queued');
    const removedCount = get().tasks.length - runningOnly.length;
    set({ tasks: runningOnly });
    eventBus.emit('tasks:cleared', { count: removedCount });
  },

  getTaskById(taskId) {
    return get().tasks.find((t) => t.taskId === taskId);
  },
}));

export const taskManager = {
  createTask: (...args: Parameters<TaskStoreState['createTask']>) =>
    useTaskStore.getState().createTask(...args),
  startStep: (...args: Parameters<TaskStoreState['startStep']>) =>
    useTaskStore.getState().startStep(...args),
  completeStep: (...args: Parameters<TaskStoreState['completeStep']>) =>
    useTaskStore.getState().completeStep(...args),
  addDynamicStep: (...args: Parameters<TaskStoreState['addDynamicStep']>) =>
    useTaskStore.getState().addDynamicStep(...args),
  updateDynamicStep: (...args: Parameters<TaskStoreState['updateDynamicStep']>) =>
    useTaskStore.getState().updateDynamicStep(...args),
  setProgress: (...args: Parameters<TaskStoreState['setProgress']>) =>
    useTaskStore.getState().setProgress(...args),
  logEvent: (...args: Parameters<TaskStoreState['logEvent']>) =>
    useTaskStore.getState().logEvent(...args),
  completeTask: (...args: Parameters<TaskStoreState['completeTask']>) =>
    useTaskStore.getState().completeTask(...args),
  failTask: (...args: Parameters<TaskStoreState['failTask']>) =>
    useTaskStore.getState().failTask(...args),
  cancelTask: (...args: Parameters<TaskStoreState['cancelTask']>) =>
    useTaskStore.getState().cancelTask(...args),
  retryTask: (...args: Parameters<TaskStoreState['retryTask']>) =>
    useTaskStore.getState().retryTask(...args),
};
