import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CALL_RING_TIMEOUT_SECONDS,
  callRingDeadline,
  callSessionOutcome,
  canAcceptCallSession,
  isIncomingCallUsable,
  isRingExpired,
  isSessionLive,
  parseCallSession,
  sessionBelongsToUser,
  shouldPresentIncomingCall,
  terminalStatusForSession,
  type CallSessionRow,
} from './callSessions';

const CALLER = 'user-caller';
const RECIPIENT = 'user-recipient';
const OTHER = 'user-other';

function sessionRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Date.now();
  return {
    call_id: 'call-0001-abcdef',
    caller_id: CALLER,
    recipient_id: RECIPIENT,
    mode: 'audio',
    status: 'ringing',
    offer: { type: 'offer', sdp: 'v=0\r\n' },
    answer: null,
    caller_name: 'سارة',
    caller_username: 'sara',
    caller_avatar_url: 'https://cdn.test/a.jpg',
    ringing_expires_at: new Date(now + CALL_RING_TIMEOUT_SECONDS * 1000).toISOString(),
    ringing_ack_at: null,
    accepted_at: null,
    ended_at: null,
    ended_reason: null,
    created_at: new Date(now).toISOString(),
    ...overrides,
  };
}

function parsed(overrides: Record<string, unknown> = {}): CallSessionRow {
  const row = parseCallSession(sessionRow(overrides));
  assert.ok(row, 'the session row should parse');
  return row;
}

test('a ringing session with an offer is usable for its recipient only', () => {
  const session = parsed();
  assert.equal(isIncomingCallUsable(session, RECIPIENT), true);
  // المتصل لا يرى مكالمته واردة، وغير المشارك لا يراها إطلاقاً.
  assert.equal(isIncomingCallUsable(session, CALLER), false);
  assert.equal(isIncomingCallUsable(session, OTHER), false);
  assert.equal(sessionBelongsToUser(session, CALLER), true);
  assert.equal(sessionBelongsToUser(session, RECIPIENT), true);
  assert.equal(sessionBelongsToUser(session, OTHER), false);
});

test('a session without negotiation data cannot present an incoming call', () => {
  const session = parsed({ offer: null });
  assert.equal(isIncomingCallUsable(session, RECIPIENT), false);
  assert.equal(canAcceptCallSession(session, RECIPIENT), true);
});

test('an expired ringing session can no longer be accepted', () => {
  const expired = parsed({ ringing_expires_at: new Date(Date.now() - 1000).toISOString() });
  assert.equal(isRingExpired(expired), true);
  assert.equal(isIncomingCallUsable(expired, RECIPIENT), false);
  assert.equal(canAcceptCallSession(expired, RECIPIENT), false);
  assert.equal(isSessionLive(expired), false);
});

test('a session that already ended cannot be accepted', () => {
  for (const status of ['declined', 'busy', 'missed', 'ended']) {
    const session = parsed({ status });
    assert.equal(canAcceptCallSession(session, RECIPIENT), false, `${status} must not be acceptable`);
    assert.equal(isIncomingCallUsable(session, RECIPIENT), false);
  }
  const accepted = parsed({ status: 'accepted', answer: { type: 'answer', sdp: 'v=0\r\n' } });
  assert.equal(canAcceptCallSession(accepted, RECIPIENT), false);
  assert.equal(isSessionLive(accepted), true);
});

test('another user cannot accept a call that is not theirs', () => {
  const session = parsed();
  assert.equal(canAcceptCallSession(session, OTHER), false);
  assert.equal(canAcceptCallSession(session, CALLER), false);
  assert.equal(canAcceptCallSession(session, RECIPIENT), true);
});

test('a second notification for the same call does not present a second call screen', () => {
  const session = parsed();
  // لا مكالمة معروضة: تُعرض.
  assert.equal(shouldPresentIncomingCall(session, null, RECIPIENT), true);
  // المكالمة نفسها معروضة: لا تُعرض مرة أخرى.
  assert.equal(shouldPresentIncomingCall(session, session.call_id, RECIPIENT), false);
  // مكالمة أخرى معروضة: تُعرض (ثم يقرر الطرف الآخر الانشغال).
  assert.equal(shouldPresentIncomingCall(session, 'call-other', RECIPIENT), true);
  // منتهية: لا تُعرض.
  const declined = parsed({ status: 'declined' });
  assert.equal(shouldPresentIncomingCall(declined, null, RECIPIENT), false);
});

test('terminal statuses map to the same outcomes the UI shows', () => {
  assert.equal(terminalStatusForSession(parsed({ status: 'declined' })), 'declined');
  assert.equal(terminalStatusForSession(parsed({ status: 'busy' })), 'busy');
  assert.equal(terminalStatusForSession(parsed({ status: 'missed' })), 'no-answer');
  assert.equal(terminalStatusForSession(parsed({ status: 'ended' })), 'ended');
  assert.equal(terminalStatusForSession(parsed({ status: 'ringing' })), null);
  assert.equal(callSessionOutcome('declined'), 'declined');
  assert.equal(callSessionOutcome('busy'), 'busy');
  assert.equal(callSessionOutcome('missed'), 'missed');
  assert.equal(callSessionOutcome('ended'), 'ended');
  assert.equal(callSessionOutcome('accepted'), 'completed');
  assert.equal(callSessionOutcome('ringing'), null);
});

test('malformed session rows are rejected instead of guessed', () => {
  assert.equal(parseCallSession(null), null);
  assert.equal(parseCallSession('call-1'), null);
  assert.equal(parseCallSession(sessionRow({ call_id: '' })), null);
  assert.equal(parseCallSession(sessionRow({ caller_id: RECIPIENT })), null);
  assert.equal(parseCallSession(sessionRow({ mode: 'voice' })), null);
  assert.equal(parseCallSession(sessionRow({ status: 'ringing-ack' })), null);
  assert.equal(parseCallSession(sessionRow({ ringing_expires_at: 'not-a-date' })), null);
  // وصف تفاوض بلا sdp يُهمل ولا يُخترع.
  const noSdp = parsed({ offer: { type: 'offer', sdp: '' } });
  assert.equal(noSdp.offer, null);
});

test('the ring deadline matches the server expiry, never a local guess', () => {
  const deadline = Date.now() + 12_000;
  const session = parsed({ ringing_expires_at: new Date(deadline).toISOString() });
  assert.equal(callRingDeadline(session), deadline);
  assert.equal(isRingExpired(session, deadline - 1), false);
  assert.equal(isRingExpired(session, deadline), true);
});
