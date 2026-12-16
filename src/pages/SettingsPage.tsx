import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  Globe,
  Mic,
  Moon,
  Search,
  Server,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { t } from '@/src/utils/i18n';

function TogglePill({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors ${
        checked ? 'justify-end bg-teal-600' : 'justify-start bg-slate-300 dark:bg-slate-700'
      }`}
    >
      <span className="h-6 w-6 rounded-full bg-white shadow-sm" />
    </button>
  );
}

export function SettingsPage() {
  const {
    settings,
    conversations,
    files,
    setLanguage,
    setTheme,
    updateSettings,
    updateLlamaInit,
    updateVoiceAndServer,
    exportConversationsJson,
    clearAllConversations,
    clearAllFiles,
  } = useAppStore();

  const lang = settings.language;
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [confirmClearChats, setConfirmClearChats] = useState(false);
  const [confirmClearFiles, setConfirmClearFiles] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState(settings.voiceAndServer.localApiKey);
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false);
  const [localApiTestMsg, setLocalApiTestMsg] = useState<string | null>(null);
  const [testingLocalApi, setTestingLocalApi] = useState(false);

  const handleTestLocalApi = async () => {
    setTestingLocalApi(true);
    setLocalApiTestMsg(null);
    try {
      const headers: Record<string, string> = {};
      if (settings.voiceAndServer.localApiKey) {
        headers.Authorization = `Bearer ${settings.voiceAndServer.localApiKey}`;
      }
      const res = await fetch('/v1/models', { headers });
      const data = (await res.json()) as { data?: Array<{ id: string }>; error?: { message?: string } };
      if (res.ok && data.data?.[0]) {
        setLocalApiTestMsg(
          lang === 'ar'
            ? `متصل بنجاح · النموذج المتاح: ${data.data[0].id}`
            : `Connected · Available model: ${data.data[0].id}`
        );
      } else {
        setLocalApiTestMsg(data.error?.message || `HTTP ${res.status}`);
      }
    } catch (err) {
      setLocalApiTestMsg(err instanceof Error ? err.message : 'Test failed');
    } finally {
      setTestingLocalApi(false);
    }
  };

  const handleExportChats = () => {
    const json = exportConversationsJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aethernet-conversations-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 px-4 py-6 dark:bg-[#0B0F17] sm:px-8">
      <div className="mx-auto max-w-3xl space-y-5">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          {t(lang, 'settingsTitle')}
        </h1>

        {/* Card 1: Model Init Settings (llama.cpp) */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2">
            <Cpu className="h-5 w-5 text-teal-600" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'إعدادات تهيئة النموذج (llama.cpp)' : 'Model Initialization Settings'}
            </h2>
          </div>

          <div className="space-y-4 text-sm">
            {/* Hardware Backend */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {lang === 'ar' ? 'العتاد المستخدم (Backend)' : 'Compute Backend'}
                </div>
                <div className="text-xs text-slate-500">
                  {lang === 'ar'
                    ? 'يدعم التشغيل على هاتف واحد أو بالتوزيع بين الهواتف'
                    : 'Runs on a single phone or distributed across peers'}
                </div>
              </div>
              <select
                value={settings.llamaInit.hardwareBackend}
                onChange={(e) =>
                  void updateLlamaInit({
                    hardwareBackend: e.target.value as typeof settings.llamaInit.hardwareBackend,
                  })
                }
                className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="auto">{lang === 'ar' ? 'تلقائي (WebGPU + CPU + عنقود)' : 'Auto (Best Fit)'}</option>
                <option value="cpu">CPU Only (WASM)</option>
                <option value="webgpu">WebGPU Acceleration</option>
                <option value="distributed_cluster">{lang === 'ar' ? 'توزيع الهواتف المحلية' : 'Distributed Cluster'}</option>
              </select>
            </div>

            {/* Distributed Strategy */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {lang === 'ar' ? 'وضع التوزيع المحلي' : 'Distribution Strategy'}
                </div>
                <div className="text-xs text-slate-500">
                  {lang === 'ar' ? 'استدعاء الأجزاء المطلوبة فقط بالـ Slice / KV' : 'Demand-paged GGUF slices & cluster assist'}
                </div>
              </div>
              <select
                value={settings.llamaInit.distributedStrategy}
                onChange={(e) =>
                  void updateLlamaInit({
                    distributedStrategy: e.target.value as typeof settings.llamaInit.distributedStrategy,
                  })
                }
                className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="auto">{lang === 'ar' ? 'تلقائي (هاتف واحد أو عدة هواتف)' : 'Auto (1 or N phones)'}</option>
                <option value="single_only">{lang === 'ar' ? 'هاتف واحد فقط' : 'Single Phone Only'}</option>
                <option value="chunk_parallel">{lang === 'ar' ? 'توزيع مقاطع السياق' : 'Parallel Context Prefill'}</option>
                <option value="speculative_draft">{lang === 'ar' ? 'تسريع التخمين (Speculative)' : 'Speculative Draft'}</option>
                <option value="ggml_rpc">ggml-rpc (Android Native)</option>
              </select>
            </div>

            {/* Context Size */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                {lang === 'ar' ? 'حجم السياق (Context Size - n_ctx)' : 'Context Size (n_ctx)'}
              </label>
              <input
                type="number"
                min={512}
                max={32768}
                step={512}
                value={settings.llamaInit.nCtx}
                onChange={(e) => void updateLlamaInit({ nCtx: Number(e.target.value) || 2048 })}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            {/* Advanced Accordion */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                className="flex min-h-[44px] w-full items-center justify-between px-4 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
              >
                <span>{lang === 'ar' ? 'الإعدادات المتقدمة (الخيوط، KV Cache، الذاكرة)' : 'Advanced Settings (Threads, KV Cache, Memory)'}</span>
                {advancedOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {advancedOpen && (
                <div className="space-y-3 border-t border-slate-200 p-4 text-xs dark:border-slate-800">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-600 dark:text-slate-400">
                        {lang === 'ar' ? 'مسارات المعالجة (n_threads)' : 'CPU Threads (n_threads)'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={16}
                        value={settings.llamaInit.nThreads}
                        onChange={(e) => void updateLlamaInit({ nThreads: Number(e.target.value) || 4 })}
                        className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-slate-600 dark:text-slate-400">
                        {lang === 'ar' ? 'ضغط ذاكرة السياق (KV Cache)' : 'KV Cache Quantization'}
                      </label>
                      <select
                        value={settings.llamaInit.kvCacheType}
                        onChange={(e) =>
                          void updateLlamaInit({
                            kvCacheType: e.target.value as typeof settings.llamaInit.kvCacheType,
                          })
                        }
                        className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      >
                        <option value="q8_0">Q8_0 (موصى به — متوازن)</option>
                        <option value="q4_0">Q4_0 (توفير أقصى للرام)</option>
                        <option value="f16">F16 (أعلى دقة)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Flash Attention</span>
                    <TogglePill
                      checked={settings.llamaInit.flashAttn}
                      onChange={(val) => void updateLlamaInit({ flashAttn: val })}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-700 dark:text-slate-300">mmap (قراءة جزئية للأجزاء المطلوبة فقط)</span>
                    <TogglePill
                      checked={settings.llamaInit.useMmap}
                      onChange={(val) => void updateLlamaInit({ useMmap: val })}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-700 dark:text-slate-300">MoE Disk Streaming (توفير RAM للنماذج الضخمة)</span>
                    <TogglePill
                      checked={settings.llamaInit.moeDiskStreaming}
                      onChange={(val) => void updateLlamaInit({ moeDiskStreaming: val })}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-700 dark:text-slate-300">Repack Weights (تسريع ARM CPU)</span>
                    <TogglePill
                      checked={settings.llamaInit.repackWeights}
                      onChange={(val) => void updateLlamaInit({ repackWeights: val })}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-1">
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {lang === 'ar' ? 'الإفراغ التلقائي في الخلفية' : 'Auto Offload in Background'}
                </div>
                <div className="text-xs text-slate-500">
                  {lang === 'ar' ? 'تفريغ النموذج عند الانتقال للتطبيقات الأخرى لتوفير RAM' : 'Free RAM when app moves to background'}
                </div>
              </div>
              <TogglePill
                checked={settings.llamaInit.autoOffloadBackground}
                onChange={(val) => void updateLlamaInit({ autoOffloadBackground: val })}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {lang === 'ar' ? 'الانتقال التلقائي إلى الدردشة' : 'Auto-Navigate to Chat'}
                </div>
                <div className="text-xs text-slate-500">
                  {lang === 'ar' ? 'الانتقال التلقائي لصفحة الدردشة فور تحميل النموذج' : 'Open Chat immediately after loading model'}
                </div>
              </div>
              <TogglePill
                checked={settings.llamaInit.autoNavigateToChat}
                onChange={(val) => void updateLlamaInit({ autoNavigateToChat: val })}
              />
            </div>
          </div>
        </section>

        {/* Card 2: Voice Settings */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2">
            <Mic className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'إعدادات الصوت والمحادثة الصوتية' : 'Voice & Speech'}
            </h2>
          </div>

          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {lang === 'ar' ? 'تحويل النص إلى كلام (TTS)' : 'Text-to-Speech (TTS)'}
              </span>
              <TogglePill
                checked={settings.voiceAndServer.ttsEnabled}
                onChange={(val) => void updateVoiceAndServer({ ttsEnabled: val })}
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {lang === 'ar' ? 'التعرف الصوتي بالميكروفون (STT)' : 'Speech-to-Text (STT)'}
              </span>
              <TogglePill
                checked={settings.voiceAndServer.sttEnabled}
                onChange={(val) => void updateVoiceAndServer({ sttEnabled: val })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {lang === 'ar' ? 'لغة الصوت المنطوقة' : 'Spoken Language'}
              </span>
              <select
                value={settings.voiceAndServer.spokenLanguage}
                onChange={(e) =>
                  void updateVoiceAndServer({
                    spokenLanguage: e.target.value as typeof settings.voiceAndServer.spokenLanguage,
                  })
                }
                className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="auto">{lang === 'ar' ? 'تلقائي (لغة الواجهة)' : 'Auto (Match UI)'}</option>
                <option value="ar-SA">العربية (ar-SA)</option>
                <option value="en-US">English (en-US)</option>
              </select>
            </div>

            {/* Speech Recognition Model Presets (Base / Small / Large Turbo) */}
            <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="mb-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'نماذج التعرف على الكلام (Whisper Presets)' : 'Speech Recognition Models'}
              </div>
              <div className="space-y-2.5">
                {[
                  {
                    id: 'base' as const,
                    title: 'Base (الأسرع — 147 MB)',
                    desc: lang === 'ar' ? 'سريع وخفيف ومثالي للاستخدام اليومي على الهاتف' : 'Fast and lightweight for mobile dictation',
                  },
                  {
                    id: 'small' as const,
                    title: 'Small (أدق — 252 MB)',
                    desc: lang === 'ar' ? 'أدق مع اللغة العربية واللهجات متعددة الاستخدام' : 'Balanced multilingual accuracy',
                  },
                  {
                    id: 'large-turbo' as const,
                    title: 'Large Turbo (دقة قصوى — 547 MB)',
                    desc: lang === 'ar' ? 'أعلى دقة وتفاصيل، يتطلب معالجاً قوياً' : 'Highest transcription precision',
                  },
                ].map((preset) => {
                  const selected = settings.voiceAndServer.selectedAsrPreset === preset.id;
                  return (
                    <div
                      key={preset.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">{preset.title}</div>
                        <div className="text-xs text-slate-500">{preset.desc}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void updateVoiceAndServer({ selectedAsrPreset: preset.id })}
                        className={`min-h-[38px] shrink-0 rounded-full px-4 text-xs font-bold transition ${
                          selected
                            ? 'bg-teal-700 text-white'
                            : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-blue-600'
                        }`}
                      >
                        {selected ? (lang === 'ar' ? 'مُفعّل' : 'Active') : (lang === 'ar' ? 'تفعيل' : 'Select')}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Card 3: Local OpenAI-Compatible API Server */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2">
            <Server className="h-5 w-5 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'خادم API محلي (OpenAI Compatible)' : 'Local OpenAI-Compatible API Server'}
            </h2>
          </div>

          <div className="space-y-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                  <span>{lang === 'ar' ? 'أتِح النموذج المُحمّل للتطبيقات' : 'Expose Loaded Model API'}</span>
                  <Sparkles className="h-4 w-4 text-amber-500" />
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {lang === 'ar'
                    ? 'يتيح لأدوات التطوير والتطبيقات الأخرى استخدام النموذج عبر /v1/chat/completions.'
                    : 'Lets external tools call your loaded local llama.cpp model via /v1/chat/completions.'}
                </p>
              </div>
              <TogglePill
                checked={settings.voiceAndServer.localApiServerEnabled}
                onChange={(val) => void updateVoiceAndServer({ localApiServerEnabled: val })}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                {lang === 'ar' ? 'المنفذ (Port)' : 'Port'}
              </label>
              <input
                type="number"
                value={settings.voiceAndServer.localApiPort}
                onChange={(e) => void updateVoiceAndServer({ localApiPort: Number(e.target.value) || 8080 })}
                className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {lang === 'ar' ? 'السماح للأجهزة الأخرى على الشبكة (LAN)' : 'Allow Other LAN Devices'}
              </span>
              <TogglePill
                checked={settings.voiceAndServer.localApiAllowLan}
                onChange={(val) => void updateVoiceAndServer({ localApiAllowLan: val })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {lang === 'ar' ? 'مفتاح API للخادم المحلي' : 'Server Bearer API Key'}
                </div>
                <div className="text-xs text-slate-500">
                  {settings.voiceAndServer.localApiKey
                    ? lang === 'ar'
                      ? 'تم تعيين مفتاح حماية للخادم المحلي'
                      : 'Protected by Bearer API key'
                    : lang === 'ar'
                      ? 'لا يوجد مفتاح: أي تطبيق على نفس الجهاز يستطيع الاتصال'
                      : 'No key set: open to local callers'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setApiKeyDraft(settings.voiceAndServer.localApiKey);
                  setApiKeyModalOpen(true);
                }}
                className="min-h-[40px] rounded-full border border-slate-300 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                {lang === 'ar' ? 'تعيين المفتاح' : 'Set Key'}
              </button>
            </div>

            {settings.voiceAndServer.localApiServerEnabled && (
              <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/30">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-indigo-900 dark:text-indigo-200">
                    {lang === 'ar' ? 'نقاط الاتصال الجاهزة:' : 'Active Endpoints:'}
                  </span>
                  <button
                    type="button"
                    disabled={testingLocalApi}
                    onClick={() => void handleTestLocalApi()}
                    className="min-h-[32px] rounded-lg bg-indigo-700 px-3 text-[11px] font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                  >
                    {testingLocalApi
                      ? lang === 'ar'
                        ? 'جارٍ الاختبار...'
                        : 'Testing...'
                      : lang === 'ar'
                        ? 'اختبار الخادم المحلي'
                        : 'Test Local API'}
                  </button>
                </div>
                <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300" dir="ltr">
                  GET /v1/models · POST /v1/chat/completions
                </div>
                {localApiTestMsg && (
                  <div className="font-medium text-teal-800 dark:text-teal-300">{localApiTestMsg}</div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Card 4: Web Search */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2">
            <Search className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'البحث على الإنترنت' : 'Web Search Integration'}
            </h2>
          </div>

          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-600 dark:text-slate-400">
                {lang === 'ar' ? 'السماح بتزويد الرفاق والنماذج ببيانات الويب عند الطلب' : 'Allow Pals & tools to search the web on request'}
              </span>
              <TogglePill
                checked={settings.voiceAndServer.webSearchEnabled}
                onChange={(val) => void updateVoiceAndServer({ webSearchEnabled: val })}
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {lang === 'ar' ? 'موفّر البحث' : 'Search Provider'}
              </span>
              <select
                value={settings.voiceAndServer.webSearchProvider}
                onChange={(e) =>
                  void updateVoiceAndServer({
                    webSearchProvider: e.target.value as typeof settings.voiceAndServer.webSearchProvider,
                  })
                }
                className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="duckduckgo">DuckDuckGo</option>
                <option value="brave">Brave</option>
                <option value="google">Google</option>
              </select>
            </div>
          </div>
        </section>

        {/* Card 5: Language & Theme */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-4 text-base font-bold text-slate-900 dark:text-white">
            {t(lang, 'appearanceAndLang')}
          </h2>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                <Globe className="h-4 w-4 text-slate-500" />
                <span>{t(lang, 'languageLabel')}</span>
              </div>
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => void setLanguage('ar')}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-semibold transition ${
                    lang === 'ar' ? 'bg-slate-900 text-white dark:bg-teal-600' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  العربية (RTL)
                </button>
                <button
                  type="button"
                  onClick={() => void setLanguage('en')}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-semibold transition ${
                    lang === 'en' ? 'bg-slate-900 text-white dark:bg-teal-600' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  English (LTR)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                {settings.theme === 'dark' ? <Moon className="h-4 w-4 text-slate-500" /> : <Sun className="h-4 w-4 text-slate-500" />}
                <span>{t(lang, 'themeLabel')}</span>
              </div>
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => void setTheme('light')}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-semibold transition ${
                    settings.theme === 'light' ? 'bg-slate-900 text-white dark:bg-teal-600' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t(lang, 'lightMode')}
                </button>
                <button
                  type="button"
                  onClick={() => void setTheme('dark')}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-semibold transition ${
                    settings.theme === 'dark' ? 'bg-slate-900 text-white dark:bg-teal-600' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t(lang, 'darkMode')}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Card 6: AI System Prompt & Storage */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-4 text-base font-bold text-slate-900 dark:text-white">
            {t(lang, 'aiBehavior')} & {t(lang, 'storageSection')}
          </h2>

          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                {t(lang, 'systemPromptLabel')}
              </label>
              <textarea
                rows={3}
                value={settings.systemPrompt}
                onChange={(e) => void updateSettings({ systemPrompt: e.target.value })}
                placeholder={lang === 'ar' ? 'مثال: أجب بإيجاز ودقة تقنية عالية...' : 'System prompt...'}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-700 dark:text-slate-200">{t(lang, 'showThinkingLabel')}</span>
              <TogglePill
                checked={settings.showThinkingProcess}
                onChange={(val) => void updateSettings({ showThinkingProcess: val })}
              />
            </div>

            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-700 dark:text-slate-200">{t(lang, 'autoSummarizeLabel')}</span>
              <TogglePill
                checked={settings.autoSummarizeContext}
                onChange={(val) => void updateSettings({ autoSummarizeContext: val })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-sm dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">
                {t(lang, 'chats')}: {conversations.length} · {t(lang, 'files')}: {files.length}
              </span>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleExportChats}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'تصدير JSON' : 'Export Chats'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!confirmClearChats) {
                      setConfirmClearChats(true);
                      setTimeout(() => setConfirmClearChats(false), 3500);
                      return;
                    }
                    setConfirmClearChats(false);
                    void clearAllConversations();
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-300 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{confirmClearChats ? t(lang, 'confirmClear') : t(lang, 'clearAllChats')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!confirmClearFiles) {
                      setConfirmClearFiles(true);
                      setTimeout(() => setConfirmClearFiles(false), 3500);
                      return;
                    }
                    setConfirmClearFiles(false);
                    void clearAllFiles();
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-300 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{confirmClearFiles ? t(lang, 'confirmClear') : t(lang, 'clearAllFiles')}</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Set Local Server API Key Modal */}
      {apiKeyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'تعيين مفتاح خادم API المحلي' : 'Set Local Server API Key'}
            </h3>
            <input
              type="text"
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              placeholder={lang === 'ar' ? 'اتركه فارغاً لإلغاء القفل' : 'Leave blank to disable auth'}
              className="mt-3 min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApiKeyModalOpen(false)}
                className="min-h-[38px] rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  void updateVoiceAndServer({ localApiKey: apiKeyDraft.trim() });
                  setApiKeyModalOpen(false);
                }}
                className="min-h-[38px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
