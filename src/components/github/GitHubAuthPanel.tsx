import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import { useGitHubStore } from '@/src/stores/useGitHubStore';
import { GitHubActivityService, GitHubAuthService } from '@/src/services/github/services';
import { notificationManager } from '@/src/notifications/NotificationManager';
import { isCapacitorNativeApp } from '@/src/providers/base';

export function GitHubAuthPanel() {
  const lang = useAppStore((s) => s.settings.language);
  const { authStatus, authLoading, refreshAuthStatus, disconnectAccount, loadRepositories } =
    useGitHubStore();

  const [patInput, setPatInput] = useState('');
  const [submittingPat, setSubmittingPat] = useState(false);
  const [oauthOpening, setOauthOpening] = useState(false);

  // Device Flow state
  const [deviceClientId, setDeviceClientId] = useState('');
  const [deviceSession, setDeviceSession] = useState<{
    deviceCode: string;
    userCode: string;
    verificationUri: string;
    expiresIn: number;
    interval: number;
  } | null>(null);
  const [devicePolling, setDevicePolling] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  const isNative = isCapacitorNativeApp();

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; error?: string; username?: string } | null;
      if (!data) return;
      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        setOauthOpening(false);
        void refreshAuthStatus().then((st) => {
          if (st.connected) {
            void loadRepositories();
          }
        });
        notificationManager.notify({
          level: 'success',
          title:
            lang === 'ar'
              ? `تم ربط GitHub عبر OAuth (@${data.username || 'connected'})`
              : `GitHub OAuth connected (@${data.username || 'connected'})`,
        });
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        setOauthOpening(false);
        notificationManager.notify({
          level: 'error',
          title: lang === 'ar' ? 'فشل تسجيل الدخول عبر GitHub OAuth' : 'GitHub OAuth failed',
          message: data.error,
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, [lang, loadRepositories, refreshAuthStatus]);

  const handleOAuthLogin = async () => {
    setOauthOpening(true);
    const act = GitHubActivityService.start({ operation: 'GitHub OAuth Sign-In' });
    try {
      const info = await GitHubAuthService.getOAuthUrl();
      if (!info.configured || !info.url) {
        setOauthOpening(false);
        GitHubActivityService.update(act.id, { status: 'failed', error: info.error });
        notificationManager.notify({
          level: 'error',
          title: lang === 'ar' ? 'OAuth غير مُعد بعد على الخادم' : 'GitHub OAuth not configured on server',
          message: info.error,
        });
        return;
      }

      const popup = window.open(info.url, 'github_oauth_popup', 'width=600,height=720');
      if (!popup) {
        setOauthOpening(false);
        GitHubActivityService.update(act.id, { status: 'failed', error: 'Popup blocked by browser' });
        notificationManager.notify({
          level: 'warning',
          title:
            lang === 'ar'
              ? 'يرجى السماح بالنوافذ المنبثقة لإتمام مصادقة GitHub OAuth'
              : 'Please allow popups to complete GitHub OAuth sign-in',
        });
        return;
      }

      const checker = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(checker);
          setOauthOpening(false);
          void refreshAuthStatus().then((st) => {
            if (st.connected) {
              GitHubActivityService.update(act.id, { status: 'completed', completedAt: Date.now() });
              void loadRepositories();
            } else {
              GitHubActivityService.update(act.id, { status: 'cancelled' });
            }
          });
        }
      }, 600);
    } catch (err) {
      setOauthOpening(false);
      GitHubActivityService.update(act.id, {
        status: 'failed',
        error: err instanceof Error ? err.message : 'OAuth error',
      });
    }
  };

  const handleStartDeviceFlow = async () => {
    try {
      const started = await GitHubAuthService.startDeviceFlow(deviceClientId.trim() || undefined);
      setDeviceSession({
        deviceCode: started.device_code,
        userCode: started.user_code,
        verificationUri: started.verification_uri,
        expiresIn: started.expires_in,
        interval: Math.max(5, started.interval || 5),
      });
      setDevicePolling(true);
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = window.setInterval(async () => {
        try {
          const polled = await GitHubAuthService.pollDeviceFlow(
            started.device_code,
            deviceClientId.trim() || undefined
          );
          if (polled.connected) {
            if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
            setDevicePolling(false);
            setDeviceSession(null);
            await refreshAuthStatus();
            await loadRepositories();
            notificationManager.notify({
              level: 'success',
              title: lang === 'ar' ? `تم ربط @${polled.username}` : `Connected as @${polled.username}`,
            });
          } else if (polled.error && !polled.pending) {
            if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
            setDevicePolling(false);
            notificationManager.notify({
              level: 'error',
              title: polled.errorDescription || polled.error,
            });
          }
        } catch {
          // Keep polling until expiry or success
        }
      }, Math.max(5, started.interval || 5) * 1000);
    } catch (err) {
      notificationManager.notify({
        level: 'error',
        title: err instanceof Error ? err.message : 'Device Flow failed',
      });
    }
  };

  const handleConnectPat = async () => {
    const raw = patInput.trim();
    if (!raw) return;
    setSubmittingPat(true);
    const act = GitHubActivityService.start({ operation: 'Verify GitHub Token' });
    const res = await GitHubAuthService.connectWithToken(raw);
    setSubmittingPat(false);
    setPatInput(''); // Never retain plaintext secret in state
    if (res.ok) {
      GitHubActivityService.update(act.id, { status: 'completed', completedAt: Date.now() });
      await refreshAuthStatus();
      await loadRepositories();
      notificationManager.notify({
        level: 'success',
        title:
          lang === 'ar'
            ? `تم ربط الحساب @${res.status?.user?.login || ''}`
            : `Connected @${res.status?.user?.login || ''}`,
      });
    } else {
      GitHubActivityService.update(act.id, { status: 'failed', error: res.error });
      notificationManager.notify({
        level: 'error',
        title: lang === 'ar' ? 'فشل التحقق من الرمز' : 'Token verification failed',
        message: res.error,
      });
    }
  };

  const handleDisconnect = async () => {
    await disconnectAccount();
    notificationManager.notify({
      level: 'info',
      title: lang === 'ar' ? 'تم فصل حساب GitHub وحذف الجلسة بأمان' : 'GitHub account disconnected cleanly',
    });
  };

  const connected = Boolean(authStatus?.connected);
  const rate = authStatus?.rateLimit;

  return (
    <div className="space-y-4">
      {/* Connected Account Summary */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {authStatus?.user?.avatarUrl ? (
              <img
                src={authStatus.user.avatarUrl}
                alt={authStatus.user.login}
                className="h-12 w-12 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                <ShieldCheck className="h-6 w-6" />
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {connected
                    ? authStatus?.user?.name || `@${authStatus?.user?.login}`
                    : lang === 'ar'
                    ? 'حساب GitHub غير متصل'
                    : 'GitHub Not Connected'}
                </h2>
                {connected ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    @{authStatus?.user?.login}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {connected
                  ? [
                      authStatus?.authMethod?.toUpperCase(),
                      authStatus?.user?.publicRepos !== undefined
                        ? `${authStatus.user.publicRepos} ${lang === 'ar' ? 'عام' : 'public'}`
                        : null,
                      authStatus?.user?.privateRepos !== undefined
                        ? `${authStatus.user.privateRepos} ${lang === 'ar' ? 'خاص' : 'private'}`
                        : null,
                      rate
                        ? `${lang === 'ar' ? 'الحصة:' : 'Rate:'} ${rate.remaining}/${rate.limit}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : isNative
                  ? lang === 'ar'
                    ? 'يتم حفظ الرمز مشفراً داخل Android Keystore (EncryptedSharedPreferences) ولا يغادر جهازك.'
                    : 'Credentials are encrypted inside Android Keystore and never stored in plaintext.'
                  : lang === 'ar'
                  ? 'يُحفظ رمز الوصول في جلسة خادم معزولة (HttpOnly Cookie) ولا يُخزن في localStorage.'
                  : 'Credentials stay server-side in an HttpOnly session cookie, never in localStorage.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshAuthStatus()}
              disabled={authLoading}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${authLoading ? 'animate-spin' : ''}`} />
              <span>{lang === 'ar' ? 'فحص الصلاحيات' : 'Inspect Status'}</span>
            </button>
            {connected && (
              <button
                type="button"
                onClick={() => void handleDisconnect()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'فصل الحساب' : 'Disconnect'}</span>
              </button>
            )}
          </div>
        </div>

        {authStatus?.revokedOrExpired && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {lang === 'ar'
                ? 'انتهت صلاحية الجلسة أو تم إلغاء الرمز من GitHub. يرجى إعادة الربط.'
                : 'Your GitHub credentials expired or were revoked. Please re-authenticate.'}
            </span>
          </div>
        )}

        {connected && (
          <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {lang === 'ar' ? 'الصلاحيات الممنوحة (Scopes): ' : 'Granted Scopes: '}
            </span>
            <span className="font-mono">
              {authStatus?.scopes?.length
                ? authStatus.scopes.join(', ')
                : lang === 'ar'
                ? 'Fine-grained token (صلاحيات مخصصة)'
                : 'Fine-grained permissions'}
            </span>
          </div>
        )}
      </section>

      {/* Official OAuth 2.0 Web Flow */}
      {!isNative && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'المصادقة الرسمية عبر GitHub OAuth 2.0' : 'Official GitHub OAuth 2.0 Sign-In'}
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {authStatus?.oauthConfigured
                  ? lang === 'ar'
                    ? 'بيانات OAuth مفعّلة على الخادم. اضغط لفتح نافذة تفويض GitHub الرسمية.'
                    : 'Server OAuth client is active. Authorize directly via official GitHub popup.'
                  : lang === 'ar'
                  ? 'يتطلب ضبط متغيرات البيئة GITHUB_CLIENT_ID و GITHUB_CLIENT_SECRET على الخادم.'
                  : 'Requires GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET configured on the server.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleOAuthLogin()}
              disabled={oauthOpening || !authStatus?.oauthConfigured}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <ExternalLink className="h-4 w-4" />
              <span>
                {oauthOpening
                  ? lang === 'ar'
                    ? 'بانتظار التفويض...'
                    : 'Authorizing...'
                  : lang === 'ar'
                  ? 'تسجيل الدخول عبر GitHub OAuth'
                  : 'Sign In with GitHub OAuth'}
              </span>
            </button>
          </div>

          {authStatus?.callbackUrl && (
            <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
              <span className="font-medium">Callback URL: </span>
              <code className="select-all font-mono">{authStatus.callbackUrl}</code>
            </div>
          )}
        </section>
      )}

      {/* OAuth Device Flow */}
      {!isNative && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Smartphone className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>{lang === 'ar' ? 'المصادقة عبر رمز الجهاز (GitHub Device Flow)' : 'GitHub OAuth Device Flow'}</span>
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {lang === 'ar'
              ? 'مناسب عند عدم رغبتك باستخدام Client Secret على الخادم؛ يعمل باستخدام Client ID العام لتطبيق GitHub OAuth/App.'
              : 'Authorizes using a public GitHub OAuth/App Client ID without needing a server Client Secret.'}
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            {!authStatus?.clientIdConfigured && (
              <input
                type="text"
                value={deviceClientId}
                onChange={(e) => setDeviceClientId(e.target.value)}
                placeholder="GitHub OAuth Client ID (Ov23li...)"
                className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            )}
            <button
              type="button"
              onClick={() => void handleStartDeviceFlow()}
              disabled={devicePolling || (!authStatus?.clientIdConfigured && !deviceClientId.trim())}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <span>
                {devicePolling
                  ? lang === 'ar'
                    ? 'جاري انتظار التأكيد...'
                    : 'Waiting for confirmation...'
                  : lang === 'ar'
                  ? 'إنشاء رمز تفعيل Device Flow'
                  : 'Start Device Authorization'}
              </span>
            </button>
          </div>

          {deviceSession && (
            <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-xs dark:border-teal-900/60 dark:bg-teal-950/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-slate-600 dark:text-slate-300">
                    {lang === 'ar' ? 'أدخل الرمز التالي في GitHub: ' : 'Enter this code on GitHub: '}
                  </span>
                  <span className="font-mono text-base font-bold tracking-widest text-teal-800 dark:text-teal-300">
                    {deviceSession.userCode}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(deviceSession.userCode)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-xs font-medium text-teal-800 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-200"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{lang === 'ar' ? 'نسخ' : 'Copy'}</span>
                  </button>
                  <a
                    href={deviceSession.verificationUri}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-teal-700 px-3 py-1 text-xs font-medium text-white hover:bg-teal-800"
                  >
                    <span>github.com/login/device</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Secure Personal Access Token / Fine-grained Token */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <KeyRound className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span>
            {lang === 'ar'
              ? 'الربط الآمن برمز GitHub (Fine-Grained أو Classic Token)'
              : 'Secure Personal Access Token (Fine-Grained / Classic)'}
          </span>
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {lang === 'ar'
            ? 'امنح الرمز فقط الصلاحيات التي تحتاجها (Contents, Actions, Pull Requests, Issues). لا يُعرض الرمز بعد حفظه أبداً.'
            : 'Grant only least-privilege scopes needed (Contents, Actions, Pull Requests, Issues). Never displayed in plaintext after submission.'}
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="password"
            value={patInput}
            onChange={(e) => setPatInput(e.target.value)}
            autoComplete="off"
            placeholder="github_pat_... أو ghp_..."
            className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-xs text-slate-900 placeholder-slate-400 focus:border-teal-600 focus:outline-hidden dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <button
            type="button"
            onClick={() => void handleConnectPat()}
            disabled={submittingPat || !patInput.trim()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-45 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <span>
              {submittingPat
                ? lang === 'ar'
                  ? 'جاري التحقق...'
                  : 'Verifying...'
                : lang === 'ar'
                ? 'حفظ والاتصال الآمن'
                : 'Connect Securely'}
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
