import type { AppLanguage, AppTask } from '@/src/types';

export interface TaskKindDescriptor {
  kind: AppTask['kind'];
  titleAr: string;
  titleEn: string;
  defaultStepsAr: string[];
  defaultStepsEn: string[];
  cancellableByDefault: boolean;
}

const REGISTRY: Record<AppTask['kind'], TaskKindDescriptor> = {
  api_request: {
    kind: 'api_request',
    titleAr: 'طلب ذكاء اصطناعي',
    titleEn: 'AI Model Request',
    defaultStepsAr: ['تجهيز السياق', 'الاتصال بالمزود وتلقي البث', 'حفظ النتيجة'],
    defaultStepsEn: ['Prepare context', 'Stream provider response', 'Persist reply'],
    cancellableByDefault: true,
  },
  file_analysis: {
    kind: 'file_analysis',
    titleAr: 'تحليل واستخراج ملف',
    titleEn: 'File Analysis',
    defaultStepsAr: ['قراءة الملف', 'استخراج النص والبنية', 'حفظ في المكتبة'],
    defaultStepsEn: ['Read file', 'Extract text & structure', 'Save to library'],
    cancellableByDefault: false,
  },
  archive_extract: {
    kind: 'archive_extract',
    titleAr: 'فك واستعراض أرشيف',
    titleEn: 'Archive Extraction',
    defaultStepsAr: ['فحص الأمان والبنية', 'استخراج المحتوى', 'حفظ الملف'],
    defaultStepsEn: ['Security & structure scan', 'Extract entry', 'Save output'],
    cancellableByDefault: false,
  },
  file_create: {
    kind: 'file_create',
    titleAr: 'إنشاء ملف قابل للتنزيل',
    titleEn: 'Create Output File',
    defaultStepsAr: ['بناء المحتوى والصيغة', 'حفظ وتجهيز رابط التنزيل'],
    defaultStepsEn: ['Build output format', 'Store downloadable artifact'],
    cancellableByDefault: false,
  },
  web_browse: {
    kind: 'web_browse',
    titleAr: 'تصفح الويب التفاعلي',
    titleEn: 'Interactive Web Browser',
    defaultStepsAr: ['فتح المتصفح بأمان', 'تنفيذ التفاعل', 'تلخيص النتيجة'],
    defaultStepsEn: ['Open safe browser session', 'Execute interaction', 'Capture result'],
    cancellableByDefault: true,
  },
  cluster_discover: {
    kind: 'cluster_discover',
    titleAr: 'اكتشاف أجهزة الشبكة',
    titleEn: 'Device Discovery',
    defaultStepsAr: ['فحص الشبكة المحلية', 'تحديث قائمة الأجهزة'],
    defaultStepsEn: ['Probe local network', 'Update discovered devices'],
    cancellableByDefault: false,
  },
  cluster_connect: {
    kind: 'cluster_connect',
    titleAr: 'اتصال ومصادقة جهاز',
    titleEn: 'Device Pairing & Connect',
    defaultStepsAr: ['التحقق من الموافقة والرمز', 'تأسيس الجلسة المشفرة', 'مزامنة الموارد'],
    defaultStepsEn: ['Verify consent & pairing code', 'Establish authenticated session', 'Sync telemetry'],
    cancellableByDefault: true,
  },
  cluster_task: {
    kind: 'cluster_task',
    titleAr: 'مهمة موزعة على جهاز مساعد',
    titleEn: 'Distributed Worker Task',
    defaultStepsAr: ['إرسال المهمة للجهاز', 'التنفيذ على Worker', 'استلام النتيجة'],
    defaultStepsEn: ['Dispatch to worker', 'Execute on remote worker', 'Collect output'],
    cancellableByDefault: true,
  },
  model_process: {
    kind: 'model_process',
    titleAr: 'معالجة النموذج',
    titleEn: 'Model Processing',
    defaultStepsAr: ['معالجة الإدخال', 'توليد الاستجابة'],
    defaultStepsEn: ['Process input', 'Generate response'],
    cancellableByDefault: true,
  },
};

export function getTaskKindDescriptor(kind: AppTask['kind']): TaskKindDescriptor {
  return REGISTRY[kind];
}

export function getTaskKindLabel(kind: AppTask['kind'], lang: AppLanguage): string {
  const item = REGISTRY[kind];
  return lang === 'ar' ? item.titleAr : item.titleEn;
}
