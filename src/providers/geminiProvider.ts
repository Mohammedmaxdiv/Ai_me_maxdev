import type { ModelInfo, StreamEvent } from '@/src/types';
import {
  buildAttachmentContextText,
  classifyProviderError,
  isCapacitorNativeApp,
  type AIProvider,
  type KeyTestResult,
  type ProviderSendOptions,
} from '@/src/providers/base';
import { blobToBase64 } from '@/src/services/fileParser';
import { useGitHubStore } from '@/src/stores/useGitHubStore';

export const GEMINI_MODELS: ModelInfo[] = [
  {
    id: 'gemini-2.5-pro',
    providerId: 'gemini',
    name: 'Gemini 2.5 Pro',
    contextWindowTokens: 2_000_000,
    supportsStreaming: true,
    supportsVision: true,
    phaseAvailable: true,
    descriptionAr: 'يحترف: هندسة البرمجيات المعقدة، البرمجة الخوارزمية المتقدمة، وتحليل الأكواد والأنظمة الضخمة',
    descriptionEn: 'Expert in complex software engineering, advanced algorithms, and large system analysis',
  },
  {
    id: 'gemini-2.5-flash',
    providerId: 'gemini',
    name: 'Gemini 2.5 Flash',
    contextWindowTokens: 1_000_000,
    supportsStreaming: true,
    supportsVision: true,
    phaseAvailable: true,
    descriptionAr: 'يحترف: تطوير الويب، كتابة واجهة المستخدم، وتصحيح الأخطاء (Debugging) الفوري',
    descriptionEn: 'Expert in web development, UI coding, and rapid debugging',
  },
  {
    id: 'gemini-4-hydrogen',
    providerId: 'gemini',
    name: 'Gemini 4 Hydrogen',
    contextWindowTokens: 1_000_000,
    supportsStreaming: true,
    supportsVision: true,
    phaseAvailable: true,
    descriptionAr: 'يحترف: الدردشة العامة، المحادثات السريعة، وتحليل الملفات والمستندات',
    descriptionEn: 'Expert in general chat, rapid conversation, and document analysis',
  },
  {
    id: 'gemini-4-neon',
    providerId: 'gemini',
    name: 'Gemini 4 Neon',
    contextWindowTokens: 1_000_000,
    supportsStreaming: true,
    supportsVision: true,
    phaseAvailable: true,
    descriptionAr: 'يحترف: الاستدلال المتقدم، الرياضيات، والحلول البرمجية المعقدة',
    descriptionEn: 'Expert in advanced reasoning, mathematics, and complex coding',
  },
  {
    id: 'gemini-3.5-flash-lite',
    providerId: 'gemini',
    name: 'Gemini 3.5 Flash Lite',
    contextWindowTokens: 1_000_000,
    supportsStreaming: true,
    supportsVision: true,
    phaseAvailable: true,
    descriptionAr: 'يحترف: السرعة القصوى، الاستجابات الفورية، والمهام الخفيفة',
    descriptionEn: 'Expert in maximum speed, instant responses, and light tasks',
  },
];

function serializeMessagesForGemini(options: ProviderSendOptions) {
  const attachmentText = buildAttachmentContextText(options.attachedFiles);
  const imageAttachments = options.attachedFiles.filter(
    (f) => f.category === 'image' && f.imageDataUrl && !f.name.toLowerCase().endsWith('.svg')
  );

  const history = options.messages
    .filter((m) => m.role !== 'system' && !m.isError)
    .map((m, idx, arr) => {
      const isLastUser = idx === arr.length - 1 && m.role === 'user';
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];

      let text = m.content;
      if (isLastUser && attachmentText) {
        text = `${text}\n\n${attachmentText}`.trim();
      }
      if (text) {
        parts.push({ text });
      }
      if (isLastUser && imageAttachments.length > 0) {
        for (const img of imageAttachments) {
          const commaIdx = img.imageDataUrl!.indexOf(',');
          if (commaIdx > -1) {
            const base64 = img.imageDataUrl!.slice(commaIdx + 1);
            parts.push({
              inlineData: {
                mimeType: img.mimeType || 'image/png',
                data: base64,
              },
            });
          }
        }
      }

      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    });

  const systemMessages = options.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content);
  const fullSystemInstruction = [options.systemPrompt, ...systemMessages]
    .filter(Boolean)
    .join('\n\n');

  return { history, fullSystemInstruction };
}

export class GeminiProvider implements AIProvider {
  readonly id = 'gemini' as const;
  readonly displayName = 'Google Gemini';
  readonly models = GEMINI_MODELS;

  async *streamChat(options: ProviderSendOptions): AsyncGenerator<StreamEvent, void, unknown> {
    const { history, fullSystemInstruction } = serializeMessagesForGemini(options);

    // Direct REST streaming for standalone Capacitor Android APK (no local Node server)
    if (isCapacitorNativeApp() && options.apiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        options.modelId
      )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(options.apiKey)}`;

      const body: Record<string, unknown> = { contents: history };
      if (fullSystemInstruction) {
        body.systemInstruction = { parts: [{ text: fullSystemInstruction }] };
      }
      if (
        options.includeThoughts !== false &&
        (options.modelId.startsWith('gemini-4') || options.modelId.startsWith('gemini-3'))
      ) {
        body.generationConfig = {
          thinkingConfig: {
            includeThoughts: true,
            ...(options.modelId === 'gemini-4-hydrogen' || options.modelId === 'gemini-3.5-flash-lite'
              ? { thinkingLevel: 'MEDIUM' }
              : {}),
          },
        };
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: options.signal,
      });

      if (!res.ok) {
        const errText = await res.text();
        const kind = classifyProviderError(res.status, errText);
        yield { type: 'error', error: errText || `HTTP ${res.status}`, errorCode: kind };
        return;
      }

      yield* readSseEventsMapped(res, (jsonText) => {
        const events: StreamEvent[] = [];
        try {
          const parsed = JSON.parse(jsonText);
          const parts = parsed?.candidates?.[0]?.content?.parts;
          if (Array.isArray(parts)) {
            for (const p of parts as Array<{ thought?: boolean; text?: string }>) {
              if (!p.text) continue;
              events.push({ type: p.thought ? 'thought_delta' : 'delta', text: p.text });
            }
          }
        } catch {
          // Ignore malformed chunk
        }
        return events;
      });
      yield { type: 'done' };
      return;
    }

    // Web / Express server-side proxy using @google/genai SDK + interactive browser/file tools
    const allKnownFiles = [
      ...options.attachedFiles,
      ...(options.savedFiles ?? []).filter(
        (sf) => !options.attachedFiles.some((af) => af.id === sf.id)
      ),
    ];

    const savedFilesContext = await Promise.all(
      allKnownFiles.slice(0, 20).map(async (f) => {
        let rawBase64: string | undefined;
        const isAttached = options.attachedFiles.some((af) => af.id === f.id);
        const shouldAttachBinary =
          Boolean(f.rawBlob) &&
          (isAttached || f.category === 'archive') &&
          f.sizeBytes <= 14 * 1024 * 1024;
        if (shouldAttachBinary && f.rawBlob) {
          try {
            rawBase64 = await blobToBase64(f.rawBlob);
          } catch {
            rawBase64 = undefined;
          }
        }
        return {
          id: f.id,
          name: f.name,
          extension: f.extension,
          sizeBytes: f.sizeBytes,
          extractedText: f.extractedText?.slice(0, 25_000),
          archiveTree: f.archiveTree,
          rawBase64,
        };
      })
    );

    const ghState = useGitHubStore.getState();
    const githubContext = ghState.selectedRepo
      ? {
          selectedRepo: ghState.selectedRepo.fullName,
          selectedBranch: ghState.selectedBranch,
          selectedWorkflowId: ghState.selectedWorkflowId ?? undefined,
          selectedRunId: ghState.selectedRunId ?? undefined,
        }
      : undefined;

    const res = await fetch('/api/ai/gemini/stream', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(options.apiKey ? { 'X-Provider-Api-Key': options.apiKey } : {}),
      },
      body: JSON.stringify({
        model: options.modelId,
        contents: history,
        systemInstruction: fullSystemInstruction || undefined,
        useServerFallback: Boolean(options.useServerFallback),
        includeThoughts: options.includeThoughts !== false,
        enableTools: options.enableTools !== false,
        savedFilesContext,
        githubContext,
      }),
      signal: options.signal,
    });

    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        msg = errJson.error || msg;
      } catch {
        msg = (await res.text()) || msg;
      }
      const kind = classifyProviderError(res.status, msg);
      yield { type: 'error', error: msg, errorCode: kind };
      return;
    }

    yield* readServerSseEvents(res);
  }

  async testKey(apiKey: string): Promise<KeyTestResult> {
    try {
      if (isCapacitorNativeApp()) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
        );
        if (res.ok) {
          return { valid: true, status: 'valid', message: 'Connected to Gemini API' };
        }
        const errText = await res.text();
        const kind = classifyProviderError(res.status, errText);
        if (kind === 'QUOTA_EXCEEDED') {
          return { valid: false, status: 'quota_exceeded', message: 'Quota exceeded (429)' };
        }
        if (kind === 'INVALID_KEY') {
          return { valid: false, status: 'invalid', message: 'Invalid Gemini API key' };
        }
        return { valid: false, status: 'error', message: errText || `HTTP ${res.status}` };
      }

      const res = await fetch('/api/ai/gemini/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Provider-Api-Key': apiKey,
        },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      return data as KeyTestResult;
    } catch (err) {
      return {
        valid: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Network error',
      };
    }
  }
}

export async function* readSseEventsMapped(
  res: Response,
  mapPayload: (dataPayload: string) => StreamEvent[]
): AsyncGenerator<StreamEvent, void, unknown> {
  const reader = res.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      for (const evt of mapPayload(payload)) {
        yield evt;
      }
    }
  }
}

export async function* readSseStream(
  res: Response,
  extractText: (dataPayload: string) => string
): AsyncGenerator<StreamEvent, void, unknown> {
  yield* readSseEventsMapped(res, (payload) => {
    const text = extractText(payload);
    return text ? [{ type: 'delta', text }] : [];
  });
}

export async function* readServerSseEvents(res: Response): AsyncGenerator<StreamEvent, void, unknown> {
  const reader = res.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload) continue;
      try {
        const evt = JSON.parse(payload) as StreamEvent;
        yield evt;
      } catch {
        // Ignore malformed partial SSE line
      }
    }
  }
}
