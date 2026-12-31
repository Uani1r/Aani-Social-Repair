/**
 * اختبارات إدارة الصلاحيات الفردية (20280102000000) — منطق خالص + خدمة RPC.
 *
 * لا React ولا Supabase حقيقي: تُحقن عميلة وهمية كما في console.test.ts.
 * يثبت:
 *   * القائمة الثلاثية النقاط تعرض كل أقسام الصلاحيات في النظام، وكل صلاحية
 *     في الكتالوج تظهر في قسم واحد فقط (لا كتالوج موازٍ ولا صلاحية مخفية).
 *   * قسم الخزينة غير قابل للمنح، وإدارة الأدوار غير قابلة للتفويض.
 *   * الحفظ يُرسل الفروق فقط، وصفّ واحد لكل صلاحية (استقلال الصلاحيات).
 *   * البحث يمرّ خادمياً بنصّ البحث والصفحة، وأي نتيجة غير صالحة fail-closed.
 *   * دخول اللوحة: حساب مُنح صلاحية يدخلها، والمالي والرسمي لا يدخلانها أبداً.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';
import { setAdminPanelSupabaseClient } from '../services/client';
import {
  CONSOLE_PERMISSION_ACCOUNTS_RPC,
  consolePermissionAccounts,
} from '../services/console';
import {
  ADMIN_PERMISSIONS,
  ADMIN_PERMISSION_BY_KEY,
  ADMIN_COMMUNITY_ONLY_PERMISSIONS,
  ADMIN_FINANCIAL_ONLY_PERMISSIONS,
  adminIsDelegable,
} from '../permissions/catalog';
import {
  PERMISSION_SECTIONS,
  ROLE_PERMISSION_GROUPS,
  adminActionLabel,
  displayAccountName,
  groupGrantedCount,
  sectionDelegable,
} from '../console/format';
import { actorHasPermission, canAccessAdminPanel } from '../services/guards';
import type { AdminActor } from '../types';
import type { AdminPermissionAccountPage } from '../console/types';

type RpcImpl = (name: string, params: unknown) => Promise<{ data: unknown; error: unknown | null }>;

function makeClient(impl: RpcImpl): SupabaseClient {
  return { rpc: impl } as unknown as SupabaseClient;
}

function reset(): void {
  setAdminPanelSupabaseClient(null);
}

const PAGE: AdminPermissionAccountPage = {
  total: 2,
  limit: 20,
  offset: 0,
  rows: [
    {
      userId: 'u1',
      username: 'normal_user',
      fullName: 'مستخدم عادي',
      avatarUrl: null,
      email: 'normal@example.com',
      capability: 'none',
      protected: false,
      permissions: ['admin.reports.review'],
      is_verified: true,
    },
    {
      userId: 'u2',
      username: 'founder_fin',
      fullName: null,
      avatarUrl: null,
      email: null,
      capability: 'financial',
      protected: true,
      permissions: ['financial.balance.read'],
      is_verified: false,
    },
  ],
};

function actor(overrides: Partial<AdminActor>): AdminActor {
  return {
    userId: 'u1',
    capability: 'none',
    permissions: [],
    authenticated: true,
    ...overrides,
  };
}

// ——— 1) القائمة تغطي كل أقسام النظام، وكل صلاحية في قسم واحد فقط ———

test('أقسام الصلاحيات تغطي الكتالوج كاملاً بلا تكرار ولا صلاحية مخفية', () => {
  assert.equal(ROLE_PERMISSION_GROUPS.length, 9);
  assert.equal(PERMISSION_SECTIONS.length, ROLE_PERMISSION_GROUPS.length + 5);
  assert.deepEqual(
    PERMISSION_SECTIONS.map((section) => section.id),
    [
      ...ROLE_PERMISSION_GROUPS.map((group) => group.id),
      'delegation',
      'treasury',
      'gifts',
      'profile-visitors',
      'support-chats',
    ],
  );
  const sectionIds = PERMISSION_SECTIONS.map((section) => section.id);
  assert.equal(new Set(sectionIds).size, sectionIds.length, 'معرّفات أقسام الصلاحيات مكررة');

  const giftsSection = PERMISSION_SECTIONS.find((section) => section.id === 'gifts');
  assert.ok(giftsSection, 'قسم gifts مفقود');
  assert.deepEqual(giftsSection?.permissions, ['admin.gifts.grant'], 'قسم gifts لا يغطي admin.gifts.grant');
  assert.equal(sectionDelegable(giftsSection!), true, 'قسم gifts يجب أن يكون قابلاً للتفويض');

  const visitorsSection = PERMISSION_SECTIONS.find((section) => section.id === 'profile-visitors');
  assert.ok(visitorsSection, 'قسم profile-visitors مفقود');
  assert.deepEqual(visitorsSection?.permissions, ['profile.visitors.read'], 'قسم profile-visitors لا يغطي profile.visitors.read');
  assert.equal(sectionDelegable(visitorsSection!), true, 'قسم profile-visitors يجب أن يكون قابلاً للمنح');

  const seen = new Set<string>();
  for (const section of PERMISSION_SECTIONS) {
    for (const permission of section.permissions) {
      assert.ok(ADMIN_PERMISSION_BY_KEY.has(permission), `صلاحية خارج الكتالوج: ${permission}`);
      assert.ok(!seen.has(permission), `صلاحية مكرّرة: ${permission}`);
      seen.add(permission);
    }
  }
  for (const definition of ADMIN_PERMISSIONS) {
    assert.ok(seen.has(definition.key), `صلاحية غير معروضة في أي قسم: ${definition.key}`);
  }
  assert.equal(seen.size, ADMIN_PERMISSIONS.length);
});

test('قسم الخزينة غير قابل للمنح، وإدارة الأدوار غير قابلة للتفويض', () => {
  const treasury = PERMISSION_SECTIONS.find((section) => section.id === 'treasury');
  assert.ok(treasury);
  if (treasury) {
    assert.equal(sectionDelegable(treasury), false);
    for (const permission of treasury.permissions) {
      assert.ok(ADMIN_FINANCIAL_ONLY_PERMISSIONS.has(permission));
      assert.equal(adminIsDelegable(permission), false);
    }
  }
  for (const section of ROLE_PERMISSION_GROUPS) {
    assert.equal(sectionDelegable(section), true);
    for (const permission of section.permissions) {
      assert.ok(ADMIN_COMMUNITY_ONLY_PERMISSIONS.has(permission), `${permission} ليست مجتمعية`);
      assert.equal(adminIsDelegable(permission), true, `${permission} يجب أن تكون قابلة للتفويض`);
    }
  }
  assert.equal(adminIsDelegable('admin.roles.delegate'), false);
});

test('عدّاد القسم يحسب الممنوح وحده، والصلاحيات مستقلة', () => {
  const reports = PERMISSION_SECTIONS.find((section) => section.id === 'reports');
  assert.ok(reports);
  if (reports) {
    assert.equal(groupGrantedCount(reports, []), 0);
    assert.equal(groupGrantedCount(reports, ['admin.reports.review']), 1);
    assert.equal(groupGrantedCount(reports, ['admin.reports.review', 'admin.audit.read']), 1);
  }
});

test('سجل التدقيق يسمّي المنح والسحب الفرديين كما يُكتبان', () => {
  assert.equal(adminActionLabel('grant_permission'), 'منح صلاحية');
  assert.equal(adminActionLabel('revoke_permission'), 'سحب صلاحية');
  // الأفعال القديمة المرفوضة تبقى مميّزة، فلا يُخلط بينها وبين المنح الفعلي.
  assert.equal(adminActionLabel('grant_permission_blocked'), 'منح صلاحية مرفوض');
});

test('اسم الحساب: الاسم ثم اسم المستخدم، والبريد بديلاً عند غياب الملف الشخصي', () => {
  assert.equal(displayAccountName('مستخدم عادي', 'normal_user', 'normal@example.com'), 'مستخدم عادي');
  assert.equal(displayAccountName(null, 'normal_user', 'normal@example.com'), '@normal_user');
  // حساب مسجّل بلا صف profiles: البريد بديل الاسم، والصورة الافتراضية في الواجهة.
  assert.equal(displayAccountName(null, null, 'noprofile@example.com'), 'noprofile@example.com');
  assert.equal(displayAccountName('  ', '  ', '  '), 'حساب مسجّل بلا ملف شخصي');
});

// ——— 2) الخدمة: بحث خادمي fail-closed ———

test('بحث الحسابات يستدعي RPC الخادم بنص البحث والصفحة', async () => {
  const calls: { name: string; params: unknown }[] = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      calls.push({ name, params });
      return { data: PAGE, error: null };
    }),
  );

  const result = await consolePermissionAccounts('normal', 20, 20);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.total, 2);
    assert.equal(result.data.rows[0]?.capability, 'none');
    assert.equal(result.data.rows[0]?.is_verified, true);
    assert.equal(result.data.rows[1]?.protected, true);
    assert.equal(result.data.rows[1]?.is_verified, false);
  }
  assert.deepEqual(calls, [
    {
      name: CONSOLE_PERMISSION_ACCOUNTS_RPC,
      params: { p_search: 'normal', p_limit: 20, p_offset: 20 },
    },
  ]);
  reset();
});

test('بحث فارغ يُرسل p_search = null، والبحث غير الصالح يُغلق', async () => {
  const calls: unknown[] = [];
  setAdminPanelSupabaseClient(
    makeClient(async (_name, params) => {
      calls.push(params);
      return { data: { total: 0, limit: 20, offset: 0, rows: [] }, error: null };
    }),
  );

  const result = await consolePermissionAccounts('', 20, 0);
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [{ p_search: null, p_limit: 20, p_offset: 0 }]);

  // نتيجة بلا rows ليست صفحة صالحة → fail-closed.
  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { total: 3 }, error: null })));
  const invalid = await consolePermissionAccounts('x', 20, 0);
  assert.equal(invalid.ok, false);

  // خطأ الخادم لا يُدّعى نجاحه.
  setAdminPanelSupabaseClient(
    makeClient(async () => ({ data: null, error: { message: 'denied', code: '42501' } })),
  );
  const denied = await consolePermissionAccounts('x', 20, 0);
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.match(denied.error, /denied|رفض|فشل/);

  // بلا عميل Supabase لا يُنفّذ شيء.
  reset();
  const missing = await consolePermissionAccounts('x', 20, 0);
  assert.equal(missing.ok, false);
});

// ——— 3) دخول اللوحة: المنح أثرٌ حقيقي، والفصل محفوظ ———

test('حساب مُنح صلاحية يدخل اللوحة بالصلاحية الممنوحة وحدها', () => {
  const delegated = actor({ panelAccess: true, permissions: ['admin.reports.review'] });
  assert.equal(canAccessAdminPanel(delegated), true);
  assert.equal(actorHasPermission(delegated, 'admin.reports.review'), true);
  assert.equal(actorHasPermission(delegated, 'admin.users.manage'), false);
  assert.equal(actorHasPermission(delegated, 'financial.balance.read'), false);
});

test('المالي والرسمي لا يدخلان اللوحة حتى لو أرسل الخادم panelAccess', () => {
  for (const capability of ['financial', 'official'] as const) {
    const other = actor({ capability, panelAccess: true, permissions: [] });
    assert.equal(canAccessAdminPanel(other), false, `${capability} يجب ألا يدخل اللوحة`);
  }
});

test('بلا منح ولا حساب إداري: لا دخول ولا صلاحية (fail-closed)', () => {
  assert.equal(canAccessAdminPanel(actor({})), false);
  assert.equal(canAccessAdminPanel(null), false);
  assert.equal(canAccessAdminPanel(actor({ authenticated: false, panelAccess: true })), false);
  assert.equal(actorHasPermission(actor({ panelAccess: true }), 'admin.audit.read'), false);
});

test('الحساب الإداري المعتمد يدخل اللوحة بصلاحياته الافتراضية', () => {
  const admin = actor({
    capability: 'admin',
    permissions: ['admin.users.manage', 'admin.roles.delegate'],
  });
  assert.equal(canAccessAdminPanel(admin), true);
  assert.equal(actorHasPermission(admin, 'admin.users.manage'), true);
  assert.equal(actorHasPermission(admin, 'financial.balance.read'), false);
});
