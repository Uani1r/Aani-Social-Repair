/**
 * الإبلاغ عن رسالة: التحقق من الهدف في القاعدة قبل استدعاء RPC.
 *
 * سجل الإنتاج (2026-12-04 19:09:05 UTC) أظهر aani_report_message يعيد 403
 * «Message is unavailable to this user» دون تسجيل البلاغ. الدالة ترفض أي معرّف
 * لا يوجد في public.messages أو لا يكون المستخدم الحالي طرفه المستلم.
 *
 * معرّف الرسالة المعروض يأتي من مسارات متعددة (تحميل الخيط، الدفعات الأقدم،
 * لقطات Realtime، وكاش الخيط المحلي). أي معرّف فيها قد يشير إلى صف حُذف أو
 * أخفاه المستخدم أو لم يعد للطرفين، فلا يُرسل إلى الخادم كما هو. هنا يُعاد جلب
 * الصف بمعرّفه من القاعدة، ويُتحقق من الطرفين، ويُمرَّر المعرّف الذي أعادته
 * القاعدة نفسها — لا معرّف بديل ولا تخمين.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** سبب رفض الهدف بعد التحقق من القاعدة (رسالة عربية واحدة واضحة). */
export const MESSAGE_REPORT_REFRESH_MESSAGE =
  'الرسالة لم تعد متاحة لهذا الحساب. حدّث المحادثة وحاول مرة أخرى.';

export const MESSAGE_REPORT_OWN_MESSAGE =
  'لا يمكن الإبلاغ عن رسائلك. اختر رسالة واردة من الطرف الآخر.';

/** نص قيد الترحيل يظهر فقط عندما تكون الدالة غير موجودة فعلاً. */
export const MESSAGE_REPORT_MIGRATION_MESSAGE =
  'تعذر الإرسال: دالة الإبلاغ عن الرسائل غير موجودة في قاعدة البيانات. طبّق تحديث تفاعلات الرسائل.';

export const MESSAGE_REPORT_GENERIC_MESSAGE =
  'تعذر إرسال البلاغ. تحقق من الاتصال وحاول مرة أخرى.';

export type MessageReportTargetFailure = 'invalid-id' | 'missing' | 'own' | 'not-recipient' | 'unavailable';

export type MessageReportTargetResult =
  | { ok: true; messageId: string }
  | { ok: false; reason: MessageReportTargetFailure; message: string };

interface ReportMessageRow {
  id: string;
  sender_id: string;
  recipient_id: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** يقبل الصف من الخادم فقط: المعرّفات نصّية غير فارغة. */
function normalizeReportMessageRow(value: unknown): ReportMessageRow | null {
  if (!isRecord(value)) return null;
  const { id, sender_id, recipient_id } = value;
  if (typeof id !== 'string' || typeof sender_id !== 'string' || typeof recipient_id !== 'string') return null;
  if (!UUID_PATTERN.test(id) || !UUID_PATTERN.test(sender_id) || !UUID_PATTERN.test(recipient_id)) return null;
  return { id, sender_id, recipient_id };
}

/**
 * يجلب صف الرسالة ويعيد معرّفه الموثوق فقط عندما يكون:
 * موجوداً، ومرسلها ليس المستخدم الحالي، ومستلمها هو المستخدم الحالي.
 */
export async function resolveMessageReportTarget(
  client: SupabaseClient,
  messageId: string,
  currentUserId: string | null,
): Promise<MessageReportTargetResult> {
  if (!currentUserId || !UUID_PATTERN.test(messageId)) {
    return { ok: false, reason: 'invalid-id', message: MESSAGE_REPORT_REFRESH_MESSAGE };
  }

  const { data, error } = await client
    .from('messages')
    .select('id, sender_id, recipient_id')
    .eq('id', messageId)
    .maybeSingle();

  if (error) {
    return { ok: false, reason: 'unavailable', message: MESSAGE_REPORT_REFRESH_MESSAGE };
  }
  const row = normalizeReportMessageRow(data);
  if (!row) {
    return { ok: false, reason: 'missing', message: MESSAGE_REPORT_REFRESH_MESSAGE };
  }
  if (row.sender_id === currentUserId) {
    return { ok: false, reason: 'own', message: MESSAGE_REPORT_OWN_MESSAGE };
  }
  if (row.recipient_id !== currentUserId) {
    return { ok: false, reason: 'not-recipient', message: MESSAGE_REPORT_REFRESH_MESSAGE };
  }
  return { ok: true, messageId: row.id };
}

/** الدالة غير موجودة فقط (PGRST202/42883) تعني قيد ترحيل، لا رفض بلاغ. */
function isMissingReportFunction(error: unknown): boolean {
  if (!isRecord(error)) return false;
  const code = typeof error.code === 'string' ? error.code : '';
  if (code === 'PGRST202' || code === '42883') return true;
  const message = typeof error.message === 'string' ? error.message : '';
  return /could not find the function|function .* does not exist/i.test(message);
}

/** نص خطأ الإبلاغ: رفض 403 ليس قيد ترحيل، ولا يُعرض قيد ترحيل إلا لغياب الدالة. */
export function messageReportErrorMessage(error: unknown): string {
  if (isMissingReportFunction(error)) return MESSAGE_REPORT_MIGRATION_MESSAGE;
  if (!isRecord(error)) return MESSAGE_REPORT_GENERIC_MESSAGE;
  const code = typeof error.code === 'string' ? error.code : '';
  const message = typeof error.message === 'string' ? error.message : '';
  if (code === '42501' || code === '403' || /unavailable to this user/i.test(message)) {
    return MESSAGE_REPORT_REFRESH_MESSAGE;
  }
  return MESSAGE_REPORT_GENERIC_MESSAGE;
}

export type MessageReportSubmitOutcome =
  | { status: 'sent' }
  | { status: 'duplicate' }
  | { status: 'rejected'; reason: MessageReportTargetFailure; message: string }
  | { status: 'error'; message: string };

/**
 * مسار الإبلاغ الكامل: تحقق من الهدف في القاعدة، ثم RPC بالمعرّف الموثوق.
 * لا يُستدعى RPC إن فشل التحقق، والتكرار 23505 يبقى «سبق الإبلاغ» بلا بلاغ ثانٍ.
 */
export async function submitMessageReport(
  client: SupabaseClient,
  params: { messageId: string; currentUserId: string | null; details: string },
): Promise<MessageReportSubmitOutcome> {
  const target = await resolveMessageReportTarget(client, params.messageId, params.currentUserId);
  if (!target.ok) {
    return { status: 'rejected', reason: target.reason, message: target.message };
  }

  const { error } = await client.rpc('aani_report_message', {
    p_message_id: target.messageId,
    p_details: params.details,
  });
  if (!error) return { status: 'sent' };
  const code = isRecord(error) && typeof error.code === 'string' ? error.code : '';
  if (code === '23505') return { status: 'duplicate' };
  return { status: 'error', message: messageReportErrorMessage(error) };
}
