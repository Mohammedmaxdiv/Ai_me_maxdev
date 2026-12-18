import { useEffect, useState } from 'react';
import {
  ChevronDown,
  Download,
  LayoutGrid,
  Menu,
  Mic,
  MoreVertical,
  SlidersHorizontal,
  SquarePen,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { getAllModels, getModelById } from '@/src/providers/orchestrator';
import { localLlamaRuntime } from '@/src/inference/LocalLlamaRuntime';
import { AetherLogoMark, ModelFamilyLogo, ProviderLogo } from '@/src/components/BrandLogos';
import { notificationManager } from '@/src/notifications/NotificationManager';
import { triggerDeviceDownload } from '@/src/services/fileCreator';
import { formatUserErrorMessage } from '@/src/utils/errorTranslator';
import { t } from '@/src/utils/i18n';

interface TopBarProps {
  onOpenVoiceHandsFree?: () => void;
  onOpenGenerationSettings?: () => void;
}

export function TopBar({ onOpenVoiceHandsFree, onOpenGenerationSettings }: TopBarProps) {
  const {
    activePage,
    settings,
    conversations,
    activeConversationId,
    localModels,
    loadedLocalModelId,
    apiKeys,
    serverHasGeminiKey,
    setSidebarOpen,
    setActivePage,
    createConversation,
    switchModelOrProvider,
    loadLocalModel,
    exportConversationsJson,
    setStatusBanner,
  } = useAppStore();

  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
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
  const currentCloudModel = getModelById(currentModelId);
  const currentLocalModel = localModels.find((m) => m.id === currentModelId);
  const currentDisplayName = currentLocalModel?.name ?? currentCloudModel?.name ?? currentModelId;

  const hasEnabledUserKey =
    currentProviderId !== 'local' &&
    apiKeys.some((k) => k.providerId === currentProviderId && k.enabled);

  const isLocalLoaded = localLlamaRuntime.isLoaded();
  const connectionStatusText = (() => {
    if (currentProviderId === 'local') {
      return isLocalLoaded ? t(lang, 'connectionLocalReady') : t(lang, 'connectionLocalStandby');
    }
    if (!isOnline) return t(lang, 'connectionOffline');
    if (hasEnabledUserKey) return t(lang, 'connectionReady');
    if (currentProviderId === 'gemini' && settings.useServerGeminiFallback && serverHasGeminiKey) {
      return t(lang, 'connectionServerFallback');
    }
    return t(lang, 'connectionNeedsKey');
  })();

  const allCloudModels = getAllModels().filter((m) => m.providerId !== 'local');
  const readyLocalModels = localModels.filter(
    (m) => m.isDownloaded || Boolean(localLlamaRuntime.getLocalBlobs(m.id)) || m.id === loadedLocalModelId
  );

  const pageTitleMap: Record<string, string> = {
    chat: t(lang, 'chat'),
    chats: t(lang, 'chats'),
    models: t(lang, 'models'),
    pals: t(lang, 'pals'),
    benchmark: t(lang, 'benchmark'),
    github: t(lang, 'githubWorkspace'),
    tasks: t(lang, 'tasksMonitor'),
    'multi-device': t(lang, 'multiDevice'),
    'api-keys': t(lang, 'apiKeys'),
    files: t(lang, 'files'),
    settings: t(lang, 'settings'),
  };

  const handleExportChats = () => {
    setMoreMenuOpen(false);
    const json = exportConversationsJson();
    const blob = new Blob([json], { type: 'application/json' });
    void triggerDeviceDownload(blob, `aethernet-chats-${Date.now()}.json`).catch((err) => {
      notificationManager.notify({
        level: 'error',
        title: lang === 'ar' ? 'تعذر حفظ ملف المحادثات' : 'Failed to export chats',
        message: formatUserErrorMessage(err, lang),
      });
    });
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-[#0B0F17] sm:px-5">
      {/* Zone 1: Menu + Page Title */}
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          aria-label={t(lang, 'menu')}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-800 transition-colors hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
        >
          <Menu className="h-5 w-5" />
        </button>
        <AetherLogoMark size={24} />
        <span className="shrink-0 whitespace-nowrap text-sm font-bold tracking-tight text-slate-900 dark:text-white sm:text-base">
          {pageTitleMap[activePage] || t(lang, 'appName')}
        </span>
      </div>

      {/* Zone 2: Unified Model Selector (Local GGUF + Cloud Gemini/Grok) */}
      {activePage === 'chat' ? (
        <div className="relative flex min-w-0 items-center">
          <button
            type="button"
            onClick={() => setModelMenuOpen((v) => !v)}
            className="inline-flex min-h-[40px] max-w-[175px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 sm:max-w-[270px] sm:px-3 sm:text-sm"
          >
            {currentLocalModel ? (
              <ModelFamilyLogo family={currentLocalModel.family} size={18} />
            ) : (
              <ProviderLogo providerId={currentProviderId} size={16} />
            )}
            <span className="truncate">{currentDisplayName}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
          </button>

          {modelMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setModelMenuOpen(false)} />
              <div className="fixed inset-x-3 top-15 z-50 mx-auto max-h-[75vh] max-w-sm overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
                {/* Local llama.cpp GGUF Section */}
                <div className="mb-2 border-b border-slate-100 pb-2 dark:border-slate-800">
                  <div className="flex items-center justify-between px-3 py-1.5">
                    <span className="text-[11px] font-bold text-teal-700 dark:text-teal-400">
                      {lang === 'ar' ? 'النماذج المحلية (llama.cpp GGUF)' : 'Local GGUF (llama.cpp)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setModelMenuOpen(false);
                        setActivePage('models');
                      }}
                      className="text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      {lang === 'ar' ? 'إدارة' : 'Manage'}
                    </button>
                  </div>

                  {readyLocalModels.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setModelMenuOpen(false);
                        setActivePage('models');
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-start text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <span>{lang === 'ar' ? 'اختر ملف .gguf أو نزّل من Hugging Face' : 'Pick .gguf or download from Hugging Face'}</span>
                      <LayoutGrid className="h-4 w-4 text-teal-600" />
                    </button>
                  ) : (
                    readyLocalModels.map((lm) => {
                      const selected = lm.id === currentModelId && currentProviderId === 'local';
                      const activeLoaded = loadedLocalModelId === lm.id;
                      return (
                        <button
                          key={lm.id}
                          type="button"
                          onClick={async () => {
                            setModelMenuOpen(false);
                            if (!activeLoaded) {
                              try {
                                await loadLocalModel(lm);
                              } catch (err) {
                                const msg = formatUserErrorMessage(err, lang);
                                setStatusBanner(msg);
                                notificationManager.notify({
                                  level: 'error',
                                  title: lang === 'ar' ? `تعذر تحميل ${lm.name}` : `Failed to load ${lm.name}`,
                                  message: msg,
                                });
                              }
                            } else {
                              await switchModelOrProvider('local', lm.id);
                            }
                          }}
                          className={`flex w-full flex-col rounded-xl px-3 py-2 text-start transition-colors ${
                            selected
                              ? 'bg-teal-50 text-teal-900 dark:bg-teal-950/60 dark:text-teal-200'
                              : 'text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <ModelFamilyLogo family={lm.family} size={20} />
                              <span className="truncate text-sm font-semibold">{lm.name}</span>
                            </div>
                            {activeLoaded && (
                              <span className="rounded-md bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {lang === 'ar' ? 'نشط' : 'Loaded'}
                              </span>
                            )}
                          </div>
                          <span className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {lm.quantization || 'GGUF'} · llama.cpp
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Cloud Gemini & Grok */}
                {(['gemini', 'grok'] as const).map((pid) => {
                  const group = allCloudModels.filter((m) => m.providerId === pid);
                  const groupLabel = pid === 'gemini' ? 'Google Gemini' : 'Grok / xAI';
                  return (
                    <div key={pid} className="mb-1.5 last:mb-0">
                      <div className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        <ProviderLogo providerId={pid} size={15} />
                        <span>{groupLabel}</span>
                      </div>
                      {group.map((m) => {
                        const selected = m.id === currentModelId && currentProviderId === m.providerId;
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
                            <span className="text-sm font-medium">{m.name}</span>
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

      {/* Zone 3: Connection status + New Chat + Overflow Menu */}
      <div className="flex shrink-0 items-center gap-1">
        <div
          className="hidden items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 sm:flex me-1"
          title={connectionStatusText}
        >
          {isOnline || currentProviderId === 'local' ? (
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
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-800 transition-colors hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
        >
          <SquarePen className="h-5 w-5" />
        </button>

        {activePage === 'chat' && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              aria-label="More options"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-800 transition-colors hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <MoreVertical className="h-5 w-5" />
            </button>

            {moreMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMoreMenuOpen(false)} />
                <div className="absolute end-0 top-12 z-50 w-56 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onOpenGenerationSettings?.();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-start text-sm font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <SlidersHorizontal className="h-4 w-4 text-slate-500" />
                    <span>{lang === 'ar' ? 'إعدادات التوليد' : 'Generation Settings'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setActivePage('models');
                    }}
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-start text-sm font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <LayoutGrid className="h-4 w-4 text-slate-500" />
                    <span>{t(lang, 'models')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onOpenVoiceHandsFree?.();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-start text-sm font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <Mic className="h-4 w-4 text-teal-600" />
                    <span>{lang === 'ar' ? 'محادثة صوتية حرة' : 'Hands-Free Voice'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportChats}
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-start text-sm font-medium text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <Download className="h-4 w-4 text-slate-500" />
                    <span>{lang === 'ar' ? 'تصدير/حفظ المحادثات' : 'Export Chats (JSON)'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
