import { useState } from 'react';
import { Check, Edit3, Plus, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import type { PalPersona, ProviderId } from '@/src/types';
import { t } from '@/src/utils/i18n';

const TONE_CLASSES: Record<PalPersona['colorTone'], string> = {
  blue: 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-950/40 dark:border-blue-800 dark:text-blue-300',
  emerald: 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300',
  indigo: 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-300',
  amber: 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300',
  rose: 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300',
};

export function PalsPage() {
  const { settings, pals, localModels, savePal, deletePal, activatePal } = useAppStore();
  const lang = settings.language;

  const [editing, setEditing] = useState<PalPersona | null>(null);
  const [name, setName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [preferredProviderId, setPreferredProviderId] = useState<ProviderId | ''>('');
  const [preferredModelId, setPreferredModelId] = useState('');
  const [voiceRate, setVoiceRate] = useState(1.0);
  const [colorTone, setColorTone] = useState<PalPersona['colorTone']>('blue');

  const openNewModal = () => {
    setEditing({
      id: crypto.randomUUID(),
      name: '',
      roleTitle: '',
      systemPrompt: '',
      voiceRate: 1.0,
      colorTone: 'blue',
      createdAt: Date.now(),
    });
    setName('');
    setRoleTitle('');
    setSystemPrompt('');
    setPreferredProviderId('');
    setPreferredModelId('');
    setVoiceRate(1.0);
    setColorTone('blue');
  };

  const openEditModal = (pal: PalPersona) => {
    setEditing(pal);
    setName(pal.name);
    setRoleTitle(pal.roleTitle);
    setSystemPrompt(pal.systemPrompt);
    setPreferredProviderId(pal.preferredProviderId ?? '');
    setPreferredModelId(pal.preferredModelId ?? '');
    setVoiceRate(pal.voiceRate ?? 1.0);
    setColorTone(pal.colorTone);
  };

  const handleSave = async () => {
    if (!editing || !name.trim()) return;
    await savePal({
      ...editing,
      name: name.trim(),
      roleTitle: roleTitle.trim() || (lang === 'ar' ? 'رفيق ذكي مخصص' : 'Custom Assistant'),
      systemPrompt: systemPrompt.trim(),
      preferredProviderId: preferredProviderId || undefined,
      preferredModelId: preferredModelId || undefined,
      voiceRate,
      colorTone,
    });
    setEditing(null);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{t(lang, 'pals')}</h1>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {lang === 'ar'
                ? 'شخصيات وتوجيهات ذكية مخصّصة (الرفاق) تعمل مع نماذجك المحلية عبر llama.cpp أو السحابية.'
                : 'Custom AI personas with tailored system prompts, voices, and preferred local/cloud models.'}
            </p>
          </div>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>{lang === 'ar' ? 'إنشاء رفيق جديد' : 'New Pal'}</span>
          </button>
        </div>

        {/* Active Pal Indicator */}
        {settings.activePalId && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50 p-3.5 text-xs dark:border-teal-800 dark:bg-teal-950/30">
            <div className="flex items-center gap-2 font-semibold text-teal-900 dark:text-teal-200">
              <Sparkles className="h-4 w-4 text-teal-600" />
              <span>
                {lang === 'ar' ? 'الرفيق النشط حالياً: ' : 'Active Pal: '}
                {pals.find((p) => p.id === settings.activePalId)?.name}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void activatePal(undefined)}
              className="rounded-lg border border-teal-300 bg-white px-2.5 py-1 font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-700 dark:bg-slate-900 dark:text-teal-200"
            >
              {lang === 'ar' ? 'إلغاء التفعيل' : 'Deactivate'}
            </button>
          </div>
        )}

        {/* Pals Grid */}
        <div className="grid gap-3.5 sm:grid-cols-2">
          {pals.map((pal) => {
            const isActive = settings.activePalId === pal.id;
            return (
              <div
                key={pal.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-xs transition dark:bg-slate-900/90 ${
                  isActive
                    ? 'border-teal-600 ring-2 ring-teal-500/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`flex h-10 w-10 items-center justify-center rounded-xl border ${TONE_CLASSES[pal.colorTone]}`}
                      >
                        <Wand2 className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{pal.name}</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{pal.roleTitle}</p>
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 line-clamp-3 rounded-xl bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-600 dark:bg-slate-950/60 dark:text-slate-300">
                    {pal.systemPrompt || (lang === 'ar' ? 'بدون توجيه مخصص' : 'No custom prompt')}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => void activatePal(isActive ? undefined : pal.id)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                      isActive
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500'
                    }`}
                  >
                    {isActive && <Check className="h-3.5 w-3.5" />}
                    <span>
                      {isActive
                        ? lang === 'ar'
                          ? 'مُفعّل الآن'
                          : 'Active'
                        : lang === 'ar'
                          ? 'استخدام في الدردشة'
                          : 'Use in Chat'}
                    </span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(pal)}
                      aria-label={t(lang, 'edit')}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deletePal(pal.id)}
                      aria-label={t(lang, 'delete')}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Create / Edit Pal Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'إعداد الرفيق الذكي' : 'Configure Pal Persona'}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                  {lang === 'ar' ? 'الاسم' : 'Name'}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                  {lang === 'ar' ? 'التخصص / الوصف القصير' : 'Role Description'}
                </label>
                <input
                  type="text"
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                  {t(lang, 'systemPromptLabel')}
                </label>
                <textarea
                  rows={4}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                    {lang === 'ar' ? 'نموذج محلي مفضل (اختياري)' : 'Preferred Local Model'}
                  </label>
                  <select
                    value={preferredModelId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPreferredModelId(val);
                      setPreferredProviderId(val ? 'local' : '');
                    }}
                    className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="">{lang === 'ar' ? 'استخدام النموذج الحالي' : 'Use Current Model'}</option>
                    {localModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                    {lang === 'ar' ? `سرعة الصوت (${voiceRate.toFixed(1)}x)` : `Voice Rate (${voiceRate.toFixed(1)}x)`}
                  </label>
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.1}
                    value={voiceRate}
                    onChange={(e) => setVoiceRate(Number(e.target.value))}
                    className="mt-2.5 w-full accent-teal-700"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                {(['blue', 'emerald', 'indigo', 'amber', 'rose'] as const).map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    onClick={() => setColorTone(tone)}
                    className={`h-8 w-8 rounded-full border-2 ${TONE_CLASSES[tone]} ${
                      colorTone === tone ? 'ring-2 ring-slate-900 dark:ring-white' : 'opacity-70'
                    }`}
                    aria-label={tone}
                  />
                ))}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[40px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={!name.trim()}
                className="min-h-[40px] rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
