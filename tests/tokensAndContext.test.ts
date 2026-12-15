import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildContextMessages,
  createDeterministicContextSummary,
  estimateMessagesTokens,
  estimateTokens,
} from '../src/utils/tokens.ts';
import type { ChatMessage } from '../src/types/index.ts';

test('estimates tokens and builds summarized context window cleanly', () => {
  assert.ok(estimateTokens('مرحبا بك في AetherNet AI') > 0);

  const messages: ChatMessage[] = [
    { id: '1', conversationId: 'c1', role: 'user', content: 'Question 1', createdAt: 1 },
    { id: '2', conversationId: 'c1', role: 'assistant', content: 'Answer 1', createdAt: 2 },
    { id: '3', conversationId: 'c1', role: 'user', content: 'Question 2', createdAt: 3 },
    { id: '4', conversationId: 'c1', role: 'assistant', content: 'Answer 2', createdAt: 4 },
    { id: '5', conversationId: 'c1', role: 'user', content: 'Question 3', createdAt: 5 },
  ];

  const summary = createDeterministicContextSummary(messages.slice(0, 2));
  assert.match(summary, /Question 1/);
  assert.match(summary, /Answer 1/);

  const built = buildContextMessages(messages, summary, 2);
  assert.equal(built.length, 4); // 1 summary system message + 3 recent messages
  assert.equal(built[0].role, 'system');
  assert.equal(built[1].id, '3');

  const totalTokens = estimateMessagesTokens(built, 'Be concise.');
  assert.ok(totalTokens > 10);
});
