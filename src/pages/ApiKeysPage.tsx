import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import type { ApiKeyEntry, KeyStatus, ProviderId } from '@/src/types';
import { secureKeyStorage } from '@/src/storage/secureStorage';
import { ProviderLogo } from '@/src/components/BrandLogos';
import { t } from '@/src/utils/i18n';

export function ApiKeysPage() {
  const {
    settings,
    apiKeys,
    updateSettings,
    addApiKey,
    updateApiKey,
    deleteApiKey,
    testApiKeyConnection,
  } = useAppStore();

  const lang = settings.language;
  const storageInfo = secureKeyStorage.getStorageBackendInfo();

  const [providerId, setProviderId] = useState<Exclude<ProviderId, 'local'>>('gemini');
  const [label, setLabel] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [priority, setPriority] = useState(1);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editSecret, setEditSecret] = useState('');
  const [editPriority, setEditPriority] = useState(1);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretKey.trim()) return;
    await addApiKey({
      providerId,
      label,
      secretKey,
      priority: Number(priority) || 1,
    });
    setLabel('');
    setSecretKey('');
    setPriority((p) => p + 1);
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    await testApiKeyConnection(id);
    setTestingId(null);
  };

  const startEdit = (entry: ApiKeyEntry) => {
    setEditingId(entry.id);
    setEditLabel(entry.label);
    setEditSecret('');
    setEditPriority(entry.priority);
  };

  const saveEdit = async (id: string) => {
    await updateApiKey(id, {
      label: editLabel,
      priority: Number(editPriority) || 1,
      ...(editSecret.trim() ? { secretKey: editSecret.trim() } : {}),
    });
    setEditingId(null);
    setEditSecret('');
  };

  const renderStatus = (status: KeyStatus) => {
    switch (status) {
      case 'valid':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{t(lang, 'statusValid')}</span>
          </span>
        );
      case 'quota_exceeded':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>{t(lang, 'statusQuota')}</span>
          </span>
        );
      case 'invalid':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400">
            <XCircle className="h-3.5 w-3.5" />
            <span>{t(lang, 'statusInvalid')}</span>
          </span>
        );
      case 'error':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400">
            <XCircle className="h-3.5 w-3.5" />
            <span>{t(lang, 'statusError')}</span>
          </span>
        );
      default:
        return (
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {t(lang, 'statusUntested')}
          </span>
        );
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            {t(lang, 'apiKeysTitle')}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t(lang, 'apiKeysSubtitle')}
          </p>
        </div>

        {/* Billing & Security Notices */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{t(lang, 'billingNoticeTitle')}</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-800 dark:text-amber-200/80">
              {t(lang, 'billingNoticeBody')}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <ShieldCheck className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
              <span>{storageInfo.label}</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {t(lang, 'storageSecurityNoteWeb')}
            </p>
          </div>
        </div>

        {/* Add Key Form */}
        <form
          onSubmit={(e) => void handleAdd(e)}
          className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70"
        >
          <h2 className="mb-4 text-base font-semibold text-slate-900 dark:text-white">
            {t(lang, 'addKey')}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'provider')}
              </label>
              <select
                value={providerId}
                onChange={(e) => setProviderId(e.target.value as Exclude<ProviderId, 'local'>)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="gemini">Google Gemini</option>
                <option value="grok">Grok / xAI</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'priority')}
              </label>
              <input
                type="number"
                min={1}
                max={99}
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value))}
                className="tabular-nums min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'keyLabel')}
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t(lang, 'keyLabelPlaceholder')}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
                {t(lang, 'keyValue')}
              </label>
              <input
                type="password"
                value={secretKey}
                onChange={(e) => setSecretKey(e.target.value)}
                placeholder={t(lang, 'keyValuePlaceholder')}
                autoComplete="off"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
              <input
                type="checkbox"
                checked={settings.useServerGeminiFallback}
                onChange={(e) => void updateSettings({ useServerGeminiFallback: e.target.checked })}
                className="h-4 w-4 rounded accent-teal-700"
              />
              <span>{t(lang, 'serverFallbackToggle')}</span>
            </label>

            <button
              type="submit"
              disabled={!secretKey.trim()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-40 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Plus className="h-4 w-4" />
              <span>{t(lang, 'addKey')}</span>
            </button>
          </div>
        </form>

        {/* Keys Grouped by Provider */}
        {(['gemini', 'grok'] as const).map((pid) => {
          const providerKeys = apiKeys.filter((k) => k.providerId === pid);
          return (
            <section
              key={pid}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70"
            >
              <div className="flex items-center gap-2.5 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <ProviderLogo providerId={pid} size={20} />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {pid === 'gemini' ? 'Google Gemini' : 'Grok / xAI'}
                </h3>
              </div>

              {providerKeys.length === 0 ? (
                <div className="px-5 py-6 text-sm text-slate-500 dark:text-slate-400">
                  {t(lang, 'noKeysForProvider')}
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {providerKeys.map((entry) => {
                    const isEditing = editingId === entry.id;
                    return (
                      <div key={entry.id} className="p-4 sm:px-5">
                        {isEditing ? (
                          <div className="grid gap-3 sm:grid-cols-3">
                            <input
                              type="text"
                              value={editLabel}
                              onChange={(e) => setEditLabel(e.target.value)}
                              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                            />
                            <input
                              type="password"
                              value={editSecret}
                              onChange={(e) => setEditSecret(e.target.value)}
                              placeholder="Leave blank to keep current key"
                              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                            />
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={1}
                                value={editPriority}
                                onChange={(e) => setEditPriority(Number(e.target.value))}
                                className="tabular-nums min-h-[40px] w-20 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                              />
                              <button
                                type="button"
                                onClick={() => void saveEdit(entry.id)}
                                className="min-h-[40px] rounded-lg bg-teal-700 px-3 text-xs font-medium text-white"
                              >
                                {t(lang, 'save')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700"
                              >
                                {t(lang, 'cancel')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <KeyRound className="h-4 w-4 text-slate-400" />
                                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                  {entry.label}
                                </span>
                                <span className="tabular-nums text-xs text-slate-500 dark:text-slate-400">
                                  #{entry.priority}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <span className="font-mono" dir="ltr">
                                  {entry.maskedPreview}
                                </span>
                                <span aria-hidden="true">·</span>
                                {renderStatus(entry.status)}
                              </div>
                              {entry.lastError && (
                                <p className="text-xs text-rose-600 dark:text-rose-400">
                                  {entry.lastError}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleTest(entry.id)}
                                disabled={testingId === entry.id}
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                <RefreshCw
                                  className={`h-3.5 w-3.5 ${
                                    testingId === entry.id ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>
                                  {testingId === entry.id
                                    ? t(lang, 'testing')
                                    : t(lang, 'testKey')}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  void updateApiKey(entry.id, { enabled: !entry.enabled })
                                }
                                className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                                  entry.enabled
                                    ? 'border-teal-600/30 bg-teal-50 text-teal-800 dark:border-teal-500/30 dark:bg-teal-950/40 dark:text-teal-300'
                                    : 'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                                }`}
                              >
                                {entry.enabled ? t(lang, 'enabled') : t(lang, 'disabled')}
                              </button>

                              <button
                                type="button"
                                onClick={() => startEdit(entry)}
                                aria-label={t(lang, 'edit')}
                                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() => void deleteApiKey(entry.id)}
                                aria-label={t(lang, 'delete')}
                                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
