import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyProviderError,
  isQuotaRotationEligible,
  sortKeysByPriority,
} from '../src/providers/base.ts';
import { maskApiKey } from '../src/storage/secureStorage.ts';
import { Phase1SecurityManager } from '../src/cluster/architecture.ts';
import { distributedInferenceCoordinator } from '../src/inference/DistributedInferenceCoordinator.ts';
import type { ApiKeyEntry } from '../src/types/index.ts';

test('classifies provider errors strictly and permits rotation ONLY on quota limits', () => {
  assert.equal(classifyProviderError(429, 'RESOURCE_EXHAUSTED'), 'QUOTA_EXCEEDED');
  assert.equal(isQuotaRotationEligible('QUOTA_EXCEEDED'), true);

  assert.equal(classifyProviderError(401, 'Invalid API key'), 'INVALID_KEY');
  assert.equal(isQuotaRotationEligible('INVALID_KEY'), false);

  assert.equal(classifyProviderError(400, 'Bad request schema'), 'BAD_REQUEST');
  assert.equal(isQuotaRotationEligible('BAD_REQUEST'), false);

  assert.equal(classifyProviderError(0, 'Failed to fetch'), 'NETWORK');
  assert.equal(isQuotaRotationEligible('NETWORK'), false);
});

test('sorts enabled API keys by priority and masks full key values', () => {
  const keys: ApiKeyEntry[] = [
    {
      id: 'k2',
      providerId: 'gemini',
      label: 'Secondary',
      secretKey: 'AIzaSySecondaryKey9999',
      maskedPreview: maskApiKey('AIzaSySecondaryKey9999'),
      enabled: true,
      priority: 2,
      status: 'untested',
      createdAt: 100,
    },
    {
      id: 'k3',
      providerId: 'gemini',
      label: 'Disabled',
      secretKey: 'AIzaSyDisabledKey0000',
      maskedPreview: maskApiKey('AIzaSyDisabledKey0000'),
      enabled: false,
      priority: 0,
      status: 'untested',
      createdAt: 50,
    },
    {
      id: 'k1',
      providerId: 'gemini',
      label: 'Primary',
      secretKey: 'AIzaSyPrimaryKey1234',
      maskedPreview: maskApiKey('AIzaSyPrimaryKey1234'),
      enabled: true,
      priority: 1,
      status: 'valid',
      createdAt: 200,
    },
  ];

  const sorted = sortKeysByPriority(keys, 'gemini');
  assert.deepEqual(
    sorted.map((k) => k.id),
    ['k1', 'k2']
  );
  assert.equal(keys[2].maskedPreview, 'AIza••••••••1234');
  assert.ok(!keys[2].maskedPreview.includes('PrimaryKey'));
});

test('SecurityManager strips API keys from peer payloads and GGUF header validator reads magic bytes', () => {
  const sec = new Phase1SecurityManager();
  const sanitized = sec.sanitizeOutgoingPayload({
    task: 'ping',
    apiKey: 'secret',
    apiKeys: ['a'],
    secretKey: 'b',
  });
  assert.equal('apiKey' in sanitized, false);
  assert.equal('apiKeys' in sanitized, false);
  assert.equal('secretKey' in sanitized, false);
  assert.equal(sanitized.task, 'ping');

  // Construct synthetic 24-byte GGUF v3 header
  const buf = new ArrayBuffer(24);
  const view = new DataView(buf);
  view.setUint8(0, 'G'.charCodeAt(0));
  view.setUint8(1, 'G'.charCodeAt(0));
  view.setUint8(2, 'U'.charCodeAt(0));
  view.setUint8(3, 'F'.charCodeAt(0));
  view.setUint32(4, 3, true);
  view.setBigUint64(8, 128n, true);
  view.setBigUint64(16, 24n, true);

  const header = distributedInferenceCoordinator.modelLoader.inspectGgufHeader(buf);
  assert.equal(header.validMagic, true);
  assert.equal(header.version, 3);
  assert.equal(header.tensorCount, 128);
  assert.equal(header.metadataKvCount, 24);
});

test('streamWithKeyRotation unit logic: rotates on 429 QUOTA_EXCEEDED and refuses rotation on 400/401 errors', async () => {
  const { streamWithKeyRotation } = await import('../src/providers/orchestrator.ts');
  const keys: ApiKeyEntry[] = [
    {
      id: 'key-1',
      providerId: 'gemini',
      label: 'Primary',
      secretKey: 'test-key-1',
      maskedPreview: 'test••••y-1',
      enabled: true,
      priority: 1,
      status: 'untested',
      createdAt: 1,
    },
    {
      id: 'key-2',
      providerId: 'gemini',
      label: 'Backup',
      secretKey: 'test-key-2',
      maskedPreview: 'test••••y-2',
      enabled: true,
      priority: 2,
      status: 'untested',
      createdAt: 2,
    },
  ];

  const originalFetch = globalThis.fetch;
  try {
    // Case A: 429 quota exceeded on key-1 -> must rotate to key-2 and succeed
    const attemptedKeysA: string[] = [];
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const used = headers['X-Provider-Api-Key'];
      attemptedKeysA.push(used);
      if (used === 'test-key-1') {
        return new Response(JSON.stringify({ error: 'RESOURCE_EXHAUSTED: quota exceeded' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('data: {"type":"delta","text":"Recovered"}\n\ndata: {"type":"done"}\n\n', {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }) as typeof fetch;

    const eventsA: string[] = [];
    for await (const ev of streamWithKeyRotation({
      providerId: 'gemini',
      modelId: 'gemini-4-hydrogen',
      messages: [{ id: 'm1', conversationId: 'c1', role: 'user', content: 'Hi', createdAt: 1 }],
      attachedFiles: [],
      apiKeys: keys,
      useServerGeminiFallback: false,
      signal: new AbortController().signal,
    })) {
      eventsA.push(ev.type);
    }
    assert.deepEqual(attemptedKeysA, ['test-key-1', 'test-key-2']);
    assert.ok(eventsA.includes('key_rotated'));
    assert.ok(eventsA.includes('done'));

    // Case B: 400 BAD_REQUEST on key-1 -> must NOT rotate to key-2
    const attemptedKeysB: string[] = [];
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      attemptedKeysB.push(headers['X-Provider-Api-Key']);
      return new Response(JSON.stringify({ error: 'Invalid argument' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const eventsB: string[] = [];
    for await (const ev of streamWithKeyRotation({
      providerId: 'gemini',
      modelId: 'gemini-4-hydrogen',
      messages: [{ id: 'm1', conversationId: 'c1', role: 'user', content: 'Hi', createdAt: 1 }],
      attachedFiles: [],
      apiKeys: keys,
      useServerGeminiFallback: false,
      signal: new AbortController().signal,
    })) {
      eventsB.push(ev.type);
    }
    assert.deepEqual(attemptedKeysB, ['test-key-1']);
    assert.ok(!eventsB.includes('key_rotated'));
    assert.ok(eventsB.includes('error'));

    // Case C: thought_delta events followed by delta events preserve order and forward includeThoughts
    let forwardedIncludeThoughts: boolean | undefined;
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as { includeThoughts?: boolean };
      forwardedIncludeThoughts = parsedBody.includeThoughts;
      return new Response(
        [
          'data: {"type":"thought_delta","text":"Thinking step 1... "}',
          'data: {"type":"thought_delta","text":"Thinking step 2."}',
          'data: {"type":"delta","text":"Final answer."}',
          'data: {"type":"done"}',
          '',
        ].join('\n\n'),
        {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }
      );
    }) as typeof fetch;

    const eventsC: Array<{ type: string; text?: string }> = [];
    for await (const ev of streamWithKeyRotation({
      providerId: 'gemini',
      modelId: 'gemini-4-hydrogen',
      messages: [{ id: 'm1', conversationId: 'c1', role: 'user', content: 'Solve', createdAt: 1 }],
      attachedFiles: [],
      apiKeys: keys,
      useServerGeminiFallback: false,
      includeThoughts: true,
      signal: new AbortController().signal,
    })) {
      eventsC.push({ type: ev.type, text: ev.text });
    }
    assert.equal(forwardedIncludeThoughts, true);
    assert.deepEqual(
      eventsC.filter((e) => e.type === 'thought_delta').map((e) => e.text),
      ['Thinking step 1... ', 'Thinking step 2.']
    );
    assert.deepEqual(
      eventsC.filter((e) => e.type === 'delta').map((e) => e.text),
      ['Final answer.']
    );
    assert.ok(eventsC.some((e) => e.type === 'done'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

