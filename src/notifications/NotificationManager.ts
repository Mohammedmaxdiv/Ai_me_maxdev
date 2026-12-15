import { create } from 'zustand';
import { eventBus, type NotificationEventPayload } from '@/src/realtime/EventBus';

interface NotificationStoreState {
  notifications: NotificationEventPayload[];
  push: (input: Omit<NotificationEventPayload, 'id' | 'createdAt'>) => void;
  dismiss: (id: string) => void;
  clearAll: () => void;
}

export const useNotificationStore = create<NotificationStoreState>((set) => ({
  notifications: [],

  push(input) {
    const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `notif-${Date.now()}`;
    const item: NotificationEventPayload = {
      ...input,
      id,
      createdAt: Date.now(),
    };
    set((state) => ({
      notifications: [item, ...state.notifications].slice(0, 4),
    }));
    if (typeof window !== 'undefined') {
      setTimeout(() => {
        set((state) => ({
          notifications: state.notifications.filter((n) => n.id !== id),
        }));
      }, 5500);
    }
  },

  dismiss(id) {
    set((state) => ({
      notifications: state.notifications.filter((n) => n.id !== id),
    }));
  },

  clearAll() {
    set({ notifications: [] });
  },
}));

export const notificationManager = {
  notify(input: Omit<NotificationEventPayload, 'id' | 'createdAt'>) {
    useNotificationStore.getState().push(input);
    eventBus.emit('notification:push', {
      ...input,
      id: `evt-${Date.now()}`,
      createdAt: Date.now(),
    });
  },
};
