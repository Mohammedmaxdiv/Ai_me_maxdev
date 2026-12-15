import type { ModelInfo, StreamEvent } from '@/src/types';
import {
  buildAttachmentContextText,
  classifyProviderError,
  isCapacitorNativeApp,
  type AIProvider,
  type KeyTestResult,
  type ProviderSendOptions,
} from '@/src/providers/base';
import { readSseEventsMapped, readServerSseEvents } from '@/src/providers/geminiProvider';

export const GROK_MODELS: ModelInfo[] = [
  {
    id: 'grok-4',
    providerId: 'grok',
    name: 'Grok 4',
    contextWindowTokens: 256_000,
    supportsStreaming: true,
    supportsVision: true,
    phaseAvailable: true,
    descriptionAr: 'يحترف: الاستدلال الفائق، تحليل البيانات الحية، والتحوار الإبداعي',
    descriptionEn: 'Expert in superior reasoning, live data analysis, and creative dialogue',
  },
  {
    id: 'grok-3',
    providerId: 'grok',
    name: 'Grok 3',
    contextWindowTokens: 131_072,
    supportsStreaming: true,
    supportsVision: false,
    phaseAvailable: true,
    descriptionAr: 'يحترف: التحليل المنطقي والتعامل مع النصوص والملفات النصية الكبيرة',
    descriptionEn: 'Expert in logical analysis, text processing, and large documents',
  },
  {
    id: 'grok-3-mini',
    providerId: 'grok',
    name: 'Grok 3 Mini',
    contextWindowTokens: 131_072,
    supportsStreaming: true,
    supportsVision: false,
    phaseAvailable: true,
    descriptionAr: 'يحترف: السرعة العالية جداً في الإجابات الموجزة والأسئلة البرمجية البسيطة',
    descriptionEn: 'Expert in ultra-fast concise answers and quick coding queries',
  },
  {
    id: 'grok-2-vision-1212',
    providerId: 'grok',
    name: 'Grok 2 Vision',
    contextWindowTokens: 32_768,
    supportsStreaming: true,
    supportsVision: true,
    phaseAvailable: true,
    descriptionAr: 'يحترف: فهم الصور والرسوم البيانية وتحليل محتواها البصري',
    descriptionEn: 'Expert in image understanding, charts, and visual content analysis',
  },
  {
    id: 'grok-deepsearch-free',
    providerId: 'grok',
    name: 'Grok DeepSearch Free',
    contextWindowTokens: 128_000,
    supportsStreaming: true,
    supportsVision: true,
    phaseAvailable: true,
    descriptionAr: 'يحترف: البحث العميق والتقصي وتحليل الأخبار والمعلومات من الإنترنت',
    descriptionEn: 'Expert in deep web search, investigation, and information retrieval',
  },
  {
    id: 'grok-coder-free',
    providerId: 'grok',
    name: 'Grok Coder Free',
    contextWindowTokens: 128_000,
    supportsStreaming: true,
    supportsVision: true,
    phaseAvailable: true,
    descriptionAr: 'يحترف: تطوير البرمجيات، كتابة الخوارزميات، وهندسة الأنظمة',
    descriptionEn: 'Expert in software development, algorithm design, and system engineering',
  },
];

function serializeMessagesForGrok(options: ProviderSendOptions) {
  const attachmentText = buildAttachmentContextText(options.attachedFiles);
  const imageAttachments = options.attachedFiles.filter(
    (f) => f.category === 'image' && f.imageDataUrl && !f.name.toLowerCase().endsWith('.svg')
  );
  const modelMeta = GROK_MODELS.find((m) => m.id === options.modelId);
  const supportsVision = Boolean(modelMeta?.supportsVision);

  const apiMessages: Array<{
    role: 'system' | 'user' | 'assistant';
    content:
      | string
      | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
  }> = [];

  if (options.systemPrompt) {
    apiMessages.push({ role: 'system', content: options.systemPrompt });
  }

  const filtered = options.messages.filter((m) => !m.isError);
  filtered.forEach((m, idx) => {
    const isLastUser = idx === filtered.length - 1 && m.role === 'user';
    if (isLastUser && (attachmentText || (supportsVision && imageAttachments.length > 0))) {
      const combinedText = `${m.content}${attachmentText ? `\n\n${attachmentText}` : ''}`.trim();
      if (supportsVision && imageAttachments.length > 0) {
        const parts: Array<
          { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
        > = [{ type: 'text', text: combinedText }];
        for (const img of imageAttachments) {
          parts.push({ type: 'image_url', image_url: { url: img.imageDataUrl! } });
        }
        apiMessages.push({ role: 'user', content: parts });
      } else {
        apiMessages.push({ role: 'user', content: combinedText });
      }
    } else {
      apiMessages.push({ role: m.role, content: m.content });
    }
  });

  return apiMessages;
}

export class GrokProvider implements AIProvider {
  readonly id = 'grok' as const;
  readonly displayName = 'Grok / xAI';
  readonly models = GROK_MODELS;

  async *streamChat(options: ProviderSendOptions): AsyncGenerator<StreamEvent, void, unknown> {
    if (!options.apiKey) {
      yield {
        type: 'error',
        error: 'No Grok / xAI API key configured.',
        errorCode: 'INVALID_KEY',
      };
      return;
    }

    const messages = serializeMessagesForGrok(options);

    if (isCapacitorNativeApp()) {
      const res = await fetch('https://api.x.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${options.apiKey}`,
        },
        body: JSON.stringify({
          model: options.modelId,
          messages,
          stream: true,
        }),
        signal: options.signal,
      });

      if (!res.ok) {
        const errText = await res.text();
        const kind = classifyProviderError(res.status, errText);
        yield { type: 'error', error: errText || `HTTP ${res.status}`, errorCode: kind };
        return;
      }

      yield* readSseEventsMapped(res, (payload) => {
        const events: StreamEvent[] = [];
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed?.choices?.[0]?.delta;
          if (delta?.reasoning_content) {
            events.push({ type: 'thought_delta', text: delta.reasoning_content });
          }
          if (delta?.content) {
            events.push({ type: 'delta', text: delta.content });
          }
        } catch {
          // Ignore malformed chunk
        }
        return events;
      });
      yield { type: 'done' };
      return;
    }

    const res = await fetch('/api/ai/grok/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Provider-Api-Key': options.apiKey,
      },
      body: JSON.stringify({
        model: options.modelId,
        messages,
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
        const res = await fetch('https://api.x.ai/v1/models', {
          headers: { Authorization: `Bearer ${apiKey}` },
        });
        if (res.ok) {
          return { valid: true, status: 'valid', message: 'Connected to xAI Grok API' };
        }
        const errText = await res.text();
        const kind = classifyProviderError(res.status, errText);
        if (kind === 'QUOTA_EXCEEDED') {
          return { valid: false, status: 'quota_exceeded', message: 'Quota exceeded (429)' };
        }
        if (kind === 'INVALID_KEY') {
          return { valid: false, status: 'invalid', message: 'Invalid xAI API key' };
        }
        return { valid: false, status: 'error', message: errText || `HTTP ${res.status}` };
      }

      const res = await fetch('/api/ai/grok/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Provider-Api-Key': apiKey,
        },
        body: JSON.stringify({}),
      });
      return (await res.json()) as KeyTestResult;
    } catch (err) {
      return {
        valid: false,
        status: 'error',
        message: err instanceof Error ? err.message : 'Network error',
      };
    }
  }
}
