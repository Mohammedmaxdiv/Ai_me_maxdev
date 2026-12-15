import type { ClusterNode, ClusterTask } from '@/src/cluster/types';

export interface NodeDiscovery {
  readonly phaseReady: boolean;
  startDiscovery(serviceType: string): Promise<void>;
  stopDiscovery(): Promise<void>;
  getDiscoveredNodes(): ClusterNode[];
}

export interface SecurityManager {
  generateSessionToken(): string;
  verifyPeerToken(peerId: string, token: string): Promise<boolean>;
  // API keys are strictly excluded from any peer synchronization payload
  sanitizeOutgoingPayload<T extends Record<string, unknown>>(payload: T): Omit<T, 'apiKey' | 'apiKeys' | 'secretKey'>;
}

export interface RpcTransport {
  connect(host: string, port: number, token: string): Promise<void>;
  disconnect(nodeId: string): Promise<void>;
  send<TReq, TRes>(nodeId: string, method: string, params: TReq): Promise<TRes>;
}

export interface ServerManager {
  isRunning(): boolean;
  startServer(port: number): Promise<{ host: string; port: number }>;
  stopServer(): Promise<void>;
}

export interface WorkerRuntime {
  isActive(): boolean;
  startWorker(coordinatorHost: string, port: number): Promise<void>;
  stopWorker(): Promise<void>;
}

export class DeviceRegistry {
  private readonly nodes = new Map<string, ClusterNode>();

  upsert(node: ClusterNode): void {
    this.nodes.set(node.nodeId, node);
  }

  remove(nodeId: string): void {
    this.nodes.delete(nodeId);
  }

  listAll(): ClusterNode[] {
    return Array.from(this.nodes.values());
  }

  listByState(state: ClusterNode['state']): ClusterNode[] {
    return this.listAll().filter((n) => n.state === state);
  }
}

export class TaskScheduler {
  private readonly queue: ClusterTask[] = [];

  enqueue(task: ClusterTask): void {
    this.queue.push(task);
  }

  listTasks(): ClusterTask[] {
    return [...this.queue];
  }
}

export class Phase1SecurityManager implements SecurityManager {
  generateSessionToken(): string {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return `session-${Date.now()}`;
  }

  async verifyPeerToken(): Promise<boolean> {
    // Peer authentication activates in Phase 2 LAN transport
    return false;
  }

  sanitizeOutgoingPayload<T extends Record<string, unknown>>(
    payload: T
  ): Omit<T, 'apiKey' | 'apiKeys' | 'secretKey'> {
    const clone = { ...payload };
    delete clone.apiKey;
    delete clone.apiKeys;
    delete clone.secretKey;
    return clone;
  }
}

export class Phase1NodeDiscovery implements NodeDiscovery {
  readonly phaseReady = false;
  private discovered: ClusterNode[] = [];

  async startDiscovery(): Promise<void> {
    throw new Error('LAN mDNS/NSD discovery activates in Phase 2 with Android NsdManager.');
  }

  async stopDiscovery(): Promise<void> {
    this.discovered = [];
  }

  getDiscoveredNodes(): ClusterNode[] {
    return this.discovered;
  }
}

export class Phase1ServerManager implements ServerManager {
  private running = false;

  isRunning(): boolean {
    return this.running;
  }

  async startServer(): Promise<{ host: string; port: number }> {
    throw new Error('Local LAN coordinator server activates in Phase 2.');
  }

  async stopServer(): Promise<void> {
    this.running = false;
  }
}

export class Phase1WorkerRuntime implements WorkerRuntime {
  private active = false;

  isActive(): boolean {
    return this.active;
  }

  async startWorker(): Promise<void> {
    throw new Error('Android Worker Runtime activates in Phase 2.');
  }

  async stopWorker(): Promise<void> {
    this.active = false;
  }
}

export class Phase1RpcTransport implements RpcTransport {
  async connect(): Promise<void> {
    throw new Error('Authenticated LAN RPC transport activates in Phase 2.');
  }

  async disconnect(): Promise<void> {
    // No-op in Phase 1
  }

  async send<TReq, TRes>(): Promise<TRes> {
    throw new Error('LAN RPC transport is not active in Phase 1.');
  }
}
