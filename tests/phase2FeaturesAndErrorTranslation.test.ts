import test from 'node:test';
import assert from 'node:assert/strict';
import { formatUserErrorMessage, unwrapNestedError } from '../src/utils/errorTranslator.ts';
import {
  extractUiBlocksFromMarkdown,
  sanitizeBlockArray,
  sanitizeExternalHref,
} from '../src/interactive/schemas/protocol.ts';
import { progressManager } from '../src/realtime/ProgressManager.ts';
import { visualizationManager } from '../src/visualization/VisualizationManager.ts';
import { useTaskStore } from '../src/tasks/TaskManager.ts';
import { clusterHub } from '../server/clusterHub.ts';

test('Strict Error Translator: eliminates all raw JSON and technical traces, returning clean reassuring Arabic', () => {
  // Test case 1: The exact nested Gemini quota error from the user prompt
  const nestedGemini429 = JSON.stringify({
    error: {
      message: JSON.stringify({
        error: {
          code: 429,
          message:
            'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-4-hydrogen, description: Generate content requests per day limit exceeded on Free Tier.\nPlease retry in 10h25m12.721347742s.',
          status: 'RESOURCE_EXHAUSTED',
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
              violations: [
                {
                  description: 'Generate content requests per day limit exceeded on Free Tier.',
                  quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests',
                  quotaDimensions: { location: 'global', model: 'gemini-4-hydrogen' },
                },
              ],
            },
          ],
        },
      }),
    },
  });

  const parsed = unwrapNestedError(nestedGemini429);
  assert.equal(parsed.code, 429);
  assert.equal(parsed.model, 'gemini-4-hydrogen');
  assert.ok(parsed.retrySeconds != null && parsed.retrySeconds > 36000);

  const arabicError = formatUserErrorMessage(nestedGemini429, 'ar');
  // CRITICAL: Must not contain raw programming JSON, curly braces, quotes, or code
  assert.ok(!arabicError.includes('{'), 'Must not contain {');
  assert.ok(!arabicError.includes('}'), 'Must not contain }');
  assert.ok(!arabicError.includes('"code"'), 'Must not contain "code"');
  assert.ok(!arabicError.includes('RESOURCE_EXHAUSTED'), 'Must not contain status string');
  assert.ok(!arabicError.includes('googleapis.com'), 'Must not contain internal url trace');

  // Must contain clear Arabic prose
  assert.ok(arabicError.includes('تم بلوغ الحد الأقصى المسموح به لعدد الطلبات'));
  assert.ok(arabicError.includes('gemini-4-hydrogen'));
  assert.ok(arabicError.includes('ساعة'));
  assert.ok(arabicError.includes('مفتاح API'));

  // Test case 2: Invalid Key (401/403)
  const invalidKeyJson = JSON.stringify({
    error: { code: 400, message: 'API_KEY_INVALID: API key not valid. Please pass a valid API key.' },
  });
  const arabicKeyError = formatUserErrorMessage(invalidKeyJson, 'ar');
  assert.ok(!arabicKeyError.includes('{'));
  assert.ok(arabicKeyError.includes('مفتاح API غير صالح أو مفقود'));

  // Test case 3: Network drop / Failed to fetch
  const networkError = formatUserErrorMessage(new Error('TypeError: Failed to fetch'), 'ar');
  assert.ok(networkError.includes('تعذر الاتصال بالخادم أو بالإنترنت حالياً'));

  // Test case 4: Zip bomb / Security traversal
  const zipBombError = formatUserErrorMessage('SECURITY_BOMB: Archive expansion exceeds allowed limits', 'ar');
  assert.ok(zipBombError.includes('تم إيقاف فتح الملف المضغوط لحماية الجهاز'));

  // Test case 5: SSRF blocked
  const ssrfError = formatUserErrorMessage('BLOCKED restricted internal host 127.0.0.1', 'ar');
  assert.ok(ssrfError.includes('تم منع فتح هذا الرابط لأسباب أمنية'));

  // Test case 6: Local llama.cpp / WASM OOM, SAF permission revoked, 4GB limit, microphone
  const oomError = formatUserErrorMessage('RuntimeError: memory access out of bounds / Out of memory', 'ar');
  assert.ok(oomError.includes('نفدت ذاكرة RAM'));

  const safError = formatUserErrorMessage('SAF_PERMISSION_REVOKED: cannot open fd', 'ar');
  assert.ok(safError.includes('Android SAF'));

  const fourGbError = formatUserErrorMessage('Model shard bigger than 4GB cannot fit wasm32', 'ar');
  assert.ok(fourGbError.includes('4 جيجابايت'));

  const micError = formatUserErrorMessage('RECORD_AUDIO permission denied', 'ar');
  assert.ok(micError.includes('الميكروفون'));

  const loadWithCause = formatUserErrorMessage(
    'Failed to load model (llama_init_from_model: unknown model architecture)',
    'ar'
  );
  assert.ok(loadWithCause.includes('تعذر تحميل ملف GGUF'));
  assert.ok(loadWithCause.includes('unknown model architecture'));
});

test('Interactive UI Protocol: extracts and sanitizes blocks preventing XSS and unsafe URLs', () => {
  const markdownWithUi = `
Here is your requested interactive form:

\`\`\`aethernet-ui
{
  "type": "form",
  "title": "إعدادات الفحص",
  "fields": [
    { "name": "scanType", "label": "نوع الفحص", "fieldType": "select", "options": [{ "label": "سريع", "value": "fast" }] },
    { "name": "threshold", "label": "عتبة الحساسية", "fieldType": "slider", "min": 0, "max": 100, "defaultValue": 75 }
  ],
  "action": {
    "type": "submit_form",
    "prompt": "تشغيل الفحص السريع بحساسية 75"
  }
}
\`\`\`

And also a visual comparison chart:
\`\`\`aethernet-ui
{
  "type": "chart",
  "title": "معدل الإنجاز",
  "chartType": "bar",
  "xKey": "day",
  "series": [{ "key": "tasks", "label": "المهام", "color": "#0d9488" }],
  "data": [
    { "day": "السبت", "tasks": 12 },
    { "day": "الأحد", "tasks": 19 }
  ]
}
\`\`\`
`;

  const { cleanedMarkdown, parsedBlocks } = extractUiBlocksFromMarkdown(markdownWithUi);
  assert.ok(!cleanedMarkdown.includes('```aethernet-ui'));
  assert.equal(parsedBlocks.length, 2);
  assert.equal(parsedBlocks[0].type, 'form');
  assert.equal(parsedBlocks[1].type, 'chart');

  // Verify URL sanitizer strictly blocks unsafe schemes (javascript:, data:)
  assert.equal(sanitizeExternalHref('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalHref('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalHref('https://example.com/api'), 'https://example.com/api');
  assert.equal(sanitizeExternalHref('http://localnet:3000/info'), 'http://localnet:3000/info');

  // Sanitize blocks with malicious attributes
  const maliciousBlocks = sanitizeBlockArray([
    {
      type: 'link',
      label: 'Dangerous Link',
      url: 'javascript:document.cookie',
    },
    {
      type: 'button',
      label: 'Good Action',
      action: { type: 'send_prompt', prompt: 'Hello safely' },
    },
  ]);

  assert.equal(maliciousBlocks.length, 1);
  assert.equal(maliciousBlocks[0].type, 'button');
});

test('Progress & Visualization Managers: deterministic metrics and statistics', () => {
  // Test 1: ProgressManager never fakes percentages and calculates accurately
  const steps = [
    { id: '1', label: 'التهيئة', status: 'completed' as const },
    { id: '2', label: 'المعالجة', status: 'running' as const },
    { id: '3', label: 'التصدير', status: 'queued' as const },
    { id: '4', label: 'الإنهاء', status: 'queued' as const },
  ];

  const pct = progressManager.computeDeterministicPercent(steps);
  assert.equal(pct, 25); // 1 completed out of 4 steps = 25%

  // Test 2: VisualizationManager computes real min, max, avg, sum
  const seriesData = [
    { x: 'A', val: 10 },
    { x: 'B', val: 25 },
    { x: 'C', val: 40 },
    { x: 'D', val: 5 },
  ];

  const statsArr = visualizationManager.computeSeriesStats(seriesData, [{ key: 'val', label: 'Value' }]);
  assert.equal(statsArr.length, 1);
  const stats = statsArr[0];
  assert.equal(stats.count, 4);
  assert.equal(stats.min, 5);
  assert.equal(stats.max, 40);
  assert.equal(stats.sum, 80);
  assert.equal(stats.avg, 20);
});

test('TaskManager: creates, tracks progress, steps, cancellation, and retry handlers', async () => {
  let wasCancelled = false;
  let wasRetried = false;

  const task = useTaskStore.getState().createTask({
    kind: 'api_request',
    name: 'مهمة فحص الأمان',
    steps: ['فحص المدخلات', 'استدعاء النموذج', 'تنسيق الرد'],
    onCancel: () => {
      wasCancelled = true;
    },
    onRetry: () => {
      wasRetried = true;
    },
  });

  assert.ok(task.taskId);
  assert.equal(task.steps.length, 3);
  assert.equal(task.status, 'running');

  // Progress update
  useTaskStore.getState().setProgress(task.taskId, 60, 'استدعاء النموذج');
  const updated = useTaskStore.getState().getTaskById(task.taskId);
  assert.equal(updated?.progressPercent, 60);
  assert.equal(updated?.currentStageLabel, 'استدعاء النموذج');

  // Complete step
  useTaskStore.getState().completeStep(task.taskId, 0);
  const afterStep = useTaskStore.getState().getTaskById(task.taskId);
  assert.equal(afterStep?.steps[0].status, 'completed');
  assert.equal(afterStep?.steps[1].status, 'running');

  // Retry trigger
  await useTaskStore.getState().retryTask(task.taskId);
  assert.equal(wasRetried, true);

  // Cancellation
  await useTaskStore.getState().cancelTask(task.taskId);
  assert.equal(wasCancelled, true);
  const cancelledTask = useTaskStore.getState().getTaskById(task.taskId);
  assert.equal(cancelledTask?.status, 'cancelled');
});

test('ClusterHub: starts server, generates valid 6-digit pairing code, and manages state', () => {
  const stateBefore = clusterHub.getPublicState();
  assert.equal(stateBefore.running, false);

  const runningState = clusterHub.startServer('node-coord-test-123', 3000);
  assert.equal(runningState.running, true);
  assert.equal(typeof runningState.pairingCode, 'string');
  assert.equal(runningState.pairingCode?.length, 6);

  const stateRunning = clusterHub.getPublicState();
  assert.equal(stateRunning.running, true);
  assert.equal(stateRunning.pairingCode, runningState.pairingCode);

  // Stop server
  const stoppedState = clusterHub.stopServer();
  assert.equal(stoppedState.running, false);
  assert.equal(clusterHub.getPublicState().running, false);
});
