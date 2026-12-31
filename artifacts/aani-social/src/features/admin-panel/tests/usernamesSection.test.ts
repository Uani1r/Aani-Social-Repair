import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CONSOLE_SECTIONS, CONSOLE_SECTION_BY_ID } from '../console/sections';
import {
  ADMIN_USERNAMES_GRANT_RPC,
  ADMIN_USERNAMES_LIST_RPC,
  ADMIN_USERNAMES_RESERVE_RPC,
  ADMIN_USERNAMES_SEARCH_RPC,
  parseAdminPremiumUsernames,
  parseAdminUsernameOwners,
} from '../services/rpc';
import { USERNAME_UNAVAILABLE_MESSAGE } from '@/lib/usernameRules';

/**
 * قسم «اليوزرات»: الحماية خادمية والقائمة من الخادم وحده.
 *
 * ما يثبته هذا الاختبار من المصادر:
 *   * القسم موجود بترتيبه وصلاحيته (admin.users.manage) ومربوط في ConsoleShell.
 *   * المكوّن لا يقرأ registry ولا audit مباشرة، ولا يعرض قوائم الحماية المخفية
 *     (A/B/C) في JavaScript العميل، ولا يحدّد المالك أو الحالة بنفسه.
 *   * محلّلات RPC fail-closed: أي صف ناقص أو غير صالح يُرفض.
 *
 * سلوك SQL الفعلي (القوائم، المنح، الحجز، الحذف، التزامن) يغطيه
 * supabase/tests/username_reserved_admin.test.sql على قاعدة CI مؤقتة.
 */

const SECTION_SOURCE = readFileSync(
  new URL('../components/console/UsernamesSection.tsx', import.meta.url),
  'utf8',
);
const SHELL_SOURCE = readFileSync(
  new URL('../components/console/ConsoleShell.tsx', import.meta.url),
  'utf8',
);
const RPC_SOURCE = readFileSync(new URL('../services/rpc.ts', import.meta.url), 'utf8');

test('القسم الرابع عشر «اليوزرات» بصلاحية admin.users.manage', () => {
  const section = CONSOLE_SECTION_BY_ID.get('usernames');
  assert.ok(section, 'قسم اليوزرات غير موجود');
  assert.equal(section?.label, 'اليوزرات');
  assert.equal(section?.permission, 'admin.users.manage');
  assert.equal(section?.order, 14);
  assert.equal(CONSOLE_SECTIONS.length, 16);
  assert.ok(SHELL_SOURCE.includes("openId === 'usernames' ? <UsernamesSection />"), 'القسم غير مربوط في الغلاف');
});

test('المكوّن يعرض العنوان والوصف وصندوق الحجز وزر نسخ الكود الآمن', () => {
  assert.ok(SECTION_SOURCE.includes('إدارة اليوزرات المحجوزة والمميزة ومنحها للمستخدمين.'));
  assert.ok(SECTION_SOURCE.includes('حجز يوزر جديد'));
  assert.ok(
    SECTION_SOURCE.includes('أضف يوزراً جديداً لحجزه ومنع المستخدمين من استخدامه مستقبلاً.'),
  );
  assert.ok(SECTION_SOURCE.includes('حجز اليوزر'));
  assert.ok(SECTION_SOURCE.includes('نسخ الكود'));
  // @ مرئية بجانب الحقل ولا تُخزَّن ضمن الاسم: الحقل يرسل ما كتبه المسؤول كما هو.
  assert.ok(SECTION_SOURCE.includes('>@<'));
  assert.ok(!SECTION_SOURCE.includes('@${reserveInput}'), 'لا تُضاف @ إلى الاسم المخزَّن');

  // النسخ محدود: عنوان ووصف وعدّادات فقط، بلا بيانات مستخدمين ولا قوائم ولا أسرار.
  const copyBlock = SECTION_SOURCE.slice(
    SECTION_SOURCE.indexOf('const copyCode'),
    SECTION_SOURCE.indexOf('// ——— حجز يوزر جديد ———'),
  );
  assert.ok(copyBlock.includes('navigator.clipboard'));
  assert.equal(/uuid|email|owner|registry/i.test(copyBlock), false);
});

test('المكوّن لا يلمس السجل ولا يخترع حالة ولا يعرض القوائم المخفية', () => {
  // لا استعلام REST مباشر على السجل أو سجل التدقيق (القراءة عبر RPC الإداري).
  assert.equal(/\.from\(\s*['"]username_registry/.test(SECTION_SOURCE), false);
  assert.equal(/\.from\(\s*['"]username_registry_audit/.test(SECTION_SOURCE), false);
  assert.ok(!/localStorage/.test(SECTION_SOURCE), 'لا تخزين محلي بديلاً عن الخادم');

  // القوائم المحمية (A/B/C) خادمية وحدها: لا تظهر عناصرها في JavaScript العميل.
  for (const hidden of ['sysadmin', 'helpdesk', 'mastercard', 'gearshop', 'official', 'threads']) {
    assert.equal(SECTION_SOURCE.includes(hidden), false, `عنصر محمي ظاهر في العميل: ${hidden}`);
  }

  // كل فعل يمر عبر RPC إداري، ويعيد القراءة من الخادم بعد النجاح.
  assert.ok(SECTION_SOURCE.includes('adminPremiumUsernames'));
  assert.ok(SECTION_SOURCE.includes('adminReserveUsername'));
  assert.ok(SECTION_SOURCE.includes('adminSearchUsernameOwners'));
  assert.ok(SECTION_SOURCE.includes('adminGrantPremiumUsername'));
  assert.ok(/await load\(\)/.test(SECTION_SOURCE), 'تحديث القائمة من الخادم بعد العملية');

  // النقر المزدوج ممنوع بحالة انشغال، والتأكيد قبل المنح موجود.
  assert.ok(/if \(reserveBusy\) return;/.test(SECTION_SOURCE));
  assert.ok(/if \(grantBusy \|\| !grantUsername \|\| !selectedOwner\) return;/.test(SECTION_SOURCE));
  assert.ok(SECTION_SOURCE.includes('تأكيد المنح'));
  assert.ok(SECTION_SOURCE.includes('usernames-confirm-summary'));

  // لا مصفوفات أسماء بديلة في العميل: الصفوف تُرسم من استجابة الخادم.
  assert.ok(!SECTION_SOURCE.includes("'a', 'b'"));
});

test('أسماء RPC الإدارية هي أسماء الخادم الحقيقية', () => {
  assert.equal(ADMIN_USERNAMES_LIST_RPC, 'aani_admin_premium_usernames');
  assert.equal(ADMIN_USERNAMES_SEARCH_RPC, 'aani_admin_search_username_owners');
  assert.equal(ADMIN_USERNAMES_GRANT_RPC, 'aani_admin_grant_premium_username');
  assert.equal(ADMIN_USERNAMES_RESERVE_RPC, 'aani_admin_reserve_username');
  // السبب ثابت من العميل (قرار إداري)، والهوية تُستمد خادمياً من auth.uid().
  assert.ok(RPC_SOURCE.includes("'grant_premium_username'") || RPC_SOURCE.includes('ADMIN_USERNAMES_GRANT_RPC'));
  assert.ok(/p_reason: ADMIN_DEFAULT_ACTION_REASON/.test(RPC_SOURCE));
  assert.equal(/p_actor|p_admin/.test(RPC_SOURCE), false, 'لا يرسل العميل هوية المسؤول');
});

test('محلّل قائمة الـ36 fail-closed ويقبل الشكل الصحيح فقط', () => {
  const valid = {
    ok: true,
    total: 2,
    granted: 1,
    available: 1,
    rows: [
      { username: 'a', granted: true, ownerUsername: 'a' },
      { username: 'b', granted: false, ownerUsername: null },
    ],
  };
  assert.deepEqual(parseAdminPremiumUsernames(valid), {
    total: 2,
    granted: 1,
    available: 1,
    rows: [
      { username: 'a', granted: true, ownerUsername: 'a' },
      { username: 'b', granted: false, ownerUsername: null },
    ],
  });

  // أي نقص/زيادة في الصفوف أو حقل ناقص أو ok=false → رفض.
  assert.equal(parseAdminPremiumUsernames(null), null);
  assert.equal(parseAdminPremiumUsernames({ ...valid, ok: false }), null);
  assert.equal(parseAdminPremiumUsernames({ ...valid, rows: valid.rows.slice(0, 1) }), null);
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [{ username: 'a' }, { username: 'b', granted: false }] }),
    null,
  );
  assert.equal(parseAdminPremiumUsernames({ ...valid, total: '2' as unknown as number }), null);
  assert.equal(parseAdminPremiumUsernames({ ...valid, granted: -1 }), null);
});

test('محلّل نتائج البحث يقبل username فقط ويرفض غير ذلك', () => {
  assert.deepEqual(parseAdminUsernameOwners({ ok: true, rows: [{ username: 'target_one' }] }), [
    { username: 'target_one' },
  ]);
  assert.deepEqual(parseAdminUsernameOwners({ ok: true, rows: [] }), []);
  assert.equal(parseAdminUsernameOwners({ ok: false }), null);
  assert.equal(parseAdminUsernameOwners({ ok: true, rows: [{ username: '' }] }), null);
  assert.equal(parseAdminUsernameOwners({ ok: true, rows: [{}] }), null);
});

test('الرسالة الموحدة حرفية: اسم المستخدم هذا مستخدم بالفعل', () => {
  assert.equal(USERNAME_UNAVAILABLE_MESSAGE, 'اسم المستخدم هذا مستخدم بالفعل');
});
