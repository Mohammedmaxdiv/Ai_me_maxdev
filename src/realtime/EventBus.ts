import type { AppTask } from '@/src/types';
import type { ClusterEventEntry, ClusterServerState, ClusterTask } from '@/src/cluster/types';

export interface NotificationEventPayload {
  id: string;
  level: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message?: string;
  createdAt: number;
}

export interface AetherEventMap {
  'task:updated': AppTask;
  'task:removed': { taskId: string };
  'tasks:cleared': { count: number };
  'ws:status': { connected: boolean; reconnecting: boolean; attempt: number };
  'cluster:state': ClusterServerState;
  'cluster:event': ClusterEventEntry;
  'cluster:task_updated': ClusterTask;
  'notification:push': NotificationEventPayload;
  'artifact:saved': { fileId: string; name: string };
}

type Listener<T> = (payload: T) => void;

class TypedEventBus {
  private readonly listeners = new Map<keyof AetherEventMap, Set<Listener<unknown>>>();

  on<K extends keyof AetherEventMap>(event: K, listener: Listener<AetherEventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<unknown>);
    return () => {
      set?.delete(listener as Listener<unknown>);
    };
  }

  emit<K extends keyof AetherEventMap>(event: K, payload: AetherEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of Array.from(set)) {
      try {
        (listener as Listener<AetherEventMap[K]>)(payload);
      } catch {
        // Isolate subscriber errors so real-time stream never crashes
      }
    }
  }
}

export const eventBus = new TypedEventBus();
