/**
 * اختبار مدخل «تقرير الجرد المالي» في إعدادات الملف الشخصي.
 *
 * يثبت: وجود الخيار أولاً قبل «الإدارة» وقبل «الحساب والخصوصية»، وتصميمه
 * الأبيض/الأسود، وظهوره المشروط بصاحب الإعدادات نفسه ودور المؤسس والصلاحية
 * الخادمية (fail-closed)، وفتحه المسار القائم، وعدم إنشاء شاشة جديدة أو صلاحية
 * جديدة أو تغيير RBAC.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const PROFILE_SOURCE = readFileSync(new URL('./ProfilePage.tsx', import.meta.url), 'utf8');
const APP_SOURCE = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const DEFINITIONS_SOURCE = readFileSync(
  new URL('../features/core-accounts/roles/definitions.ts', import.meta.url),
  'utf8',
);

// نأخذ آخر ورود للعنوان: الأول قد يكون تعليقاً توثيقياً لا صفّ الإعدادات نفسه.
const ENTRY_LABEL = "t('settings.financialReport')";

test('الخيار موجود في إعدادات الملف الشخصي ويسبق الإدارة والحساب والخصوصية', () => {
  const entry = PROFILE_SOURCE.lastIndexOf(ENTRY_LABEL);
  const admin = PROFILE_SOURCE.indexOf("t('settings.admin')");
  const privacy = PROFILE_SOURCE.indexOf("t('settings.accountPrivacy')");
  assert.ok(entry >= 0, 'الخيار غير موجود في الإعدادات');
  assert.ok(admin > entry, 'الخيار ليس قبل «الإدارة»');
  assert.ok(privacy > entry, 'الخيار ليس قبل عنوان «الحساب والخصوصية»');
});

test('التصميم أبيض/أسود بنفس صفوف الإعدادات وأيقونة FileChartColumn', () => {
  const entry = PROFILE_SOURCE.lastIndexOf(ENTRY_LABEL);
  assert.ok(entry > 0, 'الخيار غير موجود');
  const block = PROFILE_SOURCE.slice(Math.max(0, entry - 900), entry + 200);
  assert.match(block, /#FFFFFF/);
  assert.match(block, /#000000/);
  assert.match(block, /profile-settings-row/);
  assert.match(block, /FileChartColumn/);
  assert.ok(/FileChartColumn/.test(PROFILE_SOURCE), 'الأيقونة غير مستوردة');
});

test('الظهور مشروط بـ own ودور المؤسس والصلاحية الخادمية ويفشل مغلقاً', () => {
  assert.ok(PROFILE_SOURCE.includes('useCoreAccount'), 'لا يُقرأ الدور من useCoreAccount');
  assert.ok(PROFILE_SOURCE.includes('coreHasPermissionServer'), 'لا يُتحقق خادمياً من الصلاحية');
  assert.ok(PROFILE_SOURCE.includes('FINANCIAL_INVENTORY_PERMISSION'), 'الصلاحية القائمة غير مستخدمة');
  assert.ok(PROFILE_SOURCE.includes('showFinancialInventoryEntry'), 'لا شرط عرض صريح');
  assert.ok(PROFILE_SOURCE.includes('role === \'founder\''), 'الشرط لا يفرض دور المؤسس');
  assert.ok(PROFILE_SOURCE.includes('setFinancialInventoryAllowed(false)'), 'لا رفض مغلق عند الفشل');
  assert.ok(PROFILE_SOURCE.includes('.catch('), 'لا معالجة لفشل التحقق');
  assert.ok(PROFILE_SOURCE.includes('!coreAccount.loading'), 'لا انتظار لتحميل الدور');
  assert.ok(PROFILE_SOURCE.includes('!coreAccount.error'), 'لا رفض عند خطأ الدور');
  assert.ok(PROFILE_SOURCE.includes('own'), 'لا شرط صاحب الحساب');
});

test('الضغط يغلق الإعدادات ويفتح المسار القائم بلا شاشة جديدة', () => {
  assert.ok(
    PROFILE_SOURCE.includes('href="/core/founder/financial-inventory"'),
    'المسار غير مستخدم',
  );
  const href = PROFILE_SOURCE.indexOf('href="/core/founder/financial-inventory"');
  const block = PROFILE_SOURCE.slice(Math.max(0, href - 400), href + 400);
  assert.ok(block.includes('onClick={closeSettingsOverlay}'), 'لا يُغلق الإعدادات عند الفتح');
  assert.ok(
    !PROFILE_SOURCE.includes('FinancialInventoryPage'),
    'الشاشة أُعيد إنشاؤها داخل الملف الشخصي',
  );
  assert.ok(
    /<Route path="\/core\/founder\/financial-inventory">/.test(APP_SOURCE),
    'المسار القائم غير مسجّل في App.tsx',
  );
});

test('لا صلاحية جديدة ولا تغيير في RBAC', () => {
  assert.ok(
    DEFINITIONS_SOURCE.includes("key: 'core.founder.financial.read'"),
    'الصلاحية القائمة غير موجودة',
  );
  assert.ok(
    DEFINITIONS_SOURCE.includes("allowedRoles: new Set(['founder'])"),
    'الصلاحية لم تبق محصورة في المؤسس',
  );
});
