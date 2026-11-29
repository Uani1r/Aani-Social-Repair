import assert from 'node:assert/strict';
import test from 'node:test';

import { supabase as sharedSupabase } from '@/lib/supabase';
import { setAdminPanelSupabaseClient } from '../services/client';
import { ADMIN_MY_SUSPENSION_RPC, fetchMySuspension } from '../services/rpc';

type RpcOutcome = { data: unknown; error: { message?: string } | Error | null };
type RpcImpl = (name: string, params: unknown) => Promise<RpcOutcome>;

/**
 * يستبدل rpc في العميل المشترك مؤقتاً (بلا أي شبكة) ويُعيد دالة الاسترجاع.
 * هذا يُثبت مسار العميل المشترك نفسه، لا عميلاً مُحقوناً.
 */
function stubSharedRpc(impl: RpcImpl): () => void {
  const target = sharedSupabase as unknown as { rpc?: unknown };
  const hadOwnRpc = Object.prototype.hasOwnProperty.call(target, 'rpc');
  const original = target.rpc;
  target.rpc = impl;
  return () => {
    if (hadOwnRpc) target.rpc = original;
    else delete target.rpc;
  };
}

test('fetchMySuspension يرسل aani_admin_my_suspension عبر العميل المشترك', async () => {
  assert.equal(ADMIN_MY_SUSPENSION_RPC, 'aani_admin_my_suspension');
  const calls: string[] = [];
  const restore = stubSharedRpc(async (name) => {
    calls.push(name);
    return { data: { suspended: false, suspension: null, appeal: null }, error: null };
  });
  try {
    setAdminPanelSupabaseClient(null);
    const result = await fetchMySuspension();
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.data.suspended, false);
    assert.deepEqual(calls, [ADMIN_MY_SUSPENSION_RPC]);
  } finally {
    restore();
  }
});

test('fetchMySuspension ينقل خطأ الخادم الحقيقي (لا خطأ تهيئة وهمي)', async () => {
  const restore = stubSharedRpc(async () => ({ data: null, error: { message: 'JWT expired' } }));
  try {
    setAdminPanelSupabaseClient(null);
    const result = await fetchMySuspension();
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.error, 'JWT expired');
      assert.ok(!result.error.includes('تهيئة العميل'));
      assert.ok(!result.error.includes('غير متاح'));
    }
  } finally {
    restore();
  }
});

test('fetchMySuspension: فشل الشبكة fail-closed برسالة حقيقية', async () => {
  const restore = stubSharedRpc(async () => {
    throw new Error('network down');
  });
  try {
    setAdminPanelSupabaseClient(null);
    const result = await fetchMySuspension();
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error, 'network down');
  } finally {
    restore();
  }
});

test('fetchMySuspension: استجابة غير صالحة fail-closed', async () => {
  const restore = stubSharedRpc(async () => ({ data: 'OK', error: null }));
  try {
    setAdminPanelSupabaseClient(null);
    const result = await fetchMySuspension();
    assert.equal(result.ok, false);
  } finally {
    restore();
  }
});
