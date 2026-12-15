import type { ModelInfo, StreamEvent } from '@/src/types';
import type { AIProvider, KeyTestResult, ProviderSendOptions } from '@/src/providers/base';

export const LOCAL_MODELS: ModelInfo[] = [
  {
    id: 'local-gguf-pending',
    providerId: 'local',
    name: 'Local GGUF (llama.cpp)',
    contextWindowTokens: 8192,
    supportsStreaming: true,
    supportsVision: false,
    phaseAvailable: false,
    descriptionAr: 'مجهز معمارياً — يُفعّل في المرحلة الثالثة مع محرك llama.cpp المحلي',
    descriptionEn: 'Architected for Phase 3 via native llama.cpp GGUF runtime',
  },
];

export class LocalModelProvider implements AIProvider {
  readonly id = 'local' as const;
  readonly displayName = 'Local Model (GGUF)';
  readonly models = LOCAL_MODELS;

  async *streamChat(_options: ProviderSendOptions): AsyncGenerator<StreamEvent, void, unknown> {
    yield {
      type: 'error',
      error:
        'Local GGUF inference (llama.cpp) is scheduled for Phase 3. Please select Gemini or Grok/xAI in Phase 1.',
      errorCode: 'BAD_REQUEST',
    };
  }

  async testKey(): Promise<KeyTestResult> {
    return {
      valid: false,
      status: 'error',
      message: 'Local models do not require an API key and activate in Phase 3.',
    };
  }
}
