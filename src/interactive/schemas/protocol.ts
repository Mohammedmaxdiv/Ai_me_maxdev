export type SafeHttpUrl = string;

export interface InteractiveAction {
  type:
    | 'send_prompt'
    | 'submit_form'
    | 'run_cluster_action'
    | 'navigate_page'
    | 'open_modal'
    | 'copy_text'
    | 'open_url'
    | 'download_artifact'
    | 'open_file'
    | 'attach_file'
    | 'retry_last'
    | 'cancel_task'
    | 'github_commit_patch'
    | 'github_trigger_workflow'
    | 'confirm'
    | 'cancel';
  label?: string;
  prompt?: string;
  url?: string;
  page?: 'chat' | 'chats' | 'multi-device' | 'tasks' | 'api-keys' | 'files' | 'github' | 'settings';
  githubPayload?: {
    repoFullName: string;
    path?: string;
    branch?: string;
    message?: string;
    content?: string;
    expectedSha?: string;
    workflowIdOrFile?: string;
    ref?: string;
    inputs?: Record<string, string>;
  };
  text?: string;
  fileId?: string;
  taskId?: string;
  clusterCommand?:
    | 'discover'
    | 'start_server'
    | 'stop_server'
    | 'connect'
    | 'disconnect'
    | 'dispatch_task'
    | 'refresh_resources';
  clusterParams?: Record<string, string | number | boolean>;
  requireConfirm?: boolean;
  confirmTitle?: string;
  confirmMessage?: string;
  modalTitle?: string;
  modalBlocks?: InteractiveBlock[];
}

export interface FormFieldOption {
  label: string;
  value: string;
}

export interface InteractiveFormField {
  name: string;
  label: string;
  fieldType: 'text' | 'textarea' | 'number' | 'checkbox' | 'checkbox_group' | 'radio_group' | 'select' | 'slider' | 'date';
  placeholder?: string;
  defaultValue?: string | number | boolean | string[];
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: FormFieldOption[];
}

export interface ChartSeriesItem {
  key: string;
  label: string;
  color?: string;
}

export type InteractiveBlock =
  | {
      id?: string;
      type: 'button';
      label: string;
      variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
      disabled?: boolean;
      action: InteractiveAction;
    }
  | {
      id?: string;
      type: 'button_group';
      title?: string;
      buttons: Array<{
        id?: string;
        label: string;
        variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
        action: InteractiveAction;
      }>;
    }
  | {
      id?: string;
      type: 'confirm_actions';
      title: string;
      description?: string;
      confirmLabel?: string;
      cancelLabel?: string;
      retryLabel?: string;
      confirmAction: InteractiveAction;
      cancelAction?: InteractiveAction;
      retryAction?: InteractiveAction;
    }
  | {
      id?: string;
      type: 'text_input';
      name: string;
      label: string;
      placeholder?: string;
      defaultValue?: string;
      submitLabel?: string;
      onSubmitPromptPrefix?: string;
    }
  | {
      id?: string;
      type: 'checkbox';
      name: string;
      label: string;
      defaultChecked?: boolean;
      submitOnChange?: boolean;
    }
  | {
      id?: string;
      type: 'checkbox_group';
      name: string;
      label: string;
      options: FormFieldOption[];
      defaultValues?: string[];
      submitLabel?: string;
    }
  | {
      id?: string;
      type: 'radio_group';
      name: string;
      label: string;
      options: FormFieldOption[];
      defaultValue?: string;
      submitLabel?: string;
    }
  | {
      id?: string;
      type: 'select';
      name: string;
      label: string;
      options: FormFieldOption[];
      defaultValue?: string;
      submitLabel?: string;
    }
  | {
      id?: string;
      type: 'slider';
      name: string;
      label: string;
      min: number;
      max: number;
      step?: number;
      unit?: string;
      defaultValue?: number;
      submitLabel?: string;
    }
  | {
      id?: string;
      type: 'date_picker';
      name: string;
      label: string;
      defaultValue?: string;
      min?: string;
      max?: string;
      submitLabel?: string;
    }
  | {
      id?: string;
      type: 'form';
      title: string;
      description?: string;
      submitLabel?: string;
      cancelLabel?: string;
      fields: InteractiveFormField[];
      action?: InteractiveAction;
    }
  | {
      id?: string;
      type: 'modal_trigger';
      label: string;
      modalTitle: string;
      blocks: InteractiveBlock[];
    }
  | {
      id?: string;
      type: 'card';
      title: string;
      subtitle?: string;
      description?: string;
      metrics?: Array<{ label: string; value: string }>;
      actions?: Array<{ label: string; variant?: 'primary' | 'secondary' | 'danger'; action: InteractiveAction }>;
    }
  | {
      id?: string;
      type: 'card_grid';
      title?: string;
      cards: Array<{
        title: string;
        subtitle?: string;
        description?: string;
        metrics?: Array<{ label: string; value: string }>;
        actions?: Array<{ label: string; variant?: 'primary' | 'secondary' | 'danger'; action: InteractiveAction }>;
      }>;
    }
  | {
      id?: string;
      type: 'list';
      title?: string;
      ordered?: boolean;
      items: Array<{
        title: string;
        subtitle?: string;
        value?: string;
        action?: InteractiveAction;
      }>;
    }
  | {
      id?: string;
      type: 'table';
      title?: string;
      columns: Array<{ key: string; label: string; numeric?: boolean }>;
      rows: Array<Record<string, string | number | boolean | null>>;
      searchable?: boolean;
      sortable?: boolean;
    }
  | {
      id?: string;
      type: 'tabs';
      tabs: Array<{
        id: string;
        label: string;
        blocks: InteractiveBlock[];
      }>;
    }
  | {
      id?: string;
      type: 'collapsible';
      title: string;
      defaultOpen?: boolean;
      blocks: InteractiveBlock[];
    }
  | {
      id?: string;
      type: 'link';
      label: string;
      url: SafeHttpUrl;
      description?: string;
    }
  | {
      id?: string;
      type: 'copy_button';
      label: string;
      text: string;
    }
  | {
      id?: string;
      type: 'chart';
      title: string;
      chartType: 'bar' | 'line' | 'pie' | 'scatter';
      xKey: string;
      yKey?: string;
      series: ChartSeriesItem[];
      data: Array<Record<string, string | number>>;
    }
  | {
      id?: string;
      type: 'image';
      title?: string;
      src: string;
      alt?: string;
      caption?: string;
    }
  | {
      id?: string;
      type: 'image_gallery';
      title?: string;
      images: Array<{ src: string; alt?: string; caption?: string }>;
    }
  | {
      id?: string;
      type: 'video';
      title?: string;
      src: string;
      poster?: string;
      caption?: string;
    }
  | {
      id?: string;
      type: 'project_preview';
      projectName: string;
      primaryLanguage?: string;
      languages: string[];
      configFiles: string[];
      totalFiles: number;
      totalDirs: number;
      highlights?: string[];
    }
  | {
      id?: string;
      type: 'file_analysis';
      fileName: string;
      fileId?: string;
      extension: string;
      sizeBytes: number;
      summary: string;
      stats?: Array<{ label: string; value: string }>;
    };

const MAX_BLOCKS_PER_MESSAGE = 30;
const MAX_NESTING_DEPTH = 4;
const MAX_ROWS_PER_COLLECTION = 200;

export function sanitizeExternalHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeMediaSrc(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  return sanitizeExternalHref(trimmed);
}

function cleanText(val: unknown, maxLen = 1000): string {
  if (val === null || val === undefined) return '';
  return String(val).slice(0, maxLen);
}

function sanitizeAction(raw: unknown, depth: number): InteractiveAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  const allowedTypes = new Set([
    'send_prompt',
    'submit_form',
    'run_cluster_action',
    'navigate_page',
    'open_modal',
    'copy_text',
    'open_url',
    'download_artifact',
    'open_file',
    'attach_file',
    'retry_last',
    'cancel_task',
    'github_commit_patch',
    'github_trigger_workflow',
    'confirm',
    'cancel',
  ]);
  const type = typeof a.type === 'string' && allowedTypes.has(a.type)
    ? (a.type as InteractiveAction['type'])
    : 'send_prompt';

  const result: InteractiveAction = { type };
  if (typeof a.label === 'string') result.label = cleanText(a.label, 120);
  if (typeof a.prompt === 'string') result.prompt = cleanText(a.prompt, 4000);
  if (typeof a.text === 'string') result.text = cleanText(a.text, 20_000);
  if (typeof a.fileId === 'string') result.fileId = cleanText(a.fileId, 120);
  if (typeof a.taskId === 'string') result.taskId = cleanText(a.taskId, 120);

  if (type === 'open_url') {
    const safe = sanitizeExternalHref(a.url);
    if (!safe) return null;
    result.url = safe;
  }

  if (typeof a.page === 'string') {
    const allowedPages = new Set(['chat', 'chats', 'multi-device', 'tasks', 'api-keys', 'files', 'github', 'settings']);
    if (allowedPages.has(a.page)) {
      result.page = a.page as InteractiveAction['page'];
    }
  }

  const rawGh =
    (a.githubPayload && typeof a.githubPayload === 'object' ? a.githubPayload : null) ??
    (a.payload && typeof a.payload === 'object' ? a.payload : null);
  if (rawGh && (type === 'github_commit_patch' || type === 'github_trigger_workflow')) {
    const g = rawGh as Record<string, unknown>;
    const repoFullName = typeof g.repoFullName === 'string' ? cleanText(g.repoFullName, 200) : '';
    if (repoFullName.includes('/')) {
      const inputsObj: Record<string, string> = {};
      if (g.inputs && typeof g.inputs === 'object' && !Array.isArray(g.inputs)) {
        for (const [k, v] of Object.entries(g.inputs as Record<string, unknown>).slice(0, 20)) {
          inputsObj[cleanText(k, 80)] = cleanText(v, 500);
        }
      }
      result.githubPayload = {
        repoFullName,
        path: typeof g.path === 'string' ? cleanText(g.path, 500) : undefined,
        branch: typeof g.branch === 'string' ? cleanText(g.branch, 200) : undefined,
        message: typeof g.message === 'string' ? cleanText(g.message, 500) : undefined,
        content: typeof g.content === 'string' ? g.content.slice(0, 250_000) : undefined,
        expectedSha: typeof g.expectedSha === 'string' ? cleanText(g.expectedSha, 80) : undefined,
        workflowIdOrFile: typeof g.workflowIdOrFile === 'string' ? cleanText(g.workflowIdOrFile, 200) : undefined,
        ref: typeof g.ref === 'string' ? cleanText(g.ref, 200) : undefined,
        inputs: Object.keys(inputsObj).length > 0 ? inputsObj : undefined,
      };
      result.requireConfirm = true;
    }
  }

  if (typeof a.clusterCommand === 'string') {
    const allowedCmds = new Set([
      'discover',
      'start_server',
      'stop_server',
      'connect',
      'disconnect',
      'dispatch_task',
      'refresh_resources',
    ]);
    if (allowedCmds.has(a.clusterCommand)) {
      result.clusterCommand = a.clusterCommand as InteractiveAction['clusterCommand'];
    }
  }

  if (a.clusterParams && typeof a.clusterParams === 'object' && !Array.isArray(a.clusterParams)) {
    const cp: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(a.clusterParams as Record<string, unknown>).slice(0, 12)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        cp[cleanText(k, 40)] = typeof v === 'string' ? cleanText(v, 500) : v;
      }
    }
    result.clusterParams = cp;
  }

  if (typeof a.requireConfirm === 'boolean') result.requireConfirm = a.requireConfirm;
  if (typeof a.confirmTitle === 'string') result.confirmTitle = cleanText(a.confirmTitle, 140);
  if (typeof a.confirmMessage === 'string') result.confirmMessage = cleanText(a.confirmMessage, 400);
  if (typeof a.modalTitle === 'string') result.modalTitle = cleanText(a.modalTitle, 140);
  if (Array.isArray(a.modalBlocks) && depth < MAX_NESTING_DEPTH) {
    result.modalBlocks = sanitizeBlockArray(a.modalBlocks, depth + 1);
  }

  return result;
}

function sanitizeOptions(raw: unknown): FormFieldOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 50)
    .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
    .map((o) => ({
      label: cleanText(o.label ?? o.value, 160),
      value: cleanText(o.value ?? o.label, 160),
    }))
    .filter((o) => o.label.length > 0);
}

function sanitizeSingleBlock(raw: unknown, depth: number): InteractiveBlock | null {
  if (depth > MAX_NESTING_DEPTH || !raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  const type = typeof b.type === 'string' ? b.type : '';
  const id = typeof b.id === 'string' ? cleanText(b.id, 64) : undefined;

  switch (type) {
    case 'button': {
      const action = sanitizeAction(b.action, depth);
      if (!action) return null;
      return {
        id,
        type: 'button',
        label: cleanText(b.label || 'تنفيذ', 100),
        variant:
          b.variant === 'primary' || b.variant === 'danger' || b.variant === 'ghost'
            ? b.variant
            : 'secondary',
        disabled: Boolean(b.disabled),
        action,
      };
    }

    case 'button_group': {
      if (!Array.isArray(b.buttons)) return null;
      const buttons = b.buttons
        .slice(0, 12)
        .map((btn) => {
          if (!btn || typeof btn !== 'object') return null;
          const item = btn as Record<string, unknown>;
          const action = sanitizeAction(item.action, depth);
          if (!action) return null;
          return {
            id: typeof item.id === 'string' ? cleanText(item.id, 64) : undefined,
            label: cleanText(item.label || 'إجراء', 100),
            variant: (
              item.variant === 'primary' || item.variant === 'danger' || item.variant === 'ghost'
                ? item.variant
                : 'secondary'
            ) as 'primary' | 'secondary' | 'danger' | 'ghost',
            action,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (buttons.length === 0) return null;
      return {
        id,
        type: 'button_group',
        title: typeof b.title === 'string' ? cleanText(b.title, 160) : undefined,
        buttons,
      };
    }

    case 'confirm_actions': {
      const confirmAction = sanitizeAction(b.confirmAction, depth);
      if (!confirmAction) return null;
      return {
        id,
        type: 'confirm_actions',
        title: cleanText(b.title || 'تأكيد العملية', 160),
        description: typeof b.description === 'string' ? cleanText(b.description, 400) : undefined,
        confirmLabel: typeof b.confirmLabel === 'string' ? cleanText(b.confirmLabel, 60) : undefined,
        cancelLabel: typeof b.cancelLabel === 'string' ? cleanText(b.cancelLabel, 60) : undefined,
        retryLabel: typeof b.retryLabel === 'string' ? cleanText(b.retryLabel, 60) : undefined,
        confirmAction,
        cancelAction: sanitizeAction(b.cancelAction, depth) ?? undefined,
        retryAction: sanitizeAction(b.retryAction, depth) ?? undefined,
      };
    }

    case 'text_input':
      return {
        id,
        type: 'text_input',
        name: cleanText(b.name || 'input', 60),
        label: cleanText(b.label || 'أدخل القيمة', 160),
        placeholder: typeof b.placeholder === 'string' ? cleanText(b.placeholder, 160) : undefined,
        defaultValue: typeof b.defaultValue === 'string' ? cleanText(b.defaultValue, 1000) : undefined,
        submitLabel: typeof b.submitLabel === 'string' ? cleanText(b.submitLabel, 60) : undefined,
        onSubmitPromptPrefix:
          typeof b.onSubmitPromptPrefix === 'string' ? cleanText(b.onSubmitPromptPrefix, 200) : undefined,
      };

    case 'checkbox':
      return {
        id,
        type: 'checkbox',
        name: cleanText(b.name || 'agree', 60),
        label: cleanText(b.label || 'خيار', 180),
        defaultChecked: Boolean(b.defaultChecked),
        submitOnChange: Boolean(b.submitOnChange),
      };

    case 'checkbox_group': {
      const options = sanitizeOptions(b.options);
      if (options.length === 0) return null;
      return {
        id,
        type: 'checkbox_group',
        name: cleanText(b.name || 'choices', 60),
        label: cleanText(b.label || 'اختر ما يناسب', 180),
        options,
        defaultValues: Array.isArray(b.defaultValues) ? b.defaultValues.map((v) => cleanText(v, 100)) : [],
        submitLabel: typeof b.submitLabel === 'string' ? cleanText(b.submitLabel, 60) : undefined,
      };
    }

    case 'radio_group': {
      const options = sanitizeOptions(b.options);
      if (options.length === 0) return null;
      return {
        id,
        type: 'radio_group',
        name: cleanText(b.name || 'choice', 60),
        label: cleanText(b.label || 'اختر خياراً', 180),
        options,
        defaultValue: typeof b.defaultValue === 'string' ? cleanText(b.defaultValue, 120) : undefined,
        submitLabel: typeof b.submitLabel === 'string' ? cleanText(b.submitLabel, 60) : undefined,
      };
    }

    case 'select': {
      const options = sanitizeOptions(b.options);
      if (options.length === 0) return null;
      return {
        id,
        type: 'select',
        name: cleanText(b.name || 'selection', 60),
        label: cleanText(b.label || 'القائمة', 180),
        options,
        defaultValue: typeof b.defaultValue === 'string' ? cleanText(b.defaultValue, 120) : undefined,
        submitLabel: typeof b.submitLabel === 'string' ? cleanText(b.submitLabel, 60) : undefined,
      };
    }

    case 'slider': {
      const min = typeof b.min === 'number' && Number.isFinite(b.min) ? b.min : 0;
      const max = typeof b.max === 'number' && Number.isFinite(b.max) && b.max > min ? b.max : min + 100;
      return {
        id,
        type: 'slider',
        name: cleanText(b.name || 'range', 60),
        label: cleanText(b.label || 'القيمة', 180),
        min,
        max,
        step: typeof b.step === 'number' && b.step > 0 ? b.step : 1,
        unit: typeof b.unit === 'string' ? cleanText(b.unit, 20) : undefined,
        defaultValue: typeof b.defaultValue === 'number' ? b.defaultValue : min,
        submitLabel: typeof b.submitLabel === 'string' ? cleanText(b.submitLabel, 60) : undefined,
      };
    }

    case 'date_picker':
      return {
        id,
        type: 'date_picker',
        name: cleanText(b.name || 'date', 60),
        label: cleanText(b.label || 'اختر التاريخ', 180),
        defaultValue: typeof b.defaultValue === 'string' ? cleanText(b.defaultValue, 30) : undefined,
        min: typeof b.min === 'string' ? cleanText(b.min, 30) : undefined,
        max: typeof b.max === 'string' ? cleanText(b.max, 30) : undefined,
        submitLabel: typeof b.submitLabel === 'string' ? cleanText(b.submitLabel, 60) : undefined,
      };

    case 'form': {
      if (!Array.isArray(b.fields) || b.fields.length === 0) return null;
      const allowedFieldTypes = new Set([
        'text',
        'textarea',
        'number',
        'checkbox',
        'checkbox_group',
        'radio_group',
        'select',
        'slider',
        'date',
      ]);
      const fields: InteractiveFormField[] = b.fields
        .slice(0, 20)
        .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
        .map((f) => ({
          name: cleanText(f.name || 'field', 60),
          label: cleanText(f.label || 'حقل', 160),
          fieldType: (allowedFieldTypes.has(String(f.fieldType))
            ? f.fieldType
            : 'text') as InteractiveFormField['fieldType'],
          placeholder: typeof f.placeholder === 'string' ? cleanText(f.placeholder, 160) : undefined,
          defaultValue:
            typeof f.defaultValue === 'string' ||
            typeof f.defaultValue === 'number' ||
            typeof f.defaultValue === 'boolean' ||
            Array.isArray(f.defaultValue)
              ? (f.defaultValue as InteractiveFormField['defaultValue'])
              : undefined,
          required: Boolean(f.required),
          min: typeof f.min === 'number' ? f.min : undefined,
          max: typeof f.max === 'number' ? f.max : undefined,
          step: typeof f.step === 'number' ? f.step : undefined,
          options: f.options ? sanitizeOptions(f.options) : undefined,
        }));
      return {
        id,
        type: 'form',
        title: cleanText(b.title || 'نموذج تفاعلي', 160),
        description: typeof b.description === 'string' ? cleanText(b.description, 400) : undefined,
        submitLabel: typeof b.submitLabel === 'string' ? cleanText(b.submitLabel, 60) : undefined,
        cancelLabel: typeof b.cancelLabel === 'string' ? cleanText(b.cancelLabel, 60) : undefined,
        fields,
        action: sanitizeAction(b.action, depth) ?? undefined,
      };
    }

    case 'modal_trigger': {
      const blocks = sanitizeBlockArray(b.blocks, depth + 1);
      if (blocks.length === 0) return null;
      return {
        id,
        type: 'modal_trigger',
        label: cleanText(b.label || 'عرض التفاصيل', 100),
        modalTitle: cleanText(b.modalTitle || 'تفاصيل إضافية', 140),
        blocks,
      };
    }

    case 'card':
      return {
        id,
        type: 'card',
        title: cleanText(b.title || 'بطاقة', 180),
        subtitle: typeof b.subtitle === 'string' ? cleanText(b.subtitle, 180) : undefined,
        description: typeof b.description === 'string' ? cleanText(b.description, 1000) : undefined,
        metrics: Array.isArray(b.metrics)
          ? b.metrics
              .slice(0, 8)
              .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
              .map((m) => ({ label: cleanText(m.label, 80), value: cleanText(m.value, 80) }))
          : undefined,
        actions: Array.isArray(b.actions)
          ? b.actions
              .slice(0, 4)
              .map((a) => {
                if (!a || typeof a !== 'object') return null;
                const item = a as Record<string, unknown>;
                const act = sanitizeAction(item.action, depth);
                if (!act) return null;
                return {
                  label: cleanText(item.label || 'تنفيذ', 80),
                  variant: (
                    item.variant === 'primary' || item.variant === 'danger' ? item.variant : 'secondary'
                  ) as 'primary' | 'secondary' | 'danger',
                  action: act,
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null)
          : undefined,
      };

    case 'card_grid': {
      if (!Array.isArray(b.cards)) return null;
      const cards = b.cards.slice(0, 12).map((c) => {
        const sanitized = sanitizeSingleBlock({ ...(c as object), type: 'card' }, depth + 1);
        if (sanitized && sanitized.type === 'card') {
          const { type: _t, id: _i, ...rest } = sanitized;
          return rest;
        }
        return null;
      }).filter((x): x is NonNullable<typeof x> => x !== null);
      if (cards.length === 0) return null;
      return {
        id,
        type: 'card_grid',
        title: typeof b.title === 'string' ? cleanText(b.title, 160) : undefined,
        cards,
      };
    }

    case 'list': {
      if (!Array.isArray(b.items)) return null;
      return {
        id,
        type: 'list',
        title: typeof b.title === 'string' ? cleanText(b.title, 160) : undefined,
        ordered: Boolean(b.ordered),
        items: b.items
          .slice(0, MAX_ROWS_PER_COLLECTION)
          .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object'))
          .map((i) => ({
            title: cleanText(i.title ?? i.label ?? '', 240),
            subtitle: typeof i.subtitle === 'string' ? cleanText(i.subtitle, 300) : undefined,
            value: typeof i.value === 'string' || typeof i.value === 'number' ? cleanText(i.value, 80) : undefined,
            action: sanitizeAction(i.action, depth) ?? undefined,
          })),
      };
    }

    case 'table': {
      if (!Array.isArray(b.columns) || !Array.isArray(b.rows)) return null;
      const columns = b.columns
        .slice(0, 20)
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c) => ({
          key: cleanText(c.key, 60),
          label: cleanText(c.label ?? c.key, 100),
          numeric: Boolean(c.numeric),
        }))
        .filter((c) => c.key.length > 0);
      if (columns.length === 0) return null;
      const rows = b.rows
        .slice(0, MAX_ROWS_PER_COLLECTION)
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => {
          const cleanRow: Record<string, string | number | boolean | null> = {};
          for (const col of columns) {
            const v = r[col.key];
            cleanRow[col.key] =
              typeof v === 'number' || typeof v === 'boolean' || v === null
                ? v
                : v === undefined
                  ? ''
                  : cleanText(v, 300);
          }
          return cleanRow;
        });
      return {
        id,
        type: 'table',
        title: typeof b.title === 'string' ? cleanText(b.title, 160) : undefined,
        columns,
        rows,
        searchable: b.searchable !== false,
        sortable: b.sortable !== false,
      };
    }

    case 'tabs': {
      if (!Array.isArray(b.tabs)) return null;
      const tabs = b.tabs
        .slice(0, 10)
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
        .map((tab, i) => ({
          id: cleanText(tab.id || `tab-${i}`, 60),
          label: cleanText(tab.label || `تبويب ${i + 1}`, 80),
          blocks: sanitizeBlockArray(tab.blocks, depth + 1),
        }))
        .filter((tab) => tab.blocks.length > 0);
      if (tabs.length === 0) return null;
      return { id, type: 'tabs', tabs };
    }

    case 'collapsible': {
      const blocks = sanitizeBlockArray(b.blocks, depth + 1);
      if (blocks.length === 0) return null;
      return {
        id,
        type: 'collapsible',
        title: cleanText(b.title || 'تفاصيل إضافية', 160),
        defaultOpen: Boolean(b.defaultOpen),
        blocks,
      };
    }

    case 'link': {
      const url = sanitizeExternalHref(b.url);
      if (!url) return null;
      return {
        id,
        type: 'link',
        label: cleanText(b.label || url, 160),
        url,
        description: typeof b.description === 'string' ? cleanText(b.description, 300) : undefined,
      };
    }

    case 'copy_button':
      return {
        id,
        type: 'copy_button',
        label: cleanText(b.label || 'نسخ النص', 100),
        text: cleanText(b.text, 50_000),
      };

    case 'chart': {
      const chartType =
        b.chartType === 'line' || b.chartType === 'pie' || b.chartType === 'scatter'
          ? b.chartType
          : 'bar';
      if (!Array.isArray(b.data) || b.data.length === 0) return null;
      const xKey = cleanText(b.xKey || 'name', 60);
      const yKey = typeof b.yKey === 'string' ? cleanText(b.yKey, 60) : undefined;
      const series = Array.isArray(b.series)
        ? b.series
            .slice(0, 8)
            .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
            .map((s) => ({
              key: cleanText(s.key, 60),
              label: cleanText(s.label ?? s.key, 80),
              color: typeof s.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(s.color) ? s.color : undefined,
            }))
        : [{ key: yKey || 'value', label: yKey || 'Value' }];

      const data = b.data
        .slice(0, MAX_ROWS_PER_COLLECTION)
        .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
        .map((d) => {
          const cleanItem: Record<string, string | number> = {};
          for (const [k, v] of Object.entries(d).slice(0, 12)) {
            if (typeof v === 'number' && Number.isFinite(v)) {
              cleanItem[cleanText(k, 60)] = v;
            } else {
              const num = Number(v);
              cleanItem[cleanText(k, 60)] = !Number.isNaN(num) && k !== xKey && v !== '' ? num : cleanText(v, 100);
            }
          }
          return cleanItem;
        });

      return {
        id,
        type: 'chart',
        title: cleanText(b.title || 'رسم بياني', 160),
        chartType,
        xKey,
        yKey,
        series,
        data,
      };
    }

    case 'image': {
      const src = sanitizeMediaSrc(b.src);
      if (!src) return null;
      return {
        id,
        type: 'image',
        title: typeof b.title === 'string' ? cleanText(b.title, 160) : undefined,
        src,
        alt: typeof b.alt === 'string' ? cleanText(b.alt, 160) : undefined,
        caption: typeof b.caption === 'string' ? cleanText(b.caption, 300) : undefined,
      };
    }

    case 'image_gallery': {
      if (!Array.isArray(b.images)) return null;
      const images = b.images
        .slice(0, 20)
        .filter((img): img is Record<string, unknown> => Boolean(img && typeof img === 'object'))
        .map((img) => {
          const src = sanitizeMediaSrc(img.src);
          if (!src) return null;
          return {
            src,
            alt: typeof img.alt === 'string' ? cleanText(img.alt, 160) : undefined,
            caption: typeof img.caption === 'string' ? cleanText(img.caption, 240) : undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (images.length === 0) return null;
      return {
        id,
        type: 'image_gallery',
        title: typeof b.title === 'string' ? cleanText(b.title, 160) : undefined,
        images,
      };
    }

    case 'video': {
      const src = sanitizeMediaSrc(b.src);
      if (!src || src.startsWith('data:')) return null;
      return {
        id,
        type: 'video',
        title: typeof b.title === 'string' ? cleanText(b.title, 160) : undefined,
        src,
        poster: sanitizeMediaSrc(b.poster) ?? undefined,
        caption: typeof b.caption === 'string' ? cleanText(b.caption, 300) : undefined,
      };
    }

    case 'project_preview':
      return {
        id,
        type: 'project_preview',
        projectName: cleanText(b.projectName || 'مشروع برمجي', 160),
        primaryLanguage: typeof b.primaryLanguage === 'string' ? cleanText(b.primaryLanguage, 80) : undefined,
        languages: Array.isArray(b.languages) ? b.languages.slice(0, 15).map((l) => cleanText(l, 60)) : [],
        configFiles: Array.isArray(b.configFiles) ? b.configFiles.slice(0, 20).map((f) => cleanText(f, 120)) : [],
        totalFiles: typeof b.totalFiles === 'number' ? b.totalFiles : 0,
        totalDirs: typeof b.totalDirs === 'number' ? b.totalDirs : 0,
        highlights: Array.isArray(b.highlights) ? b.highlights.slice(0, 10).map((h) => cleanText(h, 240)) : undefined,
      };

    case 'file_analysis':
      return {
        id,
        type: 'file_analysis',
        fileName: cleanText(b.fileName || 'file', 180),
        fileId: typeof b.fileId === 'string' ? cleanText(b.fileId, 100) : undefined,
        extension: cleanText(b.extension || '', 20),
        sizeBytes: typeof b.sizeBytes === 'number' ? b.sizeBytes : 0,
        summary: cleanText(b.summary || '', 2500),
        stats: Array.isArray(b.stats)
          ? b.stats
              .slice(0, 8)
              .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
              .map((s) => ({ label: cleanText(s.label, 80), value: cleanText(s.value, 100) }))
          : undefined,
      };

    default:
      return null;
  }
}

export function sanitizeBlockArray(raw: unknown, depth = 0): InteractiveBlock[] {
  if (!Array.isArray(raw) || depth > MAX_NESTING_DEPTH) return [];
  const out: InteractiveBlock[] = [];
  for (const item of raw.slice(0, MAX_BLOCKS_PER_MESSAGE)) {
    const clean = sanitizeSingleBlock(item, depth);
    if (clean) out.push(clean);
  }
  return out;
}

export function extractUiBlocksFromMarkdown(content: string): {
  cleanedMarkdown: string;
  parsedBlocks: InteractiveBlock[];
} {
  const regex = /```aethernet-ui\s*([\s\S]*?)```/g;
  const collected: InteractiveBlock[] = [];
  const cleanedMarkdown = content.replace(regex, (_full, jsonBody: string) => {
    try {
      const parsed = JSON.parse(jsonBody.trim());
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.blocks) ? parsed.blocks : [parsed];
      collected.push(...sanitizeBlockArray(arr));
    } catch {
      // Ignore malformed JSON block without throwing
    }
    return '';
  }).trim();

  return { cleanedMarkdown, parsedBlocks: collected };
}
