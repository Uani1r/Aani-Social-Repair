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

/** مفتاح ثابت للمرشح مع تمييز جولة إعادة التفاوض: يمنع تكرار الإضافة داخل الجولة نفسها ويسمح بالمرشح نفسه في جولة جديدة. */
export function iceCandidateKey(
  candidate: RTCIceCandidateInit | null | undefined,
  renegotiate = false,
): string {
  if (!candidate || typeof candidate.candidate !== 'string' || !candidate.candidate) return '';
  const sdpMid = typeof candidate.sdpMid === 'string' ? candidate.sdpMid : '';
  const sdpMLineIndex = typeof candidate.sdpMLineIndex === 'number' ? candidate.sdpMLineIndex : '';
  const usernameFragment = typeof candidate.usernameFragment === 'string' ? candidate.usernameFragment : '';
  return `${renegotiate ? '1' : '0'}|${sdpMid}|${sdpMLineIndex}|${usernameFragment}|${candidate.candidate.trim()}`;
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
    const renegotiate = row.renegotiate === true;
    const key = iceCandidateKey(row.candidate, renegotiate);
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
      renegotiate,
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

export type IceAddStatus = 'inserted' | 'duplicate' | 'inactive' | 'unauthorized' | 'invalid';

/** تفسير نتيجة RPC aani_add_call_ice_candidate حالةً صريحة لا boolean غامض. */
export function parseIceAddStatus(data: unknown): IceAddStatus {
  if (data === true) return 'inserted';
  if (data === false) return 'duplicate';
  const text = typeof data === 'string' ? data.trim().toLowerCase() : '';
  if (text === 'inserted' || text === 'duplicate' || text === 'inactive' || text === 'unauthorized') {
    return text;
  }
  return 'invalid';
}

export type IcePersistResult = IceAddStatus | 'queued' | 'error';

type IceQueueItem = { candidate: RTCIceCandidateInit; renegotiate: boolean };

/**
 * طابور حفظ مرشحات ICE على الخادم:
 *   * قبل جهوزية جلسة المكالمة يُحجز المرشح محلياً (queued) ولا يُعتبر محفوظاً.
 *   * لا يُحذف من الطابور إلا بعد أن يؤكد الخادم inserted/duplicate/inactive.
 *   * فشل RPC يُبقي المرشح لإعادة المحاولة، والمكرر لا يُضاف مرتين.
 *   * الطابور مفصول بـcall_id فلا تختلط مرشحات مكالمتين.
 */
export function createIceCandidateStore(
  add: (callId: string, candidate: RTCIceCandidateInit, renegotiate: boolean) => Promise<unknown>,
  maxPerCall = 128,
) {
  const pending = new Map<string, IceQueueItem[]>();
  const inFlight = new Map<string, Promise<unknown>>();

  function enqueue(callId: string, item: IceQueueItem): void {
    const queued = pending.get(callId) || [];
    const key = iceCandidateKey(item.candidate, item.renegotiate);
    if (!key) return;
    if (queued.length >= maxPerCall
      || queued.some(existing => iceCandidateKey(existing.candidate, existing.renegotiate) === key)) return;
    pending.set(callId, [...queued, item]);
  }

  async function save(callId: string, item: IceQueueItem): Promise<IceAddStatus | 'error'> {
    try {
      const status = parseIceAddStatus(await add(callId, item.candidate, item.renegotiate));
      if (status === 'invalid') return 'error';
      return status;
    } catch {
      return 'error';
    }
  }

  return {
    hasPending(callId: string): boolean {
      return (pending.get(callId) || []).length > 0;
    },
    pendingCount(callId: string): number {
      return (pending.get(callId) || []).length;
    },
    /** حفظ مرشح: يُنتظر رد الخادم إن كانت الجلسة جاهزة، وإلا يُحجز. */
    async persist(
      callId: string,
      candidate: RTCIceCandidateInit,
      renegotiate: boolean,
      sessionReady: boolean,
    ): Promise<IcePersistResult> {
      if (!callId || !isValidIceCandidate(candidate)) return 'error';
      const item = { candidate, renegotiate };
      if (!sessionReady) {
        enqueue(callId, item);
        if (!pending.get(callId)?.some(existing =>
          iceCandidateKey(existing.candidate, existing.renegotiate) === iceCandidateKey(candidate, renegotiate))) {
          return 'error';
        }
        return 'queued';
      }
      const status = await save(callId, item);
      if (status === 'error') enqueue(callId, item);
      return status;
    },
    /** إرسال المرشحات المحجوزة بالترتيب؛ يبقى الفاشل في الطابور لإعادة المحاولة. */
    async flush(callId: string): Promise<boolean> {
      const previous = inFlight.get(callId);
      if (previous) await previous.catch(() => undefined);
      const run = (async () => {
        let allSaved = true;
        while (true) {
          const queued = pending.get(callId) || [];
          if (queued.length === 0) break;
          const item = queued[0];
          const status = await save(callId, item);
          if (status === 'error') {
            allSaved = false;
            break;
          }
          const latest = pending.get(callId) || [];
          const key = iceCandidateKey(item.candidate, item.renegotiate);
          const remaining = latest.filter(existing =>
            iceCandidateKey(existing.candidate, existing.renegotiate) !== key);
          if (remaining.length === 0) pending.delete(callId);
          else pending.set(callId, remaining);
        }
        return allSaved;
      })();
      inFlight.set(callId, run);
      try {
        return await run;
      } finally {
        if (inFlight.get(callId) === run) inFlight.delete(callId);
      }
    },
    discard(callId: string): void {
      pending.delete(callId);
    },
  };
}
