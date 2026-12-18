import type {
  ClusterEventEntry,
  ClusterServerState,
  ClusterTask,
  LocalResourceSnapshot,
  NetworkSnapshot,
} from '@/src/cluster/types';
import { eventBus } from '@/src/realtime/EventBus';
import { notificationManager } from '@/src/notifications/NotificationManager';
import { localLlamaRuntime } from '@/src/inference/LocalLlamaRuntime';

interface NativeTelemetryPlugin {
  getDeviceTelemetry(): Promise<LocalResourceSnapshot>;
}

interface NativeLanPlugin {
  startNsdService(options: { port: number; serviceName: string }): Promise<{ registeredName: string }>;
  discoverPeers(): Promise<{ peers: Array<{ name: string; host: string; port: number }> }>;
  getDiscoveredPeers(): Promise<{ peers: Array<{ name: string; host: string; port: number }> }>;
  stopAll(): Promise<{ stopped: boolean }>;
}

interface NativeLlamaPlugin {
  getNativeLlamaCapabilities(): Promise<{
    nativeLlamaLoaded: boolean;
    abi: string;
    supportsVulkan: boolean;
    rpcSupported: boolean;
    rpcPort: number | null;
  }>;
  readSafFileSlice(options: { uri: string; offset: number; length: number }): Promise<{ base64: string; bytesRead: number }>;
  startLocalOpenAIServer(options: { port: number; allowLan: boolean }): Promise<{ running: boolean; port: number }>;
  stopLocalOpenAIServer(): Promise<{ running: boolean }>;
}

interface CapacitorPluginsGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: {
    AetherDeviceTelemetry?: NativeTelemetryPlugin;
    AetherLanCluster?: NativeLanPlugin;
    AetherLlama?: NativeLlamaPlugin;
  };
}

class LiveClusterClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private telemetryTimer: ReturnType<typeof setInterval> | null = null;
  private attempt = 0;
  private closedExplicitly = false;

  private localNodeId = this.loadOrCreateNodeId();
  private localDeviceName = this.detectDeviceName();
  private customCoordinatorHost = this.loadCustomCoordinatorHost();
  private workerConsent = false;
  private localApiServingEnabled = false;
  private peerToken: string | null = null;

  private pendingTaskWaiters = new Map<
    string,
    {
      resolve: (res: { ok: boolean; resultSummary?: string; error?: string }) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  private state: ClusterServerState = {
    running: false,
    pairingCode: null,
    coordinatorNodeId: null,
    port: 3000,
    wsConnected: false,
    nodes: [],
    tasks: [],
    events: [],
  };

  private loadOrCreateNodeId(): string {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('aethernet_node_id');
      if (saved) return saved;
      const created =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `node-${Date.now()}`;
      try {
        localStorage.setItem('aethernet_node_id', created);
      } catch {}
      return created;
    }
    return `node-${Date.now()}`;
  }

  private detectDeviceName(): string {
    if (typeof navigator !== 'undefined') {
      const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
      const isAndroid = /Android/i.test(navigator.userAgent);
      if (isAndroid) return 'هاتف Android (AetherNet)';
      if (isMobile) return 'هاتف ذكي (AetherNet)';
      return 'حاسوب / متصفح (AetherNet)';
    }
    return 'جهاز محلي';
  }

  private loadCustomCoordinatorHost(): string {
    if (typeof localStorage !== 'undefined') {
      return (localStorage.getItem('aethernet_cluster_host') || '').trim();
    }
    return '';
  }

  getCoordinatorHost(): string {
    return this.customCoordinatorHost;
  }

  setCoordinatorHost(rawHost: string) {
    const cleaned = rawHost
      .trim()
      .replace(/^wss?:\/\//i, (m) => m.toLowerCase())
      .replace(/\/ws\/aethernet\/?$/i, '')
      .replace(/\/+$/, '');
    this.customCoordinatorHost = cleaned;
    if (typeof localStorage !== 'undefined') {
      try {
        if (cleaned) {
          localStorage.setItem('aethernet_cluster_host', cleaned);
        } else {
          localStorage.removeItem('aethernet_cluster_host');
        }
      } catch {}
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.attempt = 0;
    this.connect();
  }

  async scanNativeLanPeers(): Promise<Array<{ name: string; host: string; port: number }>> {
    const cap =
      typeof window !== 'undefined'
        ? (window as unknown as { Capacitor?: CapacitorPluginsGlobal }).Capacitor
        : undefined;
    if (!cap?.isNativePlatform?.() || !cap.Plugins?.AetherLanCluster?.discoverPeers) {
      return [];
    }
    try {
      const initial = await cap.Plugins.AetherLanCluster.discoverPeers();
      await new Promise((r) => setTimeout(r, 900));
      const latest = cap.Plugins.AetherLanCluster.getDiscoveredPeers
        ? await cap.Plugins.AetherLanCluster.getDiscoveredPeers()
        : initial;
      return latest.peers ?? [];
    } catch {
      return [];
    }
  }

  getState(): ClusterServerState {
    return this.state;
  }

  getLocalNodeId(): string {
    return this.localNodeId;
  }

  getWorkerConsent(): boolean {
    return this.workerConsent;
  }

  setWorkerConsent(granted: boolean) {
    this.workerConsent = granted;
    this.sendJson({
      type: 'node:telemetry',
      consentGranted: granted,
    });
  }

  setLocalApiServingEnabled(enabled: boolean) {
    this.localApiServingEnabled = enabled;
  }

  setDeviceName(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    this.localDeviceName = trimmed.slice(0, 60);
    this.sendJson({
      type: 'node:hello',
      nodeId: this.localNodeId,
      deviceName: this.localDeviceName,
      consentGranted: this.workerConsent,
    });
  }

  async sampleLocalResources(): Promise<LocalResourceSnapshot> {
    const cap =
      typeof window !== 'undefined'
        ? (window as unknown as { Capacitor?: CapacitorPluginsGlobal }).Capacitor
        : undefined;

    const llamaState = localLlamaRuntime.getState();
    const extraCapabilities = {
      llamaWasmSupported: typeof WebAssembly !== 'undefined',
      webGpuSupported: typeof navigator !== 'undefined' && 'gpu' in navigator,
      nativeLlamaLoaded: false,
      nativeRpcPort: null as number | null,
      loadedLocalModelName: llamaState.loadedModel?.name ?? null,
    };

    if (cap?.isNativePlatform?.() && cap.Plugins?.AetherLlama) {
      try {
        const llamaCap = await cap.Plugins.AetherLlama.getNativeLlamaCapabilities();
        extraCapabilities.nativeLlamaLoaded = Boolean(llamaCap.nativeLlamaLoaded);
        extraCapabilities.nativeRpcPort = llamaCap.rpcPort ?? null;
      } catch {
        // Optional native plugin unavailable
      }
    }

    if (cap?.isNativePlatform?.() && cap.Plugins?.AetherDeviceTelemetry) {
      try {
        const native = await cap.Plugins.AetherDeviceTelemetry.getDeviceTelemetry();
        return {
          ...native,
          ...extraCapabilities,
          timestamp: Date.now(),
        };
      } catch {
        // Fallback to standard web telemetry below
      }
    }

    const nav =
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & {
            deviceMemory?: number;
            hardwareConcurrency?: number;
            getBattery?: () => Promise<{ level: number; charging: boolean }>;
          })
        : undefined;

    let batteryLevelPercent: number | null = null;
    let batteryCharging: boolean | null = null;
    if (nav?.getBattery) {
      try {
        const b = await nav.getBattery();
        batteryLevelPercent = Math.round(b.level * 100);
        batteryCharging = b.charging;
      } catch {
        batteryLevelPercent = null;
        batteryCharging = null;
      }
    }

    const perfMem =
      typeof performance !== 'undefined' && 'memory' in performance
        ? (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory
        : undefined;

    return {
      timestamp: Date.now(),
      cpuLogicalCores: typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
      cpuUsagePercent: null,
      deviceMemoryApproxGb: typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null,
      ramTotalMb: null,
      ramAvailableMb: null,
      ramUsedMb: null,
      jsHeapUsedMb: perfMem ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null,
      jsHeapLimitMb: perfMem ? Math.round((perfMem.jsHeapSizeLimit / (1024 * 1024)) * 10) / 10 : null,
      batteryLevelPercent,
      batteryCharging,
      thermalCelsius: null,
      thermalStatusLabel: null,
      wifiIpAddress: null,
      platformLabel: typeof navigator !== 'undefined' ? navigator.platform || 'Web' : 'Unknown',
      ...extraCapabilities,
    };
  }

  getNetworkSnapshot(): NetworkSnapshot {
    const nav =
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & {
            connection?: { effectiveType?: string; downlink?: number; rtt?: number };
          })
        : undefined;
    const isNative =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

    return {
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      effectiveType: nav?.connection?.effectiveType ?? null,
      downlinkMbps: typeof nav?.connection?.downlink === 'number' ? nav.connection.downlink : null,
      rttMs: typeof nav?.connection?.rtt === 'number' ? nav.connection.rtt : null,
      transportMode: isNative ? 'capacitor-android' : 'web',
    };
  }

  connect() {
    if (typeof window === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.closedExplicitly = false;
    let wsUrl: string;
    const configured = this.customCoordinatorHost;
    if (configured) {
      if (configured.startsWith('ws://') || configured.startsWith('wss://')) {
        wsUrl = `${configured}/ws/aethernet`;
      } else if (configured.startsWith('https://')) {
        wsUrl = `wss://${configured.slice('https://'.length)}/ws/aethernet`;
      } else if (configured.startsWith('http://')) {
        wsUrl = `ws://${configured.slice('http://'.length)}/ws/aethernet`;
      } else {
        const useWss =
          window.location.protocol === 'https:' &&
          configured === window.location.host;
        wsUrl = `${useWss ? 'wss:' : 'ws:'}//${configured}/ws/aethernet`;
      }
    } else {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      wsUrl = `${protocol}//${window.location.host}/ws/aethernet`;
    }

    try {
      this.ws = new WebSocket(wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = async () => {
      this.attempt = 0;
      this.state.wsConnected = true;
      eventBus.emit('ws:status', { connected: true, reconnecting: false, attempt: 0 });

      const resources = await this.sampleLocalResources();
      const network = this.getNetworkSnapshot();
      const llamaState = localLlamaRuntime.getState();
      this.sendJson({
        type: 'node:hello',
        nodeId: this.localNodeId,
        deviceName: this.localDeviceName,
        role: 'coordinator',
        resources,
        network,
        consentGranted: this.workerConsent,
        loadedModelId: llamaState.loadedModel?.id ?? null,
        measuredTokensPerSec: llamaState.lastDecodeTokPerSec ?? null,
      });

      this.startTelemetryHeartbeat();
    };

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as Record<string, unknown>;
        this.handleServerMessage(msg);
      } catch {}
    };

    this.ws.onclose = () => {
      this.state.wsConnected = false;
      this.stopTelemetryHeartbeat();
      eventBus.emit('ws:status', { connected: false, reconnecting: !this.closedExplicitly, attempt: this.attempt });
      if (!this.closedExplicitly) {
        this.scheduleReconnect();
      }
    };

    this.ws.onerror = () => {};
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.attempt++;
    const delay = Math.min(1000 * Math.pow(1.5, this.attempt), 15_000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  disconnect() {
    this.closedExplicitly = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopTelemetryHeartbeat();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.state.wsConnected = false;
  }

  private sendJson(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private startTelemetryHeartbeat() {
    if (this.telemetryTimer) return;
    this.telemetryTimer = setInterval(async () => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const resources = await this.sampleLocalResources();
        const network = this.getNetworkSnapshot();
        const llamaState = localLlamaRuntime.getState();
        this.sendJson({
          type: 'node:telemetry',
          resources,
          network,
          loadedModelId: llamaState.loadedModel?.id ?? null,
          measuredTokensPerSec: llamaState.lastDecodeTokPerSec ?? null,
        });
      }
    }, 12_000);
  }

  private stopTelemetryHeartbeat() {
    if (this.telemetryTimer) {
      clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
  }

  private resolveWaiter(task: ClusterTask) {
    const waiter = this.pendingTaskWaiters.get(task.taskId);
    if (!waiter) return;
    if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
      clearTimeout(waiter.timer);
      this.pendingTaskWaiters.delete(task.taskId);
      waiter.resolve({
        ok: task.status === 'completed',
        resultSummary: task.resultSummary,
        error: task.error,
      });
    }
  }

  private async handleServerMessage(msg: Record<string, unknown>) {
    const type = String(msg.type || '');

    if (type === 'cluster:state' && msg.state) {
      this.state = msg.state as ClusterServerState;
      this.state.nodes = this.state.nodes.map((n) => ({
        ...n,
        isLocalDevice: n.nodeId === this.localNodeId,
      }));
      for (const task of this.state.tasks) {
        this.resolveWaiter(task);
      }
      eventBus.emit('cluster:state', this.state);
      return;
    }

    if (type === 'cluster:event' && msg.event) {
      const evt = msg.event as ClusterEventEntry;
      this.state.events = [evt, ...this.state.events].slice(0, 80);
      eventBus.emit('cluster:event', evt);
      return;
    }

    if (type === 'cluster:task_updated' && msg.task) {
      const task = msg.task as ClusterTask;
      this.state.tasks = [task, ...this.state.tasks.filter((t) => t.taskId !== task.taskId)];
      this.resolveWaiter(task);
      eventBus.emit('cluster:task_updated', task);
      return;
    }

    if (type === 'cluster:paired') {
      this.peerToken = String(msg.peerToken || '');
      notificationManager.notify({
        level: 'success',
        title: 'تم الانضمام للشبكة كجهاز مساعد (Worker)',
      });
      return;
    }

    if (type === 'cluster:error') {
      notificationManager.notify({
        level: 'error',
        title: String(msg.message || 'خطأ في الشبكة'),
      });
      return;
    }

    if (type === 'task:assign' && msg.task) {
      const task = msg.task as ClusterTask;
      const payload = (msg.payload as Record<string, unknown>) || {};
      const allowedByLocalApi =
        this.localApiServingEnabled && payload.source === 'local_openai_api';
      if (this.workerConsent || allowedByLocalApi) {
        void this.executeAssignedWorkerTask(task, payload);
      }
    }
  }

  private async executeAssignedWorkerTask(task: ClusterTask, payload: Record<string, unknown>) {
    this.sendJson({
      type: 'task:worker_progress',
      taskId: task.taskId,
      progressPercent: 25,
    });

    try {
      let resultSummary = '';
      if (task.kind === 'llama_chunk_eval') {
        if (!localLlamaRuntime.isLoaded()) {
          throw new Error('لم يُحمّل نموذج GGUF محلي على هذا الجهاز بعد.');
        }
        if (payload.source === 'local_openai_api' && Array.isArray(payload.messages)) {
          const ctrl = new AbortController();
          const msgs = (payload.messages as Array<{ role?: string; content?: string }>).map((m, idx) => ({
            id: `oai-${idx}`,
            conversationId: 'local-api',
            role: (m.role === 'assistant' || m.role === 'system' ? m.role : 'user') as
              | 'user'
              | 'assistant'
              | 'system',
            content: String(m.content || ''),
            createdAt: Date.now(),
          }));
          let fullReply = '';
          for await (const chunk of localLlamaRuntime.streamChat({
            messages: msgs,
            genConfig: {
              temperature: 0.7,
              topP: 0.9,
              topK: 40,
              minP: 0.05,
              repeatPenalty: 1.1,
              maxTokens: Number(payload.maxTokens || 256),
            },
            signal: ctrl.signal,
          })) {
            fullReply += chunk.text;
          }
          resultSummary = fullReply.trim();
        } else {
          const chunkText = String(payload.chunkText || '');
          const question = String(payload.question || 'لخّص النقاط الأساسية.');
          const prompt = `Summarize this document excerpt accurately in relation to the user request.\nUser request: ${question}\nExcerpt (${String(payload.fileName || 'file')}):\n${chunkText}\n\nConcise summary:`;
          const res = await localLlamaRuntime.completeRaw({
            prompt,
            maxTokens: Number(payload.maxTokens || 220),
            temperature: 0.2,
          });
          resultSummary = res.text.trim();
        }
      } else if (task.kind === 'llama_spec_draft') {
        if (!localLlamaRuntime.isLoaded()) {
          throw new Error('لم يُحمّل نموذج Draft GGUF على هذا الجهاز المساعد.');
        }
        const prompt = String(payload.prompt || '');
        const maxTokens = Number(payload.maxTokens || 24);
        const res = await localLlamaRuntime.completeRaw({ prompt, maxTokens, temperature: 0.1 });
        resultSummary = res.text;
      } else if (task.kind === 'echo_benchmark') {
        if (localLlamaRuntime.isLoaded()) {
          const res = await localLlamaRuntime.completeRaw({
            prompt: 'Write one technical sentence about ARM CPU matrix multiplication:',
            maxTokens: 32,
            temperature: 0.1,
          });
          resultSummary = `${res.decodeTokPerSec.toFixed(1)} tok/s — ${res.text.slice(0, 80)}`;
        } else {
          const started = performance.now();
          await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
          resultSummary = `CPU crypto latency ${(performance.now() - started).toFixed(2)} ms (لا يوجد GGUF محمّل)`;
        }
      } else if (task.kind === 'hash_sha256') {
        const text = String(payload.text || 'AetherNet');
        const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        const hashHex = Array.from(new Uint8Array(hash))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        resultSummary = `SHA-256: ${hashHex.slice(0, 16)}... (بطول ${text.length} حرف)`;
      } else if (task.kind === 'text_stats') {
        const text = String(payload.text || '');
        const words = text.trim() ? text.trim().split(/\s+/).length : 0;
        resultSummary = `إحصاء: ${words} كلمة، ${text.length} حرف.`;
      } else if (task.kind === 'json_validate') {
        const raw = String(payload.json || '{}');
        JSON.parse(raw);
        resultSummary = 'تم التحقق: بنية JSON سليمة.';
      } else {
        resultSummary = `تم إنجاز المهمة بنجاح على الجهاز (${this.localDeviceName}).`;
      }

      this.sendJson({
        type: 'task:worker_progress',
        taskId: task.taskId,
        progressPercent: 100,
      });

      this.sendJson({
        type: 'task:worker_result',
        taskId: task.taskId,
        ok: true,
        resultSummary,
      });
    } catch (err) {
      this.sendJson({
        type: 'task:worker_result',
        taskId: task.taskId,
        ok: false,
        error: err instanceof Error ? err.message : 'فشل تنفيذ المهمة',
      });
    }
  }

  startCoordinatorServer() {
    this.sendJson({ type: 'cluster:start_server' });
  }

  stopCoordinatorServer() {
    this.sendJson({ type: 'cluster:stop_server' });
  }

  discoverNetworkPeers() {
    this.sendJson({ type: 'cluster:discover' });
  }

  pairAsWorker(pairingCode: string, deviceName?: string) {
    if (!this.workerConsent) {
      notificationManager.notify({
        level: 'warning',
        title: 'يجب تفعيل الموافقة على مشاركة الموارد أولاً',
      });
      return;
    }
    this.sendJson({
      type: 'cluster:pair_worker',
      pairingCode: pairingCode.trim(),
      deviceName: deviceName || this.localDeviceName,
      consentGranted: true,
    });
  }

  disconnectPeerNode(targetNodeId: string) {
    this.sendJson({
      type: 'cluster:disconnect_node',
      targetNodeId,
    });
  }

  dispatchTaskToPeer(params: {
    targetNodeId: string;
    kind: ClusterTask['kind'];
    title: string;
    payload?: Record<string, unknown>;
  }) {
    const clientTaskId =
      typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `task-${Date.now()}`;
    this.sendJson({
      type: 'task:dispatch',
      taskId: clientTaskId,
      targetNodeId: params.targetNodeId,
      kind: params.kind,
      title: params.title,
      payload: params.payload ?? {},
    });
    return clientTaskId;
  }

  dispatchTaskAndAwait(params: {
    targetNodeId: string;
    kind: ClusterTask['kind'];
    title: string;
    payload?: Record<string, unknown>;
    timeoutMs?: number;
  }): Promise<{ ok: boolean; resultSummary?: string; error?: string }> {
    const taskId = this.dispatchTaskToPeer(params);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingTaskWaiters.delete(taskId);
        resolve({ ok: false, error: 'انتهت مهلة استجابة الجهاز المساعد.' });
      }, params.timeoutMs ?? 20_000);
      this.pendingTaskWaiters.set(taskId, { resolve, timer });
    });
  }

  cancelClusterTask(taskId: string) {
    this.sendJson({
      type: 'task:cancel',
      taskId,
    });
  }

  async executeClusterCommand(
    command: 'discover' | 'start_server' | 'stop_server' | 'connect' | 'disconnect' | 'dispatch_task' | 'refresh_resources',
    params?: Record<string, unknown>
  ) {
    switch (command) {
      case 'start_server':
        this.startCoordinatorServer();
        break;
      case 'stop_server':
        this.stopCoordinatorServer();
        break;
      case 'discover':
        this.discoverNetworkPeers();
        break;
      case 'connect':
        this.pairAsWorker(String(params?.pairingCode || ''));
        break;
      case 'disconnect':
        if (params?.nodeId) this.disconnectPeerNode(String(params.nodeId));
        break;
      case 'dispatch_task':
        if (params?.targetNodeId) {
          this.dispatchTaskToPeer({
            targetNodeId: String(params.targetNodeId),
            kind: (params.kind as ClusterTask['kind']) || 'text_stats',
            title: String(params.title || 'مهمة من المحادثة'),
            payload: (params.payload as Record<string, unknown>) || {},
          });
        }
        break;
      case 'refresh_resources':
        await this.sampleLocalResources();
        break;
    }
  }
}

export const liveClusterClient = new LiveClusterClient();
