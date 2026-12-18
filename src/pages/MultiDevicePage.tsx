import { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  HardDrive,
  Info,
  Network,
  Play,
  Radio,
  RefreshCw,
  Send,
  Server,
  Shield,
  Smartphone,
  Square,
  Users,
  Wifi,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { liveClusterClient } from '@/src/realtime/LiveStateManager';
import { eventBus } from '@/src/realtime/EventBus';
import { distributedInferenceCoordinator } from '@/src/inference/DistributedInferenceCoordinator';
import { localLlamaRuntime } from '@/src/inference/LocalLlamaRuntime';
import type {
  ClusterEventEntry,
  ClusterNode,
  ClusterServerState,
  ClusterTask,
  LocalResourceSnapshot,
  NetworkSnapshot,
} from '@/src/cluster/types';
import { t } from '@/src/utils/i18n';

export function MultiDevicePage() {
  const lang = useAppStore((s) => s.settings.language);
  const llamaInit = useAppStore((s) => s.settings.llamaInit);
  const updateLlamaInit = useAppStore((s) => s.updateLlamaInit);
  const [clusterState, setClusterState] = useState<ClusterServerState>(liveClusterClient.getState());
  const [workerConsent, setWorkerConsent] = useState<boolean>(liveClusterClient.getWorkerConsent());
  const [pairingInput, setPairingInput] = useState('');
  const [coordinatorHostInput, setCoordinatorHostInput] = useState(() => liveClusterClient.getCoordinatorHost());
  const [scanningLan, setScanningLan] = useState(false);
  const [discoveredLanPeers, setDiscoveredLanPeers] = useState<Array<{ name: string; host: string; port: number }>>([]);
  const [copiedCode, setCopiedCode] = useState(false);
  const [dispatchModalOpen, setDispatchModalOpen] = useState(false);
  const [selectedTargetNodeId, setSelectedTargetNodeId] = useState<string>('');
  const [taskKind, setTaskKind] = useState<ClusterTask['kind']>('echo_benchmark');
  const [taskPayloadText, setTaskPayloadText] = useState('AetherNet AI Distributed llama.cpp');

  const [resources, setResources] = useState<LocalResourceSnapshot | null>(null);
  const [network, setNetwork] = useState<NetworkSnapshot | null>(null);

  const sampleTelemetry = async () => {
    const [res, net] = await Promise.all([
      liveClusterClient.sampleLocalResources(),
      Promise.resolve(liveClusterClient.getNetworkSnapshot()),
    ]);
    setResources(res);
    setNetwork(net);
  };

  useEffect(() => {
    void sampleTelemetry();

    const unsubState = eventBus.on('cluster:state', (nextState) => {
      setClusterState(nextState);
    });

    const unsubEvent = eventBus.on('cluster:event', () => {
      setClusterState(liveClusterClient.getState());
    });

    const unsubTask = eventBus.on('cluster:task_updated', () => {
      setClusterState(liveClusterClient.getState());
    });

    const unsubWs = eventBus.on('ws:status', () => {
      setClusterState(liveClusterClient.getState());
    });

    return () => {
      unsubState();
      unsubEvent();
      unsubTask();
      unsubWs();
    };
  }, []);

  const handleScanLanPeers = async () => {
    setScanningLan(true);
    try {
      const peers = await liveClusterClient.scanNativeLanPeers();
      setDiscoveredLanPeers(peers);
    } finally {
      setScanningLan(false);
    }
  };

  const handleToggleCoordinator = () => {
    if (clusterState.running) {
      liveClusterClient.stopCoordinatorServer();
    } else {
      liveClusterClient.startCoordinatorServer();
    }
  };

  const handleToggleConsent = () => {
    const next = !workerConsent;
    setWorkerConsent(next);
    liveClusterClient.setWorkerConsent(next);
  };

  const handleJoinWorker = () => {
    if (!pairingInput.trim()) return;
    liveClusterClient.pairAsWorker(pairingInput.trim());
    setPairingInput('');
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {}
  };

  const handleDispatchTask = () => {
    if (!selectedTargetNodeId) return;
    liveClusterClient.dispatchTaskToPeer({
      targetNodeId: selectedTargetNodeId,
      kind: taskKind,
      title:
        taskKind === 'echo_benchmark'
          ? 'قياس سرعة llama.cpp'
          : taskKind === 'llama_chunk_eval'
            ? 'معالجة مقطع GGUF محلي'
            : taskKind === 'hash_sha256'
              ? 'حساب بصمة SHA-256'
              : taskKind === 'text_stats'
                ? 'إحصاء كلمات ونصوص'
                : 'تحقق من بنية JSON',
      payload: {
        text: taskPayloadText,
        chunkText: taskPayloadText,
        question: 'Summarize briefly',
        json: taskPayloadText,
      },
    });
    setDispatchModalOpen(false);
  };

  const unavailableLabel = lang === 'ar' ? 'غير متاح في بيئة المتصفح' : 'Unavailable in browser runtime';
  const loadedRt = localLlamaRuntime.getState();
  const activeNodes = clusterState.nodes.filter((n) => n.authenticated && n.consentGranted && n.state !== 'offline');
  const layerPlan = distributedInferenceCoordinator.layerScheduler.planLayers(
    loadedRt.nLayerLoaded || loadedRt.loadedModel?.layerCount || 24,
    activeNodes.map((n) => ({
      nodeId: n.nodeId,
      deviceName: n.deviceName,
      role: n.role,
      freeRamMb:
        n.resources?.ramAvailableMb ??
        (n.resources?.deviceMemoryApproxGb ? n.resources.deviceMemoryApproxGb * 700 : 2048),
      cpuLogicalCores: n.resources?.cpuLogicalCores,
      thermalCelsius: n.resources?.thermalCelsius,
      batteryCharging: n.resources?.batteryCharging,
      measuredTokensPerSec: n.measuredTokensPerSec,
      rpcEndpoint: n.rpcEndpoint,
    })),
    loadedRt.loadedModel?.sizeBytes ?? 800 * 1024 * 1024,
    loadedRt.loadedModel ? localLlamaRuntime.getParsedHeader(loadedRt.loadedModel.id) : undefined
  );

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              {t(lang, 'multiDeviceTitle')}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {t(lang, 'multiDeviceSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void sampleTelemetry()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-xs transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <RefreshCw className="h-4 w-4" />
              <span>{lang === 'ar' ? 'تحديث القياسات' : 'Refresh Telemetry'}</span>
            </button>
          </div>
        </div>

        {/* Section 0: Single-Phone vs Distributed llama.cpp Layer Plan */}
        <section className="rounded-2xl border border-teal-200 bg-white p-5 shadow-xs dark:border-teal-900/50 dark:bg-slate-900/90">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {t(lang, 'architectureReadiness')}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {t(lang, 'honestRamNote')}
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => void updateLlamaInit({ distributedStrategy: 'single_only' })}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${
                  llamaInit.distributedStrategy === 'single_only'
                    ? 'bg-slate-900 text-white dark:bg-teal-600'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {lang === 'ar' ? 'هاتف واحد' : 'Single Phone'}
              </button>
              <button
                type="button"
                onClick={() => void updateLlamaInit({ distributedStrategy: 'auto' })}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${
                  llamaInit.distributedStrategy !== 'single_only'
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {lang === 'ar' ? 'توزيع الهواتف تلقائياً' : 'Distributed Auto'}
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {layerPlan.length === 0 ? (
              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                {lang === 'ar'
                  ? 'يعمل النموذج حالياً في وضع الهاتف الواحد (Single Phone) دون تحميل كامل الملف في RAM.'
                  : 'Currently running in single-phone demand-paged mode.'}
              </div>
            ) : (
              layerPlan.map((assign) => (
                <div
                  key={assign.nodeId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="font-bold text-slate-900 dark:text-white">
                    {assign.deviceName} ({assign.role === 'coordinator' ? (lang === 'ar' ? 'منسق' : 'Coordinator') : (lang === 'ar' ? 'مساعد' : 'Worker')})
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    <span className="rounded-md bg-teal-100 px-2 py-0.5 font-bold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                      Layers {assign.startLayer}–{assign.endLayer}
                    </span>
                    <span>
                      {assign.estimatedRamMb} MB · {assign.byteRanges.length} GGUF slices ({(assign.totalRequiredBytes / (1024 * 1024)).toFixed(1)} MB)
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Section 1: Coordinator Server Control */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                  clusterState.running
                    ? 'bg-teal-500/10 text-teal-600 dark:text-teal-400'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                <Server className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    {lang === 'ar' ? 'خادم التنسيق المحلي (Coordinator)' : 'Local Coordinator Server'}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      clusterState.running
                        ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        clusterState.running ? 'bg-teal-600 animate-pulse' : 'bg-slate-400'
                      }`}
                    />
                    {clusterState.running
                      ? lang === 'ar'
                        ? 'يعمل حالياً'
                        : 'Running'
                      : lang === 'ar'
                        ? 'متوقف'
                        : 'Stopped'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'يتيح للأجهزة الأخرى في الشبكة المحلية الاتصال والمشاركة عبر المنفذ 3000'
                    : 'Allows other LAN devices to pair and participate over port 3000'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggleCoordinator}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold shadow-xs transition ${
                clusterState.running
                  ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300'
                  : 'bg-teal-600 text-white hover:bg-teal-700 dark:bg-teal-500 dark:text-slate-950'
              }`}
            >
              {clusterState.running ? (
                <>
                  <Square className="h-4 w-4" />
                  <span>{t(lang, 'stopCoordinatorServer')}</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  <span>{t(lang, 'startCoordinatorServer')}</span>
                </>
              )}
            </button>
          </div>

          {/* Pairing Code Display (when running) */}
          {clusterState.running && clusterState.pairingCode && (
            <div className="mt-5 rounded-xl border border-teal-200 bg-teal-50/60 p-4 dark:border-teal-900/60 dark:bg-teal-950/30">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-medium text-teal-800 dark:text-teal-300">
                    {t(lang, 'pairingCodeLabel')}
                  </span>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="font-mono text-2xl font-bold tracking-widest text-teal-950 dark:text-teal-100">
                      {clusterState.pairingCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCode(clusterState.pairingCode!)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-teal-800 shadow-2xs hover:bg-teal-100 dark:bg-slate-900 dark:text-teal-300"
                    >
                      {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedCode ? t(lang, 'copied') : t(lang, 'copy')}</span>
                    </button>
                  </div>
                </div>
                <div className="text-xs text-teal-700 dark:text-teal-400">
                  {lang === 'ar'
                    ? 'أدخل هذا الرمز في الأجهزة الأخرى للانضمام بأمان.'
                    : 'Enter this 6-digit code on other devices to join securely.'}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Section 2: Worker Consent & LAN Join */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  {t(lang, 'workerConsentTitle')}
                </h2>
              </div>
              <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {t(lang, 'workerConsentBody')}
              </p>
            </div>

            <label className="relative inline-flex cursor-pointer items-center">
              <input
                type="checkbox"
                checked={workerConsent}
                onChange={handleToggleConsent}
                className="peer sr-only"
              />
              <div className="peer h-6 w-11 rounded-full bg-slate-200 after:absolute after:top-[2px] after:start-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-slate-300 after:bg-white after:transition-all after:content-[''] peer-checked:bg-teal-600 peer-checked:after:translate-x-full peer-checked:after:border-white rtl:peer-checked:after:-translate-x-full dark:bg-slate-700 dark:peer-checked:bg-teal-500"></div>
              <span className="ms-3 text-xs font-medium text-slate-700 dark:text-slate-300">
                {workerConsent
                  ? lang === 'ar'
                    ? 'الموافقة مفعّلة'
                    : 'Consent Active'
                  : lang === 'ar'
                    ? 'معطّل'
                    : 'Disabled'}
              </span>
            </label>
          </div>

          {/* Join Coordinator as Worker & Custom LAN Coordinator Host */}
          <div className="mt-5 space-y-4 border-t border-slate-100 pt-5 dark:border-slate-800">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {lang === 'ar' ? 'عنوان خادم التنسيق على الشبكة (LAN Host:Port)' : 'LAN Coordinator Address (Host:Port)'}
                </h3>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    clusterState.wsConnected
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {clusterState.wsConnected
                    ? lang === 'ar'
                      ? 'متصل بالمنسق الحي'
                      : 'WebSocket Connected'
                    : lang === 'ar'
                      ? 'في انتظار اتصال الشبكة'
                      : 'WebSocket Standby'}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={coordinatorHostInput}
                  onChange={(e) => setCoordinatorHostInput(e.target.value)}
                  placeholder="192.168.1.15:3000"
                  dir="ltr"
                  className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-xs text-slate-900 placeholder-slate-400 focus:border-teal-600 focus:outline-hidden dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => liveClusterClient.setCoordinatorHost(coordinatorHostInput)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Network className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'ربط العنوان' : 'Connect Host'}</span>
                </button>
                <button
                  type="button"
                  disabled={scanningLan}
                  onClick={() => void handleScanLanPeers()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Wifi className="h-3.5 w-3.5 text-teal-600" />
                  <span>{scanningLan ? (lang === 'ar' ? 'جارٍ المسح...' : 'Scanning...') : lang === 'ar' ? 'اكتشاف LAN' : 'Scan LAN'}</span>
                </button>
              </div>
              {discoveredLanPeers.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {discoveredLanPeers.map((peer) => {
                    const addr = `${peer.host}:${peer.port}`;
                    return (
                      <button
                        key={`${peer.name}-${addr}`}
                        type="button"
                        onClick={() => {
                          setCoordinatorHostInput(addr);
                          liveClusterClient.setCoordinatorHost(addr);
                        }}
                        className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
                      >
                        {peer.name} ({addr})
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t(lang, 'joinAsWorker')}
              </h3>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={pairingInput}
                  onChange={(e) => setPairingInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={t(lang, 'enterPairingCode')}
                  maxLength={6}
                  className="min-h-[44px] w-48 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-center text-sm font-semibold tracking-wider text-slate-900 placeholder-slate-400 focus:border-teal-600 focus:outline-hidden dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleJoinWorker}
                  disabled={!workerConsent || pairingInput.trim().length !== 6}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100"
                >
                  <Radio className="h-4 w-4" />
                  <span>{t(lang, 'joinAsWorker')}</span>
                </button>
                {!workerConsent && (
                  <span className="text-xs text-amber-600 dark:text-amber-400">
                    {lang === 'ar' ? 'يتطلب تفعيل الموافقة أعلاه أولاً' : 'Requires enabling consent above first'}
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Connected Nodes Grid */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {t(lang, 'connectedDevicesCount')} ({clusterState.nodes.length})
              </h2>
            </div>
          </div>

          {clusterState.nodes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              {lang === 'ar'
                ? 'لا توجد أجهزة متصلة بالشبكة حالياً. شغّل خادم التنسيق واقرن أجهزة عبر رمز الاقتران.'
                : 'No devices connected to the cluster yet. Start the coordinator and pair devices via pairing code.'}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {clusterState.nodes.map((node) => (
                <div
                  key={node.nodeId}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 p-4 transition dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Smartphone className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                        <span className="font-medium text-slate-900 dark:text-white">
                          {node.deviceName}
                        </span>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          node.role === 'coordinator'
                            ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300'
                            : 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300'
                        }`}
                      >
                        {node.role === 'coordinator'
                          ? lang === 'ar'
                            ? 'منسق'
                            : 'Coordinator'
                          : lang === 'ar'
                            ? 'مساعد (Worker)'
                            : 'Worker'}
                      </span>
                    </div>

                    <div className="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <div>
                        {lang === 'ar' ? 'معرّف الجهاز:' : 'Node ID:'}{' '}
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {node.nodeId.slice(0, 12)}...
                        </span>
                        {node.isLocalDevice && (
                          <span className="ms-1.5 rounded-sm bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {lang === 'ar' ? 'هذا الجهاز' : 'This Device'}
                          </span>
                        )}
                      </div>
                      <div>
                        {lang === 'ar' ? 'الذاكرة (RAM):' : 'RAM:'}{' '}
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {node.resources?.ramTotalMb != null
                            ? `${node.resources.ramTotalMb} MB`
                            : node.resources?.deviceMemoryApproxGb != null
                              ? `~${node.resources.deviceMemoryApproxGb} GB`
                              : unavailableLabel}
                        </span>
                      </div>
                      <div>
                        {lang === 'ar' ? 'البطارية:' : 'Battery:'}{' '}
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {node.resources?.batteryLevelPercent != null
                            ? `${node.resources.batteryLevelPercent}% ${
                                node.resources.batteryCharging ? '⚡' : ''
                              }`
                            : unavailableLabel}
                        </span>
                      </div>
                      <div>
                        {lang === 'ar' ? 'الموافقة على المهام:' : 'Worker Consent:'}{' '}
                        <span
                          className={`font-semibold ${
                            node.consentGranted ? 'text-teal-600 dark:text-teal-400' : 'text-amber-600'
                          }`}
                        >
                          {node.consentGranted
                            ? lang === 'ar'
                              ? 'ممنوحة'
                              : 'Granted'
                            : lang === 'ar'
                              ? 'غير مفعّلة'
                              : 'Disabled'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    {!node.isLocalDevice && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTargetNodeId(node.nodeId);
                          setDispatchModalOpen(true);
                        }}
                        disabled={!node.consentGranted}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700 disabled:opacity-40 dark:bg-teal-500 dark:text-slate-950"
                      >
                        <Send className="h-3 w-3" />
                        <span>{t(lang, 'dispatchClusterTask')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 4: Local Hardware Telemetry */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <h2 className="mb-4 text-base font-semibold text-slate-900 dark:text-white">
            {t(lang, 'localDeviceTelemetry')}
          </h2>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Cpu className="h-4 w-4" />
                <span>{lang === 'ar' ? 'الأنوية المنطقية للمعالج' : 'CPU Logical Cores'}</span>
              </div>
              <div className="mt-2 tabular-nums text-lg font-semibold text-slate-900 dark:text-white">
                {resources?.cpuLogicalCores ?? unavailableLabel}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <HardDrive className="h-4 w-4" />
                <span>{lang === 'ar' ? 'تلميح الذاكرة (deviceMemory)' : 'Device Memory Hint'}</span>
              </div>
              <div className="mt-2 tabular-nums text-lg font-semibold text-slate-900 dark:text-white">
                {resources?.deviceMemoryApproxGb != null
                  ? `~${resources.deviceMemoryApproxGb} GB`
                  : unavailableLabel}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Wifi className="h-4 w-4" />
                <span>{lang === 'ar' ? 'حالة الاتصال' : 'Connection'}</span>
              </div>
              <div className="mt-2 text-lg font-semibold text-slate-900 dark:text-white">
                {network?.online
                  ? lang === 'ar'
                    ? 'متصل بالشبكة'
                    : 'Online'
                  : lang === 'ar'
                    ? 'غير متصل'
                    : 'Offline'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'البطارية' : 'Battery'}
              </div>
              <div className="mt-2 tabular-nums text-sm font-medium text-slate-900 dark:text-white">
                {resources?.batteryLevelPercent != null
                  ? `${resources.batteryLevelPercent}% ${resources.batteryCharging ? '⚡' : ''}`
                  : unavailableLabel}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'حرارة الجهاز' : 'Thermal Sensor'}
              </div>
              <div className="mt-2 text-sm font-medium text-slate-500 dark:text-slate-400">
                {resources?.thermalCelsius != null
                  ? `${resources.thermalCelsius}°C`
                  : lang === 'ar'
                    ? 'يتطلب تثبيت Android APK'
                    : 'Requires Android APK'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Shield className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                <span>{lang === 'ar' ? 'أمان مفاتيح API' : 'Key Isolation'}</span>
              </div>
              <div className="mt-2 text-sm font-medium text-teal-700 dark:text-teal-400">
                {lang === 'ar' ? 'المفاتيح معزولة محلياً ولا تُرسل مطلقاً' : 'Keys strictly isolated'}
              </div>
            </div>
          </div>
        </section>

        {/* Section 5: Recent Cluster Events */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'سجل أحداث الشبكة الحية' : 'Live Cluster Event Log'}
            </h2>
          </div>
          <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {clusterState.events.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'لا توجد أحداث شبكية مسجلة بعد.' : 'No cluster events recorded yet.'}
              </p>
            ) : (
              clusterState.events.map((evt) => (
                <div key={evt.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        evt.level === 'error'
                          ? 'bg-rose-500'
                          : evt.level === 'warning'
                            ? 'bg-amber-500'
                            : 'bg-teal-500'
                      }`}
                    />
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {evt.message}
                    </span>
                  </div>
                  <span className="tabular-nums text-slate-400 dark:text-slate-500">
                    {new Date(evt.timestamp).toLocaleTimeString(lang === 'ar' ? 'ar-SA' : 'en-US')}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Dispatch Task Modal */}
      {dispatchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {t(lang, 'dispatchClusterTask')}
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'سيتم إرسال هذه العملية المعزولة ليقوم الجهاز المساعد بتنفيذها محلياً وإرجاع النتيجة.'
                : 'This self-contained compute task will execute on the remote worker node.'}
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {lang === 'ar' ? 'نوع العملية الحسابية' : 'Task Kind'}
                </label>
                <select
                  value={taskKind}
                  onChange={(e) => setTaskKind(e.target.value as ClusterTask['kind'])}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="echo_benchmark">llama.cpp Worker Benchmark (قياس سرعة الجهاز المساعد)</option>
                  <option value="llama_chunk_eval">llama.cpp Context Chunk Eval (معالجة مقطع نصي محلي)</option>
                  <option value="hash_sha256">SHA-256 Digest (حساب البصمة الرقمية)</option>
                  <option value="text_stats">Text & Word Statistics (إحصاء الكلمات والنصوص)</option>
                  <option value="json_validate">JSON Syntax Validation (التحقق من صحة JSON)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {lang === 'ar' ? 'مدخلات العملية (Payload)' : 'Input Payload'}
                </label>
                <textarea
                  value={taskPayloadText}
                  onChange={(e) => setTaskPayloadText(e.target.value)}
                  rows={3}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDispatchModalOpen(false)}
                className="min-h-[40px] rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                onClick={handleDispatchTask}
                className="min-h-[40px] rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-700 dark:bg-teal-500 dark:text-slate-950"
              >
                {lang === 'ar' ? 'إرسال المهمة الآن' : 'Dispatch Now'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
