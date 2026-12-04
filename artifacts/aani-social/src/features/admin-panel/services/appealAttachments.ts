/**
 * مرفقات الطعون في Supabase Storage (bucket خاص).
 *
 * كل النداءات تمر بعميل اللوحة القابل للحقن (نفس مسار اختبارات المتصفح):
 *   * الرفع إلى `appeal-attachments` في مجلد صاحب الجلسة وحده (سياسة RLS).
 *   * العرض عبر رابط موقّع قصير الصلاحية، لا رابط عام.
 *
 * لا يُوضع أي مفتاح خدمة هنا: التخزين يتحقق من الجلسة وسياسات المجلد.
 */

import {
  APPEAL_ATTACHMENT_BUCKET,
  APPEAL_IMAGE_MAX_SIDE,
  APPEAL_IMAGE_MIN_QUALITY,
  APPEAL_IMAGE_QUALITY,
  APPEAL_SIGNED_URL_SECONDS,
  buildAppealAttachmentPath,
  chooseAppealAttachmentFile,
  isImageAppealAttachment,
  validateAppealAttachment,
} from './appealPolicy';
import { getAdminPanelSupabaseClient } from './client';
import { compressImage } from '@/utils/mediaCompressor';

export type AppealUploadResult =
  | { ok: true; path: string }
  | { ok: false; error: string };

/**
 * يضغط صورة الطعن إلى WebP (حد 1920px، جودة ~82%) **قبل** فحص الحد النهائي
 * (10MB)، فيستفيد الملف الكبير من الضغط. المستندات (PDF/DOC/DOCX) لا تُضغط.
 *
 * أي فشل في المتصفح (بلا canvas أو ذاكرة ممتلئة أو نتيجة أكبر) يُبقي الملف
 * الأصلي — فلا يُمنع الإرسال ولا يُرفع ملف أسوأ. النوع والامتداد يتبعان نتيجة
 * الضغط نفسها، ويُعاد فحص النوع والحجم على الملف الناتج.
 */
export async function prepareAppealAttachment(file: File): Promise<File> {
  const fileLike = { name: file.name, type: file.type, size: file.size };
  if (!isImageAppealAttachment(fileLike)) return file;

  try {
    const compressed = await compressImage(file, 'appealImage');
    return chooseAppealAttachmentFile(file, compressed);
  } catch {
    // فشل الضغط لا يمنع الطعن: يُرفع الملف الأصلي ويُفحص كالمعتاد.
    return file;
  }
}

function newRandomId(): string {
  const cryptoRef = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (cryptoRef && typeof cryptoRef.randomUUID === 'function') return cryptoRef.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * يرفع مرفق الطعن (صورة أو مستند PDF/DOC/DOCX) ويعيد مساره في التخزين.
 * يتحقق من النوع والحجم قبل الرفع، والخادم يعيد التحقق من بيانات الملف نفسها
 * عند تقديم الطعن.
 */
export async function uploadAppealAttachment(userId: string, file: File): Promise<AppealUploadResult> {
  if (!userId) return { ok: false, error: 'الجلسة غير متاحة؛ لم يُرفع الملف.' };

  const check = validateAppealAttachment({ name: file.name, type: file.type, size: file.size });
  if (!check.ok) return { ok: false, error: check.message };

  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل التخزين غير متاح؛ لم يُرفع الملف.' };

  const path = buildAppealAttachmentPath(userId, check.extension, newRandomId());
  try {
    const { error } = await supabase.storage
      .from(APPEAL_ATTACHMENT_BUCKET)
      .upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (error) return { ok: false, error: error.message || 'تعذّر رفع الملف.' };
    return { ok: true, path };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'تعذّر رفع الملف.' };
  }
}

/** رابط موقّع قصير الصلاحية للمرفق (للمستخدم صاحبه أو لمسؤول مخوّل). */
export async function appealAttachmentSignedUrl(
  path: string,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const supabase = getAdminPanelSupabaseClient();
  if (!supabase) return { ok: false, error: 'عميل التخزين غير متاح.' };
  if (!path) return { ok: false, error: 'لا يوجد مرفق لهذا الطعن.' };
  try {
    const { data, error } = await supabase.storage
      .from(APPEAL_ATTACHMENT_BUCKET)
      .createSignedUrl(path, APPEAL_SIGNED_URL_SECONDS);
    if (error || !data?.signedUrl) {
      return { ok: false, error: error?.message || 'تعذّر إنشاء رابط العرض.' };
    }
    return { ok: true, url: data.signedUrl };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'تعذّر إنشاء رابط العرض.' };
  }
}
