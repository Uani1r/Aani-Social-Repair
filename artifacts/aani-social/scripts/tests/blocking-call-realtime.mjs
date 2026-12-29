// ============================================================================
// Real Realtime call-signal permission test against a local Supabase stack
// (Postgres + Auth + REST + Realtime) with three independent accounts A/B/C:
//   * A blocks B, C is unblocked with both.
//   * A and C cannot join/read B's private call inbox (owner-only SELECT).
//   * B joins its own call inbox and receives signals sent through the RPC.
//   * Blocked parties cannot send signals to each other in either direction.
//   * A public channel on the same topic receives none of the private signals.
//   * After unblocking, A can send again but still cannot read B's inbox.
// No Supabase project is touched: only the local test stack from CI.
// ============================================================================
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY
  ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  ?? '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitFor(predicate, { timeoutMs = 15000, intervalMs = 100, message = 'condition timed out' } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() > deadline) throw new Error(`ASSERT: ${message}`);
    await sleep(intervalMs);
  }
}

function subscribeStatus(channel, { onSignal, timeoutMs = 15000 }) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve('TIMEOUT');
    }, timeoutMs);
    channel
      .on('broadcast', { event: 'signal' }, (message) => {
        if (onSignal) onSignal(message?.payload ?? message);
      })
      .subscribe((status) => {
        if (settled) return;
        if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          settled = true;
          clearTimeout(timer);
          resolve(status);
        }
      });
  });
}

async function joinChannel(client, topic, { private: isPrivate, onSignal }) {
  const channel = client.channel(topic, { config: { private: isPrivate, broadcast: { self: false } } });
  const status = await subscribeStatus(channel, { onSignal });
  return { channel, status };
}

async function main() {
  assert(SUPABASE_URL, 'VITE_SUPABASE_URL must point at the local test Supabase');
  assert(SUPABASE_ANON_KEY, 'VITE_SUPABASE_ANON_KEY must be set');
  assert(SUPABASE_SERVICE_ROLE_KEY, 'SUPABASE_SERVICE_ROLE_KEY must be set');

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });

  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const password = `Pass-${suffix}-A1!`;
  const accounts = {};
  for (const label of ['a', 'b', 'c']) {
    const email = `call_${label}_${suffix}@test.local`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert(!created.error, `create user ${label}: ${created.error?.message}`);
    const user = created.data.user;
    assert(user, `user ${label} missing`);
    accounts[label] = { email, id: user.id };
  }
  const profileInsert = await admin.from('profiles').insert(
    Object.entries(accounts).map(([label, account]) => ({
      id: account.id,
      username: `call_${label}_${suffix}`,
      full_name: `Call Account ${label.toUpperCase()}`,
      display_name: `Call Account ${label.toUpperCase()}`,
      avatar_url: null,
      gender: null,
      is_verified: false,
    })),
  );
  assert(!profileInsert.error, `profiles insert: ${profileInsert.error?.message}`);

  const A = accounts.a;
  const B = accounts.b;
  const C = accounts.c;

  const clients = {};
  for (const [label, account] of Object.entries(accounts)) {
    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const signedIn = await client.auth.signInWithPassword({ email: account.email, password });
    assert(!signedIn.error, `sign in ${label}: ${signedIn.error?.message}`);
    assert(signedIn.data.session?.user?.id === account.id, `session user ${label} mismatch`);
    clients[label] = client;
  }
  const clientA = clients.a;
  const clientB = clients.b;
  const clientC = clients.c;

  // عميل ثانٍ لنفس حساب B: قناة عامة على الموضوع نفسه لا يمكن فتحها على
  // الاتصال الذي يشترك أصلاً في القناة الخاصة بالموضوع ذاته.
  const clientBPublic = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const signedInPublic = await clientBPublic.auth.signInWithPassword({ email: B.email, password });
  assert(!signedInPublic.error, `sign in b (public listener): ${signedInPublic.error?.message}`);

  const topicB = `aani-call-user-${B.id}`;
  const receivedByB = [];
  const receivedPublic = [];
  const channels = [];

  try {
    // A blocks B.
    const blocked = await clientA.rpc('aani_block_user', { p_blocked_user_id: B.id });
    assert(!blocked.error, `aani_block_user: ${blocked.error?.message}`);
    const state = await clientA.rpc('aani_get_block_state', { p_other_user_id: B.id });
    assert(state.data === 'blocked', `block state should be blocked (got ${state.data})`);

    // B joins its own private inbox: allowed (owner).
    const inboxB = await joinChannel(clientB, topicB, { private: true, onSignal: payload => receivedByB.push(payload) });
    channels.push(inboxB.channel);
    assert(inboxB.status === 'SUBSCRIBED', `B must join own call inbox private channel (status=${inboxB.status})`);

    // A (blocked, non-owner) must NOT join/read B's inbox.
    const inboxA = await joinChannel(clientA, topicB, { private: true });
    assert(inboxA.status !== 'SUBSCRIBED', `A must not join B's private call inbox (status=${inboxA.status})`);
    await clientA.removeChannel(inboxA.channel);

    // C (unblocked, non-owner) must NOT join/read B's inbox either.
    const inboxC = await joinChannel(clientC, topicB, { private: true });
    assert(inboxC.status !== 'SUBSCRIBED', `C must not join B's private call inbox (status=${inboxC.status})`);
    await clientC.removeChannel(inboxC.channel);

    // A public channel on the same topic must not receive the private signals.
    // The owner B joins it (non-owners are refused by the read policy, which
    // itself proves a private inbox cannot be read by another account).
    const publicB = await joinChannel(clientBPublic, topicB, { private: false, onSignal: payload => receivedPublic.push(payload) });
    channels.push(publicB.channel);
    assert(publicB.status === 'SUBSCRIBED', `owner public channel join should succeed (status=${publicB.status})`);

    // C sends a signal to B through the RPC (identity + direction checked server side).
    const sentFromC = await clientC.rpc('aani_send_call_signal', {
      p_recipient: B.id,
      p_payload: {
        type: 'offer',
        callId: `call-c-${suffix}`,
        mode: 'audio',
        description: { type: 'offer', sdp: `v=0 sdp-C-${suffix}` },
      },
    });
    assert(!sentFromC.error, `C call signal RPC: ${sentFromC.error?.message}`);

    await waitFor(
      () => receivedByB.some(payload => payload?.callId === `call-c-${suffix}`),
      { message: 'B must receive the signal sent by C over the real Realtime private channel' },
    );
    const payloadFromC = receivedByB.find(payload => payload?.callId === `call-c-${suffix}`);
    assert(payloadFromC.from === C.id, `payload.from must be the authenticated sender C (got ${payloadFromC.from})`);
    assert(payloadFromC.to === B.id, `payload.to must be B (got ${payloadFromC.to})`);
    assert(
      String(payloadFromC.description?.sdp ?? '').includes(`sdp-C-${suffix}`),
      'B must receive the SDP in the call signal payload',
    );

    // Blocked A cannot send to B, and blocked B cannot send to A.
    const blockedAtoB = await clientA.rpc('aani_send_call_signal', {
      p_recipient: B.id,
      p_payload: { type: 'offer', callId: `call-blocked-${suffix}`, mode: 'audio', description: { type: 'offer', sdp: 'v=0 blocked' } },
    });
    assert(blockedAtoB.error, 'blocked A must not be able to send a call signal to B');
    assert(blockedAtoB.error.code === '42501', `blocked A expected 42501, got ${blockedAtoB.error.code} (${blockedAtoB.error.message})`);
    const blockedBtoA = await clientB.rpc('aani_send_call_signal', {
      p_recipient: A.id,
      p_payload: { type: 'answer', callId: `call-blocked-${suffix}`, description: { type: 'answer', sdp: 'v=0 blocked' } },
    });
    assert(blockedBtoA.error, 'blocked B must not be able to send a call signal to A');
    assert(blockedBtoA.error.code === '42501', `blocked B expected 42501, got ${blockedBtoA.error.code} (${blockedBtoA.error.message})`);

    // RPC rejects self/unknown recipients and missing payloads.
    const selfSignal = await clientC.rpc('aani_send_call_signal', { p_recipient: C.id, p_payload: { type: 'hangup' } });
    assert(selfSignal.error, 'self call recipient must be rejected');
    const nullSignal = await clientC.rpc('aani_send_call_signal', { p_recipient: null, p_payload: { type: 'hangup' } });
    assert(nullSignal.error, 'null call recipient must be rejected');

    await sleep(1200);
    assert(receivedPublic.length === 0, `public channel must not receive private call signals (got ${receivedPublic.length})`);

    // Unblock: A can send again, but still cannot read B's inbox.
    const unblocked = await clientA.rpc('aani_unblock_user', { p_blocked_user_id: B.id });
    assert(!unblocked.error, `aani_unblock_user: ${unblocked.error?.message}`);

    const inboxAAfterUnblock = await joinChannel(clientA, topicB, { private: true });
    channels.push(inboxAAfterUnblock.channel);
    assert(
      inboxAAfterUnblock.status !== 'SUBSCRIBED',
      `A must still not read B's call inbox after unblock (status=${inboxAAfterUnblock.status})`,
    );

    const sentFromAAfterUnblock = await clientA.rpc('aani_send_call_signal', {
      p_recipient: B.id,
      p_payload: { type: 'hangup', callId: `call-a-after-${suffix}`, reason: 'ended' },
    });
    assert(!sentFromAAfterUnblock.error, `A call signal after unblock: ${sentFromAAfterUnblock.error?.message}`);
    await waitFor(
      () => receivedByB.some(payload => payload?.callId === `call-a-after-${suffix}`),
      { message: 'B must receive the A signal after unblock' },
    );
    const payloadFromA = receivedByB.find(payload => payload?.callId === `call-a-after-${suffix}`);
    assert(payloadFromA.from === A.id, `payload.from after unblock must be A (got ${payloadFromA.from})`);

    // Reconnect: a fresh private subscription for B still receives signals.
    await clientB.removeChannel(inboxB.channel);
    const resumedB = await joinChannel(clientB, topicB, { private: true, onSignal: payload => receivedByB.push(payload) });
    channels.push(resumedB.channel);
    assert(resumedB.status === 'SUBSCRIBED', `B must rejoin own private call inbox (status=${resumedB.status})`);
    const sentWhileResumed = await clientC.rpc('aani_send_call_signal', {
      p_recipient: B.id,
      p_payload: { type: 'hangup', callId: `call-resumed-${suffix}`, reason: 'ended' },
    });
    assert(!sentWhileResumed.error, `C signal after B reconnect: ${sentWhileResumed.error?.message}`);
    await waitFor(
      () => receivedByB.some(payload => payload?.callId === `call-resumed-${suffix}`),
      { message: 'B must receive signals after reconnecting the private inbox channel' },
    );

    console.log('blocking call realtime permissions: all assertions passed');
  } finally {
    for (const client of [clientA, clientB, clientC, clientBPublic]) {
      try {
        await client.removeAllChannels();
      } catch {
        // تجاهل أخطاء التنظيف
      }
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
