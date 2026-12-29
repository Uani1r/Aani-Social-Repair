/**
 * وسام الوردة في لوحة الإدارة — اختبارات حقيقية للخدمات والواجهة والترحيل.
 *
 * ما يُختبر هنا:
 *  1. منح الوسام لحساب لا يمتلكه: النداء الخادمي الصحيح وقراءة الحالة الفعلية.
 *  2. سحبه من حساب يمتلكه.
 *  3. رفض الخادم (بلا صلاحية) لا يُعلن نجاحاً في الواجهة.
 *  4. لا يرسل العميل حالة الوسام ولا هوية المسؤول: الخادم وحده يقرّرهما.
 *  5. لا تحديث مباشر من واجهة الإدارة على profiles.
 *  6. سجل التدقيق والحدود والحماية في الترحيل 20271232000000.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';
import { setAdminPanelSupabaseClient } from '../services/client';
import {
  ADMIN_DEFAULT_ACTION_REASON,
  ADMIN_GRANT_ROSE_BADGE_RPC,
  ADMIN_REVOKE_ROSE_BADGE_RPC,
  ADMIN_ROSE_BADGE_STATE_RPC,
  adminRoseBadgeState,
  grantRoseBadge,
  parseAdminRoseBadgeResult,
  parseAdminRoseBadgeState,
  revokeRoseBadge,
} from '../services/rpc';

type RpcCall = { name: string; params: Record<string, unknown> };

type RpcImpl = (name: string, params: Record<string, unknown>) => Promise<{ data: unknown; error: unknown | null }>;

function makeClient(impl: RpcImpl): SupabaseClient {
  return { rpc: impl } as unknown as SupabaseClient;
}

function recordCalls(response: { data: unknown; error?: unknown | null }): RpcCall[] {
  const calls: RpcCall[] = [];
  setAdminPanelSupabaseClient(makeClient(async (name, params) => {
    calls.push({ name, params });
    return { data: response.data, error: response.error ?? null };
  }));
  return calls;
}

function reset(): void {
  setAdminPanelSupabaseClient(null);
}

const ACCOUNT = 'b0000000-0000-4000-8000-00000000b001';

test('منح الوردة: نداء خادمي واحد بلا حالة يرسلها العميل', async () => {
  const calls = recordCalls({
    data: { ok: true, user_id: ACCOUNT, rose_badge_enabled: true, changed: true },
  });

  const result = await grantRoseBadge({ userId: ACCOUNT });
  reset();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, ADMIN_GRANT_ROSE_BADGE_RPC);
  assert.deepEqual(Object.keys(calls[0].params).sort(), ['p_reason', 'p_user_id']);
  assert.equal(calls[0].params.p_user_id, ACCOUNT);
  // السبب الافتراضي الإداري يُرسل من الخدمة، ولا يكتبه المسؤول في الواجهة.
  assert.equal(calls[0].params.p_reason, ADMIN_DEFAULT_ACTION_REASON);
  // لا يُرسل العميل حالة الوسام: الخادم وحده يقرّرها.
  assert.equal('p_enabled' in calls[0].params, false);
  assert.equal('rose_badge_enabled' in calls[0].params, false);

  assert.equal(result.ok, true);
  assert.deepEqual(result.ok ? result.data : null, { enabled: true, changed: true });
});

test('سحب الوردة: نداء خادمي منفصل يعيد الحالة الفعلية بعد السحب', async () => {
  const calls = recordCalls({
    data: { ok: true, user_id: ACCOUNT, rose_badge_enabled: false, changed: true },
  });

  const result = await revokeRoseBadge({ userId: ACCOUNT });
  reset();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, ADMIN_REVOKE_ROSE_BADGE_RPC);
  assert.deepEqual(Object.keys(calls[0].params).sort(), ['p_reason', 'p_user_id']);
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok ? result.data : null, { enabled: false, changed: true });
});

test('رفض الخادم (حساب عادي أو حساب محمي) لا يُعدّ نجاحاً', async () => {
  setAdminPanelSupabaseClient(makeClient(async () => ({
    data: null,
    error: { message: 'not authorized: admin.users.manage', code: '42501' },
  })));
  const granted = await grantRoseBadge({ userId: ACCOUNT });
  const revoked = await revokeRoseBadge({ userId: ACCOUNT });
  reset();

  assert.equal(granted.ok, false);
  assert.equal(revoked.ok, false);
  assert.equal(granted.ok ? '' : granted.error, 'not authorized: admin.users.manage');
  assert.equal(granted.ok ? undefined : granted.code, '42501');
});

test('رد غير صالح من الخادم يُرفض (fail-closed) فلا تُعرض حالة مخترعة', async () => {
  // ok !== true: لا امتلاك ولا تغيير.
  assert.equal(parseAdminRoseBadgeResult({ ok: false }), null);
  assert.equal(parseAdminRoseBadgeResult({}), null);
  assert.equal(parseAdminRoseBadgeResult(null), null);
  assert.equal(parseAdminRoseBadgeState({ user_id: ACCOUNT }), null);
  assert.equal(parseAdminRoseBadgeState('ok'), null);

  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { ok: true }, error: null })));
  const state = await adminRoseBadgeState(ACCOUNT);
  reset();
  assert.equal(state.ok, true);
  // ok=true بلا امتلاك صريح → غير مملوك، ولا موضع.
  assert.deepEqual(state.ok ? state.data : null, { enabled: false, x: null, y: null, scale: null });
});

test('قراءة حالة الوسام: نداء خادمي واحد بالهدف وحده', async () => {
  const calls = recordCalls({
    data: { ok: true, user_id: ACCOUNT, enabled: true, x: 42.5, y: 71, scale: 1.25 },
  });

  const state = await adminRoseBadgeState(ACCOUNT);
  reset();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, ADMIN_ROSE_BADGE_STATE_RPC);
  assert.deepEqual(calls[0].params, { p_user_id: ACCOUNT });
  assert.deepEqual(state.ok ? state.data : null, { enabled: true, x: 42.5, y: 71, scale: 1.25 });
});

test('واجهة القسم: زر المنح/السحب بتأكيد صغير وبلا سبب مكتوب', () => {
  const accounts = readFileSync(
    new URL('../components/console/AccountsSection.tsx', import.meta.url),
    'utf8',
  );

  // الزر يقلب بين «منح وردة» و«سحب الوردة» من حالة الخادم وحدها.
  assert.match(accounts, /\{roseBadge\?\.enabled === true \? 'سحب الوردة' : 'منح وردة'\}/);
  assert.match(accounts, /adminRoseBadgeState\(detailsFor\.id\)/);
  assert.match(accounts, /grantRoseBadge\(\{ userId: target\.id \}\)/);
  assert.match(accounts, /revokeRoseBadge\(\{ userId: target\.id \}\)/);

  // تأكيد صغير قبل التنفيذ، ولا حقل سبب يكتبه المسؤول.
  assert.match(accounts, /هل تريد منح وسام الوردة لهذا الحساب؟/);
  assert.match(accounts, /هل تريد سحب وسام الوردة من هذا الحساب؟/);
  assert.equal(accounts.includes('roseReason'), false, 'لا حقل سبب للوسام في الواجهة');

  // الحالة تُقرأ من الخادم بعد التنفيذ قبل عرضها.
  assert.match(accounts, /if \(state\.ok\) \{\s*setRoseBadge\(state\.data\)/);

  // لا تحديث مباشر على profiles من الإدارة: كل الأفعال عبر RPC.
  assert.equal(accounts.includes("from('profiles')"), false, 'لا كتابة مباشرة على جدول profiles');
  assert.equal(accounts.includes('rose_badge_enabled'), false, 'الحالة لا تُكتب من الواجهة');
});

test('الخدمة: أسماء RPC الخادمية وأسماء الدوال، ولا كتابة عميل على الجدول', () => {
  const source = readFileSync(new URL('../services/rpc.ts', import.meta.url), 'utf8');

  assert.match(source, /ADMIN_GRANT_ROSE_BADGE_RPC = 'aani_admin_grant_rose_badge'/);
  assert.match(source, /ADMIN_REVOKE_ROSE_BADGE_RPC = 'aani_admin_revoke_rose_badge'/);
  assert.match(source, /ADMIN_ROSE_BADGE_STATE_RPC = 'aani_admin_rose_badge_state'/);

  // لا يُرسل العميل حالة الوسام ولا هوية المسؤول في أي نداء (قسم الوسام وحده؛
  // قسم الرقم التأسيسي الإداري له p_enabled الخاص به ولا علاقة له بالوسام).
  const roseStart = source.indexOf('// ——— وسام الوردة');
  const roseEnd = source.indexOf('export function deleteUser');
  assert.ok(roseStart >= 0 && roseEnd > roseStart, 'قسم وسام الوردة موجود');
  const roseSection = source.slice(roseStart, roseEnd);
  assert.equal(roseSection.includes('p_enabled'), false, 'لا وسيط حالة من العميل');
  assert.equal(source.includes('p_actor'), false, 'لا هوية مسؤول من العميل');
  assert.equal(/from\('profiles'\)/.test(source), false, 'لا وصول مباشر للجدول من الخدمة');
});

test('الترحيل 20271232000000: الأعمدة والحدود والحماية والتدقيق', () => {
  const sql = readFileSync(
    new URL('../../../../supabase/migrations/20271232000000_aani_profile_rose_badge.sql', import.meta.url),
    'utf8',
  );

  // 1) الأعمدة الأربعة: الحالة افتراضياً غير مملوكة، والموضع اختياري.
  assert.match(sql, /add column if not exists rose_badge_enabled boolean not null default false/);
  assert.match(sql, /add column if not exists rose_badge_x numeric\(6, 3\)/);
  assert.match(sql, /add column if not exists rose_badge_y numeric\(6, 3\)/);
  assert.match(sql, /add column if not exists rose_badge_scale numeric\(4, 3\) not null default 1/);

  // 2) حدود آمنة للإحداثيات والحجم (0..100 و0.6..2.2).
  assert.match(sql, /aani_profiles_rose_badge_x_range[\s\S]*?rose_badge_x >= 0 and rose_badge_x <= 100/);
  assert.match(sql, /aani_profiles_rose_badge_y_range[\s\S]*?rose_badge_y >= 0 and rose_badge_y <= 100/);
  assert.match(sql, /aani_profiles_rose_badge_scale_range[\s\S]*?rose_badge_scale >= 0.6 and rose_badge_scale <= 2.2/);

  // 3) منح الأعمدة: قراءة للجميع، وكتابة الإحداثيات والحجم لصاحب الحساب وحده.
  assert.match(sql, /grant select \(rose_badge_enabled, rose_badge_x, rose_badge_y, rose_badge_scale\)/);
  assert.match(
    sql,
    /grant update \(rose_badge_x, rose_badge_y, rose_badge_scale\)\s*\n?\s*on table public\.profiles to authenticated/,
  );
  assert.match(
    sql,
    /revoke update \(rose_badge_enabled, rose_badge_x, rose_badge_y, rose_badge_scale\)\s*\n?\s*on table public\.profiles from anon, authenticated/,
  );
  assert.equal(/grant update on table public\.profiles/i.test(sql), false, 'لا منح UPDATE لجدول profiles كله');
  assert.match(sql, /revoke update on table public\.profiles from anon/);

  // 4) حارس العمود: INVOKER (لا definer) كي يرى دور المستدعي الفعلي.
  assert.match(sql, /create or replace function public\.aani_guard_rose_badge_flag\(\)[\s\S]*?security invoker/);
  assert.match(sql, /rose badge ownership is admin-only' using errcode = '42501'/);
  assert.match(sql, /before insert or update of rose_badge_enabled on public\.profiles/);

  // 5) الإجراء الإداري: الصلاحية الحالية، والهوية من الجلسة، والحسابات المحمية.
  assert.match(sql, /perform public\._aani_admin_require\('admin\.users\.manage'\)/);
  assert.match(sql, /public\._aani_admin_is_protected\(p_user_id\)/);
  assert.match(sql, /_aani_admin_write_audit\(\s*v_action, 'user', p_user_id, btrim\(p_reason\), 'ok'/);
  assert.match(sql, /'grant_rose_badge' else 'revoke_rose_badge'/);
  assert.match(sql, /'rose_badge_enabled', p_enabled/);
  assert.match(sql, /'changed', v_changed/);

  // 6) لا منح تنفيذ لـanon، ولا للعميل على الدالة الداخلية.
  assert.match(sql, /revoke all on function public\._aani_admin_set_rose_badge[\s\S]*from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.aani_admin_grant_rose_badge\(uuid, text\) to authenticated/);
  assert.match(sql, /grant execute on function public\.aani_admin_revoke_rose_badge\(uuid, text\) to authenticated/);
  assert.equal(
    /grant execute on function public\.aani_admin_grant_rose_badge\(uuid, text\) to (anon|public)/.test(sql),
    false,
    'لا تنفيذ لـanon',
  );

  // 7) لا يمسّ بيانات المستخدمين: لا تحديث/حذف صفوف، ولا حذف عمود، ولا إعادة ضبط.
  assert.equal(/update public\.profiles\s+set (?!rose_badge_enabled)/i.test(sql), false, 'لا تعديل أعمدة أخرى');
  assert.equal(/delete from public\.profiles/i.test(sql), false, 'لا حذف صفوف الملفات');
  assert.equal(/drop column/i.test(sql), false, 'لا حذف أعمدة قائمة');
  assert.equal(/truncate/i.test(sql), false, 'لا تفريغ أي جدول');
});
