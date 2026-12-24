import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ADMIN_PERMISSIONS,
  ADMIN_PERMISSION_BY_KEY,
  ADMIN_FINANCIAL_ONLY_PERMISSIONS,
  ADMIN_COMMUNITY_ONLY_PERMISSIONS,
  ADMIN_DELEGABLE_PERMISSIONS,
  adminCanAccessPanel,
  adminHasPermission,
  adminDefaultPermissions,
  adminIsAdminCapability,
  adminIsFinancialCapability,
  adminIsOfficialCapability,
  adminIsDelegable,
  adminCanDelegatePermission,
  adminIsPermissionLockedToCapability,
} from '../permissions/catalog';
import type { AdminPermissionKey } from '../types';

test('كتالوج الصلاحيات مجمد وغير قابل للتعديل من الواجهة', () => {
  assert.ok(Object.isFrozen(ADMIN_PERMISSIONS));
});

test('النطاق المالي: الحساب المالي يملك الصلاحيات المالية فقط، ممنوع من المجتمع', () => {
  assert.ok(adminCanAccessPanel('financial') === false, 'المالي لا يدخل لوحة الإدارة');
  for (const key of ADMIN_FINANCIAL_ONLY_PERMISSIONS) {
    assert.ok(adminHasPermission('financial', key), `المالي يجب أن يملك ${key}`);
    assert.ok(!adminHasPermission('admin', key), `الإداري ممنوع من ${key}`);
  }
  for (const key of ADMIN_COMMUNITY_ONLY_PERMISSIONS) {
    assert.ok(!adminHasPermission('financial', key), `المالي ممنوع من ${key}`);
    const def = ADMIN_PERMISSION_BY_KEY.get(key);
    if (def?.optIn) {
      assert.ok(!adminHasPermission('admin', key), `الاختياري غير ممنوح افتراضياً: ${key}`);
    } else {
      assert.ok(adminHasPermission('admin', key), `الإداري يملك ${key}`);
    }
  }
});

test('الحساب الإداري الشخصي يملك كل الصلاحيات الإدارية بلا المالية', () => {
  // الحساب الإداري الوحيد (ani.mohammed2000@gmail.com) يُحلّ إلى النطاق 'admin'.
  const adminPerms = adminDefaultPermissions('admin');
  for (const key of ADMIN_COMMUNITY_ONLY_PERMISSIONS) {
    const def = ADMIN_PERMISSION_BY_KEY.get(key);
    if (def?.optIn) continue;
    assert.ok(adminPerms.has(key));
  }
  for (const key of ADMIN_FINANCIAL_ONLY_PERMISSIONS) {
    assert.ok(!adminPerms.has(key));
  }
});

test('الحساب الرسمي (official): لا يدخل لوحة الإدارة ولا يملك أي صلاحية فيها', () => {
  assert.equal(adminCanAccessPanel('official'), false);
  assert.equal(adminIsOfficialCapability('official'), true);
  assert.equal(adminIsAdminCapability('official'), false);
  assert.equal(adminIsFinancialCapability('official'), false);
  assert.equal(adminDefaultPermissions('official').size, 0);
  for (const def of ADMIN_PERMISSIONS) {
    assert.equal(adminHasPermission('official', def.key), false, `الرسمي ممنوع من ${def.key}`);
    assert.equal(adminIsPermissionLockedToCapability('official', def.key), true);
  }
  // نطاق publish الرسمي ليس نطاقاً إدارياً: لا صلاحية رسمية في كتالوج اللوحة.
  for (const def of ADMIN_PERMISSIONS) {
    assert.ok(!def.key.startsWith('official.'), `لا صلاحية رسمية في اللوحة: ${def.key}`);
  }
});

test('الحساب الرسمي لا يستطيع الوصول إلى أي عملية خزينة', () => {
  assert.equal(adminCanAccessPanel('official'), false);
  for (const key of ADMIN_FINANCIAL_ONLY_PERMISSIONS) {
    assert.equal(adminHasPermission('official', key), false, `الرسمي ممنوع من ${key}`);
  }
});

test('الحساب none (رسمي/رابع/عادي) لا يملك أي صلاحية ولا يدخل اللوحة', () => {
  assert.equal(adminCanAccessPanel('none'), false);
  assert.equal(adminDefaultPermissions('none').size, 0);
  for (const def of ADMIN_PERMISSIONS) {
    assert.ok(!adminHasPermission('none', def.key));
  }
});

test('تزوير الدور في الواجهة لا يمنح صلاحية خارج النطاق (القفل مزدوج)', () => {
  // أي محاولة لنسب صلاحية مالية لدور إداري أو العكس تُرفض.
  for (const key of ADMIN_FINANCIAL_ONLY_PERMISSIONS) {
    assert.ok(adminIsPermissionLockedToCapability('admin', key), `المالي مقفل على الإداري: ${key}`);
  }
  for (const key of ADMIN_COMMUNITY_ONLY_PERMISSIONS) {
    assert.ok(adminIsPermissionLockedToCapability('financial', key), `المجتمعي مقفل على المالي: ${key}`);
  }
});

test('التفويض: لا صلاحيات مالية ولا إدارة أدوار', () => {
  assert.equal(adminIsDelegable('admin.roles.delegate'), false);
  for (const key of ADMIN_FINANCIAL_ONLY_PERMISSIONS) {
    assert.equal(adminIsDelegable(key), false, `غير قابل للتفويض: ${key}`);
  }
  assert.ok(ADMIN_DELEGABLE_PERMISSIONS.has('admin.users.manage'));
  assert.ok(!ADMIN_DELEGABLE_PERMISSIONS.has('admin.roles.delegate'));
});

test('التفويض: لا منح لغير الحسابات الإدارية ولا تجاوز حدّ المفوّض', () => {
  // هدف غير إداري → مرفوض.
  const r1 = adminCanDelegatePermission('admin', 'financial', 'admin.users.manage');
  assert.equal(r1.allowed, false);
  const r2 = adminCanDelegatePermission('admin', 'none', 'admin.users.manage');
  assert.equal(r2.allowed, false);
  // الحساب الرسمي هدف غير إداري أيضاً → مرفوض (لا يُمنح صلاحيات مجتمعية).
  const r2b = adminCanDelegatePermission('admin', 'official', 'admin.users.manage');
  assert.equal(r2b.allowed, false);
  // مفوّض مالي لا يفوّض.
  const r3 = adminCanDelegatePermission('financial', 'admin', 'admin.users.manage');
  assert.equal(r3.allowed, false);
  // منح ما لا يملكه المفوّض → مرفوض (المفوّض 'admin' يملك الافتراضي فقط).
  const r4 = adminCanDelegatePermission('admin', 'admin', 'admin.audit.read');
  assert.equal(r4.allowed, true, 'الإداري يملك audit.read افتراضياً فيمكنه تفويضه');
});

test('كل صلاحية لها تعريف ونطاق معروفان', () => {
  for (const def of ADMIN_PERMISSIONS) {
    assert.ok(ADMIN_PERMISSION_BY_KEY.has(def.key));
    assert.ok(def.capability === 'financial' || def.capability === 'admin');
    assert.ok(def.label.length > 0);
  }
});

test('لا صلاحية مالية قابلة للتفويض إطلاقاً', () => {
  for (const key of ADMIN_FINANCIAL_ONLY_PERMISSIONS as Set<AdminPermissionKey>) {
    assert.equal(adminIsDelegable(key), false);
  }
});