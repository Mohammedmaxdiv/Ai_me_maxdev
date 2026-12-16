interface NativeVoicePlugin {
  speak(options: { text: string; language?: string; rate?: number }): Promise<{ spoken: boolean }>;
  stopSpeaking(): Promise<{ stopped: boolean }>;
  listenOnce(options: { language?: string }): Promise<{ text: string; errorCode?: number }>;
}

function getNativeVoicePlugin(): NativeVoicePlugin | undefined {
  if (typeof window === 'undefined') return undefined;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { AetherVoice?: NativeVoicePlugin } };
  }).Capacitor;
  if (cap?.isNativePlatform?.() && cap.Plugins?.AetherVoice) {
    return cap.Plugins.AetherVoice;
  }
  return undefined;
}

export function resolveSpeechLanguage(pref: 'auto' | 'ar-SA' | 'en-US', appLang: 'ar' | 'en'): string {
  if (pref !== 'auto') return pref;
  return appLang === 'ar' ? 'ar-SA' : 'en-US';
}

export function isSpeechRecognitionSupported(): boolean {
  if (getNativeVoicePlugin()) return true;
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function isTtsSupported(): boolean {
  if (getNativeVoicePlugin()) return true;
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export async function speakText(
  text: string,
  options?: { language?: string; rate?: number }
): Promise<void> {
  const clean = text.replace(/```[\s\S]*?```/g, ' ').replace(/[#*`>_]/g, ' ').trim();
  if (!clean) return;

  const native = getNativeVoicePlugin();
  if (native) {
    await native.speak({
      text: clean.slice(0, 1800),
      language: options?.language ?? 'ar-SA',
      rate: options?.rate ?? 1.0,
    });
    return;
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();

  await new Promise<void>((resolve) => {
    const utter = new SpeechSynthesisUtterance(clean.slice(0, 1800));
    utter.lang = options?.language ?? 'ar-SA';
    utter.rate = options?.rate ?? 1.0;
    utter.onend = () => resolve();
    utter.onerror = () => resolve();
    window.speechSynthesis.speak(utter);
  });
}

export function stopSpeaking(): void {
  const native = getNativeVoicePlugin();
  if (native) {
    void native.stopSpeaking();
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export async function listenOnce(language = 'ar-SA'): Promise<string> {
  const native = getNativeVoicePlugin();
  if (native) {
    const res = await native.listenOnce({ language });
    return (res.text || '').trim();
  }

  if (typeof window === 'undefined') {
    throw new Error('Speech recognition unavailable.');
  }

  const w = window as unknown as {
    SpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: ((e: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    webkitSpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: ((e: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
  };

  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    throw new Error('التعرف الصوتي غير مدعوم في هذا المتصفح. استخدم تطبيق Android APK أو متصفح Chrome.');
  }

  return new Promise<string>((resolve, reject) => {
    const rec = new Ctor();
    rec.lang = language;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    let settled = false;

    rec.onresult = (event) => {
      settled = true;
      const transcript = event.results?.[0]?.[0]?.transcript ?? '';
      resolve(transcript.trim());
    };
    rec.onerror = (event) => {
      if (!settled) {
        settled = true;
        if (event.error === 'no-speech' || event.error === 'aborted') {
          resolve('');
        } else {
          reject(new Error(`خطأ في الميكروفون: ${event.error || 'unknown'}`));
        }
      }
    };
    rec.onend = () => {
      if (!settled) {
        settled = true;
        resolve('');
      }
    };
    rec.start();
  });
}
