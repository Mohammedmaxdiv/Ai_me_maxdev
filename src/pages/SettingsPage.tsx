import { useState } from 'react';
import { Globe, Moon, Sun, Trash2 } from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { t } from '@/src/utils/i18n';

export function SettingsPage() {
  const {
    settings,
    conversations,
    files,
    setLanguage,
    setTheme,
    updateSettings,
    clearAllConversations,
    clearAllFiles,
  } = useAppStore();

  const lang = settings.language;
  const [confirmClearChats, setConfirmClearChats] = useState(false);
  const [confirmClearFiles, setConfirmClearFiles] = useState(false);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          {t(lang, 'settingsTitle')}
        </h1>

        {/* Language & Appearance */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
          <h2 className="mb-4 text-base font-semibold text-slate-900 dark:text-white">
            {t(lang, 'appearanceAndLang')}
          </h2>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                <Globe className="h-4 w-4 text-slate-400" />
                <span>{t(lang, 'languageLabel')}</span>
              </div>
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => void setLanguage('ar')}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    lang === 'ar'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  العربية (RTL)
                </button>
                <button
                  type="button"
                  onClick={() => void setLanguage('en')}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    lang === 'en'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  English (LTR)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                {settings.theme === 'dark' ? (
                  <Moon className="h-4 w-4 text-slate-400" />
                ) : (
                  <Sun className="h-4 w-4 text-slate-400" />
                )}
                <span>{t(lang, 'themeLabel')}</span>
              </div>
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => void setTheme('light')}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    settings.theme === 'light'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t(lang, 'lightMode')}
                </button>
                <button
                  type="button"
                  onClick={() => void setTheme('dark')}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-medium transition-colors ${
                    settings.theme === 'dark'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t(lang, 'darkMode')}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* AI & Context Behavior */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
          <h2 className="mb-4 text-base font-semibold text-slate-900 dark:text-white">
            {t(lang, 'aiBehavior')}
          </h2>

          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'systemPromptLabel')}
              </label>
              <textarea
                rows={3}
                value={settings.systemPrompt}
                onChange={(e) => void updateSettings({ systemPrompt: e.target.value })}
                placeholder={
                  lang === 'ar'
                    ? 'مثال: أجب بإيجاز ودقة تقنية عالية...'
                    : 'e.g. Respond concisely with precise engineering explanations...'
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <label className="flex min-h-[40px] cursor-pointer items-center justify-between gap-3 text-sm text-slate-700 dark:text-slate-200">
              <span>{t(lang, 'streamingLabel')}</span>
              <input
                type="checkbox"
                checked={settings.streamingEnabled}
                onChange={(e) => void updateSettings({ streamingEnabled: e.target.checked })}
                className="h-4 w-4 accent-teal-700"
              />
            </label>

            <label className="flex min-h-[40px] cursor-pointer items-center justify-between gap-3 text-sm text-slate-700 dark:text-slate-200">
              <span>{t(lang, 'showThinkingLabel')}</span>
              <input
                type="checkbox"
                checked={settings.showThinkingProcess}
                onChange={(e) => void updateSettings({ showThinkingProcess: e.target.checked })}
                className="h-4 w-4 accent-teal-700"
              />
            </label>

            <label className="flex min-h-[40px] cursor-pointer items-center justify-between gap-3 text-sm text-slate-700 dark:text-slate-200">
              <span>{t(lang, 'autoSummarizeLabel')}</span>
              <input
                type="checkbox"
                checked={settings.autoSummarizeContext}
                onChange={(e) => void updateSettings({ autoSummarizeContext: e.target.checked })}
                className="h-4 w-4 accent-teal-700"
              />
            </label>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>{t(lang, 'contextThresholdLabel')}</span>
                <span className="tabular-nums font-medium">
                  {Math.round(settings.contextThresholdRatio * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={90}
                value={Math.round(settings.contextThresholdRatio * 100)}
                onChange={(e) =>
                  void updateSettings({ contextThresholdRatio: Number(e.target.value) / 100 })
                }
                className="w-full accent-teal-700"
              />
            </div>
          </div>
        </section>

        {/* Local Storage Management */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70">
          <h2 className="mb-4 text-base font-semibold text-slate-900 dark:text-white">
            {t(lang, 'storageSection')}
          </h2>

          <div className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
            <span className="tabular-nums text-slate-600 dark:text-slate-400">
              {t(lang, 'chats')}: {conversations.length}
            </span>
            <button
              type="button"
              onClick={() => {
                if (!confirmClearChats) {
                  setConfirmClearChats(true);
                  setTimeout(() => setConfirmClearChats(false), 3500);
                  return;
                }
                setConfirmClearChats(false);
                void clearAllConversations();
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 px-3.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{confirmClearChats ? t(lang, 'confirmClear') : t(lang, 'clearAllChats')}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 py-2 pt-3 text-sm dark:border-slate-800">
            <span className="tabular-nums text-slate-600 dark:text-slate-400">
              {t(lang, 'files')}: {files.length}
            </span>
            <button
              type="button"
              onClick={() => {
                if (!confirmClearFiles) {
                  setConfirmClearFiles(true);
                  setTimeout(() => setConfirmClearFiles(false), 3500);
                  return;
                }
                setConfirmClearFiles(false);
                void clearAllFiles();
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 px-3.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{confirmClearFiles ? t(lang, 'confirmClear') : t(lang, 'clearAllFiles')}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
