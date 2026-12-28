/**
 * مرشحات ICE للمكالمة على العميل: مفاتيح المقارنة ومنع التكرار وترتيب الخادم.
 *
 * المرشحات تبقى تُرسل لحظياً عبر Broadcast (المسار السريع)، لكن كل مرشح يُحفظ
 * أيضاً في جدول خادمي (public.call_ice_candidates) مرتبط بـcall_id وصاحبه، فيُقرأ
 * كاملاً عند قبول المستلم للمكالمة أو عند وصول الإجابة للمتصل. هذا يعيد المرشحات
 * التي أُرسلت أثناء إغلاق تطبيق المستلم، ولا يخلط مرشحات مكالمة بأخرى.
 *
 * كل ما هنا نقي وقابل للاختبار بلا شبكة ولا WebRTC.
 */

import type { CallSessionMode } from './callSessions';

export type StoredIceCandidate = {
  call_id: string;
  sender_id: string;
  candidate: RTCIceCandidateInit;
  renegotiate: boolean;
  seq: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** مفتاح ثابت للمرشح: يمنع تكرار إضافته من Broadcast ومن قراءة الخادم. */
export function iceCandidateKey(candidate: RTCIceCandidateInit | null | undefined): string {
  if (!candidate || typeof candidate.candidate !== 'string' || !candidate.candidate) return '';
  const sdpMid = typeof candidate.sdpMid === 'string' ? candidate.sdpMid : '';
  const sdpMLineIndex = typeof candidate.sdpMLineIndex === 'number' ? candidate.sdpMLineIndex : '';
  const usernameFragment = typeof candidate.usernameFragment === 'string' ? candidate.usernameFragment : '';
  return `${sdpMid}|${sdpMLineIndex}|${usernameFragment}|${candidate.candidate.trim()}`;
}

/** هل المرشح صالح للتطبيق؟ (نص غير فارغ بطول معقول). */
export function isValidIceCandidate(value: unknown): value is RTCIceCandidateInit {
  if (!isRecord(value)) return false;
  if (typeof value.candidate !== 'string') return false;
  const text = value.candidate.trim();
  if (!text || text.length > 4096) return false;
  if (value.sdpMid !== undefined && value.sdpMid !== null && typeof value.sdpMid !== 'string') return false;
  if (value.sdpMLineIndex !== undefined && value.sdpMLineIndex !== null && typeof value.sdpMLineIndex !== 'number') return false;
  return true;
}

/**
 * تحويل صفوف RPC `aani_list_call_ice_candidates` إلى قائمة نظيفة لمكالمة واحدة
 * وللمرسل الطرف الآخر وحده: صف لمكالمة أخرى أو لمستخدم غير مشارك أو مرشح مشوه
 * يُسقط، والتكرار يُدمج، والترتيب كما حفظه الخادم (seq تصاعدي).
 */
export function parseStoredIceCandidates(
  rows: unknown,
  options: { callId: string; remoteUserId: string },
): StoredIceCandidate[] {
  const callId = typeof options.callId === 'string' ? options.callId.trim() : '';
  const remoteUserId = typeof options.remoteUserId === 'string' ? options.remoteUserId.trim() : '';
  if (!callId || !remoteUserId || !Array.isArray(rows)) return [];
  const parsed: StoredIceCandidate[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const rowCallId = typeof row.call_id === 'string' ? row.call_id.trim() : '';
    const senderId = typeof row.sender_id === 'string' ? row.sender_id.trim() : '';
    if (rowCallId !== callId || senderId !== remoteUserId) continue;
    if (!isValidIceCandidate(row.candidate)) continue;
    const key = iceCandidateKey(row.candidate);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const seq = Number(row.seq);
    parsed.push({
      call_id: callId,
      sender_id: senderId,
      candidate: {
        candidate: row.candidate.candidate!.trim(),
        ...(typeof row.candidate.sdpMid === 'string' ? { sdpMid: row.candidate.sdpMid } : {}),
        ...(typeof row.candidate.sdpMLineIndex === 'number' ? { sdpMLineIndex: row.candidate.sdpMLineIndex } : {}),
        ...(typeof row.candidate.usernameFragment === 'string' ? { usernameFragment: row.candidate.usernameFragment } : {}),
      },
      renegotiate: row.renegotiate === true,
      seq: Number.isFinite(seq) ? seq : Number.MAX_SAFE_INTEGER,
    });
  }
  parsed.sort((left, right) => left.seq - right.seq);
  return parsed;
}

/**
 * هل يُطبَّق المرشح الآن أو يُؤجَّل؟ مرشح إعادة التفاوض لا يُطبَّق قبل أن يكون
 * الطرفان في جولة التفاوض الجديدة، ومرشح المكالمة العادية يُطبَّق بعد وصف
 * الطرف البعيد فقط.
 */
export function shouldApplyIceCandidateNow(input: {
  hasRemoteDescription: boolean;
  renegotiate: boolean;
  renegotiationReady: boolean;
}): boolean {
  if (!input.hasRemoteDescription) return false;
  if (input.renegotiate) return input.renegotiationReady;
  return true;
}

/** نوع جلسة صالح للتفاوض عند حفظ مرشح (ringing أو accepted فقط). */
export function canStoreIceCandidateForStatus(status: string, mode: CallSessionMode | string): boolean {
  if (mode !== 'audio' && mode !== 'video') return false;
  return status === 'ringing' || status === 'accepted';
}
