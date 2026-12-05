/**
 * سياسة بلاغ المشكلة — منطق خالص يُستخدم في شاشة الدعم ويُختبر وحده.
 *
 * الحدود نفسها مطبقة خادمياً في الترحيل 20280105000000:
 *   * الوصف: 5 أحرف على الأقل و2000 كحد أقصى بعد trim.
 *   * الصورة اختيارية في حاوية خاصة `problem-reports` (5MB؛ JPEG/PNG/WebP)،
 *     ومسارها `<userId>/<file>` داخل مجلد صاحب البلاغ وحده.
 *   * الضغط من جهة العميل قبل الرفع: أقصى ضلع 1600px، هدف ≤1.5MB،
 *     والشفافية محفوظة (WebP، وPNG بديل عند غياب ترميز WebP).
 *
 * لا يقرأ الشبكة ولا Supabase ولا يقرر قبول البلاغ: الإرسال في ProfilePage،
 * والقرار الخادمي وحده.
 */

/** الحاوية الخاصة التي أُنشئت في الترحيل (قبل تطبيقه لا وجود لها على الخادم). */
export const PROBLEM_REPORT_BUCKET = 'problem-reports';
/** حد الحجم في الحاوية نفسها (5MB) — يُفحص قبل الرفع، والخادم يعيد الفحص. */
export const PROBLEM_REPORT_MAX_BYTES = 5 * 1024 * 1024;
/** هدف الضغط: 1.5MB للضلع الأطول 1600px، بعد تجاوزه تُخفض الجودة والأبعاد. */
export const PROBLEM_REPORT_TARGET_BYTES = 1.5 * 1024 * 1024;
export const PROBLEM_REPORT_MAX_SIDE = 1600;
/** إعداد الضغط المركزي في mediaCompressor (مسار الصور الوحيد في المشروع). */
export const PROBLEM_REPORT_IMAGE_PRESET = 'problemReportImage';
export const PROBLEM_REPORT_DESCRIPTION_MIN = 5;
export const PROBLEM_REPORT_DESCRIPTION_MAX = 2000;
/** صلاحية رابط العرض الموقّع للصورة في لوحة الإدارة (ثوانٍ). */
export const PROBLEM_REPORT_SIGNED_URL_SECONDS = 60;

export type ProblemReportImageFormat = 'jpeg' | 'png' | 'webp';

export interface ProblemReportFileLike {
  name: string;
  type: string;
  size: number;
}

export const PROBLEM_REPORT_MESSAGES = {
  authRequired: 'يلزم تسجيل الدخول لإرسال بلاغ.',
  descriptionTooShort: `اكتب وصفاً للمشكلة (${PROBLEM_REPORT_DESCRIPTION_MIN} أحرف على الأقل).`,
  descriptionTooLong: `الوصف أطول من ${PROBLEM_REPORT_DESCRIPTION_MAX} حرفاً.`,
  imagePathInvalid: 'مسار الصورة لا يخصّ حسابك؛ لم يُرسل البلاغ.',
  imageUnsupported: 'صيغة الصورة غير مدعومة؛ استخدم صورة JPEG أو PNG أو WebP (وصور الكاميرا تُحوَّل تلقائياً).',
  imageEmpty: 'الملف المختار فارغ؛ اختر صورة أخرى.',
  imageTooLarge: 'حجم الصورة أكبر من 5 ميغابايت؛ اختر صورة أصغر.',
  imageTooLargeAfterProcessing: 'بقيت الصورة أكبر من 5 ميغابايت بعد التصغير؛ اختر صورة أصغر.',
  imagePrepareFailed: 'تعذّر تجهيز الصورة؛ اختر صورة أخرى أو أرسل البلاغ بلا صورة.',
  uploadFailed: 'تعذّر رفع الصورة؛ لم يُرسل البلاغ. أعد المحاولة أو أرسل بلا صورة.',
  saveFailed: 'تعذّر إرسال البلاغ؛ أعد المحاولة.',
  saveUnavailable:
    'خدمة البلاغات غير مهيّأة على الخادم؛ لم يُحفظ البلاغ. يلزم تطبيق ترحيل '
    + '20280105000000_aani_problem_reports.sql على Supabase (الجدول والدالة والحاوية).',
  saveAuth: 'الجلسة لا تسمح بالإرسال؛ سجّل الدخول ثم أعد المحاولة.',
  sent: 'أُرسل البلاغ، وحالته الآن: جديد.',
  duplicate: 'أُرسل هذا البلاغ؛ غيّر الوصف لإرسال بلاغ جديد.',
} as const;

const FORMAT_BY_MIME: Record<string, ProblemReportImageFormat> = {
  'image/jpeg': 'jpeg',
  // Safari وiOS يرسلان image/jpg لبعض ملفات .jpg — لا يُرفض لهذا السبب.
  'image/jpg': 'jpeg',
  'image/jpe': 'jpeg',
  'image/pjpeg': 'jpeg',
  'image/png': 'png',
  'image/apng': 'png',
  'image/webp': 'webp',
};

const FORMAT_BY_EXTENSION: Record<string, ProblemReportImageFormat> = {
  jpg: 'jpeg',
  jpeg: 'jpeg',
  jpe: 'jpeg',
  png: 'png',
  webp: 'webp',
};

/**
 * صيغة الصورة المقبولة في الحاوية (jpeg/png/webp) أو null لما يحتاج تحويلاً
 * (HEIC/HEIF من كاميرا iPhone، AVIF، GIF...) أو لما لا يمكن التحقق منه.
 * النوع الفارغ أو الثنائي العام (ملفات iPhone) يُقرأ من الامتداد وحده.
 */
export function problemReportImageFormat(
  type: string | undefined,
  name?: string,
): ProblemReportImageFormat | null {
  const mime = (type ?? '').toLowerCase().split(';', 1)[0].trim();
  const byMime = FORMAT_BY_MIME[mime];
  if (byMime) return byMime;

  const generic = !mime
    || /^(application\/(octet-stream|x-octet-stream)|binary\/octet-stream)$/.test(mime);
  if (!generic) return null;
  const extension = (/\.([A-Za-z0-9]+)$/.exec(name ?? '')?.[1] ?? '').toLowerCase();
  return FORMAT_BY_EXTENSION[extension] ?? null;
}

/** امتداد الملف الناتج — يطابق الصيغة الناتجة نفسها لا صيغة الأصل. */
export function problemReportImageExtension(format: ProblemReportImageFormat): 'jpg' | 'png' | 'webp' {
  if (format === 'png') return 'png';
  if (format === 'webp') return 'webp';
  return 'jpg';
}

/** نوع المحتوى الناتج — مطابق للامتداد والصيغة (الحاوية تفحص النوع). */
export function problemReportImageContentType(
  format: ProblemReportImageFormat,
): 'image/jpeg' | 'image/png' | 'image/webp' {
  if (format === 'png') return 'image/png';
  if (format === 'webp') return 'image/webp';
  return 'image/jpeg';
}

/** هل تحتاج الصورة معالجة؟ الصغيرة بصيغة مقبولة تُرفع كما هي بلا معالجة. */
export function needsProblemReportImageProcessing(file: ProblemReportFileLike): boolean {
  if (!problemReportImageFormat(file.type, file.name)) return true;
  return file.size > PROBLEM_REPORT_TARGET_BYTES;
}

export type ProblemReportImageRejectReason =
  | 'empty'
  | 'unsupported-type'
  | 'too-large'
  | 'too-large-after-processing'
  | 'processing-failed-and-original-invalid';

export type ProblemReportImageDecision =
  | { action: 'upload'; file: 'processed' | 'original'; format: ProblemReportImageFormat }
  | { action: 'reject'; reason: ProblemReportImageRejectReason };

/**
 * الملف الواحد الذي يُرفع فعلاً، أو سبب الرفض:
 *   * نجح التجهيز → الناتج وحده (ولا الأصل معه)، ما لم يكن الناتج أكبر من
 *     الأصل المطابق فيُرفع الأصغر.
 *   * فشل التجهيز → الأصل وحده، وبشرط صيغة الحاوية وحدّ 5MB؛ وإلا يُرفض
 *     بدل رفع ملف غير صالح أو وهمي.
 */
export function resolveProblemReportImage(input: {
  original: ProblemReportFileLike;
  processed?: ProblemReportFileLike | null;
  processingFailed?: boolean;
}): ProblemReportImageDecision {
  const originalFormat = problemReportImageFormat(input.original.type, input.original.name);
  const processed = input.processingFailed ? null : input.processed;
  const processedFormat = processed
    ? problemReportImageFormat(processed.type, processed.name)
    : null;

  if (processed && processedFormat) {
    if (processed.size > PROBLEM_REPORT_MAX_BYTES) {
      return { action: 'reject', reason: 'too-large-after-processing' };
    }
    if (processed.size <= 0) return { action: 'reject', reason: 'empty' };
    // ناتج أكبر من أصل مقبول ومطابق: يُرفع الأصغر لا الأسوأ.
    if (originalFormat && processed.size >= input.original.size) {
      return { action: 'upload', file: 'original', format: originalFormat };
    }
    return { action: 'upload', file: 'processed', format: processedFormat };
  }

  if (input.original.size <= 0) return { action: 'reject', reason: 'empty' };
  if (!originalFormat) {
    return { action: 'reject', reason: 'processing-failed-and-original-invalid' };
  }
  if (input.original.size > PROBLEM_REPORT_MAX_BYTES) {
    return { action: 'reject', reason: 'too-large' };
  }
  return { action: 'upload', file: 'original', format: originalFormat };
}

/** رسالة عربية واضحة لسبب رفض الصورة قبل الرفع (بلا تفاصيل تقنية). */
export function problemReportImageRejectionMessage(reason: ProblemReportImageRejectReason): string {
  switch (reason) {
    case 'empty':
      return PROBLEM_REPORT_MESSAGES.imageEmpty;
    case 'unsupported-type':
      return PROBLEM_REPORT_MESSAGES.imageUnsupported;
    case 'too-large':
      return PROBLEM_REPORT_MESSAGES.imageTooLarge;
    case 'too-large-after-processing':
      return PROBLEM_REPORT_MESSAGES.imageTooLargeAfterProcessing;
    default:
      return PROBLEM_REPORT_MESSAGES.imagePrepareFailed;
  }
}

/**
 * معرّف الملف بلا اعتماد على crypto.randomUUID (غائب في Safari قبل 15.4):
 * UUID v4 عند توفره، وإلا بايتات عشوائية، وإلا بديل بالوقت.
 */
export function newProblemReportImageId(): string {
  const cryptoApi = (globalThis as {
    crypto?: {
      randomUUID?: () => string;
      getRandomValues?: (array: Uint8Array) => Uint8Array;
    };
  }).crypto;

  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    try {
      return cryptoApi.randomUUID();
    } catch {
      /* يسقط إلى البديل أدناه */
    }
  }
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    try {
      const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6]! & 0x0f) | 0x40;
      bytes[8] = (bytes[8]! & 0x3f) | 0x80;
      const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    } catch {
      /* يسقط إلى البديل أدناه */
    }
  }
  const random = Math.random().toString(36).slice(2, 12);
  return `${Date.now().toString(36)}-${random}`;
}

/**
 * مسار الحاوية: `<userId>/<id>.<ext>` — مجلد صاحب البلاغ وحده، بلا مجلدات
 * متداخلة، ويطابق شرط الدالة الخادمية وسياسة RLS على المجلد الأول.
 */
export function buildProblemReportImagePath(
  userId: string,
  id: string,
  format: ProblemReportImageFormat,
): string {
  const safeUser = userId.trim().replace(/[^A-Za-z0-9-]/g, '');
  const safeId = id.replace(/[^A-Za-z0-9-]/g, '');
  return `${safeUser}/${safeId}.${problemReportImageExtension(format)}`;
}

/** هل المسار داخل مجلد صاحب البلاغ وحده؟ (نفس قيد الدالة الخادمية). */
export function isOwnedProblemReportImagePath(userId: string, path: string): boolean {
  const safeUser = userId.trim();
  if (!safeUser || !path) return false;
  const prefix = `${safeUser}/`;
  if (!path.startsWith(prefix)) return false;
  const rest = path.slice(prefix.length);
  return Boolean(rest) && !rest.includes('/');
}

export type ProblemReportPayload = {
  p_description: string;
  p_image_path: string | null;
};

export type ProblemReportPayloadRejection =
  | 'auth-required'
  | 'description-too-short'
  | 'description-too-long'
  | 'image-path-not-owned';

export type ProblemReportPayloadResult =
  | { ok: true; payload: ProblemReportPayload }
  | { ok: false; reason: ProblemReportPayloadRejection };

/**
 * حمولة الـRPC: الوصف بعد trim (5..2000) والمسار أو null — بلاغ بلا صورة
 * يرسل `p_image_path: null` ولا يستدعي التخزين إطلاقاً.
 */
export function buildProblemReportPayload(
  userId: string,
  description: string,
  imagePath: string | null,
): ProblemReportPayloadResult {
  if (!(userId ?? '').trim()) return { ok: false, reason: 'auth-required' };

  const text = (description ?? '').trim();
  if (text.length < PROBLEM_REPORT_DESCRIPTION_MIN) {
    return { ok: false, reason: 'description-too-short' };
  }
  if (text.length > PROBLEM_REPORT_DESCRIPTION_MAX) {
    return { ok: false, reason: 'description-too-long' };
  }

  const path = (imagePath ?? '').trim();
  if (path && !isOwnedProblemReportImagePath(userId, path)) {
    return { ok: false, reason: 'image-path-not-owned' };
  }

  return { ok: true, payload: { p_description: text, p_image_path: path || null } };
}

export type ProblemReportStage = 'description' | 'prepare' | 'upload' | 'save';

export interface ProblemReportStageErrorLike {
  message?: string | null;
  code?: string | null;
  status?: number | null;
}

/**
 * رسالة عربية تقول أين فشل الإرسال: الوصف، تجهيز الصورة، رفع الصورة، أو حفظ
 * البلاغ — مع تمييز الخدمة غير المطبّقة على الخادم والجلسة المنتهية.
 */
export function problemReportFailureMessage(
  stage: ProblemReportStage,
  error?: ProblemReportStageErrorLike | null,
): string {
  const detail = `${error?.code ?? ''} ${error?.message ?? ''}`;
  if (stage === 'save') {
    if (error?.status === 404
      || error?.code === 'PGRST202'
      || /could not find the function|schema cache|does not exist/i.test(detail)) {
      return PROBLEM_REPORT_MESSAGES.saveUnavailable;
    }
    if (error?.code === '42501' || /AANI_PROBLEM_REPORT_AUTH_REQUIRED|jwt/i.test(detail)) {
      return PROBLEM_REPORT_MESSAGES.saveAuth;
    }
    return PROBLEM_REPORT_MESSAGES.saveFailed;
  }
  if (stage === 'upload') {
    if (/bucket/i.test(detail) && /not found/i.test(detail)) {
      return `${PROBLEM_REPORT_MESSAGES.uploadFailed} (حاوية ${PROBLEM_REPORT_BUCKET} غير موجودة على الخادم.)`;
    }
    return PROBLEM_REPORT_MESSAGES.uploadFailed;
  }
  if (stage === 'prepare') return PROBLEM_REPORT_MESSAGES.imagePrepareFailed;
  if (error?.message === 'description-too-long') {
    return PROBLEM_REPORT_MESSAGES.descriptionTooLong;
  }
  return PROBLEM_REPORT_MESSAGES.descriptionTooShort;
}

/**
 * سطر تشخيص غير حساس للسجل التقني: المرحلة والرمز والحالة ورسالة الخادم
 * القصيرة فقط — بلا وصف البلاغ ولا اسم الصورة ولا أي محتوى.
 */
export function describeProblemReportDiagnostic(input: {
  stage: ProblemReportStage;
  code?: string | null;
  status?: number | null;
  message?: string | null;
}): string {
  const message = (input.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return [
    `stage=${input.stage}`,
    input.code ? `code=${input.code}` : '',
    input.status ? `status=${input.status}` : '',
    message ? `message=${message}` : '',
  ].filter(Boolean).join(' ');
}
