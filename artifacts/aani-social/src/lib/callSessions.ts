/**
 * سجل جلسات المكالمات على العميل (call_sessions).
 *
 * الخادم هو مصدر الحقيقة لحالة المكالمة: صف واحد لكل مكالمة يحمل المتصل
 * والمستلم والنوع والحالة وبيانات التفاوض (offer/answer) ووقت انتهاء الرنين.
 * Broadcast في Realtime يبقى مسار الإشارة السريع، لكن السجل هو ما تستعيد منه
 * الواجهة المكالمة عندما يكون التطبيق مغلقاً أو في الخلفية أو أُعيد تشغيله.
 *
 * كل ما هنا نقي وقابل للاختبار بلا شبكة ولا React: تحويل الصف، فحص الصلاحية،
 * وقواعد القبول والرفض والانتهاء. الحالات محددة: ringing / accepted / declined /
 * busy / missed / ended، وringing-ack دليل وصول الرنين فقط ولا يعني القبول.
 */

export type CallSessionStatus = 'ringing' | 'accepted' | 'declined' | 'busy' | 'missed' | 'ended';
export type CallSessionMode = 'audio' | 'video';

export type CallSessionRow = {
  call_id: string;
  caller_id: string;
  recipient_id: string;
  mode: CallSessionMode;
  status: CallSessionStatus;
  offer: { type: 'offer'; sdp: string } | null;
  answer: { type: 'answer'; sdp: string } | null;
  caller_name: string | null;
  caller_username: string | null;
  caller_avatar_url: string | null;
  /** وقت انتهاء صلاحية الرنين (ISO). بعده لا تُقبل المكالمة. */
  ringing_expires_at: string;
  ringing_ack_at: string | null;
  accepted_at: string | null;
  ended_at: string | null;
  ended_reason: string | null;
  created_at: string;
};

/** مدة رنين المكالمة الواردة قبل اعتبارها فائتة (تطابق الخادم). */
export const CALL_RING_TIMEOUT_SECONDS = 45;

const SESSION_STATUSES: readonly CallSessionStatus[] = [
  'ringing',
  'accepted',
  'declined',
  'busy',
  'missed',
  'ended',
];

/** الحالات المنتهية: لا تُقبل بعدها المكالمة ولا تتغير. */
export const CALL_TERMINAL_STATUSES: readonly CallSessionStatus[] = ['declined', 'busy', 'missed', 'ended'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function nullableText(value: unknown, max: number): string | null {
  const value_ = text(value);
  return value_ ? value_.slice(0, max) : null;
}

function isoOrNull(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function parseDescription(
  value: unknown,
  kind: 'offer',
): { type: 'offer'; sdp: string } | null;
function parseDescription(
  value: unknown,
  kind: 'answer',
): { type: 'answer'; sdp: string } | null;
function parseDescription(
  value: unknown,
  kind: 'offer' | 'answer',
): { type: 'offer'; sdp: string } | { type: 'answer'; sdp: string } | null {
  if (!isRecord(value)) return null;
  const sdp = typeof value.sdp === 'string' ? value.sdp : '';
  if (!sdp || sdp.length > 200_000) return null;
  return kind === 'offer' ? { type: 'offer', sdp } : { type: 'answer', sdp };
}

/**
 * تحويل صف `call_sessions` القادم من PostgREST/RPC إلى شكل موثوق، أو null إن
 * كان ناقصاً أو غير صالح. لا يُخترع أي حقل: ما لا يصح يُسقط الصف كاملاً.
 */
export function parseCallSession(value: unknown): CallSessionRow | null {
  if (!isRecord(value)) return null;
  const callId = text(value.call_id);
  const callerId = text(value.caller_id);
  const recipientId = text(value.recipient_id);
  const mode = text(value.mode);
  const status = text(value.status);
  const createdAt = isoOrNull(value.created_at);
  const ringingExpiresAt = isoOrNull(value.ringing_expires_at);
  if (!callId || callId.length > 160) return null;
  if (!callerId || !recipientId || callerId === recipientId) return null;
  if (mode !== 'audio' && mode !== 'video') return null;
  if (!SESSION_STATUSES.includes(status as CallSessionStatus)) return null;
  if (!createdAt || !ringingExpiresAt) return null;

  return {
    call_id: callId,
    caller_id: callerId,
    recipient_id: recipientId,
    mode,
    status: status as CallSessionStatus,
    offer: parseDescription(value.offer, 'offer'),
    answer: parseDescription(value.answer, 'answer'),
    caller_name: nullableText(value.caller_name, 80),
    caller_username: nullableText(value.caller_username, 40),
    caller_avatar_url: nullableText(value.caller_avatar_url, 2048),
    ringing_expires_at: ringingExpiresAt,
    ringing_ack_at: isoOrNull(value.ringing_ack_at),
    accepted_at: isoOrNull(value.accepted_at),
    ended_at: isoOrNull(value.ended_at),
    ended_reason: nullableText(value.ended_reason, 120),
    created_at: createdAt,
  };
}

/** توقيت انتهاء صلاحية الرنين (ms). */
export function callRingDeadline(session: Pick<CallSessionRow, 'ringing_expires_at'>): number {
  const parsed = Date.parse(session.ringing_expires_at);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** هل انتهت صلاحية الرنين في هذه اللحظة؟ */
export function isRingExpired(
  session: Pick<CallSessionRow, 'status' | 'ringing_expires_at'>,
  now: number = Date.now(),
): boolean {
  return session.status === 'ringing' && callRingDeadline(session) <= now;
}

/**
 * هل تصلح الجلسة لعرض واجهة مكالمة واردة للمستخدم الحالي الآن؟
 * تشترط: المستخدم هو المستلم، الحالة ringing، الرنين لم ينتهِ، وبيانات
 * التفاوض (offer) موجودة فعلاً — بلا offer لا يمكن إنشاء اتصال WebRTC.
 */
export function isIncomingCallUsable(
  session: CallSessionRow | null | undefined,
  userId: string,
  now: number = Date.now(),
): session is CallSessionRow {
  if (!session || !userId) return false;
  if (session.recipient_id !== userId) return false;
  if (session.status !== 'ringing') return false;
  if (callRingDeadline(session) <= now) return false;
  return Boolean(session.offer);
}

/**
 * هل يمكن للمستخدم الحالي قبول هذه الجلسة الآن؟ (الصلاحية والقبول معاً).
 * مستخدم غير المستلم لا يقبل أبداً، والمكالمة المنتهية أو المرفوضة أو المنتهية
 * صلاحيتها لا تُقبل.
 */
export function canAcceptCallSession(
  session: CallSessionRow | null | undefined,
  userId: string,
  now: number = Date.now(),
): boolean {
  if (!session || !userId) return false;
  if (session.recipient_id !== userId) return false;
  if (session.status !== 'ringing') return false;
  return callRingDeadline(session) > now;
}

/** نتيجة المكالمة المنتهية كما يعرضها التطبيق. */
export type CallSessionOutcome = 'completed' | 'declined' | 'busy' | 'missed' | 'ended';

/** تحويل حالة السجل المنتهية إلى نتيجة العرض/السجل. */
export function callSessionOutcome(status: CallSessionStatus): CallSessionOutcome | null {
  if (status === 'declined') return 'declined';
  if (status === 'busy') return 'busy';
  if (status === 'missed') return 'missed';
  if (status === 'ended') return 'ended';
  if (status === 'accepted') return 'completed';
  return null;
}

/**
 * حالة المكالمة على الطرفين: هل يجب على العميل عرضها كمكالمة نشطة الآن؟
 * المقبولة تبقى نشطة حتى تُنهى، والرنين النشط يبقى نشطاً حتى انتهاء صلاحيته.
 */
export function isSessionLive(
  session: Pick<CallSessionRow, 'status' | 'ringing_expires_at'>,
  now: number = Date.now(),
): boolean {
  if (session.status === 'accepted') return true;
  if (session.status === 'ringing') return callRingDeadline(session) > now;
  return false;
}

/**
 * هل يجب استبدال واجهة المكالمة الحالية بواجهة هذه الجلسة؟ يمنع تكرار الواجهة
 * نفسها عند وصول إشعارات أو أحداث متعددة للمكالمة نفسها.
 */
export function shouldPresentIncomingCall(
  session: CallSessionRow | null | undefined,
  activeCallId: string | null,
  userId: string,
  now: number = Date.now(),
): boolean {
  if (!isIncomingCallUsable(session, userId, now)) return false;
  return !activeCallId || activeCallId !== session.call_id;
}

/** معرّف المكالمة فقط إن كانت الجلسة تخص المستخدم الحالي (مشاركاً كان أو مستلماً). */
export function sessionBelongsToUser(
  session: CallSessionRow | null | undefined,
  userId: string,
): boolean {
  if (!session || !userId) return false;
  return session.caller_id === userId || session.recipient_id === userId;
}

/** واجهة عرض جلسة قديمة (انتهت على الخادم) مقابل واجهة مفتوحة حالياً. */
export function terminalStatusForSession(
  session: CallSessionRow,
): 'declined' | 'no-answer' | 'busy' | 'ended' | null {
  if (session.status === 'declined') return 'declined';
  if (session.status === 'busy') return 'busy';
  if (session.status === 'missed') return 'no-answer';
  if (session.status === 'ended') return 'ended';
  return null;
}
