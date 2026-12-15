import { useEffect, useState } from 'react';
import { ChevronDown, Menu, Plus, Wifi, WifiOff } from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { getAllModels, getModelById } from '@/src/providers/orchestrator';
import { t } from '@/src/utils/i18n';

export function TopBar() {
  const {
    activePage,
    settings,
    conversations,
    activeConversationId,
    apiKeys,
    serverHasGeminiKey,
    setSidebarOpen,
    createConversation,
    switchModelOrProvider,
  } = useAppStore();

  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onUp = () => setIsOnline(true);
    const onDown = () => setIsOnline(false);
    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
    };
  }, []);

  const lang = settings.language;
  const activeConv = conversations.find((c) => c.id === activeConversationId);
  const currentModelId = activeConv?.modelId ?? settings.defaultModelId;
  const currentProviderId = activeConv?.providerId ?? settings.defaultProviderId;
  const currentModel = getModelById(currentModelId);

  const hasEnabledUserKey =
    currentProviderId !== 'local' &&
    apiKeys.some((k) => k.providerId === currentProviderId && k.enabled);

  const connectionStatusText = (() => {
    if (!isOnline) return t(lang, 'connectionOffline');
    if (currentProviderId === 'local') return t(lang, 'connectionLocalPhase3');
    if (hasEnabledUserKey) return t(lang, 'connectionReady');
    if (currentProviderId === 'gemini' && settings.useServerGeminiFallback && serverHasGeminiKey) {
      return t(lang, 'connectionServerFallback');
    }
    return t(lang, 'connectionNeedsKey');
  })();

  const allModels = getAllModels();
  const pageTitleMap: Record<string, string> = {
    chat: t(lang, 'appName'),
    chats: t(lang, 'chats'),
    github: t(lang, 'githubWorkspace'),
    tasks: t(lang, 'tasksMonitor'),
    'multi-device': t(lang, 'multiDevice'),
    'api-keys': t(lang, 'apiKeys'),
    files: t(lang, 'files'),
    settings: t(lang, 'settings'),
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-3 backdrop-blur-md dark:border-slate-800 dark:bg-[#0B0F17]/90 sm:px-5">
      {/* Zone 1: Menu + Brand / Page Title */}
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          aria-label={t(lang, 'menu')}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-teal-600 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="shrink-0 whitespace-nowrap text-sm font-semibold tracking-tight text-slate-900 dark:text-white sm:text-base">
          {pageTitleMap[activePage]}
        </span>
      </div>

      {/* Zone 2: Model Selector (shown cleanly on chat screen) */}
      {activePage === 'chat' ? (
        <div className="relative flex min-w-0 items-center">
          <button
            type="button"
            onClick={() => setModelMenuOpen((v) => !v)}
            className="inline-flex min-h-[40px] max-w-[155px] items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 sm:max-w-[260px] sm:gap-1.5 sm:px-3 sm:text-sm"
          >
            <span className="truncate">{currentModel?.name ?? currentModelId}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
          </button>

          {modelMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setModelMenuOpen(false)}
              />
              <div className="absolute top-12 start-1/2 z-50 w-72 -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900 ltr:-translate-x-1/2 rtl:translate-x-1/2 sm:w-80">
                {(['gemini', 'grok', 'local'] as const).map((pid) => {
                  const group = allModels.filter((m) => m.providerId === pid);
                  const groupLabel =
                    pid === 'gemini'
                      ? 'Google Gemini'
                      : pid === 'grok'
                      ? 'Grok / xAI'
                      : 'Local Model (GGUF)';
                  return (
                    <div key={pid} className="mb-1 last:mb-0">
                      <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {groupLabel}
                      </div>
                      {group.map((m) => {
                        const selected = m.id === currentModelId;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              void switchModelOrProvider(m.providerId, m.id);
                              setModelMenuOpen(false);
                            }}
                            className={`flex w-full flex-col rounded-xl px-3 py-2 text-start transition-colors ${
                              selected
                                ? 'bg-teal-50 text-teal-900 dark:bg-teal-950/60 dark:text-teal-200'
                                : 'text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-medium">{m.name}</span>
                              {!m.phaseAvailable && (
                                <span className="text-[11px] text-amber-600 dark:text-amber-400">
                                  Phase 3
                                </span>
                              )}
                            </div>
                            <span className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {lang === 'ar' ? m.descriptionAr : m.descriptionEn}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : (
        <div />
      )}

      {/* Zone 3: Connection status + New Chat action */}
      <div className="flex shrink-0 items-center gap-2">
        <div
          className="hidden items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 sm:flex"
          title={connectionStatusText}
        >
          {isOnline ? (
            <Wifi className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
          )}
          <span className="whitespace-nowrap">{connectionStatusText}</span>
        </div>

        <button
          type="button"
          onClick={() => void createConversation()}
          aria-label={t(lang, 'newChat')}
          title={t(lang, 'newChat')}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Plus className="h-5 w-5" />
        </button>
      </div>
    </header>
  );
}
