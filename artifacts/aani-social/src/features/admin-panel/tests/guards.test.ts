import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canAccessAdminPanel,
  canAccessFinancialPanel,
  actorHasPermission,
  isFinancialOnly,
  isAdminOnly,
} from '../services/guards';
import type { AdminActor } from '../types';

function actor(partial: Partial<AdminActor>): AdminActor {
  return {
    userId: 'u1',
    capability: 'none',
    permissions: [],
    authenticated: true,
    ...partial,
  };
}

test('fail-closed: actor = null → لا وصول ولا صلاحية', () => {
  assert.equal(canAccessAdminPanel(null), false);
  assert.equal(canAccessFinancialPanel(null), false);
  assert.equal(actorHasPermission(null, 'admin.users.manage'), false);
  assert.equal(isFinancialOnly(null), false);
  assert.equal(isAdminOnly(null), false);
});

test('fail-closed: جلسة غير مصادقة → لا وصول', () => {
  const a = actor({ capability: 'admin', authenticated: false });
  assert.equal(canAccessAdminPanel(a), false);
  assert.equal(actorHasPermission(a, 'admin.users.manage'), false);
});

test('الحساب المالي: لا يدخل لوحة الإدارة، يدخل المالية فقط', () => {
  const a = actor({ capability: 'financial', permissions: ['financial.balance.read'] });
  assert.equal(canAccessAdminPanel(a), false);
  assert.equal(canAccessFinancialPanel(a), true);
  assert.equal(isFinancialOnly(a), true);
  assert.equal(isAdminOnly(a), false);
  assert.equal(actorHasPermission(a, 'financial.balance.read'), true);
  assert.equal(actorHasPermission(a, 'admin.users.manage'), false);
});

test('الحساب الإداري: يدخل اللوحة، لا المالية', () => {
  const a = actor({ capability: 'admin', permissions: ['admin.users.manage'] });
  assert.equal(canAccessAdminPanel(a), true);
  assert.equal(canAccessFinancialPanel(a), false);
  assert.equal(isAdminOnly(a), true);
  assert.equal(actorHasPermission(a, 'admin.users.manage'), true);
  assert.equal(actorHasPermission(a, 'financial.balance.read'), false);
});

test('الحساب الرسمي: لا يدخل اللوحة ولا المالية حتى لو حمل صلاحية رسمية', () => {
  const a = actor({ capability: 'official', permissions: ['core.official.posts.create' as never] });
  assert.equal(canAccessAdminPanel(a), false);
  assert.equal(canAccessFinancialPanel(a), false);
  assert.equal(isFinancialOnly(a), false);
  assert.equal(isAdminOnly(a), false);
  assert.equal(actorHasPermission(a, 'admin.users.manage'), false);
  assert.equal(actorHasPermission(a, 'financial.balance.read'), false);
});

test('none: لا شيء', () => {
  const a = actor({ capability: 'none' });
  assert.equal(canAccessAdminPanel(a), false);
  assert.equal(canAccessFinancialPanel(a), false);
  assert.equal(actorHasPermission(a, 'admin.users.manage'), false);
});

test('actorHasPermission يعتمد على قائمة الصلاحيات الفعلية لا الدور وحده', () => {
  // دور admin لكن بلا صلاحية مفوّضة معيّنة → false (إن لم تكن افتراضية).
  const a = actor({ capability: 'admin', permissions: [] });
  // audit.read افتراضية للإداري → true عبر الاحتياط.
  assert.equal(actorHasPermission(a, 'admin.audit.read'), true);
  // messages.review افتراضية أيضاً → true.
  assert.equal(actorHasPermission(a, 'admin.messages.review'), true);
});

test('تزوير قائمة الصلاحيات في العميل لا يمنح صلاحية خارج النطاق (الخادم يحسم)', () => {
  // حتى لو أرسل العميل قائمة تحوي صلاحية مالية لدور إداري، guards + الخادم يرفضان.
  const a = actor({ capability: 'admin', permissions: ['financial.balance.read' as never] });
  // canAccessFinancialPanel يعتمد على النطاق (admin) → false.
  assert.equal(canAccessFinancialPanel(a), false);
  assert.equal(isAdminOnly(a), true);
});