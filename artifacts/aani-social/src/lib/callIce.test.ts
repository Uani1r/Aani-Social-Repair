import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canStoreIceCandidateForStatus,
  iceCandidateKey,
  isValidIceCandidate,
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
