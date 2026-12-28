import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canStoreIceCandidateForStatus,
  createIceCandidateStore,
  iceCandidateKey,
  isValidIceCandidate,
  parseIceAddStatus,
  parseStoredIceCandidates,
  shouldApplyIceCandidateNow,
} from './callIce';

const CALL = 'call-0001';
const PEER = 'user-peer';
const OTHER = 'user-other';

test('مفتاح المرشح ثابت عبر الإرسال والبث، والمكرر لا يُقبل مرتين', () => {
  const candidate = { candidate: 'candidate:1 1 udp 2122260223 10.0.0.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 };
  const again = { ...candidate, candidate: ` ${candidate.candidate} ` };
  assert.ok(iceCandidateKey(candidate));
  assert.equal(iceCandidateKey(candidate), iceCandidateKey(again));
  assert.equal(iceCandidateKey(candidate), iceCandidateKey(candidate, false));
  assert.notEqual(iceCandidateKey(candidate, false), iceCandidateKey(candidate, true));
  assert.notEqual(
    iceCandidateKey(candidate),
    iceCandidateKey({ ...candidate, sdpMid: '1' }),
  );
  assert.equal(iceCandidateKey({ candidate: '' }), '');
});

test('المرشح الصالح فقط يُقبل، والمشوه يُسقط', () => {
  assert.equal(isValidIceCandidate({ candidate: 'candidate:1 1 udp 1 1.1.1.1 1 typ host' }), true);
  assert.equal(isValidIceCandidate({ candidate: '   ' }), false);
  assert.equal(isValidIceCandidate({ candidate: 123 }), false);
  assert.equal(isValidIceCandidate(null), false);
  assert.equal(isValidIceCandidate({ candidate: 'x'.repeat(4097) }), false);
  assert.equal(isValidIceCandidate({ candidate: 'a', sdpMid: 1 }), false);
});

test('فقدان ICE أثناء إغلاق المستلم ثم استعادته من الخادم: تُقرأ المرشحات المحفوظة كاملة وبترتيبها', () => {
  // المتصل أرسل ثلاثة مرشحات والمستلم مغلق (لم يستقبل أي Broadcast)، ثم فتح
  // وقبل المكالمة فقرأها من aani_list_call_ice_candidates.
  const rows = [
    { call_id: CALL, sender_id: PEER, seq: 3, renegotiate: false, candidate: { candidate: 'candidate:3', sdpMid: '0', sdpMLineIndex: 0 } },
    { call_id: CALL, sender_id: PEER, seq: 1, renegotiate: false, candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } },
    { call_id: CALL, sender_id: PEER, seq: 2, renegotiate: false, candidate: { candidate: 'candidate:2', sdpMid: '0', sdpMLineIndex: 0 } },
    // مرشح مكرر لنفس النص (نفسه من البث ثم من الخادم): يُدمج مرة واحدة.
    { call_id: CALL, sender_id: PEER, seq: 4, renegotiate: false, candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } },
  ];
  const parsed = parseStoredIceCandidates(rows, { callId: CALL, remoteUserId: PEER });
  assert.deepEqual(parsed.map(item => item.candidate.candidate), ['candidate:1', 'candidate:2', 'candidate:3']);
  assert.deepEqual(parsed.map(item => item.seq), [1, 2, 3]);
});

test('لا مرشح من مستخدم غير مشارك ولا من مكالمة أخرى ولا مرشح مشوه', () => {
  const rows = [
    { call_id: CALL, sender_id: PEER, seq: 1, candidate: { candidate: 'candidate:ok' } },
    { call_id: CALL, sender_id: OTHER, seq: 2, candidate: { candidate: 'candidate:foreign' } },
    { call_id: 'call-other', sender_id: PEER, seq: 3, candidate: { candidate: 'candidate:other-call' } },
    { call_id: CALL, sender_id: PEER, seq: 4, candidate: { candidate: '' } },
    { call_id: CALL, sender_id: PEER, seq: 'x', candidate: { candidate: 'candidate:no-seq' } },
    null,
  ];
  const parsed = parseStoredIceCandidates(rows, { callId: CALL, remoteUserId: PEER });
  assert.deepEqual(parsed.map(item => item.candidate.candidate), ['candidate:ok', 'candidate:no-seq']);
  assert.deepEqual(parseStoredIceCandidates(rows, { callId: CALL, remoteUserId: 'someone' }), []);
  assert.deepEqual(parseStoredIceCandidates(null, { callId: CALL, remoteUserId: PEER }), []);
});

test('مرشح إعادة التفاوض ينتظر الجولة الجديدة ولا يُطبَّق قبل جهوزيتها', () => {
  assert.equal(shouldApplyIceCandidateNow({ hasRemoteDescription: false, renegotiate: false, renegotiationReady: false }), false);
  assert.equal(shouldApplyIceCandidateNow({ hasRemoteDescription: true, renegotiate: false, renegotiationReady: false }), true);
  assert.equal(shouldApplyIceCandidateNow({ hasRemoteDescription: true, renegotiate: true, renegotiationReady: false }), false);
  assert.equal(shouldApplyIceCandidateNow({ hasRemoteDescription: true, renegotiate: true, renegotiationReady: true }), true);
});

test('مرشحات مكالمة منتهية لا تُحفظ، والمكالمة الرنين/المقبولة فقط تقبل مرشحات', () => {
  assert.equal(canStoreIceCandidateForStatus('ringing', 'audio'), true);
  assert.equal(canStoreIceCandidateForStatus('accepted', 'video'), true);
  assert.equal(canStoreIceCandidateForStatus('declined', 'audio'), false);
  assert.equal(canStoreIceCandidateForStatus('ended', 'audio'), false);
  assert.equal(canStoreIceCandidateForStatus('ringing', 'voice'), false);
});

test('نتيجة RPC صريحة: inserted/duplicate/inactive/unauthorized لا boolean غامض', () => {
  assert.equal(parseIceAddStatus('inserted'), 'inserted');
  assert.equal(parseIceAddStatus('duplicate'), 'duplicate');
  assert.equal(parseIceAddStatus('inactive'), 'inactive');
  assert.equal(parseIceAddStatus('unauthorized'), 'unauthorized');
  assert.equal(parseIceAddStatus('???'), 'invalid');
  assert.equal(parseIceAddStatus(null), 'invalid');
});

test('حفظ ICE: قبل جهوزية الجلسة يُحجز، ثم flush ينتظر الخادم ولا يحذف عند الفشل', async () => {
  const calls: Array<{ callId: string; text: string; renegotiate: boolean }> = [];
  let fail = true;
  const store = createIceCandidateStore(async (callId, candidate, renegotiate) => {
    calls.push({ callId, text: candidate.candidate!, renegotiate });
    if (fail) throw new Error('network');
    return 'inserted';
  });
  const c1 = { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 };
  const c2 = { candidate: 'candidate:2', sdpMid: '0', sdpMLineIndex: 0 };

  // قبل حفظ الجلسة: لا نداء خادم، والمرشح محجوز لا محفوظ.
  assert.equal(await store.persist(CALL, c1, false, false), 'queued');
  assert.equal(await store.persist(CALL, c2, true, false), 'queued');
  assert.equal(calls.length, 0);
  assert.equal(store.pendingCount(CALL), 2);

  // flush يفشل: يبقى المرشح في الطابور ولا يُعلن الحفظ.
  assert.equal(await store.flush(CALL), false);
  assert.equal(store.pendingCount(CALL), 2);
  assert.equal(calls[0].text, 'candidate:1');
  assert.equal(calls[0].renegotiate, false);

  // إعادة المحاولة تحفظ كل مرشح مرة واحدة وتفرغ الطابور.
  fail = false;
  assert.equal(await store.flush(CALL), true);
  assert.equal(store.pendingCount(CALL), 0);
  assert.deepEqual(calls.slice(1).map(call => [call.text, call.renegotiate]), [
    ['candidate:1', false],
    ['candidate:2', true],
  ]);
  // المرشح المكرر لا يُحفظ مرتين.
  assert.equal(await store.persist(CALL, c1, false, true), 'inserted');
  assert.equal(await store.persist(CALL, c1, false, false), 'queued');
  assert.equal(store.pendingCount(CALL), 1);
});

test('طابور ICE مفصول لكل مكالمة ولا يدخل مرشح مكالمة سابقة في مكالمة جديدة', async () => {
  const saved: string[] = [];
  const store = createIceCandidateStore(async (callId, candidate) => {
    saved.push(`${callId}:${candidate.candidate}`);
    return 'duplicate';
  });
  const oldCandidate = { candidate: 'candidate:old' };
  const newCandidate = { candidate: 'candidate:new' };
  assert.equal(await store.persist('call-old', oldCandidate, false, false), 'queued');
  assert.equal(await store.persist('call-new', newCandidate, false, false), 'queued');
  store.discard('call-old');
  assert.equal(await store.flush('call-new'), true);
  assert.deepEqual(saved, ['call-new:candidate:new']);
  assert.equal(store.hasPending('call-old'), false);
  // duplicate و inactive يُعتبران منتهيين فلا يبقيان في الطابور.
  const done = createIceCandidateStore(async () => 'inactive');
  assert.equal(await done.persist('call-x', oldCandidate, false, false), 'queued');
  assert.equal(await done.flush('call-x'), true);
  assert.equal(done.pendingCount('call-x'), 0);
});

test('المرشح نفسه في جولة renegotiation يُقرأ من الخادم ولا يُسقط، والمكرر داخل الجولة يُدمج', () => {
  const rows = [
    { call_id: CALL, sender_id: PEER, seq: 1, renegotiate: false, candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } },
    { call_id: CALL, sender_id: PEER, seq: 2, renegotiate: false, candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } },
    { call_id: CALL, sender_id: PEER, seq: 3, renegotiate: true, candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } },
    { call_id: CALL, sender_id: PEER, seq: 4, renegotiate: true, candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } },
  ];
  const parsed = parseStoredIceCandidates(rows, { callId: CALL, remoteUserId: PEER });
  assert.deepEqual(parsed.map(item => [item.seq, item.renegotiate, item.candidate.candidate]), [
    [1, false, 'candidate:1'],
    [3, true, 'candidate:1'],
  ]);
  // مرشح مكالمة أخرى لا يختلط بجولة هذه المكالمة.
  const withOtherCall = parseStoredIceCandidates([
    ...rows,
    { call_id: 'call-other', sender_id: PEER, seq: 0, renegotiate: true, candidate: { candidate: 'candidate:other' } },
  ], { callId: CALL, remoteUserId: PEER });
  assert.deepEqual(withOtherCall.map(item => item.candidate.candidate), ['candidate:1', 'candidate:1']);
});

test('مخزن ICE يمنع تكرار المرشح داخل الجولة ويسمح به في جولة إعادة تفاوض جديدة', async () => {
  const calls: Array<{ text: string; renegotiate: boolean }> = [];
  const store = createIceCandidateStore(async (_callId, candidate, renegotiate) => {
    calls.push({ text: candidate.candidate!, renegotiate });
    return 'inserted';
  });
  const candidate = { candidate: 'candidate:same', sdpMid: '0', sdpMLineIndex: 0 };
  assert.equal(await store.persist(CALL, candidate, false, false), 'queued');
  assert.equal(await store.persist(CALL, candidate, false, false), 'queued');
  assert.equal(store.pendingCount(CALL), 1);
  assert.equal(await store.persist(CALL, candidate, true, false), 'queued');
  assert.equal(store.pendingCount(CALL), 2);
  assert.equal(await store.flush(CALL), true);
  assert.deepEqual(calls, [
    { text: 'candidate:same', renegotiate: false },
    { text: 'candidate:same', renegotiate: true },
  ]);
  // في الجولة نفسها بعد الحفظ المباشر: المرشح المكرر نفسه يمثل نفس الجولة.
  assert.equal(await store.persist(CALL, candidate, false, true), 'inserted');
  assert.equal(await store.persist(CALL, candidate, true, true), 'inserted');
});
