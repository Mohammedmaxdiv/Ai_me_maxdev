import { useState } from 'react';
import { Send } from 'lucide-react';
import type { InteractiveBlock } from '@/src/interactive/schemas/protocol';
import type { ActionDispatcher } from '@/src/interactive/components/ActionControls';
import { useAppStore } from '@/src/stores/useAppStore';

export function TextInputBlockView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'text_input' }>;
  onAction: ActionDispatcher;
}) {
  const lang = useAppStore((s) => s.settings.language);
  const [value, setValue] = useState(block.defaultValue ?? '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    const prefix = block.onSubmitPromptPrefix ? `${block.onSubmitPromptPrefix}: ` : `${block.label}: `;
    void onAction({ type: 'send_prompt', prompt: `${prefix}${value.trim()}` });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80"
    >
      <label className="block text-xs font-medium text-slate-700 dark:text-slate-200" dir="auto">
        {block.label}
      </label>
      <div className="mt-2 flex gap-2">
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={block.placeholder}
          className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        <button
          type="submit"
          disabled={!value.trim()}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
        >
          <Send className="h-3.5 w-3.5" />
          <span>{block.submitLabel || (lang === 'ar' ? 'إرسال' : 'Submit')}</span>
        </button>
      </div>
    </form>
  );
}

export function CheckboxBlockView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'checkbox' }>;
  onAction: ActionDispatcher;
}) {
  const lang = useAppStore((s) => s.settings.language);
  const [checked, setChecked] = useState(Boolean(block.defaultChecked));

  return (
    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-800 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-200">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => {
          const next = e.target.checked;
          setChecked(next);
          if (block.submitOnChange) {
            void onAction({
              type: 'send_prompt',
              prompt: `${block.label}: ${next ? (lang === 'ar' ? 'نعم' : 'Yes') : lang === 'ar' ? 'لا' : 'No'}`,
            });
          }
        }}
        className="h-4 w-4 accent-teal-700"
      />
      <span dir="auto">{block.label}</span>
    </label>
  );
}

export function CheckboxGroupBlockView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'checkbox_group' }>;
  onAction: ActionDispatcher;
}) {
  const lang = useAppStore((s) => s.settings.language);
  const [selected, setSelected] = useState<string[]>(block.defaultValues ?? []);

  const toggle = (val: string) => {
    setSelected((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200" dir="auto">
        {block.label}
      </div>
      <div className="mt-2.5 space-y-2">
        {block.options.map((opt) => (
          <label key={opt.value} className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={selected.includes(opt.value)}
              onChange={() => toggle(opt.value)}
              className="h-4 w-4 accent-teal-700"
            />
            <span dir="auto">{opt.label}</span>
          </label>
        ))}
      </div>
      <button
        type="button"
        disabled={selected.length === 0}
        onClick={() => {
          const labels = block.options.filter((o) => selected.includes(o.value)).map((o) => o.label);
          void onAction({
            type: 'send_prompt',
            prompt: `${block.label}: ${labels.join('، ')}`,
          });
        }}
        className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
      >
        {block.submitLabel || (lang === 'ar' ? 'إرسال الاختيارات' : 'Submit choices')}
      </button>
    </div>
  );
}

export function RadioGroupBlockView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'radio_group' }>;
  onAction: ActionDispatcher;
}) {
  const lang = useAppStore((s) => s.settings.language);
  const [selected, setSelected] = useState(block.defaultValue ?? block.options[0]?.value ?? '');

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200" dir="auto">
        {block.label}
      </div>
      <div className="mt-2.5 space-y-2">
        {block.options.map((opt) => (
          <label key={opt.value} className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
            <input
              type="radio"
              name={block.id || block.name}
              value={opt.value}
              checked={selected === opt.value}
              onChange={() => setSelected(opt.value)}
              className="h-4 w-4 accent-teal-700"
            />
            <span dir="auto">{opt.label}</span>
          </label>
        ))}
      </div>
      <button
        type="button"
        disabled={!selected}
        onClick={() => {
          const chosen = block.options.find((o) => o.value === selected)?.label || selected;
          void onAction({ type: 'send_prompt', prompt: `${block.label}: ${chosen}` });
        }}
        className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
      >
        {block.submitLabel || (lang === 'ar' ? 'تأكيد الاختيار' : 'Confirm selection')}
      </button>
    </div>
  );
}

export function SelectBlockView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'select' }>;
  onAction: ActionDispatcher;
}) {
  const lang = useAppStore((s) => s.settings.language);
  const [value, setValue] = useState(block.defaultValue ?? block.options[0]?.value ?? '');

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
      <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200" dir="auto">
        {block.label}
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <select
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        >
          {block.options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            const label = block.options.find((o) => o.value === value)?.label || value;
            void onAction({ type: 'send_prompt', prompt: `${block.label}: ${label}` });
          }}
          className="inline-flex min-h-[42px] items-center rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 dark:bg-teal-600"
        >
          {block.submitLabel || (lang === 'ar' ? 'اختيار' : 'Apply')}
        </button>
      </div>
    </div>
  );
}

export function SliderBlockView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'slider' }>;
  onAction: ActionDispatcher;
}) {
  const lang = useAppStore((s) => s.settings.language);
  const [val, setVal] = useState<number>(block.defaultValue ?? block.min);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
        <span dir="auto">{block.label}</span>
        <span className="tabular-nums font-mono text-teal-700 dark:text-teal-400">
          {val} {block.unit ?? ''}
        </span>
      </div>
      <div className="mt-2.5 flex items-center gap-3">
        <input
          type="range"
          min={block.min}
          max={block.max}
          step={block.step ?? 1}
          value={val}
          onChange={(e) => setVal(Number(e.target.value))}
          className="flex-1 accent-teal-700"
        />
        <button
          type="button"
          onClick={() =>
            void onAction({
              type: 'send_prompt',
              prompt: `${block.label}: ${val}${block.unit ? ` ${block.unit}` : ''}`,
            })
          }
          className="inline-flex min-h-[38px] items-center rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 dark:bg-teal-600"
        >
          {block.submitLabel || (lang === 'ar' ? 'تطبيق' : 'Apply')}
        </button>
      </div>
    </div>
  );
}

export function DatePickerBlockView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'date_picker' }>;
  onAction: ActionDispatcher;
}) {
  const lang = useAppStore((s) => s.settings.language);
  const [date, setDate] = useState(block.defaultValue ?? '');

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
      <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200" dir="auto">
        {block.label}
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          type="date"
          value={date}
          min={block.min}
          max={block.max}
          onChange={(e) => setDate(e.target.value)}
          className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        <button
          type="button"
          disabled={!date}
          onClick={() => void onAction({ type: 'send_prompt', prompt: `${block.label}: ${date}` })}
          className="inline-flex min-h-[42px] items-center rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600"
        >
          {block.submitLabel || (lang === 'ar' ? 'تأكيد التاريخ' : 'Confirm date')}
        </button>
      </div>
    </div>
  );
}

export function InteractiveFormBlockView({
  block,
  onAction,
}: {
  block: Extract<InteractiveBlock, { type: 'form' }>;
  onAction: ActionDispatcher;
}) {
  const lang = useAppStore((s) => s.settings.language);
  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const init: Record<string, unknown> = {};
    for (const f of block.fields) {
      if (f.defaultValue !== undefined) {
        init[f.name] = f.defaultValue;
      } else if (f.fieldType === 'checkbox') {
        init[f.name] = false;
      } else if (f.fieldType === 'checkbox_group') {
        init[f.name] = [];
      } else if (f.fieldType === 'slider') {
        init[f.name] = f.min ?? 0;
      } else if ((f.fieldType === 'select' || f.fieldType === 'radio_group') && f.options?.[0]) {
        init[f.name] = f.options[0].value;
      } else {
        init[f.name] = '';
      }
    }
    return init;
  });
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);

    const summaryLines = block.fields.map((f) => {
      const raw = values[f.name];
      if (Array.isArray(raw)) {
        const mapped = (f.options ?? []).filter((o) => raw.includes(o.value)).map((o) => o.label);
        return `- ${f.label}: ${mapped.join('، ') || '-'}`;
      }
      if (typeof raw === 'boolean') {
        return `- ${f.label}: ${raw ? (lang === 'ar' ? 'نعم' : 'Yes') : lang === 'ar' ? 'لا' : 'No'}`;
      }
      const optMatch = f.options?.find((o) => o.value === raw);
      return `- ${f.label}: ${optMatch ? optMatch.label : String(raw || '-')}`;
    });

    const promptText =
      lang === 'ar'
        ? `تم إرسال بيانات النموذج (${block.title}):\n${summaryLines.join('\n')}`
        : `Submitted form (${block.title}):\n${summaryLines.join('\n')}`;

    if (block.action && block.action.type === 'run_cluster_action') {
      void onAction({
        ...block.action,
        clusterParams: {
          ...(block.action.clusterParams ?? {}),
          ...Object.fromEntries(
            Object.entries(values).filter(
              ([, v]) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
            ) as Array<[string, string | number | boolean]>
          ),
        },
      });
      return;
    }

    void onAction({ type: 'submit_form', prompt: promptText });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80"
    >
      <div>
        <h4 className="text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
          {block.title}
        </h4>
        {block.description && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400" dir="auto">
            {block.description}
          </p>
        )}
      </div>

      <div className="space-y-3.5">
        {block.fields.map((field) => {
          const val = values[field.name];
          return (
            <div key={field.name} className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200" dir="auto">
                {field.label} {field.required && <span className="text-rose-500">*</span>}
              </label>

              {field.fieldType === 'textarea' ? (
                <textarea
                  rows={3}
                  required={field.required}
                  value={String(val ?? '')}
                  placeholder={field.placeholder}
                  onChange={(e) => setValues((p) => ({ ...p, [field.name]: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              ) : field.fieldType === 'select' ? (
                <select
                  value={String(val ?? '')}
                  onChange={(e) => setValues((p) => ({ ...p, [field.name]: e.target.value }))}
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {(field.options ?? []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : field.fieldType === 'radio_group' ? (
                <div className="flex flex-wrap gap-3">
                  {(field.options ?? []).map((opt) => (
                    <label key={opt.value} className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                      <input
                        type="radio"
                        name={`${block.id || 'form'}-${field.name}`}
                        checked={val === opt.value}
                        onChange={() => setValues((p) => ({ ...p, [field.name]: opt.value }))}
                        className="h-4 w-4 accent-teal-700"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              ) : field.fieldType === 'checkbox' ? (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) => setValues((p) => ({ ...p, [field.name]: e.target.checked }))}
                    className="h-4 w-4 accent-teal-700"
                  />
                  <span>{field.placeholder || (lang === 'ar' ? 'نعم' : 'Yes')}</span>
                </label>
              ) : field.fieldType === 'checkbox_group' ? (
                <div className="flex flex-wrap gap-3">
                  {(field.options ?? []).map((opt) => {
                    const arr = Array.isArray(val) ? (val as string[]) : [];
                    return (
                      <label key={opt.value} className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={arr.includes(opt.value)}
                          onChange={() => {
                            const next = arr.includes(opt.value)
                              ? arr.filter((x) => x !== opt.value)
                              : [...arr, opt.value];
                            setValues((p) => ({ ...p, [field.name]: next }));
                          }}
                          className="h-4 w-4 accent-teal-700"
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              ) : field.fieldType === 'slider' ? (
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={field.min ?? 0}
                    max={field.max ?? 100}
                    step={field.step ?? 1}
                    value={Number(val ?? field.min ?? 0)}
                    onChange={(e) => setValues((p) => ({ ...p, [field.name]: Number(e.target.value) }))}
                    className="flex-1 accent-teal-700"
                  />
                  <span className="tabular-nums font-mono text-xs text-teal-700 dark:text-teal-400">
                    {String(val ?? field.min ?? 0)}
                  </span>
                </div>
              ) : (
                <input
                  type={field.fieldType === 'date' ? 'date' : field.fieldType === 'number' ? 'number' : 'text'}
                  required={field.required}
                  min={field.min}
                  max={field.max}
                  value={String(val ?? '')}
                  placeholder={field.placeholder}
                  onChange={(e) => setValues((p) => ({ ...p, [field.name]: e.target.value }))}
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="submit"
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2 text-xs font-medium text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
        >
          <Send className="h-3.5 w-3.5" />
          <span>{block.submitLabel || (lang === 'ar' ? 'إرسال النموذج' : 'Submit Form')}</span>
        </button>
        {submitted && (
          <span className="text-xs text-teal-700 dark:text-teal-400">
            {lang === 'ar' ? 'تم الإرسال إلى المحادثة' : 'Sent to chat'}
          </span>
        )}
      </div>
    </form>
  );
}
