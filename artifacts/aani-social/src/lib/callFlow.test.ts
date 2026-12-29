import assert from 'node:assert/strict';
import test from 'node:test';

import type { CallSessionRow } from './callSessions';
import {
  acceptOutcomeTerminalStatus,
  commitOutgoingCall,
  performAcceptCallSession,
  verifyCreatedCallSession,
  type RpcResult,
} from './callFlow';

const CALLER = 'user-caller';
const RECIPIENT = 'user-recipient';

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    call_id: 'call-0001',
    caller_id: CALLER,
    recipient_id: RECIPIENT,
    mode: 'audio',
    status: 'ringing',
    offer: { type: 'offer', sdp: 'v=0\r\n' },
    answer: null,
    caller_name: 'سارة',
    caller_username: 'sara',
    caller_avatar_url: null,
    ringing_expires_at: new Date(Date.now() + 30_000).toISOString(),
    ringing_ack_at: null,
    accepted_at: null,
    ended_at: null,
    ended_reason: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

function session(overrides: Record<string, unknown> = {}): CallSessionRow {
  const parsed = verifyCreatedCallSession(row(overrides), {
    callId: 'call-0001',
    callerId: CALLER,
    recipientId: RECIPIENT,
    mode: 'audio',
  });
  assert.ok(parsed, 'fixture session should parse');
  return parsed;
}

test('إنشاء الجلسة: الصف يجب أن يطابق المكالمة والمتصل والمستلم والنوع ويحمل offer', () => {
  assert.ok(verifyCreatedCallSession(row(), { callId: 'call-0001', callerId: CALLER, recipientId: RECIPIENT, mode: 'audio' }));
  assert.equal(verifyCreatedCallSession([row()], { callId: 'call-0001', callerId: CALLER, recipientId: RECIPIENT, mode: 'audio' })?.call_id, 'call-0001');
  assert.equal(verifyCreatedCallSession(row({ call_id: 'other' }), { callId: 'call-0001', callerId: CALLER, recipientId: RECIPIENT, mode: 'audio' }), null);
  assert.equal(verifyCreatedCallSession(row({ caller_id: 'other' }), { callId: 'call-0001', callerId: CALLER, recipientId: RECIPIENT, mode: 'audio' }), null);
  assert.equal(verifyCreatedCallSession(row({ recipient_id: 'other' }), { callId: 'call-0001', callerId: CALLER, recipientId: RECIPIENT, mode: 'audio' }), null);
  assert.equal(verifyCreatedCallSession(row({ mode: 'video' }), { callId: 'call-0001', callerId: CALLER, recipientId: RECIPIENT, mode: 'audio' }), null);
  assert.equal(verifyCreatedCallSession(row({ status: 'accepted' }), { callId: 'call-0001', callerId: CALLER, recipientId: RECIPIENT, mode: 'audio' }), null);
  assert.equal(verifyCreatedCallSession(row({ offer: null }), { callId: 'call-0001', callerId: CALLER, recipientId: RECIPIENT, mode: 'audio' }), null);
  assert.equal(verifyCreatedCallSession(null, { callId: 'call-0001', callerId: CALLER, recipientId: RECIPIENT, mode: 'audio' }), null);
});

test('إنشاء الجلسة: العرض ثم الإشعار لا يُرسلان إلا بعد حفظ الجلسة بنجاح', async () => {
  const order: string[] = [];
  const ok = await commitOutgoingCall({
    createSession: async () => {
      order.push('create');
      return session();
    },
    isActive: () => true,
    sendOffer: async () => { order.push('offer'); },
    sendNotification: async () => { order.push('notify'); },
    onSessionFailed: () => { order.push('failed'); },
    onCancelled: () => { order.push('cancelled'); },
  });
  assert.equal(ok, true);
  assert.deepEqual(order, ['create', 'offer', 'notify']);
});

test('فشل RPC في إنشاء الجلسة يوقف المسار ولا يرسل عرضاً ولا إشعاراً', async () => {
  const order: string[] = [];
  const ok = await commitOutgoingCall({
    createSession: async () => {
      order.push('create');
      return null;
    },
    isActive: () => true,
    sendOffer: async () => { order.push('offer'); },
    sendNotification: async () => { order.push('notify'); },
    onSessionFailed: () => { order.push('failed'); },
    onCancelled: () => { order.push('cancelled'); },
  });
  assert.equal(ok, false);
  assert.deepEqual(order, ['create', 'failed']);
});

test('إنشاء الجلسة: انتهاء المكالمة محلياً أثناء الحفظ يلغى بلا عرض ولا إشعار', async () => {
  const order: string[] = [];
  const ok = await commitOutgoingCall({
    createSession: async () => { order.push('create'); return null; },
    isActive: () => false,
    sendOffer: async () => { order.push('offer'); },
    sendNotification: async () => { order.push('notify'); },
    onSessionFailed: () => { order.push('failed'); },
    onCancelled: () => { order.push('cancelled'); },
  });
  assert.equal(ok, false);
  assert.deepEqual(order, ['create', 'cancelled']);
});

test('قبول المكالمة: نجاح الخادم يعيد صفاً مقبولاً', async () => {
  const outcome = await performAcceptCallSession(
    async () => ({ data: row({ status: 'accepted', answer: { type: 'answer', sdp: 'v=0\r\n' } }), error: null }),
    'call-0001',
    { type: 'answer', sdp: 'v=0\r\n' },
  );
  assert.equal(outcome.ok, true);
  if (outcome.ok) assert.equal(outcome.session.status, 'accepted');
  assert.equal(acceptOutcomeTerminalStatus(outcome), null);
});

test('قبول المكالمة: فشل RPC ليس نجاحاً ويصنَّف بسببه الصريح', async () => {
  const network = await performAcceptCallSession(
    async () => ({ data: null, error: { code: 'PGRST000', message: 'boom' } }),
    'call-0001',
    { type: 'answer', sdp: 'v=0\r\n' },
  );
  assert.deepEqual(network, { ok: false, reason: 'network' });

  const notFound = await performAcceptCallSession(
    async () => ({ data: null, error: { code: 'P0002', message: 'not found' } }),
    'call-0001',
    { type: 'answer', sdp: 'v=0\r\n' },
  );
  assert.deepEqual(notFound, { ok: false, reason: 'not_found' });

  const unauthorized = await performAcceptCallSession(
    async (params) => {
      assert.equal(params.p_call_id, 'call-0001');
      assert.equal(params.p_answer.type, 'answer');
      return { data: null, error: { code: '42501', message: 'denied' } };
    },
    'call-0001',
    { type: 'answer', sdp: 'v=0\r\n' },
  );
  assert.deepEqual(unauthorized, { ok: false, reason: 'unauthorized' });

  const thrown = await performAcceptCallSession(
    async () => { throw new Error('offline'); },
    'call-0001',
    { type: 'answer', sdp: 'v=0\r\n' },
  );
  assert.deepEqual(thrown, { ok: false, reason: 'network' });
});

test('قبول المكالمة: صف مشوه أو لمكالمة أخرى = فشل invalid', async () => {
  const badRow = await performAcceptCallSession(
    async () => ({ data: { call_id: 'call-0001' }, error: null }),
    'call-0001',
    { type: 'answer', sdp: 'v=0\r\n' },
  );
  assert.deepEqual(badRow, { ok: false, reason: 'invalid' });

  const wrongCall = await performAcceptCallSession(
    async () => ({ data: row({ call_id: 'other', status: 'accepted' }), error: null }),
    'call-0001',
    { type: 'answer', sdp: 'v=0\r\n' },
  );
  assert.deepEqual(wrongCall, { ok: false, reason: 'invalid' });
});

test('قبول المكالمة: المنتهية صلاحيتها أو المرفوضة أو المشغولة تعرض نتيجتها صراحةً', async () => {
  for (const [status, expected] of [
    ['missed', 'no-answer'],
    ['declined', 'declined'],
    ['busy', 'busy'],
    ['ended', 'ended'],
  ] as const) {
    const outcome = await performAcceptCallSession(
      async () => ({ data: row({ status }), error: null }),
      'call-0001',
      { type: 'answer', sdp: 'v=0\r\n' },
    );
    assert.equal(outcome.ok, true);
    assert.equal(acceptOutcomeTerminalStatus(outcome), expected);
  }
  const failed: RpcResult = { data: null, error: { code: 'P0002' } };
  const outcome = await performAcceptCallSession(async () => failed, 'call-0001', { type: 'answer', sdp: 'v=0\r\n' });
  assert.equal(acceptOutcomeTerminalStatus(outcome), null);
});
