import type {
  ApiKeyEntry,
  ChatMessage,
  ModelInfo,
  ProviderId,
  StoredFile,
  StreamEvent,
} from '@/src/types';

export interface ProviderSendOptions {
  modelId: string;
  messages: ChatMessage[];
  attachedFiles: StoredFile[];
  savedFiles?: StoredFile[];
  systemPrompt?: string;
  apiKey?: string;
  useServerFallback?: boolean;
  includeThoughts?: boolean;
  enableTools?: boolean;
  signal: AbortSignal;
}

export interface KeyTestResult {
  valid: boolean;
  status: 'valid' | 'quota_exceeded' | 'invalid' | 'error';
  message: string;
}

export interface AIProvider {
  readonly id: ProviderId;
  readonly displayName: string;
  readonly models: ModelInfo[];
  streamChat(options: ProviderSendOptions): AsyncGenerator<StreamEvent, void, unknown>;
  testKey(apiKey: string): Promise<KeyTestResult>;
}

export type ClassifiedErrorKind =
  | 'QUOTA_EXCEEDED'
  | 'INVALID_KEY'
  | 'BAD_REQUEST'
  | 'NETWORK'
  | 'ABORTED'
  | 'PROVIDER_ERROR';

/**
 * Strictly determines whether an error is a confirmed quota/rate-limit error
 * (the ONLY condition under which API key rotation is permitted).
 */
export function classifyProviderError(status: number | undefined, message: string): ClassifiedErrorKind {
  const lower = message.toLowerCase();

  if (lower.includes('abort') || lower.includes('cancelled')) {
    return 'ABORTED';
  }

  // Confirmed quota / rate limit signals
  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('insufficient_quota')
  ) {
    return 'QUOTA_EXCEEDED';
  }

  // Invalid / unauthorized key (do NOT rotate for invalid key unless quota? Wait: invalid key shouldn't silently pretend quota, keep distinct)
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key') ||
    lower.includes('incorrect api key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized')
  ) {
    return 'INVALID_KEY';
  }

  if (status === 400 || status === 404 || status === 422) {
    return 'BAD_REQUEST';
  }

  if (
    status === 0 ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network') ||
    lower.includes('econnrefused')
  ) {
    return 'NETWORK';
  }

  return 'PROVIDER_ERROR';
}

export function isQuotaRotationEligible(kind: ClassifiedErrorKind): boolean {
  return kind === 'QUOTA_EXCEEDED';
}

export function sortKeysByPriority(keys: ApiKeyEntry[], providerId: Exclude<ProviderId, 'local'>): ApiKeyEntry[] {
  return keys
    .filter((k) => k.providerId === providerId && k.enabled)
    .sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);
}

export function buildAttachmentContextText(files: StoredFile[]): string {
  const parts: string[] = [];
  for (const file of files) {
    if (file.category === 'image' && file.imageDataUrl) {
      // Image binary is passed via multimodal parts when supported; include metadata note
      parts.push(`[Attached Image: ${file.name} (${file.imageWidth ?? '?'}x${file.imageHeight ?? '?'})]`);
      if (file.extractedText) {
        parts.push(`--- SVG Content (${file.name}) ---\n${file.extractedText.slice(0, 12000)}`);
      }
      continue;
    }

    if (file.extractedText) {
      parts.push(`--- Attached File: ${file.name} (${file.category}) ---\n${file.extractedText.slice(0, 45000)}`);
    } else {
      parts.push(
        `[Attached File: ${file.name} | Type: ${file.mimeType} | Status: ${file.parseStatus}${
          file.parseMessage ? ` - ${file.parseMessage}` : ''
        }]`
      );
    }
  }
  return parts.join('\n\n');
}

export function isCapacitorNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}
