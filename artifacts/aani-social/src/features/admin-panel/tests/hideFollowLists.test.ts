/**
 * اختبارات قسم «إخفاء المتابعين» وحماية قوائم المتابعة.
 * تفتّش المصادر والترحيل (بدون قاعدة بيانات حقيقية).
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import { CONSOLE_SECTIONS, CONSOLE_SECTION_BY_ID } from '../console/sections';
import { ADMIN_PERMISSION_BY_KEY } from '../permissions/catalog';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('قسم إخفاء المتابعين بالاسم والمعرّف والصلاحية', () => {
  const section = CONSOLE_SECTION_BY_ID.get('hide-follow-lists' as any);
  assert.ok(section);
  assert.equal(section?.label, 'إخفاء المتابعين');
  assert.equal(section?.permission, 'admin.users.manage');
  assert.ok(ADMIN_PERMISSION_BY_KEY.has('admin.users.manage'));
  assert.equal(CONSOLE_SECTIONS[CONSOLE_SECTIONS.length - 1]?.id, 'hide-follow-lists');
});

test('ConsoleShell يعرض المكوّن المستقل تحت صلاحية القسم', () => {
  const shell = read('../components/console/ConsoleShell.tsx');
  assert.match(shell, /import HideFollowListsSection from '\.\/HideFollowListsSection'/);
  assert.match(shell, /openId === 'hide-follow-lists' \? <HideFollowListsSection \/> : null/);
});

test('قسم الإدارة يبحث خادمياً ويعرض الأزرار حسب الحالة', () => {
  const section = read('../components/console/HideFollowListsSection.tsx');
  assert.match(section, /consoleSearchFollowListAccounts/);
  assert.match(section, /إخفاء المتابعين/);
  assert.match(section, /إخفاء متابعين/);
  assert.match(section, /إلغاء إخفاء المتابعين/);
  assert.match(section, /consoleHideFollowLists/);
  assert.match(section, /consoleUnhideFollowLists/);
  assert.match(section, /inFlight/);
});

test('الترحيل ينشئ الجدول والحماية والتدقيق', () => {
  const sql = read('../../../../supabase/migrations/20280207000000_aani_hide_follow_lists.sql');
  assert.match(sql, /create table if not exists public\.aani_follow_list_visibility/);
  assert.match(sql, /user_id uuid primary key/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.aani_follow_list_visibility from public, anon, authenticated/);
  assert.match(sql, /_aani_admin_require\('admin\.users\.manage'\)/);
  assert.match(sql, /aani_admin_hide_follow_lists/);
  assert.match(sql, /aani_admin_unhide_follow_lists/);
  assert.match(sql, /aani_admin_get_follow_list_hidden/);
  assert.match(sql, /aani_admin_search_follow_list_accounts/);
  assert.match(sql, /_aani_admin_write_audit/);
  assert.match(sql, /restrictive for select to authenticated/);
  assert.match(sql, /aani_follow_list_hide_select_guard/);
  assert.match(sql, /display_name ilike/);
  // لا حذف لبيانات المتابعة
  assert.doesNotMatch(sql, /delete from public\.follows/);
});

test('لا يوجد إصدار Migration مكرر', () => {
  const dir = new URL('../../../../supabase/migrations/', import.meta.url);
  const files = readdirSync(dir).filter((f: string) => /^\d{14}_/.test(f));
  const versions = files.map((f: string) => f.slice(0, 14));
  const dupes = versions.filter((v: string, i: number) => versions.indexOf(v) !== i);
  assert.deepEqual(dupes, [], `duplicate migration versions: ${dupes.join(', ')}`);
});

test('FollowListView yتحقق من الإخفاء قبل التحميل ويعرض الرسالة الحرفية', () => {
  const view = read('../../../components/FollowListView.tsx');
  assert.match(view, /rpc\('aani_is_follow_list_hidden'/);
  assert.match(view, /visibility\.key === sessionKey && visibility\.status === 'visible'/);
  assert.match(view, /لا يمكن الوصول إلى متابعين هذا المستخدم/);
  assert.match(view, /sessionCacheBySession/);
  assert.match(view, /visible && activeList === null/);
});
