import {
  Activity,
  Cpu,
  FolderOpen,
  Gauge,
  Github,
  KeyRound,
  LayoutGrid,
  MessageSquare,
  Plus,
  Settings,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { AetherLogoMark } from '@/src/components/BrandLogos';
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
    { id: 'chat', label: t(lang, 'chat'), icon: MessageSquare },
    { id: 'pals', label: t(lang, 'pals'), icon: Wand2 },
    { id: 'models', label: t(lang, 'models'), icon: LayoutGrid },
    { id: 'benchmark', label: t(lang, 'benchmark'), icon: Gauge },
    { id: 'multi-device', label: t(lang, 'multiDevice'), icon: Cpu },
    { id: 'github', label: t(lang, 'githubWorkspace'), icon: Github },
    { id: 'tasks', label: t(lang, 'tasksMonitor'), icon: Activity },
    { id: 'api-keys', label: t(lang, 'apiKeys'), icon: KeyRound },
    { id: 'files', label: t(lang, 'files'), icon: FolderOpen },
    { id: 'settings', label: t(lang, 'settings'), icon: Settings },
  ];

  if (!sidebarOpen) return null;

  const now = Date.now();
  const oneDayMs = 86_400_000;
  const thisWeekMs = 7 * oneDayMs;

  const grouped = {
    today: conversations.filter((c) => now - c.updatedAt < oneDayMs),
    week: conversations.filter((c) => now - c.updatedAt >= oneDayMs && now - c.updatedAt < thisWeekMs),
    older: conversations.filter((c) => now - c.updatedAt >= thisWeekMs),
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs transition-opacity"
        onClick={() => setSidebarOpen(false)}
      />

      {/* Drawer Panel */}
      <aside
        className={`relative z-10 flex h-full w-[295px] max-w-[85vw] flex-col border-e border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0F1520] ${
          isRtl ? 'ms-0' : 'me-0'
        }`}
      >
        {/* Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <AetherLogoMark size={26} />
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
              {t(lang, 'appName')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label={t(lang, 'cancel')}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Nav + Grouped History */}
        <div className="flex-1 overflow-y-auto px-3 py-3">
          {/* Primary Action: New Chat */}
          <button
            type="button"
            onClick={() => void createConversation()}
            className="mb-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Plus className="h-4 w-4" />
            <span>{t(lang, 'newChat')}</span>
          </button>

          {/* Navigation Items */}
          <nav className="space-y-1 pb-3">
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

          {/* AetherNet Plus Highlight Card (Inspired by PocketPal Plus, branded AetherNet) */}
          <button
            type="button"
            onClick={() => setActivePage('settings')}
            className="mb-3 flex w-full items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 p-3 text-start transition hover:bg-blue-100/70 dark:border-blue-900/50 dark:bg-blue-950/30 dark:hover:bg-blue-950/50"
          >
            <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {t(lang, 'aethernetPlus')}
              </div>
              <div className="truncate text-[11px] text-slate-600 dark:text-slate-400">
                {t(lang, 'aethernetPlusSubtitle')}
              </div>
            </div>
          </button>

          <div className="my-2 border-t border-slate-200 dark:border-slate-800" />

          {/* Chat History Sections */}
          {conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-400 dark:text-slate-500">
              {t(lang, 'noChatsYet')}
            </p>
          ) : (
            <div className="space-y-3">
              {[
                { key: 'today', label: lang === 'ar' ? 'اليوم' : 'Today', items: grouped.today },
                { key: 'week', label: lang === 'ar' ? 'هذا الأسبوع' : 'This Week', items: grouped.week },
                { key: 'older', label: lang === 'ar' ? 'أقدم' : 'Older', items: grouped.older },
              ].map((sec) =>
                sec.items.length > 0 ? (
                  <div key={sec.key}>
                    <div className="mb-1 px-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {sec.label}
                    </div>
                    <div className="space-y-1">
                      {sec.items.slice(0, 15).map((conv) => {
                        const isSelected = activePage === 'chat' && conv.id === activeConversationId;
                        return (
                          <button
                            key={conv.id}
                            type="button"
                            onClick={() => void selectConversation(conv.id)}
                            className={`flex min-h-[40px] w-full items-center justify-between rounded-xl px-3 py-2 text-start text-sm transition-colors ${
                              isSelected
                                ? 'bg-slate-100 font-semibold text-slate-900 dark:bg-slate-800 dark:text-white'
                                : 'text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <span className="truncate">{conv.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
