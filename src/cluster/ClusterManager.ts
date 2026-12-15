import {
  DeviceRegistry,
  Phase1NodeDiscovery,
  Phase1RpcTransport,
  Phase1SecurityManager,
  Phase1ServerManager,
  Phase1WorkerRuntime,
  TaskScheduler,
  type NodeDiscovery,
  type RpcTransport,
  type SecurityManager,
  type ServerManager,
  type WorkerRuntime,
} from '@/src/cluster/architecture';
import { NetworkMonitor, ResourceMonitor } from '@/src/cluster/monitors';

/**
 * ClusterManager coordinates local device telemetry in Phase 1 and exposes
 * the verified module slots for Phase 2 LAN clustering and Phase 3 inference.
 */
export class ClusterManager {
  readonly discovery: NodeDiscovery = new Phase1NodeDiscovery();
  readonly registry = new DeviceRegistry();
  readonly worker: WorkerRuntime = new Phase1WorkerRuntime();
  readonly resourceMonitor = new ResourceMonitor();
  readonly networkMonitor = new NetworkMonitor();
  readonly serverManager: ServerManager = new Phase1ServerManager();
  readonly securityManager: SecurityManager = new Phase1SecurityManager();
  readonly rpcTransport: RpcTransport = new Phase1RpcTransport();
  readonly taskScheduler = new TaskScheduler();

  getModuleReadiness() {
    return [
      { name: 'NodeDiscovery', phase: 'Phase 2', status: 'architected' as const },
      { name: 'ClusterManager', phase: 'Phase 1-2', status: 'initialized' as const },
      { name: 'DeviceRegistry', phase: 'Phase 1-2', status: 'initialized' as const },
      { name: 'WorkerRuntime', phase: 'Phase 2', status: 'architected' as const },
      { name: 'ResourceMonitor', phase: 'Phase 1', status: 'active_local' as const },
      { name: 'NetworkMonitor', phase: 'Phase 1', status: 'active_local' as const },
      { name: 'ServerManager', phase: 'Phase 2', status: 'architected' as const },
      { name: 'SecurityManager', phase: 'Phase 1-2', status: 'initialized' as const },
      { name: 'RpcTransport', phase: 'Phase 2', status: 'architected' as const },
      { name: 'TaskScheduler', phase: 'Phase 2', status: 'initialized' as const },
    ];
  }
}

export const clusterManager = new ClusterManager();
