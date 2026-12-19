import type { AppLanguage } from '@/src/types';

export interface ParsedErrorInfo {
  code?: number;
  status?: string;
  message: string;
  retrySeconds?: number;
  model?: string;
  quotaLimit?: string;
}

function tryJsonParse(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function parseDurationToSeconds(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const plainSec = /^(\d+(?:\.\d+)?)s$/i.exec(trimmed);
  if (plainSec) return Math.ceil(Number(plainSec[1]));

  let total = 0;
  let matched = false;
  const h = /(\d+(?:\.\d+)?)h/i.exec(trimmed);
  const m = /(\d+(?:\.\d+)?)m(?!s)/i.exec(trimmed);
  const s = /(\d+(?:\.\d+)?)s/i.exec(trimmed);
  if (h) {
    total += Number(h[1]) * 3600;
    matched = true;
  }
  if (m) {
    total += Number(m[1]) * 60;
    matched = true;
  }
  if (s) {
    total += Number(s[1]);
    matched = true;
  }
  return matched ? Math.ceil(total) : undefined;
}

function formatArabicDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} ثانية`;
  const mins = Math.floor(seconds / 60);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs > 0) {
    return remMins > 0 ? `${hrs} ساعة و${remMins} دقيقة` : `${hrs} ساعة`;
  }
  return `${mins} دقيقة`;
}

function formatEnglishDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs > 0) {
    return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  }
  return `${mins}m`;
}

export function unwrapNestedError(raw: unknown): ParsedErrorInfo {
  if (raw instanceof Error) {
    return unwrapNestedError(raw.message);
  }
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as Record<string, unknown>;
    if (obj.error) {
      const inner = unwrapNestedError(obj.error);
      return {
        code: typeof obj.code === 'number' ? obj.code : inner.code,
        status: typeof obj.status === 'string' ? obj.status : inner.status,
        message: inner.message,
        retrySeconds: inner.retrySeconds,
        model: inner.model,
        quotaLimit: inner.quotaLimit,
      };
    }
    const msgStr = typeof obj.message === 'string' ? obj.message : JSON.stringify(obj);
    const parsedInner = typeof obj.message === 'string' ? tryJsonParse(msgStr) : null;
    if (parsedInner) {
      const inner = unwrapNestedError(parsedInner);
      return {
        code: typeof obj.code === 'number' ? obj.code : inner.code,
        status: typeof obj.status === 'string' ? obj.status : inner.status,
        message: inner.message,
        retrySeconds: inner.retrySeconds,
        model: inner.model,
        quotaLimit: inner.quotaLimit,
      };
    }
    let retrySeconds: number | undefined;
    let model: string | undefined;
    let quotaLimit: string | undefined;
    if (Array.isArray(obj.details)) {
      for (const detail of obj.details) {
        if (typeof detail === 'object' && detail !== null) {
          const d = detail as Record<string, unknown>;
          if (typeof d.retryDelay === 'string') {
            retrySeconds = parseDurationToSeconds(d.retryDelay);
          }
          if (Array.isArray(d.violations)) {
            for (const v of d.violations) {
              if (typeof v === 'object' && v !== null) {
                const viol = v as Record<string, unknown>;
                if (typeof viol.quotaValue === 'string') quotaLimit = viol.quotaValue;
                const dims = viol.quotaDimensions as Record<string, unknown> | undefined;
                if (dims && typeof dims.model === 'string') model = dims.model;
              }
            }
          }
        }
      }
    }
    if (!retrySeconds) {
      const retryMatch = /retry in\s+([0-9hms.]+)/i.exec(msgStr);
      if (retryMatch) retrySeconds = parseDurationToSeconds(retryMatch[1]);
    }
    return {
      code: typeof obj.code === 'number' ? obj.code : undefined,
      status: typeof obj.status === 'string' ? obj.status : undefined,
      message: msgStr,
      retrySeconds,
      model,
      quotaLimit,
    };
  }

  const text = String(raw ?? '').trim();
  const parsed = tryJsonParse(text);
  if (parsed) {
    return unwrapNestedError(parsed);
  }

  const retryMatch = /retry in\s+([0-9hms.]+)/i.exec(text) || /"retryDelay"\s*:\s*"([^"]+)"/i.exec(text);
  const codeMatch = /"code"\s*:\s*(\d{3})/.exec(text);
  const modelMatch = /"model"\s*:\s*"([^"]+)"/i.exec(text) || /model:\s*([a-z0-9._-]+)/i.exec(text);

  return {
    code: codeMatch ? Number(codeMatch[1]) : undefined,
    message: text,
    retrySeconds: retryMatch ? parseDurationToSeconds(retryMatch[1]) : undefined,
    model: modelMatch?.[1],
  };
}

function containsArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

/**
 * Converts ANY raw technical/JSON/HTTP error into clean, natural user-facing prose
 * in Arabic (when lang === 'ar') or plain English (when lang === 'en').
 * Never returns raw JSON blobs, stack traces, or cryptic programmer codes.
 */
export function formatUserErrorMessage(
  rawError: unknown,
  lang: AppLanguage = 'ar',
  errorCodeHint?: string
): string {
  const info = unwrapNestedError(rawError);
  const combinedLower = `${info.message} ${info.status ?? ''} ${errorCodeHint ?? ''}`.toLowerCase();

  // 1. Quota / Rate limit (429 / RESOURCE_EXHAUSTED)
  if (
    errorCodeHint === 'QUOTA_EXCEEDED' ||
    info.code === 429 ||
    combinedLower.includes('resource_exhausted') ||
    combinedLower.includes('quota') ||
    combinedLower.includes('too many requests') ||
    combinedLower.includes('rate limit') ||
    combinedLower.includes('insufficient_quota')
  ) {
    if (lang === 'ar') {
      const waitPart = info.retrySeconds
        ? ` يمكنك المحاولة مرة أخرى بعد ${formatArabicDuration(info.retrySeconds)}،`
        : '';
      const modelPart = info.model ? ` للنموذج (${info.model})` : '';
      return `تم بلوغ الحد الأقصى المسموح به لعدد الطلبات${modelPart}.${waitPart} أو يمكنك التبديل إلى نموذج آخر مثل Gemini 3.5 Flash Lite أو إضافة مفتاح API بديل من صفحة مفاتيح API.`;
    }
    const waitEn = info.retrySeconds ? ` Retry in ${formatEnglishDuration(info.retrySeconds)},` : '';
    return `API quota limit reached${info.model ? ` for ${info.model}` : ''}.${waitEn} or switch to another model or add another API key.`;
  }

  // 2. Invalid / Missing API Key (401 / 403)
  if (
    errorCodeHint === 'INVALID_KEY' ||
    info.code === 401 ||
    info.code === 403 ||
    combinedLower.includes('api_key_invalid') ||
    combinedLower.includes('invalid api key') ||
    combinedLower.includes('incorrect api key') ||
    combinedLower.includes('no gemini api key') ||
    combinedLower.includes('no grok') ||
    combinedLower.includes('unauthorized') ||
    combinedLower.includes('permission_denied') ||
    combinedLower.includes('api key is required')
  ) {
    return lang === 'ar'
      ? 'مفتاح API غير صالح أو مفقود أو لا يملك الصلاحية. يرجى إضافة مفتاح صحيح أو التحقق منه في صفحة مفاتيح API.'
      : 'API key is missing, invalid, or lacks permission. Please verify your key in the API Keys page.';
  }

  // 3. Aborted / Cancelled
  if (
    errorCodeHint === 'ABORTED' ||
    combinedLower.includes('abort') ||
    combinedLower.includes('cancelled') ||
    combinedLower.includes('canceled')
  ) {
    return lang === 'ar' ? 'تم إيقاف العملية بناءً على طلبك.' : 'Operation was stopped.';
  }

  // 4. Network / Offline / Timeout
  if (
    errorCodeHint === 'NETWORK' ||
    combinedLower.includes('failed to fetch') ||
    combinedLower.includes('networkerror') ||
    combinedLower.includes('network error') ||
    combinedLower.includes('econnrefused') ||
    combinedLower.includes('enotfound') ||
    combinedLower.includes('etimedout') ||
    combinedLower.includes('err_internet_disconnected') ||
    combinedLower.includes('timed out') ||
    combinedLower.includes('timeout')
  ) {
    return lang === 'ar'
      ? 'تعذر الاتصال بالخادم أو بالإنترنت حالياً. يرجى التأكد من استقرار الشبكة ثم إعادة المحاولة.'
      : 'Unable to reach the server or internet. Please check your connection and try again.';
  }

  // 5. Server busy / Overloaded (500/502/503/504)
  if (
    info.code === 500 ||
    info.code === 502 ||
    info.code === 503 ||
    info.code === 504 ||
    combinedLower.includes('overloaded') ||
    combinedLower.includes('unavailable') ||
    combinedLower.includes('internal error') ||
    combinedLower.includes('bad gateway')
  ) {
    return lang === 'ar'
      ? 'خادم الذكاء الاصطناعي يواجه ضغطاً مؤقتاً حالياً. يرجى الانتظار قليلاً ثم إعادة المحاولة.'
      : 'The AI service is temporarily busy. Please wait a moment and try again.';
  }

  // 6. Bad Request / Unsupported Model
  if (
    errorCodeHint === 'BAD_REQUEST' ||
    info.code === 400 ||
    info.code === 404 ||
    combinedLower.includes('model not found') ||
    combinedLower.includes('is not found for api version')
  ) {
    return lang === 'ar'
      ? 'تعذر تنفيذ الطلب لأن النموذج المحدد غير متاح أو صيغة البيانات غير مدعومة.'
      : 'Request could not be completed because the selected model is unavailable or the request format is unsupported.';
  }

  // 7. File / Archive / Browser Safety Guards
  if (
    combinedLower.includes('security_bomb') ||
    combinedLower.includes('zip bomb') ||
    combinedLower.includes('80 mb') ||
    combinedLower.includes('compression ratio') ||
    combinedLower.includes('maxoutputlength')
  ) {
    return lang === 'ar'
      ? 'تم إيقاف فتح الملف المضغوط لحماية الجهاز لأنه يتجاوز الحد المسموح للحجم أو نسبة الضغط.'
      : 'Archive opening was blocked for safety because it exceeds the allowed size or compression ratio.';
  }

  if (
    combinedLower.includes('security_traversal') ||
    combinedLower.includes('path traversal') ||
    combinedLower.includes('unsafe path')
  ) {
    return lang === 'ar'
      ? 'تم رفض الأرشيف لاحتوائه على مسارات ملفات غير آمنة خارج مجلد الاستخراج.'
      : 'Archive was rejected because it contains unsafe file paths outside the target folder.';
  }

  if (
    combinedLower.includes('blocked url scheme') ||
    combinedLower.includes('blocked restricted internal host') ||
    combinedLower.includes('blocked non-public ip') ||
    combinedLower.includes('blocked private/loopback')
  ) {
    return lang === 'ar'
      ? 'تم منع فتح هذا الرابط لأسباب أمنية (يُسمح فقط بروابط الإنترنت العامة HTTP/HTTPS).'
      : 'Access to this URL was blocked for security reasons (only public HTTP/HTTPS URLs are permitted).';
  }

  if (combinedLower.includes('chromium runtime is not available')) {
    return lang === 'ar'
      ? 'متصفح الويب التفاعلي غير متاح في بيئة التشغيل الحالية.'
      : 'Interactive web browser runtime is not available in the current environment.';
  }

  if (combinedLower.includes('download failed') || combinedLower.includes('exceeds 50 mb')) {
    return lang === 'ar'
      ? 'تعذر تنزيل الملف المطلوب أو أن حجمه يتجاوز الحد الأقصى المسموح به (50 ميجابايت).'
      : 'Could not download the requested file or it exceeds the 50 MB size limit.';
  }

  // 7b. Local llama.cpp / WASM / Android SAF / Voice Runtime Errors
  if (
    combinedLower.includes('out of memory') ||
    combinedLower.includes('cannot allocate') ||
    combinedLower.includes('std::bad_alloc') ||
    combinedLower.includes('memory access out of bounds') ||
    /\boom\b/.test(combinedLower)
  ) {
    return lang === 'ar'
      ? 'نفدت ذاكرة RAM المتاحة لتشغيل النموذج المحلي. جرّب تقليل حجم السياق (n_ctx = 1024) أو اختيار نموذج أصغر (Q4_K_M / 0.5B–1.5B) أو التفعيل عبر وضع CPU الآمن.'
      : 'Ran out of RAM while loading the local model. Try lowering context size (n_ctx = 1024), using a smaller GGUF (Q4_K_M), or retrying Safe CPU mode.';
  }

  if (combinedLower.includes('saf_permission_revoked') || combinedLower.includes('saf_read_failed')) {
    return lang === 'ar'
      ? 'انتهت صلاحية الوصول إلى ملف النموذج على الهاتف (Android SAF). اضغط على "اختر الملف للتحميل" لإعادة ربط ملف .gguf.'
      : 'Access permission to the local GGUF file expired. Please re-select the .gguf file to re-link it.';
  }

  if (combinedLower.includes('bigger than 4gb') || combinedLower.includes('4 جيجابايت')) {
    return lang === 'ar'
      ? 'يتجاوز حجم الملف 4 جيجابايت للملف الواحد في محرك WASM. استخدم نموذجاً مقسماً (split GGUF) أو حجماً أصغر.'
      : 'This single GGUF file exceeds the 4 GB WASM limit. Please use a split GGUF model or a smaller quantization.';
  }

  if (combinedLower.includes('already initialized')) {
    return lang === 'ar'
      ? 'محرك التشغيل المحلي كان قيد التهيئة. تم إعادة ضبطه؛ يرجى الضغط على تحميل مرة أخرى.'
      : 'The local llama.cpp runtime was already initialized. It has been reset; please try loading again.';
  }

  if (
    combinedLower.includes('failed to load model') ||
    combinedLower.includes('unknown model architecture') ||
    combinedLower.includes('invalid magic') ||
    combinedLower.includes('not a gguf') ||
    combinedLower.includes('failed to fetch wasm') ||
    combinedLower.includes('does not contain the js code') ||
    combinedLower.includes('version_mismatch') ||
    combinedLower.includes('does not match the expected version')
  ) {
    const detailMatch = /\(([^()]{4,220})\)\s*$/.exec(info.message.trim());
    const nativeDetail = detailMatch?.[1]?.trim();
    if (lang === 'ar') {
      const base =
        'تعذر تحميل ملف GGUF عبر llama.cpp (تأكد من اكتمال الملف، توافق المعمارية، وكفاية الذاكرة؛ أو جرّب وضع CPU الآمن).';
      return nativeDetail ? `${base} — السبب: ${nativeDetail}` : base;
    }
    const baseEn =
      'Failed to load this GGUF file with llama.cpp. Ensure the file is complete and compatible, or try Safe CPU mode.';
    return nativeDetail ? `${baseEn} — Cause: ${nativeDetail}` : baseEn;
  }

  if (
    combinedLower.includes('record_audio') ||
    combinedLower.includes('speech recognition') ||
    combinedLower.includes('microphone')
  ) {
    return lang === 'ar'
      ? 'تعذر تشغيل التعرف الصوتي؛ تأكد من منح صلاحية الميكروفون للتطبيق وتوفر خدمة الصوت على الجهاز.'
      : 'Voice recognition could not start. Please verify microphone permission and device speech services.';
  }

  // 8. If already cleanly written in Arabic without raw JSON braces, return it
  if (
    lang === 'ar' &&
    containsArabic(info.message) &&
    !info.message.includes('{') &&
    !info.message.includes('}')
  ) {
    return info.message;
  }

  if (lang === 'ar') {
    return 'حدث خطأ غير متوقع أثناء تنفيذ الطلب. يرجى المحاولة مرة أخرى أو التحقق من إعدادات الاتصال والمفتاح.';
  }

  if (info.message && !info.message.startsWith('{') && info.message.length < 220) {
    return info.message;
  }
  return 'An unexpected error occurred while processing your request. Please try again.';
}
