/**
 * عرض مرفق الطعن في لوحة الإدارة — منطق خالص يُختبر وحده (بلا React ولا DOM).
 *
 * المرفق يصل من `aani_admin_appeal_attachments` بمسار في حاوية خاصة ونوعه
 * (mime). هنا يُحدَّد **كيف يُعرض** لا كيف يُقرأ:
 *   * صورة (PNG/JPG/JPEG/WEBP) ⇒ «عرض الصورة» داخل التطبيق في نافذة كبيرة.
 *   * مستند (PDF/DOC/DOCX) أو نوع غير معروف ⇒ «عرض المرفق» بعرض تمرير.
 *   * النوع المعلن من الخادم هو الفيصل؛ والامتداد بديل فقط حين يغيب النوع.
 *
 * حدود التكبير تبقى صغيرة (1×..4×) حتى تبقى الصورة واضحة على الهاتف ولا
 * تُصغَّر إلى ما لا يُقرأ.
 */

export const APPEAL_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const;
export const APPEAL_IMAGE_MIN_ZOOM = 1;
export const APPEAL_IMAGE_MAX_ZOOM = 4;
export const APPEAL_IMAGE_ZOOM_STEP = 0.5;

/** الملف الذي يصل من الخادم: مساره ونوعه وحجمه (كلها اختيارية عدا المسار). */
export interface AppealAttachmentFileLike {
  path: string;
  mime?: string | null;
  size?: number | null;
}

function fileExtension(path: string | null | undefined): string {
  const match = /\.([A-Za-z0-9]+)$/.exec(path ?? '');
  return match ? match[1].toLowerCase() : '';
}

/**
 * صورة؟ النوع المعلن أولاً (`image/*`)، وإن كان نوعاً آخر فليس صورة (PDF وغيره)
 * — لا يُحاول عرض مستند داخل <img>. وإن غاب النوع يُقرأ الامتداد وحده.
 */
export function isImageAppealAttachmentFile(
  attachment: AppealAttachmentFileLike | null | undefined,
): boolean {
  if (!attachment) return false;
  const mime = (attachment.mime ?? '').trim().toLowerCase();
  if (mime) return mime.startsWith('image/');
  return (APPEAL_IMAGE_EXTENSIONS as readonly string[]).includes(fileExtension(attachment.path));
}

/** نص الزر: «عرض الصورة» للصورة و«عرض المرفق» للمستند. */
export function appealAttachmentActionLabel(
  attachment: AppealAttachmentFileLike | null | undefined,
): string {
  return isImageAppealAttachmentFile(attachment) ? 'عرض الصورة' : 'عرض المرفق';
}

/** اسم الملف وحده (بلا مجلد المستخدم) — للعرض المختصر، لا مسار التخزين. */
export function appealAttachmentFileName(
  attachment: AppealAttachmentFileLike | null | undefined,
): string {
  const path = attachment?.path ?? '';
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name || 'مرفق';
}

/** حدّ التكبير ضمن [1×..4×] وبخطوة 0.5 (قيمة غير صالحة ⇒ الحد الأدنى). */
export function clampAppealImageZoom(value: number): number {
  if (!Number.isFinite(value)) return APPEAL_IMAGE_MIN_ZOOM;
  const stepped = Math.round(value / APPEAL_IMAGE_ZOOM_STEP) * APPEAL_IMAGE_ZOOM_STEP;
  const bounded = Math.min(APPEAL_IMAGE_MAX_ZOOM, Math.max(APPEAL_IMAGE_MIN_ZOOM, stepped));
  return Number(bounded.toFixed(2));
}

/** التكبير أو التصغير خطوة واحدة من الحجم الحالي. */
export function nextAppealImageZoom(current: number, direction: 1 | -1): number {
  return clampAppealImageZoom(clampAppealImageZoom(current) + direction * APPEAL_IMAGE_ZOOM_STEP);
}
