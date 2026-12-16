import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, PhoneOff, Volume2, VolumeX } from 'lucide-react';
import { useAppStore } from '@/src/stores/useAppStore';
import {
  isSpeechRecognitionSupported,
  listenOnce,
  resolveSpeechLanguage,
  speakText,
  stopSpeaking,
} from '@/src/services/voiceService';
import { AetherMascot } from '@/src/components/AetherMascot';

interface VoiceHandsFreeModalProps {
  open: boolean;
  onClose: () => void;
}

export function VoiceHandsFreeModal({ open, onClose }: VoiceHandsFreeModalProps) {
  const {
    settings,
    conversations,
    activeConversationId,
    messagesByConversation,
    isGenerating,
    sendMessage,
    stopGeneration,
  } = useAppStore();

  const lang = settings.language;
  const [phase, setPhase] = useState<'idle' | 'listening' | 'thinking' | 'speaking' | 'error'>('idle');
  const [transcript, setTranscript] = useState('');
  const [replyPreview, setReplyPreview] = useState('');
  const [muted, setMuted] = useState(false);
  const [continuousLoop, setContinuousLoop] = useState(true);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const activeRef = useRef(false);
  const continuousRef = useRef(true);
  const mutedRef = useRef(false);
  const loopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    continuousRef.current = continuousLoop;
  }, [continuousLoop]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const activeConv = conversations.find((c) => c.id === activeConversationId);
  const currentModelName = activeConv?.modelId ?? settings.defaultModelId;
  const spokenLang = resolveSpeechLanguage(settings.voiceAndServer.spokenLanguage, lang);

  const runVoiceCycle = useCallback(async () => {
    if (!activeRef.current) return;
    if (loopTimerRef.current) {
      clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    if (!isSpeechRecognitionSupported()) {
      setPhase('error');
      setErrMsg(
        lang === 'ar'
          ? 'التعرف الصوتي غير مدعوم في هذا المتصفح. ثبّت تطبيق Android APK أو افتح من Chrome.'
          : 'Speech recognition is unavailable here. Use Chrome or the Android APK.'
      );
      return;
    }

    setErrMsg(null);
    setPhase('listening');
    try {
      const heard = await listenOnce(spokenLang);
      if (!activeRef.current) return;
      if (!heard) {
        setPhase('idle');
        return;
      }

      setTranscript(heard);
      setPhase('thinking');
      await sendMessage(heard);
      if (!activeRef.current) return;

      const convId = useAppStore.getState().activeConversationId;
      const msgs = convId ? useAppStore.getState().messagesByConversation[convId] ?? [] : [];
      const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant');
      const answer = lastAssistant?.content?.trim() || '';
      setReplyPreview(answer);

      if (answer && !mutedRef.current) {
        setPhase('speaking');
        await speakText(answer, { language: spokenLang, rate: 1.0 });
      }
      if (!activeRef.current) return;

      if (continuousRef.current) {
        setPhase('idle');
        loopTimerRef.current = setTimeout(() => {
          if (activeRef.current) {
            void runVoiceCycle();
          }
        }, 350);
      } else {
        setPhase('idle');
      }
    } catch (err) {
      if (!activeRef.current) return;
      setPhase('error');
      setErrMsg(err instanceof Error ? err.message : 'Voice session error');
    }
  }, [lang, sendMessage, spokenLang]);

  useEffect(() => {
    if (open) {
      activeRef.current = true;
      void runVoiceCycle();
    } else {
      activeRef.current = false;
      if (loopTimerRef.current) {
        clearTimeout(loopTimerRef.current);
        loopTimerRef.current = null;
      }
      stopSpeaking();
      setPhase('idle');
    }
    return () => {
      activeRef.current = false;
      if (loopTimerRef.current) {
        clearTimeout(loopTimerRef.current);
        loopTimerRef.current = null;
      }
      stopSpeaking();
    };
  }, [open, runVoiceCycle]);

  if (!open) return null;

  const statusText = (() => {
    if (phase === 'listening') return lang === 'ar' ? 'أستمع إليك الآن... تكلّم' : 'Listening... Speak now';
    if (phase === 'thinking' || isGenerating)
      return lang === 'ar' ? 'جارٍ التفكير وتوليد الرد...' : 'Thinking & generating...';
    if (phase === 'speaking') return lang === 'ar' ? 'يتحدث الذكاء الاصطناعي...' : 'Speaking response...';
    if (phase === 'error') return errMsg || (lang === 'ar' ? 'حدث خطأ صوتي' : 'Voice error');
    return lang === 'ar' ? 'اضغط على الميكروفون للتحدث مجدداً' : 'Tap microphone to speak again';
  })();

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-slate-950 px-6 py-10 text-white">
      <div className="flex w-full max-w-md items-center justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-teal-400">
            {lang === 'ar' ? 'محادثة صوتية بدون استخدام اليدين' : 'Hands-Free Voice Mode'}
          </div>
          <div className="mt-0.5 text-sm font-medium text-slate-300 truncate max-w-[230px]">
            {currentModelName}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setContinuousLoop((v) => !v)}
            className={`min-h-[40px] rounded-full px-3 text-xs font-semibold transition ${
              continuousLoop
                ? 'bg-teal-700 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {continuousLoop
              ? lang === 'ar'
                ? 'تلقائي مستمر'
                : 'Auto Loop'
              : lang === 'ar'
                ? 'يدوي'
                : 'Manual'}
          </button>
          <button
            type="button"
            onClick={() => {
              if (muted) {
                setMuted(false);
              } else {
                stopSpeaking();
                setMuted(true);
              }
            }}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-slate-800 text-slate-200 hover:bg-slate-700"
            aria-label="Toggle Mute"
          >
            {muted ? <VolumeX className="h-5 w-5 text-rose-400" /> : <Volume2 className="h-5 w-5 text-teal-400" />}
          </button>
        </div>
      </div>

      {/* Animated Center Mascot */}
      <div className="flex flex-col items-center text-center">
        <div
          className={`relative flex h-40 w-40 items-center justify-center rounded-full border-2 transition-all ${
            phase === 'listening'
              ? 'animate-pulse border-teal-400 bg-teal-500/20 shadow-2xl'
              : phase === 'speaking'
                ? 'animate-pulse border-blue-400 bg-blue-500/20 shadow-2xl'
                : 'border-slate-700 bg-slate-900'
          }`}
        >
          <AetherMascot size={88} />
        </div>

        <p className="mt-6 text-base font-semibold text-white">{statusText}</p>

        {transcript && (
          <div className="mt-4 max-w-sm rounded-2xl border border-slate-800 bg-slate-900/90 px-4 py-2.5 text-xs text-slate-300">
            <span className="font-semibold text-teal-400">{lang === 'ar' ? 'أنت: ' : 'You: '}</span>
            {transcript}
          </div>
        )}

        {replyPreview && (
          <div className="mt-2 max-h-32 max-w-sm overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-2.5 text-xs leading-relaxed text-slate-200">
            {replyPreview.slice(0, 320)}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center gap-5">
        <button
          type="button"
          onClick={() => {
            stopSpeaking();
            if (isGenerating) stopGeneration();
            void runVoiceCycle();
          }}
          className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-teal-600 text-white shadow-lg transition hover:bg-teal-500"
          aria-label="Speak"
        >
          <Mic className="h-7 w-7" />
        </button>

        <button
          type="button"
          onClick={() => {
            stopSpeaking();
            if (isGenerating) stopGeneration();
            onClose();
          }}
          className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg transition hover:bg-rose-500"
          aria-label="End Voice Chat"
        >
          <PhoneOff className="h-7 w-7" />
        </button>
      </div>
    </div>
  );
}
