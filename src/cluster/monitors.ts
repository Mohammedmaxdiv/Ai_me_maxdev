import type { LocalResourceSnapshot, NetworkSnapshot } from '@/src/cluster/types';

interface NavigatorExtended extends Navigator {
  deviceMemory?: number;
  getBattery?: () => Promise<{ level: number; charging: boolean }>;
  connection?: {
    effectiveType?: string;
    downlink?: number;
    rtt?: number;
  };
}

interface PerformanceWithMemory extends Performance {
  memory?: {
    usedJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
}

/**
 * ResourceMonitor reads ONLY real runtime-provided device telemetry.
 * Fields that cannot be reliably measured in browser/WebView (e.g. SoC temperature
 * or OS-level free physical RAM) are explicitly reported as null—never fabricated.
 */
export class ResourceMonitor {
  async sampleLocalResources(): Promise<LocalResourceSnapshot> {
    const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorExtended) : undefined;
    const perf = typeof performance !== 'undefined' ? (performance as PerformanceWithMemory) : undefined;

    let batteryLevelPercent: number | null = null;
    let batteryCharging: boolean | null = null;

    if (nav?.getBattery) {
      try {
        const battery = await nav.getBattery();
        batteryLevelPercent = Math.round(battery.level * 100);
        batteryCharging = battery.charging;
      } catch {
        batteryLevelPercent = null;
        batteryCharging = null;
      }
    }

    const mem = perf?.memory;
    return {
      timestamp: Date.now(),
      cpuLogicalCores: typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
      cpuUsagePercent: null,
      deviceMemoryApproxGb: typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null,
      ramTotalMb: null,
      ramAvailableMb: null,
      ramUsedMb: null,
      jsHeapUsedMb: mem ? Math.round((mem.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null,
      jsHeapLimitMb: mem ? Math.round((mem.jsHeapSizeLimit / (1024 * 1024)) * 10) / 10 : null,
      batteryLevelPercent,
      batteryCharging,
      thermalCelsius: null,
      platformLabel: typeof nav?.platform === 'string' && nav.platform ? nav.platform : 'Unknown',
    };
  }
}

export class NetworkMonitor {
  getSnapshot(): NetworkSnapshot {
    const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorExtended) : undefined;
    const isNative =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

    return {
      online: typeof nav?.onLine === 'boolean' ? nav.onLine : true,
      effectiveType: nav?.connection?.effectiveType ?? null,
      downlinkMbps: typeof nav?.connection?.downlink === 'number' ? nav.connection.downlink : null,
      rttMs: typeof nav?.connection?.rtt === 'number' ? nav.connection.rtt : null,
      transportMode: isNative ? 'capacitor-android' : 'web',
    };
  }
}
