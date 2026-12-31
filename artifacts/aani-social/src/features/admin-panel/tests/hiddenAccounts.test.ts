import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CONSOLE_SECTIONS, CONSOLE_SECTION_BY_ID } from '../console/sections';
import {
  CONSOLE_HIDE_ACCOUNT_RPC,
  CONSOLE_SEARCH_HIDDEN_ACCOUNTS_RPC,
  CONSOLE_UNHIDE_ACCOUNT_RPC,
} from '../services/console';

/**
 * قسم «إخفاء الحسابات»: قسم مستقل (لا يندمج مع «إخفاء المتابعين»)، والحماية
 * خادمياً بصلاحية admin.users.manage، وكل عملية تُقرأ من الخادم ولا تتغيّر
 * الحالة في الواجهة إلا بحالة Boolean أثبتها الخادم.
 */

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const SECTION = read('../components/console/HiddenAccountsSection.tsx');
const SHELL = read('../components/console/ConsoleShell.tsx');
const CONSOLE_SERVICE = read('../services/console.ts');
const MIGRATION = read('../../../../supabase/migrations/20280213000000_aani_admin_hidden_accounts.sql');

test('قسم إخفاء الحسابات مستقل بترتيبه وصلاحيته ومربوط في الغلاف', () => {
  const section = CONSOLE_SECTION_BY_ID.get('hidden-accounts');
  assert.ok(section, 'قسم إخفاء الحسابات غير موجود');
  assert.equal(section?.label, 'إخفاء الحسابات');
  assert.equal(section?.permission, 'admin.users.manage');
  assert.equal(section?.order, 17);
  assert.notEqual(CONSOLE_SECTIONS.find((item) => item.id === 'hide-follow-lists')?.id, section?.id);
  assert.match(SHELL, /import HiddenAccountsSection from '\.\/HiddenAccountsSection'/);
  assert.match(SHELL, /openId === 'hidden-accounts' \? <HiddenAccountsSection \/> : null/);
});

test('المكوّن يبحث خادمياً ويعرض الحالة من الخادم وحده', () => {
  assert.match(SECTION, /consoleSearchHiddenAccounts/);
  assert.match(SECTION, /consoleHideAccount/);
  assert.match(SECTION, /consoleUnhideAccount/);
  assert.match(SECTION, /إخفاء الحسابات/);
  assert.match(SECTION, />إخفاء</);
  assert.match(SECTION, />إلغاء الإخفاء</);
  assert.match(SECTION, /مخفي/);
  // لا تغيير محلي متفائل: الحالة تُطبَّق من نتيجة الخادم بعد الفحص.
  assert.match(SECTION, /verifiedHidden/);
  // منع الطلبات المكررة للحساب نفسه.
  assert.match(SECTION, /inFlightIdsRef/);
  // إعادة قراءة الحالة من الخادم.
  assert.match(SECTION, /void load\(query\)/);
});

test('أسماء RPC هي أسماء الخادم الحقيقية', () => {
  assert.equal(CONSOLE_SEARCH_HIDDEN_ACCOUNTS_RPC, 'aani_admin_search_hidden_accounts');
  assert.equal(CONSOLE_HIDE_ACCOUNT_RPC, 'aani_admin_hide_account');
  assert.equal(CONSOLE_UNHIDE_ACCOUNT_RPC, 'aani_admin_unhide_account');
  assert.ok(CONSOLE_SERVICE.includes(CONSOLE_HIDE_ACCOUNT_RPC));
  assert.ok(CONSOLE_SERVICE.includes(CONSOLE_UNHIDE_ACCOUNT_RPC));
});

test('الترحيل: جدول مستقل، RLS، منع الوصول المباشر، تدقيق، ولا مساس بالتعطيل', () => {
  // جدول مستقل عن جدول التعطيل المؤقت.
  assert.match(MIGRATION, /create table if not exists public\.aani_hidden_accounts/);
  assert.ok(!/insert into public\.aani_admin_suspensions/.test(MIGRATION), 'لا تعديل على سجل التعطيل');
  assert.ok(!/update public\.aani_admin_suspensions/.test(MIGRATION));
  // إخفاء فعّال واحد لكل حساب.
  assert.match(MIGRATION, /create unique index if not exists aani_hidden_accounts_one_active_idx/);
  // RLS وحدود الوصول.
  assert.match(MIGRATION, /alter table public\.aani_hidden_accounts enable row level security/);
  assert.match(MIGRATION, /revoke all on table public\.aani_hidden_accounts from public, anon, authenticated/);
  // كل دالة إدارية تتحقق من الصلاحية خادمياً.
  assert.equal((MIGRATION.match(/perform public\._aani_admin_require\('admin\.users\.manage'\)/g) ?? []).length, 3);
  // RLS تقييدية على القراءة للمستخدمين المصادقين.
  assert.match(MIGRATION, /as restrictive for select to authenticated/);
  // منع المراسلة في الاتجاهين ومنع الوسائط والاقتراحات.
  assert.match(MIGRATION, /aani_block_hidden_message_insert/);
  assert.match(MIGRATION, /aani_can_read_media_object_visible/);
  assert.match(MIGRATION, /aani_conversation_partner_hidden/);
  // لا حذف بيانات ولا إخفاء تلقائي.
  assert.ok(!/delete from public\.(posts|stories|comments|messages|profiles)/.test(MIGRATION));
  assert.match(MIGRATION, /must start empty/);
});
