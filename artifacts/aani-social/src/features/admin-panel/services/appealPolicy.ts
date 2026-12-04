/**
 * سياسة الطعن — منطق خالص يُستخدم في شاشة التعطيل ويُختبر وحده.
 *
 * نفس الحدود مطبقة خادمياً في الترحيل 20271217000000:
 *   * النص: 5 أحرف على الأقل بعد إزالة المسافات.
 *   * المرفق: صورة (PNG/JPG/WEBP) أو مستند (PDF/DOC/DOCX) إلزامي، 10MB كحد أقصى.
 *   * المسار: معرّف المستخدم ثم اسم ملف آمن (بلا مجلدات أخرى).
 *
 * لا يقرأ الشبكة ولا Supabase، ولا يقرر قبول طعن: القرار الخادمي وحده.
 */

export const APPEAL_MIN_REASON_LENGTH = 5;
export const APPEAL_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const APPEAL_ATTACHMENT_BUCKET = 'appeal-attachments';
export const APPEAL_ATTACHMENT_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;
export const APPEAL_ATTACHMENT_EXTENSIONS = [
  'png', 'jpg', 'jpeg', 'webp', 'pdf', 'doc', 'docx',
] as const;
/** صلاحية رابط العرض الموقّع: قصيرة بقدر ما يكفي للعرض. */
export const APPEAL_SIGNED_URL_SECONDS = 120;

/**
 * حدود ضغط صور الطعون: WebP بجودة ~82% وحد أقصى 1920px للضلع الأطول، قبل فحص
 * الحد النهائي (10MB) حتى تستفيد الصور الكبيرة من الضغط. المستندات لا تُضغط.
 */
export const APPEAL_IMAGE_MAX_SIDE = 1920;
export const APPEAL_IMAGE_QUALITY = 0.82;
export const APPEAL_IMAGE_MIN_QUALITY = 0.6;

/**
 * الملف الذي يُرفع فعلاً: المضغوط إذا نجح وكان أصغر من الأصل، وإلا الأصل — فلا
 * يُرفع ملف أسوأ ولا يُفقد الملف عند فشل الضغط أو كبر نتيجته.
 */
export function chooseAppealAttachmentFile<T extends AppealFileLike>(
  original: T,
  compressed: T | null | undefined,
): T {
  if (!compressed) return original;
  if (!(compressed.size > 0)) return original;
  if (compressed.size >= original.size) return original;
  return compressed;
}

export const APPEAL_MESSAGES = {
  reasonTooShort: `اكتب سبباً من ${APPEAL_MIN_REASON_LENGTH} أحرف على الأقل.`,
  attachmentRequired: 'أرفق صورة أو مستنداً داعماً لطلبك.',
  attachmentType: 'الملفات المسموحة: PNG أو JPG أو WEBP أو PDF أو DOC أو DOCX فقط.',
  attachmentSize: 'حجم الملف يجب ألا يتجاوز 10 ميجابايت.',
  attachmentEmpty: 'الملف المختار فارغ؛ اختر ملفاً آخر.',
  pending: 'لديك طلب مفتوح قيد المراجعة؛ لا يمكن إرسال طلب جديد قبل حسمه.',
  generic: 'تعذّر إرسال الطلب. حاول مجدداً.',
} as const;

/** طول النص بعد إزالة كل المسافات — مطابق لدالة الخادم. */
export function appealReasonLength(value: string): number {
  return (value ?? '').replace(/\s/g, '').length;
}

export function validateAppealReason(value: string): { ok: true } | { ok: false; message: string } {
  if (appealReasonLength(value) < APPEAL_MIN_REASON_LENGTH) {
    return { ok: false, message: APPEAL_MESSAGES.reasonTooShort };
  }
  return { ok: true };
}

export interface AppealFileLike {
  name: string;
  type: string;
  size: number;
}

function fileExtension(name: string): string {
  const match = /\.([A-Za-z0-9]+)$/.exec(name ?? '');
  return match ? match[1].toLowerCase() : '';
}

/** صورة؟ (للمعاينة داخل الصفحة) — غيرها مستند يُعرض باسمه فقط. */
export function isImageAppealAttachment(file: AppealFileLike | null | undefined): boolean {
  if (!file) return false;
  return (file.type ?? '').toLowerCase().startsWith('image/');
}

/** تحقق محلي (تجربة استخدام فقط): الخادم يعيد التحقق من النوع والحجم. */
export function validateAppealAttachment(
  file: AppealFileLike | null | undefined,
): { ok: true; extension: string } | { ok: false; message: string } {
  if (!file) return { ok: false, message: APPEAL_MESSAGES.attachmentRequired };
  const extension = fileExtension(file.name);
  if (!(APPEAL_ATTACHMENT_EXTENSIONS as readonly string[]).includes(extension)) {
    return { ok: false, message: APPEAL_MESSAGES.attachmentType };
  }
  const mime = (file.type ?? '').toLowerCase();
  if (mime && !(APPEAL_ATTACHMENT_MIME_TYPES as readonly string[]).includes(mime)) {
    return { ok: false, message: APPEAL_MESSAGES.attachmentType };
  }
  if (file.size <= 0) return { ok: false, message: APPEAL_MESSAGES.attachmentEmpty };
  if (file.size > APPEAL_MAX_ATTACHMENT_BYTES) {
    return { ok: false, message: APPEAL_MESSAGES.attachmentSize };
  }
  return { ok: true, extension };
}

/**
 * مسار التخزين: `<userId>/<random>.<ext>` — يبدأ بمعرّف صاحبه وحده، ويطابق قيد
 * الخادم `^<uid>/[A-Za-z0-9._-]{1,120}$` وسياسة RLS على المجلد الأول.
 */
export function buildAppealAttachmentPath(
  userId: string,
  extension: string,
  randomId: string,
): string {
  const safeExtension = extension.toLowerCase().replace(/[^a-z0-9]/g, '');
  const safeId = randomId.replace(/[^A-Za-z0-9._-]/g, '');
  return `${userId}/${safeId}.${safeExtension}`;
}

export type AppealStatus = 'new' | 'under_review' | 'accepted' | 'rejected';

export const APPEAL_STATUS_LABEL: Record<string, string> = {
  new: 'جديد',
  under_review: 'قيد المراجعة',
  accepted: 'مقبول',
  rejected: 'مرفوض',
};

export function isOpenAppealStatus(status: string | null | undefined): boolean {
  return status === 'new' || status === 'under_review';
}

export interface AppealResultCopy {
  title: string;
  message: string;
  /** هل يعود الحساب إلى حالته الطبيعية؟ */
  restoresAccount: boolean;
}

/** نص نتيجة المراجعة — لا يخترع قراراً: يتبع الحالة المحفوظة في القاعدة. */
export function describeAppealResult(status: string | null | undefined, reviewNote?: string | null): AppealResultCopy {
  switch (status) {
    case 'accepted':
      return {
        title: 'تم قبول طلب المراجعة',
        message: 'أُلغي تعطيل حسابك، ويُفتح التطبيق تلقائياً خلال لحظات.',
        restoresAccount: true,
      };
    case 'rejected':
      return {
        title: 'تم رفض طلب المراجعة',
        message: reviewNote && reviewNote.trim()
          ? reviewNote.trim()
          : 'بقي التعطيل فعّالاً بعد مراجعة طلبك.',
        restoresAccount: false,
      };
    case 'under_review':
      return {
        title: 'طلبك قيد المراجعة',
        message: 'استُلم طلبك ويُراجعه فريق الإدارة.',
        restoresAccount: false,
      };
    default:
      return {
        title: 'طلبك قيد المراجعة',
        message: 'استُلم طلبك ويُراجعه فريق الإدارة.',
        restoresAccount: false,
      };
  }
}

/** تاريخ مختصر بالعربية لعرض وقت الإرسال/القرار. */
export function formatAppealDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
