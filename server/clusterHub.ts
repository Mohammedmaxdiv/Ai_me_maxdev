import crypto from 'crypto';
import type http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  ClusterEventEntry,
  ClusterNode,
  ClusterServerState,
  ClusterTask,
  LocalResourceSnapshot,
  NetworkSnapshot,
} from '../src/cluster/types.ts';

interface ConnectedSocketRecord {
  ws: WebSocket;
  nodeId: string;
  authenticated: boolean;
  lastSeenAt: number;
}

const CLUSTER_SECRET = crypto.randomBytes(32);

function signNodeToken(nodeId: string, pairingCode: string): string {
  return crypto
    .createHmac('sha256', CLUSTER_SECRET)
    .update(`${nodeId}:${pairingCode}`)
    .digest('hex');
}

function generatePairingCode(): string {
  return String(crypto.randomInt(100_000, 999_999));
}

function sanitizeNode(n: ClusterNode): ClusterNode {
  return { ...n };
}

class ClusterHubService {
  private wss: WebSocketServer | null = null;
  private running = false;
  private port: number = 3000;
  private pairingCode: string | null = null;
  private coordinatorNodeId: string | null = null;

  private readonly nodes = new Map<string, ClusterNode>();
  private readonly sockets = new Map<string, ConnectedSocketRecord>();
  private readonly tasks = new Map<string, ClusterTask>();
  private readonly events: ClusterEventEntry[] = [];
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  private pushEvent(level: ClusterEventEntry['level'], message: string) {
    const entry: ClusterEventEntry = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      level,
      message,
    };
    this.events.unshift(entry);
    if (this.events.length > 80) this.events.length = 80;
    this.broadcast({ type: 'cluster:event', event: entry });
  }

  getPublicState(): ClusterServerState {
    return {
      running: this.running,
      pairingCode: this.running ? this.pairingCode : null,
      coordinatorNodeId: this.coordinatorNodeId,
      port: this.running ? this.port : null,
      wsConnected: true,
      nodes: Array.from(this.nodes.values()).map(sanitizeNode),
      tasks: Array.from(this.tasks.values()).sort((a, b) => b.createdAt - a.createdAt).slice(0, 60),
      events: [...this.events],
    };
  }

  private sendToSocket(ws: WebSocket, payload: Record<string, unknown>) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  private broadcast(payload: Record<string, unknown>) {
    const encoded = JSON.stringify(payload);
    for (const rec of this.sockets.values()) {
      if (rec.ws.readyState === WebSocket.OPEN) {
        rec.ws.send(encoded);
      }
    }
  }

  private broadcastState() {
    this.broadcast({ type: 'cluster:state', state: this.getPublicState() });
  }

  startServer(coordinatorNodeId: string, port = 3000): ClusterServerState {
    this.running = true;
    this.port = port;
    this.coordinatorNodeId = coordinatorNodeId;
    if (!this.pairingCode) {
      this.pairingCode = generatePairingCode();
    }
    const coord = this.nodes.get(coordinatorNodeId);
    if (coord) {
      coord.role = 'coordinator';
      coord.state = 'ready';
      coord.authenticated = true;
      coord.consentGranted = true;
      this.nodes.set(coordinatorNodeId, coord);
    }
    this.pushEvent('success', 'تم تشغيل خادم تنسيق الشبكة المحلية وتوليد رمز الاقتران الآمن.');
    this.broadcastState();
    return this.getPublicState();
  }

  stopServer(): ClusterServerState {
    this.running = false;
    this.pairingCode = null;
    for (const [id, node] of this.nodes.entries()) {
      if (id !== this.coordinatorNodeId) {
        node.state = 'offline';
        node.workerStatus = 'offline';
      }
    }
    this.pushEvent('warning', 'تم إيقاف خادم التنسيق وفصل جلسات الأجهزة المساعدة.');
    this.broadcastState();
    return this.getPublicState();
  }

  discoverNodes(): ClusterNode[] {
    const now = Date.now();
    for (const [id, node] of this.nodes.entries()) {
      const sock = this.sockets.get(id);
      if (!sock || sock.ws.readyState !== WebSocket.OPEN || now - node.lastHeartbeatAt > 45_000) {
        if (!node.isLocalDevice && node.state !== 'offline') {
          node.state = 'offline';
          node.workerStatus = 'offline';
        }
      }
    }
    this.pushEvent('info', `تم فحص الشبكة: ${this.nodes.size} جهاز نشط مسجّل فعلياً.`);
    this.broadcastState();
    return Array.from(this.nodes.values()).map(sanitizeNode);
  }

  disconnectNode(nodeId: string): boolean {
    const node = this.nodes.get(nodeId);
    if (!node) return false;
    const sock = this.sockets.get(nodeId);
    if (sock && nodeId !== this.coordinatorNodeId) {
      this.sendToSocket(sock.ws, {
        type: 'cluster:kicked',
        message: 'تم فصل الجهاز من الشبكة بواسطة المنسق.',
      });
    }
    node.state = 'offline';
    node.workerStatus = 'offline';
    node.authenticated = false;
    this.nodes.delete(nodeId);
    this.pushEvent('warning', `تم فصل الجهاز (${node.deviceName}) وإزالته من المجموعة.`);
    this.broadcastState();
    return true;
  }

  dispatchTask(params: {
    taskId?: string;
    targetNodeId: string;
    kind: ClusterTask['kind'];
    title: string;
    payload: Record<string, unknown>;
  }): ClusterTask {
    const target = this.nodes.get(params.targetNodeId);
    const targetSocket = this.sockets.get(params.targetNodeId);
    if (!target || !targetSocket || targetSocket.ws.readyState !== WebSocket.OPEN) {
      throw new Error('الجهاز المستهدف غير متصل حالياً.');
    }
    if (!target.consentGranted || !target.authenticated) {
      throw new Error('لم يمنح الجهاز المستهدف الموافقة الصريحة أو المصادقة بعد.');
    }

    const task: ClusterTask = {
      taskId: params.taskId?.trim() || crypto.randomUUID(),
      title: params.title,
      kind: params.kind,
      payloadSummary: JSON.stringify(params.payload).slice(0, 140),
      targetNodeId: target.nodeId,
      targetNodeName: target.deviceName,
      status: 'running',
      progressPercent: 10,
      createdAt: Date.now(),
    };
    this.tasks.set(task.taskId, task);

    target.state = 'executing';
    target.workerStatus = 'busy';
    target.currentTaskId = task.taskId;
    target.currentTaskLabel = task.title;
    this.nodes.set(target.nodeId, target);

    this.pushEvent('info', `تم إرسال المهمة (${task.title}) إلى الجهاز (${target.deviceName}).`);
    this.broadcastState();

    this.sendToSocket(targetSocket.ws, {
      type: 'task:assign',
      task,
      payload: params.payload,
    });
    return task;
  }

  cancelTask(taskId: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task || (task.status !== 'running' && task.status !== 'queued')) return false;
    task.status = 'cancelled';
    task.completedAt = Date.now();
    this.tasks.set(taskId, task);

    const node = this.nodes.get(task.targetNodeId);
    if (node) {
      node.workerStatus = 'idle';
      node.state = 'ready';
      node.currentTaskId = null;
      node.currentTaskLabel = null;
      const sock = this.sockets.get(node.nodeId);
      if (sock) {
        this.sendToSocket(sock.ws, { type: 'task:cancel', taskId });
      }
    }
    this.pushEvent('warning', `تم إلغاء المهمة الموزعة (${task.title}).`);
    this.broadcastState();
    return true;
  }

  attachToHttpServer(server: http.Server, listenPort = 3000) {
    if (this.wss) return;
    this.port = listenPort;
    this.wss = new WebSocketServer({ server, path: '/ws/aethernet' });

    this.wss.on('connection', (ws, req) => {
      const remoteAddr = req.socket.remoteAddress || null;
      let boundNodeId: string | null = null;

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
          const msgType = String(msg.type || '');

          if (msgType === 'node:hello') {
            const nodeId = String(msg.nodeId || crypto.randomUUID());
            boundNodeId = nodeId;
            const role = msg.role === 'worker' ? 'worker' : 'coordinator';
            const resources = msg.resources as LocalResourceSnapshot;
            const network = msg.network as NetworkSnapshot | undefined;
            const deviceName = String(msg.deviceName || 'جهاز AetherNet').slice(0, 60);
            const isFirstNode = this.nodes.size === 0 || role === 'coordinator';

            const record: ClusterNode = {
              nodeId,
              deviceName,
              role: isFirstNode && !this.coordinatorNodeId ? 'coordinator' : role,
              host: remoteAddr,
              port: this.port,
              state: isFirstNode ? 'ready' : 'discovered',
              workerStatus: 'idle',
              currentTaskId: null,
              currentTaskLabel: null,
              consentGranted: Boolean(msg.consentGranted) || isFirstNode,
              authenticated: isFirstNode,
              resources,
              network,
              lastHeartbeatAt: Date.now(),
              isLocalDevice: false,
              workerSoftwareVerified: true,
              loadedModelId: typeof msg.loadedModelId === 'string' ? msg.loadedModelId : null,
              measuredTokensPerSec: typeof msg.measuredTokensPerSec === 'number' ? msg.measuredTokensPerSec : null,
            };

            if (!this.coordinatorNodeId && record.role === 'coordinator') {
              this.coordinatorNodeId = nodeId;
            }
            this.nodes.set(nodeId, record);
            this.sockets.set(nodeId, {
              ws,
              nodeId,
              authenticated: record.authenticated,
              lastSeenAt: Date.now(),
            });
            this.sendToSocket(ws, { type: 'cluster:state', state: this.getPublicState() });
            this.broadcastState();
            return;
          }

          if (msgType === 'cluster:start_server' && boundNodeId) {
            this.startServer(boundNodeId, this.port);
            return;
          }

          if (msgType === 'cluster:stop_server') {
            this.stopServer();
            return;
          }

          if (msgType === 'cluster:discover') {
            this.discoverNodes();
            return;
          }

          if (msgType === 'cluster:pair_worker' && boundNodeId) {
            const code = String(msg.pairingCode || '').trim();
            const consentGranted = Boolean(msg.consentGranted);
            const deviceName = String(msg.deviceName || '').trim();
            const node = this.nodes.get(boundNodeId);
            if (!node) return;

            if (!this.running || !this.pairingCode) {
              this.sendToSocket(ws, {
                type: 'cluster:error',
                message: 'خادم التنسيق غير نشط حالياً. شغّل خادم التنسيق أولاً.',
              });
              return;
            }
            if (!consentGranted) {
              this.sendToSocket(ws, {
                type: 'cluster:error',
                message: 'يجب الموافقة الصريحة على مشاركة الموارد قبل الانضمام.',
              });
              return;
            }
            if (code !== this.pairingCode) {
              this.sendToSocket(ws, {
                type: 'cluster:error',
                message: 'رمز الاقتران غير صحيح.',
              });
              return;
            }

            const peerToken = signNodeToken(boundNodeId, code);
            node.role = 'worker';
            node.state = 'ready';
            node.consentGranted = true;
            node.authenticated = true;
            if (deviceName) node.deviceName = deviceName.slice(0, 60);
            node.lastHeartbeatAt = Date.now();
            this.nodes.set(boundNodeId, node);
            const sockRec = this.sockets.get(boundNodeId);
            if (sockRec) sockRec.authenticated = true;

            this.sendToSocket(ws, { type: 'cluster:paired', peerToken, nodeId: boundNodeId });
            this.pushEvent('success', `تمت مصادقة الجهاز المساعد (${node.deviceName}) بنجاح.`);
            this.broadcastState();
            return;
          }

          if (msgType === 'node:telemetry' && boundNodeId) {
            const node = this.nodes.get(boundNodeId);
            if (node) {
              node.resources = (msg.resources as LocalResourceSnapshot) ?? node.resources;
              node.network = (msg.network as NetworkSnapshot) ?? node.network;
              if (typeof msg.consentGranted === 'boolean') {
                node.consentGranted = msg.consentGranted;
              }
              if (msg.loadedModelId !== undefined) {
                node.loadedModelId = typeof msg.loadedModelId === 'string' ? msg.loadedModelId : null;
              }
              if (msg.measuredTokensPerSec !== undefined) {
                node.measuredTokensPerSec = typeof msg.measuredTokensPerSec === 'number' ? msg.measuredTokensPerSec : null;
              }
              node.lastHeartbeatAt = Date.now();
              this.nodes.set(boundNodeId, node);
              const rec = this.sockets.get(boundNodeId);
              if (rec) rec.lastSeenAt = Date.now();
              this.broadcastState();
            }
            return;
          }

          if (msgType === 'cluster:disconnect_node') {
            this.disconnectNode(String(msg.targetNodeId || ''));
            return;
          }

          if (msgType === 'task:dispatch') {
            try {
              this.dispatchTask({
                taskId: typeof msg.taskId === 'string' ? msg.taskId : undefined,
                targetNodeId: String(msg.targetNodeId || ''),
                kind: (msg.kind as ClusterTask['kind']) || 'text_stats',
                title: String(msg.title || 'مهمة موزعة').slice(0, 120),
                payload: (msg.payload as Record<string, unknown>) || {},
              });
            } catch (err) {
              this.sendToSocket(ws, {
                type: 'cluster:error',
                message: err instanceof Error ? err.message : 'تعذر إرسال المهمة.',
              });
            }
            return;
          }

          if (msgType === 'task:cancel') {
            this.cancelTask(String(msg.taskId || ''));
            return;
          }

          if (msgType === 'task:worker_progress' && boundNodeId) {
            const taskId = String(msg.taskId || '');
            const task = this.tasks.get(taskId);
            if (task && task.status === 'running') {
              if (typeof msg.progressPercent === 'number') {
                task.progressPercent = Math.min(99, Math.max(0, Math.round(msg.progressPercent)));
              }
              this.tasks.set(taskId, task);
              this.broadcast({ type: 'cluster:task_updated', task });
              this.broadcastState();
            }
            return;
          }

          if (msgType === 'task:worker_result' && boundNodeId) {
            const taskId = String(msg.taskId || '');
            const task = this.tasks.get(taskId);
            const node = this.nodes.get(boundNodeId);
            if (task) {
              const ok = Boolean(msg.ok);
              task.status = ok ? 'completed' : 'failed';
              task.progressPercent = ok ? 100 : task.progressPercent;
              task.resultSummary = ok ? String(msg.resultSummary || '') : undefined;
              if (msg.resultData && typeof msg.resultData === 'object') {
                task.resultData = msg.resultData as Record<string, unknown>;
              }
              task.error = !ok ? String(msg.error || 'فشل التنفيذ') : undefined;
              task.completedAt = Date.now();
              this.tasks.set(taskId, task);
              this.pushEvent(
                ok ? 'success' : 'error',
                ok
                  ? `أكمل الجهاز (${node?.deviceName || boundNodeId}) المهمة (${task.title}).`
                  : `تعذّر إكمال المهمة (${task.title}) على (${node?.deviceName || boundNodeId}).`
              );
            }
            if (node) {
              node.workerStatus = 'idle';
              node.state = 'ready';
              node.currentTaskId = null;
              node.currentTaskLabel = null;
              this.nodes.set(boundNodeId, node);
            }
            this.broadcastState();
            return;
          }
        } catch {
          // Ignore malformed WebSocket frames cleanly
        }
      });

      ws.on('close', () => {
        if (boundNodeId) {
          const node = this.nodes.get(boundNodeId);
          this.sockets.delete(boundNodeId);
          if (node) {
            this.nodes.delete(boundNodeId);
            if (this.coordinatorNodeId === boundNodeId) {
              this.coordinatorNodeId = null;
            }
            this.pushEvent('warning', `انقطع اتصال الجهاز (${node.deviceName}) وتمت إزالته من الجلسة النشطة.`);
            this.broadcastState();
          }
        }
      });
    });

    if (!this.heartbeatTimer) {
      this.heartbeatTimer = setInterval(() => {
        const now = Date.now();
        let changed = false;
        for (const [id, rec] of this.sockets.entries()) {
          if (rec.ws.readyState !== WebSocket.OPEN || now - rec.lastSeenAt > 120_000) {
            this.sockets.delete(id);
            const n = this.nodes.get(id);
            this.nodes.delete(id);
            if (n) {
              this.pushEvent('warning', `انتهت مهلة نبض القلب للجهاز (${n.deviceName}).`);
              changed = true;
            }
          }
        }
        if (changed) this.broadcastState();
      }, 20_000);
      this.heartbeatTimer.unref?.();
    }
  }
}

export const clusterHub = new ClusterHubService();
