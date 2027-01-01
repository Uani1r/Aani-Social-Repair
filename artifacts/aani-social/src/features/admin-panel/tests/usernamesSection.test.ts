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
  assert.equal(CONSOLE_SECTIONS.length, 17);
  assert.ok(SHELL_SOURCE.includes("openId === 'usernames' ? <UsernamesSection />"), 'القسم غير مربوط في الغلاف');
});

test('المكوّن بلا رأس داخلي ولا زر نسخ ولا شرح سفلي، ويبقي صندوق الحجز', () => {
  // المطلوب حذف الرأس الداخلي والعنوان والوصف وزر النسخ ورسالته ودالة copyCode.
  assert.equal(SECTION_SOURCE.includes('نسخ الكود'), false);
  assert.equal(SECTION_SOURCE.includes('usernames-copy-code'), false);
  assert.equal(SECTION_SOURCE.includes('copyCode'), false);
  assert.equal(SECTION_SOURCE.includes('copyNote'), false);
  assert.equal(SECTION_SOURCE.includes('navigator.clipboard'), false);
  assert.equal(SECTION_SOURCE.includes('إدارة اليوزرات المحجوزة والمميزة ومنحها للمستخدمين.'), false);
  assert.equal(SECTION_SOURCE.includes("const TITLE = 'اليوزرات'"), false);
  assert.equal(SECTION_SOURCE.includes('aani-console-usernames__head'), false);
  // لا شرح أسفل القائمة.
  assert.equal(SECTION_SOURCE.includes('القائمة من الخادم وحده: 36 اسماً مميزاً مرتبة'), false);

  assert.ok(SECTION_SOURCE.includes('حجز يوزر جديد'));
  assert.ok(
    SECTION_SOURCE.includes('أضف يوزراً جديداً لحجزه ومنع المستخدمين من استخدامه مستقبلاً.'),
  );
  assert.ok(SECTION_SOURCE.includes('حجز اليوزر'));
  // @ مرئية بجانب الحقل ولا تُخزَّن ضمن الاسم: الحقل يرسل ما كتبه المسؤول كما هو.
  assert.ok(SECTION_SOURCE.includes('>@<'));
  assert.ok(!SECTION_SOURCE.includes('@${reserveInput}'), 'لا تُضاف @ إلى الاسم المخزَّن');
});

test('العدّادات ثلاثة في حاوية خاصة بالقسم، والصفوف تعرض النوعين والإجراء يميناً', () => {
  assert.ok(SECTION_SOURCE.includes('aani-console-usernames__counters'));
  assert.equal(/className="aani-console-grid"[^>]*usernames-counters/.test(SECTION_SOURCE), false);
  for (const testId of ['usernames-total', 'usernames-granted', 'usernames-available']) {
    assert.ok(SECTION_SOURCE.includes(testId), `عدّاد مفقود: ${testId}`);
  }
  for (const label of ['إجمالي الأسماء', 'الممنوحة', 'المتاحة للمنح']) {
    assert.ok(SECTION_SOURCE.includes(`>${label}<`), `عنوان عدّاد مفقود: ${label}`);
  }

  // الحجز اليدوي غير الممنوح له زر «منح» نفسه، والممنوح له «اليوزر ممنوح» ومالكه.
  // النوع كما يعيده الخادم يُحفظ في data-kind، والتفريق في العرض بالحالة granted لا بالنوع.
  assert.ok(SECTION_SOURCE.includes('data-kind={row.kind}'));
  assert.equal(
    SECTION_SOURCE.includes("row.kind === 'manual_reserved'"),
    false,
    'العرض لا يفرّق بين الاسم المميز والحجز اليدوي',
  );
  assert.ok(RPC_SOURCE.includes("kind: 'manual_reserved'"));
  assert.ok(SECTION_SOURCE.includes('usernames-row-granted'));
  assert.ok(SECTION_SOURCE.includes('usernames-row-owner'));
  assert.ok(SECTION_SOURCE.includes('>اليوزر ممنوح<'));
  // نص زر «منح» نفسه (سطر مستقل داخل الزر).
  assert.match(SECTION_SOURCE, />\s*منح\s*<\/button>/, 'زر «منح» مفقود');
  assert.equal(SECTION_SOURCE.includes('usernames-row-reserved'), false, 'لم يعد للحجز اليدوي وسم «محجوز» دائماً');
  assert.equal(SECTION_SOURCE.includes('>محجوز<'), false);
  // نافذة منح واحدة فقط: الحجز اليدوي يفتح openGrant نفسها.
  assert.equal(SECTION_SOURCE.split('<ConsoleModal').length - 1, 1, 'نافذة منح واحدة لا اثنتان');
  assert.ok(/onClick=\{\(\) => openGrant\(row\.username\)\}/.test(SECTION_SOURCE));
  // الإجراء يسبق الاسم في DOM ليظهر أقصى اليمين في RTL.
  const rowBlock = SECTION_SOURCE.slice(
    SECTION_SOURCE.indexOf('data-testid="usernames-row"'),
    SECTION_SOURCE.indexOf('</li>', SECTION_SOURCE.indexOf('data-testid="usernames-row"')),
  );
  assert.ok(rowBlock.indexOf('aani-console-usernames__action') < rowBlock.indexOf('aani-console-usernames__name'));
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

test('محلّل قائمة اليوزرات يقبل premium ثم manual_reserved ويرفض غير الصحيح fail-closed', () => {
  const premiumA = 'a';
  const premiumNames = [
    'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm',
    'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z',
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  ];
  const premiumRows = premiumNames.map((username) => ({
    kind: 'premium' as const,
    username,
    granted: username === premiumA,
    ownerUsername: username === premiumA ? 'a' : null,
  }));
  const manualRow = {
    kind: 'manual_reserved' as const,
    username: 'mhmd',
    granted: false as const,
    ownerUsername: null,
  };
  const valid = {
    ok: true,
    total: 37,
    granted: 1,
    available: 35,
    rows: [...premiumRows, manualRow],
  };
  const parsed = parseAdminPremiumUsernames(valid);
  assert.ok(parsed);
  assert.equal(parsed?.rows.length, 37);
  assert.equal(parsed?.rows[0].kind, 'premium');
  assert.equal(parsed?.rows[36].kind, 'manual_reserved');
  assert.equal(parsed?.rows[36].username, 'mhmd');
  assert.deepEqual(parsed?.rows[36], manualRow);

  // 36 اسماً مميزاً بلا حجوزات: الشكل القديم بلا kind يُرفض أيضاً.
  const noManual = { ok: true, total: 36, granted: 1, available: 35, rows: premiumRows };
  assert.ok(parseAdminPremiumUsernames(noManual));
  assert.equal(
    parseAdminPremiumUsernames({
      ...noManual,
      rows: premiumRows.map(({ kind: _kind, ...rest }) => rest),
    }),
    null,
  );

  // أي نوع مجهول أو ترتيب خاطئ (manual قبل premium) → رفض.
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [{ ...manualRow, kind: 'other' }, ...premiumRows] }),
    null,
  );
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [manualRow, ...premiumRows] }),
    null,
  );

  // الحجز اليدوي الممنوح: مالك نص غير فارغ، والحالتان المتناقضتان تُرفضان.
  const grantedManualRow = {
    kind: 'manual_reserved' as const,
    username: 'mhmd',
    granted: true as const,
    ownerUsername: 'target_one',
  };
  const withGrantedManual = {
    ...valid,
    total: 37,
    granted: 1,
    available: 35,
    rows: [...premiumRows, grantedManualRow],
  };
  const parsedGranted = parseAdminPremiumUsernames(withGrantedManual);
  assert.ok(parsedGranted, 'الحجز اليدوي الممنوح مقبول');
  assert.deepEqual(parsedGranted?.rows[36], grantedManualRow);
  // منح حجز يدوي لا يغيّر granted ولا available.
  assert.equal(parsedGranted?.granted, 1);
  assert.equal(parsedGranted?.available, 35);
  // ممنوح بلا مالك أو بمالك فارغ → رفض.
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [...premiumRows, { ...grantedManualRow, ownerUsername: null }] }),
    null,
  );
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [...premiumRows, { ...grantedManualRow, ownerUsername: '' }] }),
    null,
  );
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [...premiumRows, { ...grantedManualRow, ownerUsername: 'Bad Name' }] }),
    null,
  );
  // غير ممنوح بممنوح متناقض → رفض.
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [...premiumRows, { ...manualRow, ownerUsername: 'x' }] }),
    null,
  );
  assert.equal(
    parseAdminPremiumUsernames({
      ...valid,
      rows: [...premiumRows, { ...manualRow, granted: true, ownerUsername: null }],
    }),
    null,
  );

  // صفوف مكررة (يدوياً أو مع اسم مميز) → رفض، واسم غير صالح → رفض.
  assert.equal(
    parseAdminPremiumUsernames({
      ...valid,
      total: 38,
      rows: [...premiumRows, manualRow, { ...manualRow }],
    }),
    null,
  );
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [...premiumRows, { ...manualRow, username: 'a' }] }),
    null,
  );
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [...premiumRows, { ...manualRow, username: 'bad name' }] }),
    null,
  );

  // عدّادات غير متسقة: الممنوحة لا تشمل الحجز اليدوي، والإجمالي = 36 + اليدوي.
  assert.equal(parseAdminPremiumUsernames({ ...valid, granted: 2 }), null);
  assert.equal(parseAdminPremiumUsernames({ ...valid, available: 36 }), null);
  assert.equal(parseAdminPremiumUsernames({ ...valid, total: 36 }), null);
  assert.equal(parseAdminPremiumUsernames({ ...valid, total: 38 }), null);
  assert.equal(parseAdminPremiumUsernames({ ...valid, rows: valid.rows.slice(0, 36) }), null);

  // حقل ناقص أو ok=false أو عدد سالب أو قائمة ليست 36 → رفض.
  assert.equal(parseAdminPremiumUsernames(null), null);
  assert.equal(parseAdminPremiumUsernames({ ...valid, ok: false }), null);
  assert.equal(parseAdminPremiumUsernames({ ...valid, total: '37' as unknown as number }), null);
  assert.equal(parseAdminPremiumUsernames({ ...valid, granted: -1 }), null);
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [{ ...premiumRows[0], username: '' }, ...premiumRows.slice(1), manualRow] }),
    null,
  );
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [{ ...premiumRows[0], ownerUsername: null }, ...premiumRows.slice(1), manualRow] }),
    null,
  );
  assert.equal(
    parseAdminPremiumUsernames({ ...valid, rows: [{ ...premiumRows[0], granted: false }, ...premiumRows.slice(1), manualRow] }),
    null,
  );
  assert.equal(
    parseAdminPremiumUsernames({
      ...valid,
      total: 36,
      available: 35,
      rows: premiumRows.map((row, index) => (index === 0 ? { ...row, granted: false, ownerUsername: null } : row)),
    }),
    null,
  );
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
