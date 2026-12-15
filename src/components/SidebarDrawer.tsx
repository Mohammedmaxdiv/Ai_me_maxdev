import {
  Activity,
  Cpu,
  FolderOpen,
  Github,
  KeyRound,
  MessageSquare,
  Plus,
  Settings,
  X,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import type { AppPage } from '@/src/types';
import { t } from '@/src/utils/i18n';

export function SidebarDrawer() {
  const {
    sidebarOpen,
    activePage,
    conversations,
    activeConversationId,
    settings,
    setSidebarOpen,
    setActivePage,
    createConversation,
    selectConversation,
  } = useAppStore();

  const lang = settings.language;
  const isRtl = lang === 'ar';

  const navItems: { id: AppPage; label: string; icon: typeof MessageSquare }[] = [
    { id: 'chats', label: t(lang, 'chats'), icon: MessageSquare },
    { id: 'github', label: t(lang, 'githubWorkspace'), icon: Github },
    { id: 'tasks', label: t(lang, 'tasksMonitor'), icon: Activity },
    { id: 'multi-device', label: t(lang, 'multiDevice'), icon: Cpu },
    { id: 'api-keys', label: t(lang, 'apiKeys'), icon: KeyRound },
    { id: 'files', label: t(lang, 'files'), icon: FolderOpen },
    { id: 'settings', label: t(lang, 'settings'), icon: Settings },
  ];

  if (!sidebarOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs transition-opacity"
        onClick={() => setSidebarOpen(false)}
      />

      {/* Drawer Panel */}
      <aside
        className={`relative z-10 flex h-full w-[290px] max-w-[85vw] flex-col border-e border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0F1520] ${
          isRtl ? 'ms-0' : 'me-0'
        }`}
      >
        {/* Header */}
        <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
            {t(lang, 'appName')}
          </span>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label={t(lang, 'cancel')}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Primary Action: New Chat */}
        <div className="p-3">
          <button
            type="button"
            onClick={() => void createConversation()}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>{t(lang, 'newChat')}</span>
          </button>
        </div>

        {/* 5 Required Navigation Items */}
        <nav className="space-y-1 px-3 pb-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePage(item.id)}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mx-3 border-t border-slate-200 dark:border-slate-800" />

        {/* Recent Conversations Quick Access */}
        <div className="flex-1 overflow-y-auto px-3 py-3">
          <div className="mb-2 px-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            {t(lang, 'chats')}
          </div>
          {conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-400 dark:text-slate-500">
              {t(lang, 'noChatsYet')}
            </p>
          ) : (
            <div className="space-y-1">
              {conversations.slice(0, 20).map((conv) => {
                const isSelected = activePage === 'chat' && conv.id === activeConversationId;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => void selectConversation(conv.id)}
                    className={`flex min-h-[40px] w-full items-center justify-between rounded-xl px-3 py-2 text-start text-sm transition-colors ${
                      isSelected
                        ? 'bg-slate-100 font-medium text-slate-900 dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span className="truncate">{conv.title}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
