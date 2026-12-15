import type {
  ApiKeyEntry,
  ChatMessage,
  KeyStatus,
  ModelInfo,
  ProviderId,
  StoredFile,
  StreamEvent,
} from '@/src/types';
import {
  isQuotaRotationEligible,
  sortKeysByPriority,
  type AIProvider,
} from '@/src/providers/base';
import { GeminiProvider } from '@/src/providers/geminiProvider';
import { GrokProvider } from '@/src/providers/grokProvider';
import { LocalModelProvider } from '@/src/providers/localProvider';

const providers: Record<ProviderId, AIProvider> = {
  gemini: new GeminiProvider(),
  grok: new GrokProvider(),
  local: new LocalModelProvider(),
};

export function getProvider(id: ProviderId): AIProvider {
  return providers[id];
}

export function getAllModels(): ModelInfo[] {
  return [
    ...providers.gemini.models,
    ...providers.grok.models,
    ...providers.local.models,
  ];
}

export function getModelById(modelId: string): ModelInfo | undefined {
  return getAllModels().find((m) => m.id === modelId);
}

export interface OrchestratedStreamParams {
  providerId: ProviderId;
  modelId: string;
  messages: ChatMessage[];
  attachedFiles: StoredFile[];
  savedFiles?: StoredFile[];
  systemPrompt?: string;
  apiKeys: ApiKeyEntry[];
  useServerGeminiFallback: boolean;
  includeThoughts?: boolean;
  enableTools?: boolean;
  signal: AbortSignal;
  onKeyStatusChange?: (keyId: string, status: KeyStatus, errorMessage?: string) => void;
}

/**
 * Streams a response from the selected provider.
 * Implements strict quota-only key rotation:
 * - Keys are attempted in ascending `priority` order.
 * - Rotation occurs ONLY when `QUOTA_EXCEEDED` is confirmed by the provider.
 * - Unrelated errors (INVALID_KEY, BAD_REQUEST, NETWORK, ABORTED, PROVIDER_ERROR)
 *   terminate immediately without rotating to subsequent keys.
 */
export async function* streamWithKeyRotation(
  params: OrchestratedStreamParams
): AsyncGenerator<StreamEvent, void, unknown> {
  const provider = getProvider(params.providerId);

  if (params.providerId === 'local') {
    yield* provider.streamChat({
      modelId: params.modelId,
      messages: params.messages,
      attachedFiles: params.attachedFiles,
      systemPrompt: params.systemPrompt,
      signal: params.signal,
    });
    return;
  }

  const orderedKeys = sortKeysByPriority(params.apiKeys, params.providerId);

  // If Gemini has no user keys but server fallback is enabled, try server environment key once
  if (orderedKeys.length === 0) {
    if (params.providerId === 'gemini' && params.useServerGeminiFallback) {
      yield* provider.streamChat({
        modelId: params.modelId,
        messages: params.messages,
        attachedFiles: params.attachedFiles,
        savedFiles: params.savedFiles,
        systemPrompt: params.systemPrompt,
        useServerFallback: true,
        includeThoughts: params.includeThoughts,
        enableTools: params.enableTools,
        signal: params.signal,
      });
      return;
    }

    yield {
      type: 'error',
      error: `No enabled API key found for ${provider.displayName}. Please add or enable an API key in API Keys.`,
      errorCode: 'INVALID_KEY',
    };
    return;
  }

  for (let i = 0; i < orderedKeys.length; i++) {
    const currentKey = orderedKeys[i];
    let emittedAnyDelta = false;
    let shouldRotate = false;
    let lastQuotaError = '';

    for await (const event of provider.streamChat({
      modelId: params.modelId,
      messages: params.messages,
      attachedFiles: params.attachedFiles,
      savedFiles: params.savedFiles,
      systemPrompt: params.systemPrompt,
      apiKey: currentKey.secretKey,
      useServerFallback: false,
      includeThoughts: params.includeThoughts,
      enableTools: params.enableTools,
      signal: params.signal,
    })) {
      if (
        event.type === 'thought_delta' ||
        event.type === 'tool_start' ||
        event.type === 'tool_end' ||
        event.type === 'artifact_created'
      ) {
        if (!emittedAnyDelta) {
          params.onKeyStatusChange?.(currentKey.id, 'valid');
        }
        yield { ...event, usedKeyId: currentKey.id };
      } else if (event.type === 'delta') {
        if (!emittedAnyDelta) {
          params.onKeyStatusChange?.(currentKey.id, 'valid');
        }
        emittedAnyDelta = true;
        yield { ...event, usedKeyId: currentKey.id };
      } else if (event.type === 'done') {
        params.onKeyStatusChange?.(currentKey.id, 'valid');
        yield { ...event, usedKeyId: currentKey.id };
        return;
      } else if (event.type === 'error') {
        const kind = event.errorCode ?? 'PROVIDER_ERROR';

        if (kind === 'INVALID_KEY') {
          params.onKeyStatusChange?.(currentKey.id, 'invalid', event.error);
          yield event;
          return;
        }

        if (isQuotaRotationEligible(kind)) {
          params.onKeyStatusChange?.(currentKey.id, 'quota_exceeded', event.error);
          lastQuotaError = event.error || 'Quota exceeded';

          // Only rotate if we haven't already streamed partial output and another key exists
          if (!emittedAnyDelta && i + 1 < orderedKeys.length) {
            const nextKey = orderedKeys[i + 1];
            yield {
              type: 'key_rotated',
              rotatedFromKeyId: currentKey.id,
              rotatedToKeyId: nextKey.id,
            };
            shouldRotate = true;
            break;
          }
          yield event;
          return;
        }

        // Non-quota errors (BAD_REQUEST, NETWORK, ABORTED, PROVIDER_ERROR): do NOT rotate
        if (kind !== 'ABORTED') {
          params.onKeyStatusChange?.(currentKey.id, 'error', event.error);
        }
        yield event;
        return;
      }
    }

    if (!shouldRotate) {
      if (emittedAnyDelta) return;
      if (lastQuotaError && i === orderedKeys.length - 1) {
        yield { type: 'error', error: lastQuotaError, errorCode: 'QUOTA_EXCEEDED' };
      }
      return;
    }
  }
}

export async function summarizeConversationWithProvider(params: {
  providerId: ProviderId;
  modelId: string;
  messagesToSummarize: ChatMessage[];
  previousSummary?: string;
  apiKeys: ApiKeyEntry[];
  useServerGeminiFallback: boolean;
  signal: AbortSignal;
}): Promise<string> {
  const transcript = params.messagesToSummarize
    .filter((m) => !m.isError)
    .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 1500)}`)
    .join('\n\n');

  const promptMsg: ChatMessage = {
    id: 'summarize-req',
    conversationId: 'summary',
    role: 'user',
    createdAt: Date.now(),
    content: `${
      params.previousSummary ? `Existing summary:\n${params.previousSummary}\n\n` : ''
    }Summarize the following conversation turns concisely in the same language as the conversation, preserving key facts, decisions, code symbols, and user goals:\n\n${transcript}`,
  };

  let summary = '';
  for await (const evt of streamWithKeyRotation({
    providerId: params.providerId === 'local' ? 'gemini' : params.providerId,
    modelId: params.providerId === 'local' ? 'gemini-4-hydrogen' : params.modelId,
    messages: [promptMsg],
    attachedFiles: [],
    systemPrompt: 'You are a precise conversation context compressor. Output only the concise summary.',
    apiKeys: params.apiKeys,
    useServerGeminiFallback: params.useServerGeminiFallback,
    signal: params.signal,
  })) {
    if (evt.type === 'delta' && evt.text) {
      summary += evt.text;
    }
  }
  return summary.trim();
}
