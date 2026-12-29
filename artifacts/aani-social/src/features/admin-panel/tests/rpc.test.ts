import assert from 'node:assert/strict';
import test from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as sharedSupabase } from '@/lib/supabase';
import { setAdminPanelSupabaseClient } from '../services/client';
import {
  fetchAdminActor,
  hasPermissionServer,
  isAdminServer,
  isFinancialServer,
  suspendUser,
  recommendPost,
  messageReviewOpen,
  messageReviewFetch,
  grantCinematicEntry,
  revokeCinematicEntry,
  verifyUser,
  unverifyUser,
  ADMIN_ACTOR_RPC,
  ADMIN_HAS_PERMISSION_RPC,
  ADMIN_SUSPEND_USER_RPC,
  ADMIN_RECOMMEND_POST_RPC,
  ADMIN_MESSAGE_REVIEW_OPEN_RPC,
  ADMIN_MESSAGE_REVIEW_FETCH_RPC,
  ADMIN_GRANT_CINEMATIC_ENTRY_RPC,
  ADMIN_REVOKE_CINEMATIC_ENTRY_RPC,
  ADMIN_VERIFY_USER_RPC,
  ADMIN_UNVERIFY_USER_RPC,
  ADMIN_DEFAULT_ACTION_REASON,
  invokeAdminDeletion,
  ADMIN_FOUNDER_NUMBERS_STATE_RPC,
  ADMIN_FOUNDER_NUMBERS_SET_ENABLED_RPC,
  adminFounderNumbersState,
  adminFounderNumbersSetEnabled,
  parseAdminFounderNumbersState,
} from '../services/rpc';

type RpcImpl = (name: string, params: unknown) => Promise<{ data: unknown; error: unknown | null }>;

function makeClient(impl: RpcImpl): SupabaseClient {
  return { rpc: impl } as unknown as SupabaseClient;
}

function reset(): void {
  setAdminPanelSupabaseClient(null);
}

test('fetchAdminActor: يرجع الدور المُحلّل عند نتيجة صالحة', async () => {
  setAdminPanelSupabaseClient(makeClient(async (name) => {
    assert.equal(name, ADMIN_ACTOR_RPC);
    return {
      data: { userId: 'u1', capability: 'admin', permissions: ['admin.users.manage'], authenticated: true },
      error: null,
    };
  }));
  const a = await fetchAdminActor();
  assert.ok(a);
  assert.equal(a.capability, 'admin');
  assert.deepEqual(a.permissions, ['admin.users.manage']);
  reset();
});

test('fetchAdminActor: fail-closed عند خطأ الخادم', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: null, error: new Error('boom') })));
  assert.equal(await fetchAdminActor(), null);
  reset();
});

test('fetchAdminActor: fail-closed عند نطاق غير صالح', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { capability: 'superuser', permissions: [], authenticated: true }, error: null })));
  assert.equal(await fetchAdminActor(), null);
  reset();
});

test('fetchAdminActor: يقبل النطاق الرسمي ولا يعرض صلاحياته كصلاحيات إدارية', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({
    data: {
      userId: 'u-off',
      capability: 'official',
      permissions: ['core.official.posts.create', 'core.official.announcements.create'],
      authenticated: true,
    },
    error: null,
  })));
  const a = await fetchAdminActor();
  assert.ok(a);
  assert.equal(a.capability, 'official');
  // لا صلاحية إدارية ولا مالية للحساب الرسمي: صلاحيات النشر الرسمية ليست من
  // كتالوج اللوحة، والمالية ممنوعة عليه، فلا تعرضها الواجهة كصلاحيات إدارية.
  assert.deepEqual(a.permissions, []);
  reset();
});

test('fetchAdminActor: يستخدم العميل المشترك عند غياب عميل مخصص', async () => {
  // بديل «غياب العميل» صار العميل المشترك من '@/lib/supabase' بعد الاستيراد
  // الثابت. نستبدل rpc مؤقتاً فلا تخرج أي طلب شبكة.
  const target = sharedSupabase as unknown as { rpc?: unknown };
  const originalRpc = target.rpc;
  let called: string | null = null;
  target.rpc = (async (name: string) => {
    called = name;
    return {
      data: { userId: 'u-shared', capability: 'admin', permissions: [], authenticated: true },
      error: null,
    };
  }) as unknown;
  try {
    setAdminPanelSupabaseClient(null);
    const actor = await fetchAdminActor();
    assert.ok(actor);
    assert.equal(actor.userId, 'u-shared');
    assert.equal(called, ADMIN_ACTOR_RPC);
  } finally {
    target.rpc = originalRpc;
  }
});

test('hasPermissionServer: true فقط عند data === true', async () => {
  setAdminPanelSupabaseClient(makeClient(async (name) => {
    assert.equal(name, ADMIN_HAS_PERMISSION_RPC);
    return { data: true, error: null };
  }));
  assert.equal(await hasPermissionServer('admin.users.manage'), true);
  reset();
});

for (const value of [false, 'true', 1, null, {}, []]) {
  test(`hasPermissionServer: يرفض القيمة غير البولينية ${JSON.stringify(value)}`, async () => {
    setAdminPanelSupabaseClient(makeClient(async () => ({ data: value, error: null })));
    assert.equal(await hasPermissionServer('admin.users.manage'), false);
    reset();
  });
}

test('hasPermissionServer: false عند خطأ', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: true, error: new Error('x') })));
  assert.equal(await hasPermissionServer('admin.users.manage'), false);
  reset();
});

test('isAdminServer / isFinancialServer: يقرآن الخادم بفشل مغلق', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: true, error: null })));
  assert.equal(await isAdminServer(), true);
  assert.equal(await isFinancialServer(), true);
  reset();
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: false, error: null })));
  assert.equal(await isAdminServer(), false);
  reset();
});

test('suspendUser: يمرّر الوسائط الصحيحة ويرجع ok عند نجاح الخادم', async () => {
  let captured: Record<string, unknown> | null = null;
  setAdminPanelSupabaseClient(makeClient(async (name, params) => {
    assert.equal(name, ADMIN_SUSPEND_USER_RPC);
    captured = params as Record<string, unknown>;
    return { data: { ok: true, suspension_id: 's1' }, error: null };
  }));
  const r = await suspendUser({ userId: 'u2', reason: 'سبب', endAt: null });
  assert.equal(r.ok, true);
  assert.deepEqual(captured, { p_user_id: 'u2', p_reason: 'سبب', p_end_at: null });
  reset();
});

test('suspendUser: لا نجاح وهمي عند فشل الخادم', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: null, error: new Error('not authorized') })));
  const r = await suspendUser({ userId: 'u2', reason: 'x', endAt: null });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /not authorized/);
  reset();
});

test('recommendPost: يحوّل مدة الترويج إلى ساعات', async () => {
  let captured: Record<string, unknown> | null = null;
  setAdminPanelSupabaseClient(makeClient(async (name, params) => {
    assert.equal(name, ADMIN_RECOMMEND_POST_RPC);
    captured = params as Record<string, unknown>;
    return { data: { ok: true }, error: null };
  }));
  const r = await recommendPost({ postId: 'p1', reason: 'r', priority: 50, durationHours: 24 });
  assert.equal(r.ok, true);
  assert.equal(captured?.p_duration_hours, 24);
  assert.equal(captured?.p_priority, 50);
  reset();
});

test('messageReviewOpen: يمرّر الطرفين والمرجع القانوني والمدة الافتراضية', async () => {
  let captured: Record<string, unknown> | null = null;
  setAdminPanelSupabaseClient(makeClient(async (name, params) => {
    assert.equal(name, ADMIN_MESSAGE_REVIEW_OPEN_RPC);
    captured = params as Record<string, unknown>;
    return { data: { ok: true, grant_id: 'g1' }, error: null };
  }));
  const r = await messageReviewOpen({ userA: 'a1', userB: 'b1', messageRef: 'm1', legalRef: 'CASE-123', reason: 'سبب' });
  assert.equal(r.ok, true);
  assert.equal(captured?.p_user_a, 'a1');
  assert.equal(captured?.p_user_b, 'b1');
  assert.equal(captured?.p_message_ref, 'm1');
  assert.equal(captured?.p_legal_ref, 'CASE-123');
  assert.equal(captured?.p_duration_hours, 24, 'المدة الافتراضية 24 ساعة');
  reset();
});

test('messageReviewFetch: يمرّر المنحة ويحلّل نتيجة الرسالة المفوّضة', async () => {
  let captured: Record<string, unknown> | null = null;
  setAdminPanelSupabaseClient(makeClient(async (name, params) => {
    assert.equal(name, ADMIN_MESSAGE_REVIEW_FETCH_RPC);
    captured = params as Record<string, unknown>;
    return {
      data: { ok: true, result: 'granted', message: { id: 'm1', sender_id: 'a1', recipient_id: 'b1', content: 'نص', created_at: '2026-01-01T00:00:00Z' } },
      error: null,
    };
  }));
  const r = await messageReviewFetch({ grantId: 'g1' });
  assert.equal(r.ok, true);
  assert.equal(captured?.p_grant_id, 'g1');
  assert.equal(r.ok && r.data.ok ? r.data.message.id : null, 'm1');
  reset();
});

test('messageReviewFetch: نتيجة رفض صريحة (لا استثناء) تُحلّل كـ denied', async () => {
  setAdminPanelSupabaseClient(makeClient(async (name) => {
    assert.equal(name, ADMIN_MESSAGE_REVIEW_FETCH_RPC);
    return { data: { ok: false, result: 'denied', reason: 'grant not active' }, error: null };
  }));
  const r = await messageReviewFetch({ grantId: 'g1' });
  assert.equal(r.ok, true);
  assert.equal(r.ok && !r.data.ok ? r.data.reason : null, 'grant not active');
  reset();
});

test('verifyUser / unverifyUser يرسلان «قرار إداري» بلا سبب من المستخدم', async () => {
  const calls: Array<{ name: string; params: unknown }> = [];
  setAdminPanelSupabaseClient(makeClient(async (name, params) => {
    calls.push({ name, params });
    return { data: { ok: true, changed: true }, error: null };
  }));
  const on = await verifyUser({ userId: 'u-1' });
  const off = await unverifyUser({ userId: 'u-1' });
  assert.equal(on.ok, true);
  assert.equal(off.ok, true);
  assert.equal(ADMIN_DEFAULT_ACTION_REASON, 'قرار إداري');
  assert.deepEqual(calls, [
    {
      name: ADMIN_VERIFY_USER_RPC,
      params: { p_user_id: 'u-1', p_reason: ADMIN_DEFAULT_ACTION_REASON },
    },
    {
      name: ADMIN_UNVERIFY_USER_RPC,
      params: { p_user_id: 'u-1', p_reason: ADMIN_DEFAULT_ACTION_REASON },
    },
  ]);
  reset();
});

test('النتيجة غير القياسية → fail-closed (لا نجاح)', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: 'OK', error: null })));
  const r = await suspendUser({ userId: 'u', reason: 'r', endAt: null });
  assert.equal(r.ok, false);
  reset();
});

test('invokeAdminDeletion يعرض سبب الخادم من جسم الاستجابة لا رسالة عامة', async () => {
  const context = {
    clone: () => ({
      json: async () => ({ success: false, error: 'edge: الصلاحية admin.users.delete مطلوبة', stage: 'authorization' }),
    }),
  };
  setAdminPanelSupabaseClient({
    functions: {
      invoke: async () => ({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context } }),
    },
  } as unknown as SupabaseClient);
  const r = await invokeAdminDeletion({ userId: 'u-1', confirmation: 'DELETE_ACCOUNT', reason: 'سبب' });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /admin\.users\.delete/);
  reset();
});

test('invokeAdminDeletion: جسم غير مقروء → رسالة الخطأ العامة (لا نجاح)', async () => {
  const context = { clone: () => ({ json: async () => { throw new Error('not json'); } }) };
  setAdminPanelSupabaseClient({
    functions: {
      invoke: async () => ({ data: null, error: { message: 'network failed', context } }),
    },
  } as unknown as SupabaseClient);
  const r = await invokeAdminDeletion({ userId: 'u-1', confirmation: 'DELETE_ACCOUNT', reason: 'سبب' });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /network failed/);
  reset();
});

test('grantCinematicEntry: ok:true وحده يُقبل نجاحاً ويمرّر p_user_id وp_reason', async () => {
  const calls: Array<{ name: string; params: unknown }> = [];
  setAdminPanelSupabaseClient(makeClient(async (name, params) => {
    calls.push({ name, params });
    return { data: { ok: true, userId: 'u-2', granted: true }, error: null };
  }));
  const r = await grantCinematicEntry({ userId: 'u-2', reason: 'سبب المنح' });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.data.userId, 'u-2');
    assert.equal(r.data.granted, true);
  }
  assert.deepEqual(calls, [{
    name: ADMIN_GRANT_CINEMATIC_ENTRY_RPC,
    params: { p_user_id: 'u-2', p_reason: 'سبب المنح' },
  }]);
  reset();
});

test('revokeCinematicEntry: ok:true وحده يُقبل نجاحاً ويمرّر p_user_id وp_reason', async () => {
  let captured: Record<string, unknown> | null = null;
  setAdminPanelSupabaseClient(makeClient(async (name, params) => {
    assert.equal(name, ADMIN_REVOKE_CINEMATIC_ENTRY_RPC);
    captured = params as Record<string, unknown>;
    return { data: { ok: true, userId: 'u-2', granted: false }, error: null };
  }));
  const r = await revokeCinematicEntry({ userId: 'u-2', reason: 'سبب السحب' });
  assert.equal(r.ok, true);
  assert.equal(captured?.p_user_id, 'u-2');
  assert.equal(captured?.p_reason, 'سبب السحب');
  reset();
});

test('رد SQL بالشكل {ok:false,error} رفض حقيقي برسالة الخادم الأصلية (منح وسحب)', async () => {
  const refusal = 'لا تملك صلاحية إدارة الأدوار: لا منح للأنيميشن.';
  setAdminPanelSupabaseClient(makeClient(async () => ({
    data: { ok: false, error: refusal },
    error: null,
  })));
  const granted = await grantCinematicEntry({ userId: 'u-2', reason: 'x' });
  assert.equal(granted.ok, false);
  if (!granted.ok) assert.equal(granted.error, refusal);

  const missing = 'لا استحقاق فعّال لهذا الحساب لسحبه.';
  setAdminPanelSupabaseClient(makeClient(async () => ({
    data: { ok: false, error: missing },
    error: null,
  })));
  const revoked = await revokeCinematicEntry({ userId: 'u-2', reason: 'x' });
  assert.equal(revoked.ok, false);
  if (!revoked.ok) assert.equal(revoked.error, missing);
  reset();
});

for (const value of [null, undefined, 'OK', 42, [], {}, { ok: 'true' }, { ok: 1 }, { ok: null }]) {
  test(`منح/سحب الأنيميشن: رد غير صالح ${JSON.stringify(value)} يُرفض fail-closed`, async () => {
    setAdminPanelSupabaseClient(makeClient(async () => ({ data: value, error: null })));
    const r = await grantCinematicEntry({ userId: 'u-2', reason: 'x' });
    assert.equal(r.ok, false);
    if (!r.ok) assert.ok(r.error.length > 0);
    reset();
  });
}

test('منح/سحب الأنيميشن: ok:false بلا رسالة يُرفض برسالة عامة (لا نجاح)', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { ok: false }, error: null })));
  const r = await revokeCinematicEntry({ userId: 'u-2', reason: 'x' });
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.error.length > 0);
  reset();
});

test('parseAdminFounderNumbersState: يقبل الحالة الكاملة الصحيحة فقط', () => {
  assert.deepEqual(
    parseAdminFounderNumbersState({ ok: true, enabled: true, last_founder_number: 5, updated_at: '2026-12-29T00:00:00.000Z' }),
    { enabled: true, lastFounderNumber: 5, updatedAt: '2026-12-29T00:00:00.000Z' },
  );
  assert.deepEqual(
    parseAdminFounderNumbersState({ ok: true, enabled: false, last_founder_number: 0, updated_at: '2026-12-29T10:00:00+00:00' }),
    { enabled: false, lastFounderNumber: 0, updatedAt: '2026-12-29T10:00:00+00:00' },
  );
});

for (const value of [null, undefined, 'OK', 42, [], {}, { ok: 'true' }, { ok: 1 }, { ok: false, enabled: true, last_founder_number: 1, updated_at: '2026-12-29T00:00:00Z' }]) {
  test(`parseAdminFounderNumbersState: رد بلا ok:true يُرفض ${JSON.stringify(value)}`, () => {
    assert.equal(parseAdminFounderNumbersState(value), null);
  });
}

const FOUNDER_VALID = { ok: true, enabled: true, last_founder_number: 3, updated_at: '2026-12-29T00:00:00.000Z' };
const FOUNDER_INVALID_CASES: Array<[string, Record<string, unknown>]> = [
  ['enabled مفقود', { ok: true, last_founder_number: 3, updated_at: FOUNDER_VALID.updated_at }],
  ['enabled ليس منطقية', { ...FOUNDER_VALID, enabled: 'true' }],
  ['enabled = null', { ...FOUNDER_VALID, enabled: null }],
  ['enabled = 1', { ...FOUNDER_VALID, enabled: 1 }],
  ['last_founder_number مفقود', { ok: true, enabled: true, updated_at: FOUNDER_VALID.updated_at }],
  ['last_founder_number نص', { ...FOUNDER_VALID, last_founder_number: '3' }],
  ['last_founder_number null', { ...FOUNDER_VALID, last_founder_number: null }],
  ['last_founder_number سالب', { ...FOUNDER_VALID, last_founder_number: -1 }],
  ['last_founder_number عشري', { ...FOUNDER_VALID, last_founder_number: 1.5 }],
  ['last_founder_number يتجاوز العدد الآمن', { ...FOUNDER_VALID, last_founder_number: Number.MAX_SAFE_INTEGER + 1 }],
  ['last_founder_number NaN', { ...FOUNDER_VALID, last_founder_number: Number.NaN }],
  ['updated_at مفقود', { ok: true, enabled: true, last_founder_number: 3 }],
  ['updated_at ليس تاريخاً صالحاً', { ...FOUNDER_VALID, updated_at: 'not-a-date' }],
  ['updated_at رقم', { ...FOUNDER_VALID, updated_at: 1700000000000 }],
];

for (const [name, payload] of FOUNDER_INVALID_CASES) {
  test(`parseAdminFounderNumbersState: ${name} يُرجع null بلا قيمة افتراضية`, () => {
    assert.equal(parseAdminFounderNumbersState(payload), null);
  });
}

test('adminFounderNumbersState/adminFounderNumbersSetEnabled: الاستجابة الناقصة فشل لا حالة مخترعة', async () => {
  const calls: Array<{ name: string; params: unknown }> = [];
  setAdminPanelSupabaseClient(makeClient(async (name, params) => {
    calls.push({ name, params });
    return { data: { ok: true, enabled: true }, error: null };
  }));
  const state = await adminFounderNumbersState();
  assert.equal(state.ok, false);
  const set = await adminFounderNumbersSetEnabled(false);
  assert.equal(set.ok, false);
  assert.deepEqual(calls.map(call => call.name), [
    ADMIN_FOUNDER_NUMBERS_STATE_RPC,
    ADMIN_FOUNDER_NUMBERS_SET_ENABLED_RPC,
  ]);
  assert.deepEqual(calls[1].params, { p_enabled: false });
  reset();
});

test('adminFounderNumbersState: يقبل الاستجابة الكاملة ويعيدها كما هي', async () => {
  setAdminPanelSupabaseClient(makeClient(async (name) => {
    assert.equal(name, ADMIN_FOUNDER_NUMBERS_STATE_RPC);
    return { data: FOUNDER_VALID, error: null };
  }));
  const result = await adminFounderNumbersState();
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok ? result.data : null, {
    enabled: true,
    lastFounderNumber: 3,
    updatedAt: FOUNDER_VALID.updated_at,
  });
  reset();
});

test('parseActionResult العام وmessageReviewFetch لم يتغيرا: ok:false بيانات مقصودة', async () => {
  // suspendUser يستخدم parseActionResult العام عمداً: أي كائن نتيجة صالحة.
  setAdminPanelSupabaseClient(makeClient(async () => ({
    data: { ok: false, error: 'بيانات لا فشل' },
    error: null,
  })));
  const suspended = await suspendUser({ userId: 'u-1', reason: 'r', endAt: null });
  assert.equal(suspended.ok, true);
  if (suspended.ok) {
    assert.deepEqual(suspended.data, { ok: false, error: 'بيانات لا فشل' });
  }

  // messageReviewFetch يعيد الرفض الصريح داخل بيانات ناجحة كما كان.
  setAdminPanelSupabaseClient(makeClient(async () => ({
    data: { ok: false, result: 'denied', reason: 'grant not active' },
    error: null,
  })));
  const fetched = await messageReviewFetch({ grantId: 'g1' });
  assert.equal(fetched.ok, true);
  assert.equal(fetched.ok && !fetched.data.ok ? fetched.data.reason : null, 'grant not active');
  reset();
});