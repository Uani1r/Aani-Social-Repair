/**
 * التحقق من مرفقات الدعم في العميل (نفس قواعد الخادم) — الخادم يبقى الفيصل.
 * الأنواع المسموحة فقط: JPEG/PNG/WebP/PDF/DOC/DOCX/TXT/XLS/XLSX/CSV، بلا ZIP
 * ولا HTML/JavaScript ولا ملفات تنفيذية، والحد الأقصى 5MB.
 */

export const SUPPORT_MAX_FILE_BYTES = 5 * 1024 * 1024;

export const SUPPORT_ALLOWED_MIME_EXTENSIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
  'application/msword': ['doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'text/plain': ['txt'],
  'application/vnd.ms-excel': ['xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'text/csv': ['csv'],
});

export const SUPPORT_ALLOWED_EXTENSIONS: ReadonlySet<string> = new Set(
  Object.values(SUPPORT_ALLOWED_MIME_EXTENSIONS).flat(),
);

export const SUPPORT_ACCEPT_ATTRIBUTE = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.pdf',
  '.doc',
  '.docx',
  '.txt',
  '.xls',
  '.xlsx',
  '.csv',
].join(',');

export function supportFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

export type SupportFileValidation =
  | { ok: true; extension: string; mimeType: string }
  | { ok: false; error: string };

export function validateSupportFile(file: { name: string; type: string; size: number }): SupportFileValidation {
  const extension = supportFileExtension(String(file.name || ''));
  const mimeType = String(file.type || '').split(';')[0]?.trim().toLowerCase() || '';
  if (!extension || !SUPPORT_ALLOWED_EXTENSIONS.has(extension)) {
    return { ok: false, error: 'نوع الملف غير مسموح. المسموح: JPEG وPNG وWebP وPDF وDOC وDOCX وTXT وXLS وXLSX وCSV.' };
  }
  const allowedForMime = SUPPORT_ALLOWED_MIME_EXTENSIONS[mimeType];
  if (!allowedForMime || !allowedForMime.includes(extension)) {
    return { ok: false, error: 'نوع الملف لا يطابق امتداده.' };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'الملف فارغ.' };
  }
  if (file.size > SUPPORT_MAX_FILE_BYTES) {
    return { ok: false, error: 'حجم الملف يتجاوز الحد الأقصى 5MB.' };
  }
  return { ok: true, extension, mimeType };
}

export function supportFileSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isImageMime(mimeType: string): boolean {
  return /^image\/(jpeg|png|webp)$/i.test(mimeType);
}

let idempotencyCounter = 0;

/** مفتاح Idempotency عشوائي قوي لكل إرسال (يمنع تكرار الرسالة عند إعادة المحاولة). */
export function newIdempotencyKey(): string {
  idempotencyCounter += 1;
  const cryptoApi = typeof globalThis !== 'undefined'
    ? (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
    : undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  return `support-${Date.now().toString(36)}-${idempotencyCounter.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
