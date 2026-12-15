import type { ChatMessage } from '@/src/types';

/**
 * Estimates token count conservatively across Arabic, English, and code.
 * Arabic and code tokenize slightly denser than plain English (~3.2 chars/token).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.2);
}

export function estimateMessagesTokens(messages: Pick<ChatMessage, 'content'>[], systemPrompt = '', contextSummary = ''): number {
  let total = estimateTokens(systemPrompt) + estimateTokens(contextSummary);
  for (const msg of messages) {
    total += estimateTokens(msg.content) + 8; // per-message framing overhead
  }
  return total;
}

/**
 * Builds the active context window for a provider call.
 * If earlier messages were summarized into `contextSummary`, we only pass the summary
 * plus messages starting from `summarizedUpToIndex`.
 */
export function buildContextMessages(
  messages: ChatMessage[],
  contextSummary?: string,
  summarizedUpToIndex = 0
): ChatMessage[] {
  const startIdx = Math.max(0, Math.min(summarizedUpToIndex, messages.length));
  const recentMessages = messages.slice(startIdx).filter((m) => !m.isError);

  if (!contextSummary) {
    return recentMessages;
  }

  const summarySystemMessage: ChatMessage = {
    id: 'context-summary',
    conversationId: recentMessages[0]?.conversationId ?? 'summary',
    role: 'system',
    content: `Previous conversation summary:\n${contextSummary}`,
    createdAt: 0,
  };

  return [summarySystemMessage, ...recentMessages];
}

/**
 * Deterministic fallback summarizer when an external LLM summary call fails or offline.
 * Never fabricates facts—strictly condenses existing message prefixes.
 */
export function createDeterministicContextSummary(messagesToSummarize: ChatMessage[], previousSummary?: string): string {
  const lines: string[] = [];
  if (previousSummary) {
    lines.push(`Prior summary: ${previousSummary.slice(0, 600)}`);
  }
  for (const m of messagesToSummarize) {
    const speaker = m.role === 'user' ? 'User' : m.role === 'assistant' ? 'Assistant' : 'System';
    const compact = m.content.replace(/\s+/g, ' ').trim();
    if (compact) {
      lines.push(`- ${speaker}: ${compact.slice(0, 220)}${compact.length > 220 ? '...' : ''}`);
    }
  }
  return lines.join('\n').slice(0, 2800);
}
