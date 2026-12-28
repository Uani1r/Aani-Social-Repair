/**
 * تسلسل حفظ جلسة المكالمة وقبولها — منطق نقي قابل للاختبار بلا React ولا شبكة.
 *
 * القواعد:
 *   * لا إشارة عرض ولا إشعار مكالمة قبل نجاح حفظ جلسة خادمية صحيحة مطابقة.
 *   * فشل حفظ الجلسة يوقف مسار المكالمة (onSessionFailed) بلا إرسال شيء.
 *   * قبول المكالمة نتيجة صريحة: نجاح بصف accepted، أو سبب رفض معروف؛ لا يُرسل
 *     الجواب ولا يُعلن القبول إن فشل الـRPC.
 */

import type { CallSessionRow, CallSessionMode } from './callSessions';
import { parseCallSession } from './callSessions';

export type AcceptCallSessionResult =
  | { ok: true; session: CallSessionRow }
  | { ok: false; reason: 'not_found' | 'unauthorized' | 'network' | 'invalid' };

export type CreateSessionExpectation = {
  callId: string;
  callerId: string;
  recipientId: string;
  mode: CallSessionMode;
};

/** تحويل صف RPC الإنشاء والتحقق من أنه الجلسة الصحيحة المطلوبة فعلاً. */
export function verifyCreatedCallSession(
  data: unknown,
  expected: CreateSessionExpectation,
): CallSessionRow | null {
  const row = Array.isArray(data) ? data[0] : data;
  const session = parseCallSession(row);
  if (!session) return null;
  if (session.call_id !== expected.callId) return null;
  if (session.caller_id !== expected.callerId) return null;
  if (session.recipient_id !== expected.recipientId) return null;
  if (session.mode !== expected.mode) return null;
  if (session.status !== 'ringing') return null;
  if (!session.offer) return null;
  return session;
}

export type RpcResult = {
  data?: unknown;
  error?: { code?: string; message?: string } | null;
};

export type CommitOutgoingCallDeps = {
  createSession: () => Promise<CallSessionRow | null>;
  isActive: () => boolean;
  sendOffer: () => Promise<void>;
  /** اختياري: أحداث المكالمة تُسجَّل في notification_outbox من الخادم. */
  sendNotification?: () => Promise<void>;
  onSessionFailed: () => void;
  onCancelled: () => void;
};

/**
 * المسار الصادر: حفظ الجلسة أولاً، ثم التحقق من بقاء المكالمة، ثم إشارة
 * العرض، ثم إشعار المكالمة. أي فشل في الحفظ ينادي onSessionFailed ولا يرسل.
 */
export async function commitOutgoingCall(deps: CommitOutgoingCallDeps): Promise<boolean> {
  const session = await deps.createSession();
  if (!deps.isActive()) {
    deps.onCancelled();
    return false;
  }
  if (!session) {
    deps.onSessionFailed();
    return false;
  }
  await deps.sendOffer();
  if (!deps.isActive()) return false;
  if (deps.sendNotification) await deps.sendNotification();
  return true;
}

function acceptErrorReason(error: { code?: string; message?: string } | null | undefined): 'not_found' | 'unauthorized' | 'network' {
  const code = error?.code || '';
  if (code === 'P0002') return 'not_found';
  if (code === '42501') return 'unauthorized';
  return 'network';
}

/**
 * تنفيذ RPC القبول وتصنيف النتيجة. لا يعيد null أبداً: الفشل يعود { ok:false }
 * بسببه الصريح، والصف غير الصالح `invalid`، والصف المنتهي (missed/declined/...)
 * يعود ok:true مع حالته ليعرضها المتصل صراحةً.
 */
export async function performAcceptCallSession(
  rpc: (params: { p_call_id: string; p_answer: { type: 'answer'; sdp: string } }) => Promise<RpcResult>,
  callId: string,
  answer: RTCSessionDescriptionInit,
): Promise<AcceptCallSessionResult> {
  try {
    const result = await rpc({
      p_call_id: callId,
      p_answer: { type: 'answer', sdp: answer.sdp || '' },
    });
    if (result?.error) {
      return { ok: false, reason: acceptErrorReason(result.error) };
    }
    const row = Array.isArray(result?.data) ? result.data[0] : result?.data;
    const session = parseCallSession(row);
    if (!session || session.call_id !== callId) {
      return { ok: false, reason: 'invalid' };
    }
    return { ok: true, session };
  } catch {
    return { ok: false, reason: 'network' };
  }
}

/**
 * هل يُرسل الجواب إلى الطرف الآخر؟ فقط بعد نجاح الخادم وحالته accepted.
 */
export function acceptOutcomeTerminalStatus(
  outcome: AcceptCallSessionResult,
): 'declined' | 'busy' | 'no-answer' | 'ended' | null {
  if (!outcome.ok || outcome.session.status === 'accepted' || outcome.session.status === 'ringing') return null;
  const map: Record<string, 'declined' | 'busy' | 'no-answer' | 'ended'> = {
    declined: 'declined',
    busy: 'busy',
    missed: 'no-answer',
    ended: 'ended',
  };
  return map[outcome.session.status] || 'ended';
}
