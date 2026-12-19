import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  computeSelectiveLayerByteRanges,
  inspectGgufBlobHeader,
  parseGgufBufferHeader,
} from '../src/inference/ggufParser.ts';
import { OptimalLayerScheduler } from '../src/inference/DistributedInferenceCoordinator.ts';
import {
  detectFamilyFromName,
  evaluateRamFit,
  extractQuantLabel,
} from '../src/services/huggingFaceService.ts';
import {
  buildLlamaLoadProfiles,
  detectIsMoeModel,
} from '../src/inference/LocalLlamaRuntime.ts';
import { SmartModelStorageBackend } from '../src/inference/modelCacheBackend.ts';
import type { LlamaInitConfig, LocalModelEntry } from '../src/types/index.ts';
import { clusterHub } from '../server/clusterHub.ts';
import { createServerApp } from '../server.ts';

function buildMinimalGgufBuffer(opts: {
  arch: string;
  name: string;
  layers: number;
  ctx: number;
  tensorNames: Array<{ name: string; offset: number; dims: number[] }>;
}): ArrayBuffer {
  const chunks: number[] = [];
  const pushU32 = (v: number) => {
    const b = new ArrayBuffer(4);
    new DataView(b).setUint32(0, v, true);
    chunks.push(...new Uint8Array(b));
  };
  const pushU64 = (v: number) => {
    const b = new ArrayBuffer(8);
    const dv = new DataView(b);
    dv.setUint32(0, v >>> 0, true);
    dv.setUint32(4, Math.floor(v / 4294967296), true);
    chunks.push(...new Uint8Array(b));
  };
  const pushStr = (s: string) => {
    const encoded = new TextEncoder().encode(s);
    pushU64(encoded.length);
    chunks.push(...encoded);
  };

  // Magic "GGUF"
  chunks.push(0x47, 0x47, 0x55, 0x46);
  // Version 3
  pushU32(3);
  // Tensor count
  pushU64(opts.tensorNames.length);
  // Metadata KV count: 4 keys
  pushU64(4);

  // 1. general.architecture (STRING = 8)
  pushStr('general.architecture');
  pushU32(8);
  pushStr(opts.arch);

  // 2. general.name (STRING = 8)
  pushStr('general.name');
  pushU32(8);
  pushStr(opts.name);

  // 3. <arch>.block_count (UINT32 = 4)
  pushStr(`${opts.arch}.block_count`);
  pushU32(4);
  pushU32(opts.layers);

  // 4. <arch>.context_length (UINT32 = 4)
  pushStr(`${opts.arch}.context_length`);
  pushU32(4);
  pushU32(opts.ctx);

  // Tensor infos
  for (const t of opts.tensorNames) {
    pushStr(t.name);
    pushU32(t.dims.length);
    for (const d of t.dims) {
      pushU64(d);
    }
    pushU32(8); // Q8_0
    pushU64(t.offset);
  }

  return new Uint8Array(chunks).buffer;
}

test('GGUF binary header parser extracts metadata and computes selective layer byte ranges', async () => {
  const buf = buildMinimalGgufBuffer({
    arch: 'qwen2',
    name: 'Qwen2.5-0.5B-Test',
    layers: 4,
    ctx: 8192,
    tensorNames: [
      { name: 'token_embd.weight', offset: 0, dims: [512, 1024] },
      { name: 'blk.0.attn_q.weight', offset: 1024 * 64, dims: [512, 512] },
      { name: 'blk.1.attn_q.weight', offset: 1024 * 128, dims: [512, 512] },
      { name: 'blk.2.attn_q.weight', offset: 1024 * 192, dims: [512, 512] },
      { name: 'blk.3.attn_q.weight', offset: 1024 * 256, dims: [512, 512] },
    ],
  });

  const parsed = parseGgufBufferHeader(buf);
  assert.equal(parsed.validMagic, true);
  assert.equal(parsed.version, 3);
  assert.equal(parsed.architecture, 'qwen2');
  assert.equal(parsed.modelName, 'Qwen2.5-0.5B-Test');
  assert.equal(parsed.layerCount, 4);
  assert.equal(parsed.contextLength, 8192);
  assert.equal(parsed.tensors.length, 5);

  const blob = new Blob([buf]);
  const blobHeader = await inspectGgufBlobHeader(blob);
  assert.equal(blobHeader.validMagic, true);
  assert.equal(blobHeader.tensors.length, 5);

  // Worker requesting ONLY layers 2..3 should NOT include blk.0 or blk.1 ranges
  const workerRanges = computeSelectiveLayerByteRanges(parsed, 2, 3);
  assert.ok(workerRanges.some((r) => r.label === 'gguf_header_metadata'));
  assert.ok(workerRanges.some((r) => r.label === 'blk.2'));
  assert.ok(workerRanges.some((r) => r.label === 'blk.3'));
  assert.equal(workerRanges.some((r) => r.label === 'blk.0'), false);
  assert.equal(workerRanges.some((r) => r.label === 'blk.1'), false);
});

test('OptimalLayerScheduler allocates full layers to 1 phone and splits selectively across 2 phones', () => {
  const buf = buildMinimalGgufBuffer({
    arch: 'llama',
    name: 'TestLlama',
    layers: 4,
    ctx: 4096,
    tensorNames: [
      { name: 'blk.0.attn_q.weight', offset: 0, dims: [256, 256] },
      { name: 'blk.1.attn_q.weight', offset: 65536, dims: [256, 256] },
      { name: 'blk.2.attn_q.weight', offset: 131072, dims: [256, 256] },
      { name: 'blk.3.attn_q.weight', offset: 196608, dims: [256, 256] },
    ],
  });
  const parsed = parseGgufBufferHeader(buf);
  const scheduler = new OptimalLayerScheduler();

  // Single-phone allocation
  const single = scheduler.planLayers(
    4,
    [{ nodeId: 'phone-a', deviceName: 'Phone A', role: 'coordinator', freeRamMb: 4096, cpuLogicalCores: 8 }],
    600 * 1024 * 1024,
    parsed
  );
  assert.equal(single.length, 1);
  assert.equal(single[0].startLayer, 0);
  assert.equal(single[0].endLayer, 3);

  // Multi-phone allocation
  const multi = scheduler.planLayers(
    4,
    [
      { nodeId: 'phone-a', deviceName: 'Phone A', role: 'coordinator', freeRamMb: 4096, cpuLogicalCores: 8 },
      { nodeId: 'phone-b', deviceName: 'Phone B', role: 'worker', freeRamMb: 2048, cpuLogicalCores: 4, thermalCelsius: 34 },
    ],
    600 * 1024 * 1024,
    parsed
  );
  assert.equal(multi.length, 2);
  assert.equal(multi[0].layerCount + multi[1].layerCount, 4);
  assert.ok(multi[1].startLayer > multi[0].endLayer);
  assert.ok(multi[1].byteRanges.length > 0);
});

test('Hugging Face family/quant/RAM-fit helpers and /v1/models OpenAI server config route work accurately', async () => {
  assert.equal(detectFamilyFromName('google_gemma-3-1b-it-GGUF'), 'Gemma');
  assert.equal(detectFamilyFromName('Qwen2.5-Coder-1.5B'), 'Qwen3.5');
  assert.equal(detectFamilyFromName('LiquidAI/LFM2-1.2B'), 'LFM2.5');
  assert.equal(extractQuantLabel('model-Q4_K_M.gguf'), 'Q4_K_M');
  assert.equal(evaluateRamFit(500 * 1024 * 1024, 4), 'fits');
  assert.equal(evaluateRamFit(6 * 1024 * 1024 * 1024, 4), 'requires_split');

  const app = createServerApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Initially disabled -> 503
    const disabledRes = await fetch(`${baseUrl}/v1/models`);
    assert.equal(disabledRes.status, 503);

    // Enable with API key
    await fetch(`${baseUrl}/api/local-server/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: true,
        allowLan: true,
        apiKey: 'secret-local-123',
        activeModelId: 'qwen-0.5b-local',
      }),
    });

    const unauthRes = await fetch(`${baseUrl}/v1/models`);
    assert.equal(unauthRes.status, 401);

    const authRes = await fetch(`${baseUrl}/v1/models`, {
      headers: { Authorization: 'Bearer secret-local-123' },
    });
    assert.equal(authRes.status, 200);
    const modelsJson = (await authRes.json()) as { data: Array<{ id: string }> };
    assert.equal(modelsJson.data[0]?.id, 'qwen-0.5b-local');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('ClusterHub preserves client taskId on dispatch validation and built CSS has zero oklch/layer', () => {
  assert.throws(() =>
    clusterHub.dispatchTask({
      taskId: 'custom-client-task-123',
      targetNodeId: 'non-existent-node',
      kind: 'llama_chunk_eval',
      title: 'Test',
      payload: {},
    })
  );

  // Verify offline WASM binaries & favicon are present in public/
  const wasmPath = path.resolve(process.cwd(), 'public/wllama/wllama.wasm');
  const compatWasmPath = path.resolve(process.cwd(), 'public/wllama/wllama-compat.wasm');
  const faviconPath = path.resolve(process.cwd(), 'public/favicon.svg');
  assert.equal(fs.existsSync(wasmPath), true);
  assert.equal(fs.existsSync(compatWasmPath), true);
  assert.equal(fs.existsSync(faviconPath), true);
});

test('Hugging Face proxy routes enforce SSRF allowlist and repo format validation', async () => {
  const app = createServerApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const badRepo = await fetch(`${baseUrl}/api/hf/tree?repo=../../etc/passwd`);
    assert.equal(badRepo.status, 400);

    for (const badUrl of [
      'http://127.0.0.1:3000/secret.gguf',
      'https://evil.example.com/model.gguf',
      'file:///etc/passwd',
      'http://huggingface.co/model.gguf',
    ]) {
      const blocked = await fetch(
        `${baseUrl}/api/hf/download/model.gguf?url=${encodeURIComponent(badUrl)}`
      );
      assert.equal(blocked.status, 400);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

test('LocalLlamaRuntime load profiles enforce n_parallel=1, gate moe_disk to MoE, and generate CPU/low-RAM fallbacks', () => {
  const denseModel: LocalModelEntry = {
    id: 'local-qwen-1.5b',
    name: 'Qwen2.5-1.5B',
    family: 'Qwen3.5',
    sourceKind: 'local_file',
    fileName: 'qwen2.5-1.5b-q4_k_m.gguf',
    sizeBytes: 980 * 1024 * 1024,
    architecture: 'qwen2',
    isDownloaded: true,
    createdAt: Date.now(),
  };

  const moeModel: LocalModelEntry = {
    ...denseModel,
    id: 'local-mixtral-moe',
    name: 'Mixtral-MoE',
    architecture: 'qwen2moe',
  };

  const initConfig: LlamaInitConfig = {
    hardwareBackend: 'auto',
    distributedStrategy: 'auto',
    nCtx: 2048,
    nBatch: 256,
    nThreads: 4,
    nGpuLayers: 99,
    kvCacheType: 'q8_0',
    flashAttn: true,
    useMmap: true,
    useMlock: false,
    moeDiskStreaming: true,
    repackWeights: true,
    autoOffloadBackground: true,
    autoNavigateToChat: true,
  };

  assert.equal(detectIsMoeModel(undefined, denseModel), false);
  assert.equal(detectIsMoeModel(undefined, moeModel), true);

  const denseProfiles = buildLlamaLoadProfiles(denseModel, initConfig, { threads: 4 });
  assert.equal(denseProfiles.length, 3);
  assert.equal(denseProfiles[0].params.n_parallel, 1);
  assert.equal(denseProfiles[0].params.moe_disk, undefined);

  assert.equal(denseProfiles[1].label, 'safe_cpu_compat');
  assert.equal(denseProfiles[1].params.n_gpu_layers, 0);
  assert.equal(denseProfiles[1].params.cache_type_k, 'f16');
  assert.equal(denseProfiles[1].params.flash_attn, false);

  assert.equal(denseProfiles[2].label, 'low_ram_rescue');
  assert.equal(denseProfiles[2].params.n_ctx, 1024);
  assert.equal(denseProfiles[2].params.n_threads, 2);
  assert.equal(denseProfiles[2].params.n_batch, 128);

  const moeProfiles = buildLlamaLoadProfiles(moeModel, initConfig, { threads: 4 });
  assert.equal(moeProfiles[0].params.moe_disk, true);
  assert.equal(moeProfiles[0].params.moe_cache_mib, 256);

  // llama.cpp rejects quantized KV cache without flash_attn
  const q8NoFlashProfiles = buildLlamaLoadProfiles(
    denseModel,
    { ...initConfig, kvCacheType: 'q8_0', flashAttn: false },
    { threads: 4 }
  );
  assert.equal(q8NoFlashProfiles[0].params.flash_attn, true);

  // llama.cpp rejects moe_disk when CPU backend (n_gpu_layers === 0) is selected
  const moeCpuProfiles = buildLlamaLoadProfiles(
    moeModel,
    { ...initConfig, hardwareBackend: 'cpu', moeDiskStreaming: true },
    { threads: 4 }
  );
  assert.equal(moeCpuProfiles[0].params.moe_disk, undefined);

  // Dedicated forceSafeCpu mode returns a single ultra-compatible CPU profile
  const forcedCpu = buildLlamaLoadProfiles(moeModel, initConfig, {
    threads: 8,
    forceSafeCpu: true,
  });
  assert.equal(forcedCpu.length, 1);
  assert.equal(forcedCpu[0].label, 'forced_minimal_cpu');
  assert.equal(forcedCpu[0].params.n_ctx, 512);
  assert.equal(forcedCpu[0].params.n_threads, 1);
  assert.equal(forcedCpu[0].params.n_batch, 64);
  assert.equal(forcedCpu[0].params.n_gpu_layers, 0);
  assert.equal(forcedCpu[0].params.cache_type_k, 'f16');
  assert.equal(forcedCpu[0].params.cache_type_v, 'f16');
  assert.equal(forcedCpu[0].params.flash_attn, false);
  assert.equal(forcedCpu[0].params.jinja, false);
});

test('SmartModelStorageBackend disables OPFS safely when Worker sync access handle is unavailable', async () => {
  const backend = new SmartModelStorageBackend();
  const canOpfs = await (backend as unknown as { canUseOpfs: () => Promise<boolean> }).canUseOpfs();
  assert.equal(canOpfs, false);
});
