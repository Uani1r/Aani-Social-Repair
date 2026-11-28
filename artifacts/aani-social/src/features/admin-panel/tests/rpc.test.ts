import assert from 'node:assert/strict';
import test from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';
import { setAdminPanelSupabaseClient } from '../services/client';
import {
  fetchAdminActor,
  hasPermissionServer,
  isAdminServer,
  isFinancialServer,
  suspendUser,
  recommendPost,
  messageReviewOpen,
  ADMIN_ACTOR_RPC,
  ADMIN_HAS_PERMISSION_RPC,
  ADMIN_SUSPEND_USER_RPC,
  ADMIN_RECOMMEND_POST_RPC,
  ADMIN_MESSAGE_REVIEW_OPEN_RPC,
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

test('fetchAdminActor: fail-closed عند غياب العميل', async () => {
  setAdminPanelSupabaseClient(null);
  assert.equal(await fetchAdminActor(), null);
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
  const r = await messageReviewOpen({ userA: 'a1', userB: 'b1', messageRef: null, legalRef: 'CASE-123', reason: 'سبب' });
  assert.equal(r.ok, true);
  assert.equal(captured?.p_user_a, 'a1');
  assert.equal(captured?.p_user_b, 'b1');
  assert.equal(captured?.p_legal_ref, 'CASE-123');
  assert.equal(captured?.p_duration_hours, 24, 'المدة الافتراضية 24 ساعة');
  reset();
});

test('النتيجة غير القياسية → fail-closed (لا نجاح)', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: 'OK', error: null })));
  const r = await suspendUser({ userId: 'u', reason: 'r', endAt: null });
  assert.equal(r.ok, false);
  reset();
});