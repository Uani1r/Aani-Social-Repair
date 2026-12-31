/**
 * اختبارات قسم «إخفاء المتابعين» وحماية قوائم المتابعة.
 *
 * النصف الأول يفتّش المصادر والترحيل، والنصف الثاني اختبارات سلوكية حقيقية:
 *   - خدمات RPC fail-closed عند خطأ الشبكة/الخادم.
 *   - قسم الإدارة: لا نجاح وهمي ولا حالة إخفاء افتراضية، لا طلبان متزامنان
 *     للحساب نفسه، لا نتيجة بحث قديمة تستبدل أحدث، «تحديث» يقرأ من الخادم، ولا
 *     حالة React بعد unmount.
 *   - FollowListView: رفض Promise التحقق = failed قابلة لإعادة المحاولة (لا شاشة
 *     عالقة ولا unhandled rejection)، واستجابة تحقق قديمة لا تستبدل جلسة أحدث،
 *     ولا تُقرأ القائمة عند فشل التحقق، والإخفاء يمسح الكاش.
 *
 * بيئة العرض jsdom مع عميل محقون (بلا شبكة ولا Supabase حقيقي).
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import test, { after } from 'node:test';

import { JSDOM } from 'jsdom';

import { CONSOLE_SECTIONS, CONSOLE_SECTION_BY_ID } from '../console/sections';
import { ADMIN_PERMISSION_BY_KEY } from '../permissions/catalog';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('قسم إخفاء المتابعين بالاسم والمعرّف والصلاحية', () => {
  const section = CONSOLE_SECTION_BY_ID.get('hide-follow-lists' as any);
  assert.ok(section);
  assert.equal(section?.label, 'إخفاء المتابعين');
  assert.equal(section?.permission, 'admin.users.manage');
  assert.ok(ADMIN_PERMISSION_BY_KEY.has('admin.users.manage'));
  assert.equal(CONSOLE_SECTIONS[CONSOLE_SECTIONS.length - 3]?.id, 'hide-follow-lists');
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
  assert.match(section, /inFlightIds/);
});

test('الترحيل ينشئ الجدول والحماية والتدقيق', () => {
  const sql = read('../../../../supabase/migrations/20280208000000_aani_hide_follow_lists_apply.sql');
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

test('الترحيل يحدّ البحث قبل التجميع (matched) وليس بـLIMIT بعد jsonb_agg', () => {
  const sql = read('../../../../supabase/migrations/20280208000000_aani_hide_follow_lists_apply.sql');
  const start = sql.indexOf('with matched as (');
  assert.ok(start > 0, 'كتلة matched موجودة');
  const end = sql.indexOf('into v_rows', start);
  const query = sql.slice(start, end);
  assert.match(query, /limit v_limit/);
  assert.match(query, /order by p\.created_at desc nulls last, p\.id asc/);
  assert.match(query, /order by matched\.created_at desc nulls last, matched\.id asc/);
  // لا يوجد LIMIT بعد التجميع في الدالة
  const fnStart = sql.indexOf('create or replace function public.aani_admin_search_follow_list_accounts');
  const fnEnd = sql.indexOf('end $$;', fnStart);
  const fn = sql.slice(fnStart, fnEnd);
  const afterAggregate = fn.slice(fn.lastIndexOf('from matched;'));
  assert.doesNotMatch(afterAggregate, /limit v_limit/);
});

test('الترحيل يطبّق قيود الحساب الخاص في دالة أعداد المتابعين', () => {
  const sql = read('../../../../supabase/migrations/20280208000000_aani_hide_follow_lists_apply.sql');
  const start = sql.indexOf('create or replace function public.aani_profile_follow_counts');
  const end = sql.indexOf('commit;', start);
  const fn = sql.slice(start, end);
  assert.match(fn, /v_viewer_id uuid := auth\.uid\(\)/);
  assert.match(fn, /v_is_private/);
  assert.match(fn, /v_is_deactivated/);
  assert.match(fn, /v_viewer_id is distinct from p_user_id/);
  assert.match(fn, /from public\.follows f\s+where f\.follower_id = v_viewer_id\s+and f\.following_id = p_user_id/);
  assert.match(fn, /grant execute on function public\.aani_profile_follow_counts\(uuid\)\s+to authenticated/);
});

test('الترحيل يفشل إن لم توجد سياسة RLS بالشكل الصحيح', () => {
  const sql = read('../../../../supabase/migrations/20280208000000_aani_hide_follow_lists_apply.sql');
  assert.match(sql, /from pg_policies/);
  assert.match(sql, /if not found then\s+raise exception 'aani_follow_list_hide_select_guard policy is missing/);
  assert.match(sql, /aani_follow_list_hide_select_guard must be RESTRICTIVE/);
  assert.match(sql, /aani_follow_list_hide_select_guard must be for SELECT/);
  assert.match(sql, /must not apply to anon\/public/);
  assert.match(sql, /aani_is_follow_list_hidden\(follower_id\)/);
  assert.match(sql, /aani_is_follow_list_hidden\(following_id\)/);
});

test('لا يوجد إصدار Migration مكرر', () => {
  const dir = new URL('../../../../supabase/migrations/', import.meta.url);
  const files = readdirSync(dir).filter((f: string) => /^\d{14}_/.test(f));
  const versions = files.map((f: string) => f.slice(0, 14));
  const dupes = versions.filter((v: string, i: number) => versions.indexOf(v) !== i);
  assert.deepEqual(dupes, [], `duplicate migration versions: ${dupes.join(', ')}`);
});

test('FollowListView يتحقق من الإخفاء قبل التحميل ويمسح الكاش عند الإخفاء', () => {
  const view = read('../../../components/FollowListView.tsx');
  assert.match(view, /rpc\('aani_is_follow_list_hidden'/);
  assert.match(view, /visibility\.key === sessionKey && visibility\.status === 'visible'/);
  assert.match(view, /لا يمكن الوصول إلى متابعين هذا المستخدم/);
  assert.match(view, /sessionCacheBySession/);
  assert.match(view, /visible && activeList === null/);
  assert.match(view, /sessionCacheBySession\.delete\(key\)/);
  assert.match(view, /if \(!visible\) return;/);
  // رفض Promise التحقق يُحوَّل إلى failed بدل البقاء في checking
  assert.match(view, /\.catch\(\(\) => \{/);
  // استجابة تحقق قديمة لا تغيّر نتيجة جلسة أحدث
  assert.match(view, /verifySeqRef\.current === requestId/);
});

// ——— بيئة jsdom للاختبارات السلوكية ———

// pretendToBeVisual: document.visibilityState = 'visible' وrequestAnimationFrame
// متاحان كما في المتصفح الحقيقي (بدونهما يبقى jsdom على 'prerender').
const dom = new JSDOM('<!DOCTYPE html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost',
  pretendToBeVisual: true,
});
globalThis.window = dom.window as any;
globalThis.document = dom.window.document as any;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, writable: true, configurable: true });
globalThis.HTMLElement = dom.window.HTMLElement as any;
globalThis.location = dom.window.location as any;
globalThis.addEventListener = dom.window.addEventListener.bind(dom.window);
globalThis.removeEventListener = dom.window.removeEventListener.bind(dom.window);
globalThis.MutationObserver = dom.window.MutationObserver as any;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// شبكة محقونة بالكامل: تُثبَّت قبل تحميل عميل Supabase حتى لا يخرج أي طلب حقيقي.
// (طلب التحقق aani_is_follow_list_hidden وقراءة follows/profiles فقط).
const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

const NET: {
  hiddenPlan: (targetId: string) => Promise<Response>;
  /** قراءات قائمة المتابعة للحساب المستهدف وحدها (لا استعلام «من أتابع» الخاص بالمشاهد). */
  listRequests: number;
} = {
  hiddenPlan: async () => jsonResponse(false),
  listRequests: 0,
};

const FOLLOWS_MOCK = [{
  follower_id: 'f1000000-0000-4000-8000-000000000004',
  following_id: 'f1000000-0000-4000-8000-000000000002',
  created_at: '2026-01-01T00:00:00Z',
}];
const PROFILES_MOCK = [{
  id: 'f1000000-0000-4000-8000-000000000004',
  username: 'person_one',
  full_name: 'Person One',
  display_name: null,
  avatar_url: null,
  gender: null,
  is_private: false,
  is_deactivated: false,
  is_verified: false,
}];

globalThis.fetch = ((input: any, init?: any) => {
  const url = String(input);
  if (url.includes('/rest/v1/rpc/aani_is_follow_list_hidden')) {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    return NET.hiddenPlan(String(body.p_user_id ?? ''));
  }
  if (url.includes('/rest/v1/follows')) {
    // طلب قائمة الحساب المستهدف: يقرأ following_id/follower_id بشرط الحساب الهدف.
    // استعلام «من أتابع» الخاص بالمشاهد (follower_id=eq.<viewer>) ليس قراءة قائمة.
    if (url.includes('following_id=eq.f1000000-0000-4000-8000-000000000002')
      || url.includes('following_id=eq.f1000000-0000-4000-8000-000000000003')
      || url.includes('follower_id=eq.f1000000-0000-4000-8000-000000000002')
      || url.includes('follower_id=eq.f1000000-0000-4000-8000-000000000003')) {
      NET.listRequests += 1;
    }
    return Promise.resolve(jsonResponse(FOLLOWS_MOCK));
  }
  if (url.includes('/rest/v1/profiles')) {
    return Promise.resolve(jsonResponse(PROFILES_MOCK));
  }
  return Promise.resolve(jsonResponse([]));
}) as any;

const require = createRequire(import.meta.url);
const React = require('react');
(globalThis as any).React = React;
const { createRoot } = require('react-dom/client');
const { act } = React;
const { Router } = require('wouter');
const { setAdminPanelSupabaseClient } = require('../services/client');
const HideFollowListsSection = require('../components/console/HideFollowListsSection').default;
const FollowListView = require('../../../components/FollowListView').default;

const noop = () => {};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function settle(ms = 40) {
  await sleep(ms);
  act(() => {});
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

// كل الجذور الحية لهذا الملف: يُنظَّف ما بقي منها قبل كل تركيب جديد حتى لا
// يتسرب مكوّن من اختبار فاشل إلى الاختبار التالي.
const liveRoots: Array<{ unmount: () => void }> = [];

function unmountEveryRoot() {
  while (liveRoots.length > 0) {
    const root = liveRoots.pop();
    try {
      act(() => { root?.unmount(); });
    } catch {
      /* جذر أُزيل بالفعل */
    }
  }
  document.body.querySelectorAll('[role="dialog"]').forEach(node => node.remove());
  const container = document.getElementById('root');
  if (container) container.innerHTML = '';
}

function mount(element: any) {
  unmountEveryRoot();
  const container = document.getElementById('root')!;
  const root = createRoot(container);
  liveRoots.push(root);
  act(() => { root.render(element); });
  return {
    container,
    root,
    unmount: () => {
      const index = liveRoots.indexOf(root);
      if (index >= 0) liveRoots.splice(index, 1);
      act(() => { root.unmount(); });
    },
  };
}

function click(element: Element) {
  act(() => {
    element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  });
}

function typeSearch(value: string) {
  const input = document.querySelector('input[type="search"]') as HTMLInputElement;
  assert.ok(input, 'حقل البحث موجود');
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}

function findButton(label: string, scope: ParentNode = document): HTMLButtonElement | undefined {
  return Array.from(scope.querySelectorAll('button')).find(button => (button.textContent || '').includes(label)) as
    | HTMLButtonElement
    | undefined;
}

function text(): string {
  return document.body.textContent || '';
}

const ACCOUNT_ONE = 'e1000000-0000-4000-8000-000000000001';
const ACCOUNT_TWO = 'e1000000-0000-4000-8000-000000000002';

const searchRow = (id: string, username: string, isHidden: boolean) => ({
  id,
  username,
  full_name: username,
  display_name: null,
  avatar_url: null,
  is_hidden: isHidden,
});

/** خادم لوحة الإدارة المحقون: rpc فقط، ويتحكم به كل اختبار. */
function injectConsoleRpc(impl: (name: string, params: any) => Promise<any>) {
  const calls: Array<{ name: string; params: any }> = [];
  setAdminPanelSupabaseClient({
    rpc: async (name: string, params: any) => {
      calls.push({ name, params });
      return impl(name, params);
    },
  } as any);
  return calls;
}

// ——— قسم الإدارة: اختبارات سلوكية ———

test('قسم الإدارة: البحث الخادمي يعرض الصفوف، وإخفاء ناجح يغيّر الحالة بعد إثبات الخادم', async () => {
  const hideCalls: any[] = [];
  const calls = injectConsoleRpc(async (name, params) => {
    if (name === 'aani_admin_search_follow_list_accounts') {
      return { data: { rows: [searchRow(ACCOUNT_ONE, 'acct_one', false)] }, error: null };
    }
    if (name === 'aani_admin_hide_follow_lists') {
      hideCalls.push(params);
      return { data: { ok: true, hidden: true, user_id: ACCOUNT_ONE }, error: null };
    }
    throw new Error(`unexpected rpc: ${name}`);
  });

  const { unmount } = mount(React.createElement(HideFollowListsSection));
  typeSearch('acct');
  await settle(420);

  assert.equal(calls.filter(c => c.name === 'aani_admin_search_follow_list_accounts').length, 1);
  assert.equal(calls.find(c => c.name === 'aani_admin_search_follow_list_accounts')?.params.p_limit, 20);
  const row = document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`);
  assert.ok(row, 'صف الحساب ظهر من نتيجة البحث');
  assert.equal(row?.textContent?.includes('مخفية'), false, 'لا حالة إخفاء افتراضية قبل إثبات الخادم');

  const hideButton = findButton('إخفاء متابعين', row as ParentNode);
  assert.ok(hideButton, 'زر الإخفاء موجود');
  click(hideButton!);
  await settle(60);

  assert.equal(hideCalls.length, 1);
  assert.match(text(), /أُخفيت قوائم المتابعين/);
  const updated = document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`);
  assert.ok(updated?.textContent?.includes('مخفية'), 'الحالة صارت مخفية بعد إثبات الخادم');
  assert.ok(findButton('إلغاء إخفاء المتابعين', updated as ParentNode), 'الزر انقلب إلى إلغاء الإخفاء');
  unmount();
});

test('قسم الإدارة: لا يُرسل طلبان متزامنان للحساب نفسه', async () => {
  const pending = deferred<any>();
  let hideCalls = 0;
  injectConsoleRpc(async (name) => {
    if (name === 'aani_admin_search_follow_list_accounts') {
      return { data: { rows: [searchRow(ACCOUNT_ONE, 'acct_one', false)] }, error: null };
    }
    if (name === 'aani_admin_hide_follow_lists') {
      hideCalls += 1;
      return pending.promise;
    }
    throw new Error(`unexpected rpc: ${name}`);
  });

  const { unmount } = mount(React.createElement(HideFollowListsSection));
  typeSearch('acct');
  await settle(420);
  const row = document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`) as ParentNode;
  const hideButton = findButton('إخفاء متابعين', row)!;
  click(hideButton);
  click(hideButton);
  click(hideButton);
  await settle(40);
  assert.equal(hideCalls, 1, 'لا يُرسل أكثر من طلب واحد للحساب نفسه');

  pending.resolve({ data: { ok: true, hidden: true, user_id: ACCOUNT_ONE }, error: null });
  await settle(60);
  assert.match(text(), /أُخفيت قوائم المتابعين/);
  unmount();
});

test('قسم الإدارة: فشل hide/unhide لا يغيّر الحالة المحلية ولا يعرض نجاحاً', async () => {
  injectConsoleRpc(async (name) => {
    if (name === 'aani_admin_search_follow_list_accounts') {
      return { data: { rows: [searchRow(ACCOUNT_ONE, 'acct_one', false)] }, error: null };
    }
    if (name === 'aani_admin_hide_follow_lists') {
      return { data: null, error: { message: 'not authorized: admin.users.manage', code: '42501' } };
    }
    throw new Error(`unexpected rpc: ${name}`);
  });

  const { unmount } = mount(React.createElement(HideFollowListsSection));
  typeSearch('acct');
  await settle(420);
  const row = document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`) as ParentNode;
  click(findButton('إخفاء متابعين', row)!);
  await settle(60);

  const after = document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`);
  assert.equal(after?.textContent?.includes('مخفية'), false, 'الحالة لم تتغير بعد الفشل');
  assert.ok(findButton('إخفاء متابعين', after as ParentNode), 'الزر بقي إخفاء متابعين');
  assert.match(text(), /رفض الخادم: not authorized: admin\.users\.manage/);
  assert.doesNotMatch(text(), /أُخفيت قوائم المتابعين/);
  assert.doesNotMatch(text(), /أُلغي إخفاء المتابعين/);
  unmount();
});

test('قسم الإدارة: استجابة hide لا تثبت النجاح (hidden:false) لا تُغيّر الحالة ولا تُعلن نجاحاً', async () => {
  injectConsoleRpc(async (name) => {
    if (name === 'aani_admin_search_follow_list_accounts') {
      return { data: { rows: [searchRow(ACCOUNT_ONE, 'acct_one', false)] }, error: null };
    }
    if (name === 'aani_admin_hide_follow_lists') {
      return { data: { ok: true, hidden: false, user_id: ACCOUNT_ONE }, error: null };
    }
    throw new Error(`unexpected rpc: ${name}`);
  });

  const { unmount } = mount(React.createElement(HideFollowListsSection));
  typeSearch('acct');
  await settle(420);
  const row = document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`) as ParentNode;
  click(findButton('إخفاء متابعين', row)!);
  await settle(60);

  const after = document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`);
  assert.equal(after?.textContent?.includes('مخفية'), false);
  assert.doesNotMatch(text(), /أُخفيت قوائم المتابعين/);
  assert.match(text(), /رفض الخادم/);
  unmount();
});

test('قسم الإدارة: نتيجة بحث قديمة لا تستبدل نتيجة أحدث، والصفوف القديمة لا تبقى', async () => {
  const slowFirst = deferred<any>();
  let searches = 0;
  injectConsoleRpc(async (name, params) => {
    if (name === 'aani_admin_search_follow_list_accounts') {
      searches += 1;
      if (params.p_search === 'first') return slowFirst.promise;
      return { data: { rows: [searchRow(ACCOUNT_TWO, 'acct_two', false)] }, error: null };
    }
    throw new Error(`unexpected rpc: ${name}`);
  });

  const { unmount } = mount(React.createElement(HideFollowListsSection));
  typeSearch('first');
  await settle(420);
  // بحث أحدث بينما الأول ما زال معلقاً
  typeSearch('second');
  await settle(420);
  assert.equal(searches, 2);
  assert.ok(document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_TWO}"]`), 'نتيجة البحث الأحدث ظهرت');

  // نتيجة البحث الأقدم تصل متأخرة: لا تستبدل الأحدث ولا تُظهر حسابها
  slowFirst.resolve({ data: { rows: [searchRow(ACCOUNT_ONE, 'acct_one', false)] }, error: null });
  await settle(80);
  assert.equal(
    document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`),
    null,
    'حساب من بحث قديم لا يظهر',
  );
  const row = document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_TWO}"]`);
  assert.ok(row, 'نتيجة البحث الأحدث باقية');
  assert.equal(row?.textContent?.includes('acct_one'), false);
  unmount();
});

test('قسم الإدارة: زر «تحديث» يعيد قراءة الحالة من الخادم', async () => {
  let serverHidden = false;
  let searches = 0;
  injectConsoleRpc(async (name) => {
    if (name === 'aani_admin_search_follow_list_accounts') {
      searches += 1;
      return { data: { rows: [searchRow(ACCOUNT_ONE, 'acct_one', serverHidden)] }, error: null };
    }
    throw new Error(`unexpected rpc: ${name}`);
  });

  const { unmount } = mount(React.createElement(HideFollowListsSection));
  typeSearch('acct');
  await settle(420);
  assert.equal(document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`)?.textContent?.includes('مخفية'), false);

  // الحالة تغيّرت على الخادم (إخفاء من جلسة أخرى) ثم يضغط المشرف «تحديث»
  serverHidden = true;
  const refresh = findButton('تحديث')!;
  assert.ok(refresh, 'زر التحديث موجود');
  click(refresh);
  await settle(80);
  assert.equal(searches, 2, 'التحديث أعاد القراءة من الخادم');
  const row = document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`);
  assert.ok(row?.textContent?.includes('مخفية'), 'الحالة المعروضة هي حالة الخادم الجديدة');
  assert.ok(findButton('إلغاء إخفاء المتابعين', row as ParentNode));
  unmount();
});

test('قسم الإدارة: انتهاء المكوّن أثناء الطلب لا يحدث حالة React بعد unmount', async () => {
  const pending = deferred<any>();
  const errors: unknown[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => { errors.push(args); };
  injectConsoleRpc(async (name) => {
    if (name === 'aani_admin_search_follow_list_accounts') {
      return { data: { rows: [searchRow(ACCOUNT_ONE, 'acct_one', false)] }, error: null };
    }
    if (name === 'aani_admin_hide_follow_lists') {
      return pending.promise;
    }
    throw new Error(`unexpected rpc: ${name}`);
  });

  const { unmount } = mount(React.createElement(HideFollowListsSection));
  typeSearch('acct');
  await settle(420);
  const row = document.querySelector(`[data-testid="hide-follow-row-${ACCOUNT_ONE}"]`) as ParentNode;
  click(findButton('إخفاء متابعين', row)!);
  await settle(20);
  unmount();
  // الاستجابة تصل بعد unmount: لا تحديث حالة ولا تحذير React
  pending.resolve({ data: { ok: true, hidden: true, user_id: ACCOUNT_ONE }, error: null });
  await settle(60);
  console.error = originalError;
  assert.equal(
    errors.some(args => String(args[0]).includes('unmounted') || String(args[0]).includes('Cannot update')),
    false,
    `لا تحديث حالة بعد unmount: ${JSON.stringify(errors)}`,
  );
});

// ——— FollowListView: اختبارات سلوكية (شبكة محقونة عبر fetch) ———

const VIEWER_ID = 'f1000000-0000-4000-8000-000000000001';
const TARGET_A = 'f1000000-0000-4000-8000-000000000002';
const TARGET_B = 'f1000000-0000-4000-8000-000000000003';

function renderFollowList(targetUserId: string) {
  return mount(
    React.createElement(
      Router,
      { base: '' },
      React.createElement(FollowListView, {
        kind: 'followers',
        targetUserId,
        currentUserId: VIEWER_ID,
        onClose: noop,
        onDismiss: noop,
      }),
    ),
  );
}

test('FollowListView: رفض Promise التحقق ينتج failed قابلة لإعادة المحاولة بلا unhandled rejection', async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  NET.listRequests = 0;
  let verifyCalls = 0;
  NET.hiddenPlan = async () => {
    verifyCalls += 1;
    if (verifyCalls === 1) throw new Error('network down');
    return jsonResponse(false);
  };

  const { unmount } = renderFollowList(TARGET_A);
  await settle(120);

  assert.match(text(), /تعذّر التحقق من حالة القوائم/);
  assert.equal(NET.listRequests, 0, 'لا تُقرأ القائمة عند فشل التحقق');
  assert.doesNotMatch(text(), /Person One/);

  const retry = findButton('إعادة المحاولة');
  assert.ok(retry, 'زر إعادة المحاولة موجود بعد الفشل');
  click(retry!);
  await settle(160);

  assert.equal(verifyCalls, 2, 'إعادة المحاولة أعادت التحقق من الخادم');
  assert.doesNotMatch(text(), /تعذّر التحقق من حالة القوائم/);
  assert.match(text(), /Person One/, 'القائمة ظهرت بعد نجاح التحقق');
  assert.ok(NET.listRequests >= 1);
  await settle(20);
  process.off('unhandledRejection', onUnhandled);
  assert.deepEqual(unhandled, [], 'لا unhandled rejection من رفض التحقق');
  unmount();
});

test('FollowListView: استجابة تحقق قديمة لا تستبدل نتيجة جلسة أحدث', async () => {
  NET.listRequests = 0;
  const pendingA = deferred<Response>();
  NET.hiddenPlan = (targetId) => {
    if (targetId === TARGET_A) return pendingA.promise;
    return Promise.resolve(jsonResponse(false));
  };

  const { root, unmount } = renderFollowList(TARGET_A);
  await settle(40);

  // تبديل الحساب المستهدف إلى B قبل أن تصل استجابة A
  act(() => {
    root.render(
      React.createElement(
        Router,
        { base: '' },
        React.createElement(FollowListView, {
          kind: 'followers',
          targetUserId: TARGET_B,
          currentUserId: VIEWER_ID,
          onClose: noop,
          onDismiss: noop,
        }),
      ),
    );
  });
  await settle(120);
  assert.match(text(), /Person One/, 'قائمة الحساب B الظاهرة ظهرت');

  // استجابة A (مخفية) تصل متأخرة: لا تستبدل حالة B ولا تمسح قائمتها
  pendingA.resolve(jsonResponse(true));
  await settle(120);
  assert.match(text(), /Person One/, 'قائمة B باقية رغم وصول استجابة A متأخرة');
  assert.doesNotMatch(text(), /لا يمكن الوصول إلى متابعين هذا المستخدم/);
  unmount();
});

test('FollowListView: تبديل الحساب المستهدف لا يعرض بيانات المفتاح السابق', async () => {
  const pendingB = deferred<Response>();
  NET.hiddenPlan = (targetId) => {
    if (targetId === TARGET_B) return pendingB.promise;
    return Promise.resolve(jsonResponse(false));
  };

  const { root, unmount } = renderFollowList(TARGET_A);
  await settle(120);
  assert.match(text(), /Person One/, 'قائمة A ظاهرة');

  act(() => {
    root.render(
      React.createElement(
        Router,
        { base: '' },
        React.createElement(FollowListView, {
          kind: 'followers',
          targetUserId: TARGET_B,
          currentUserId: VIEWER_ID,
          onClose: noop,
          onDismiss: noop,
        }),
      ),
    );
  });
  await settle(40);
  assert.doesNotMatch(text(), /Person One/, 'بيانات المفتاح السابق لا تظهر أثناء تحقق الحساب الجديد');
  pendingB.resolve(jsonResponse(false));
  await settle(120);
  assert.match(text(), /Person One/);
  unmount();
});

test('FollowListView: الإخفاء المؤكد يمسح القوائم المعروضة ويعرض رسالة الإخفاء', async () => {
  let hidden = false;
  NET.hiddenPlan = async () => jsonResponse(hidden);
  const { unmount } = renderFollowList(TARGET_A);
  await settle(120);
  assert.match(text(), /Person One/);

  // عودة التطبيق إلى الواجهة تعيد التحقق قبل استعادة أي قائمة
  hidden = true;
  act(() => {
    document.dispatchEvent(new dom.window.Event('visibilitychange'));
  });
  await settle(160);
  assert.match(text(), /لا يمكن الوصول إلى متابعين هذا المستخدم/);
  assert.doesNotMatch(text(), /Person One/, 'قوائم الجلسة المخفية مُسحت');
  unmount();
});

test('FollowListView: التحقق المجهول (استجابة غير Boolean) لا يعرض القائمة', async () => {
  NET.listRequests = 0;
  NET.hiddenPlan = async () => jsonResponse(null);
  const { unmount } = renderFollowList(TARGET_A);
  await settle(120);
  assert.match(text(), /تعذّر التحقق من حالة القوائم/);
  assert.equal(NET.listRequests, 0, 'لا قراءة للقائمة عند نتيجة مجهولة');
  assert.doesNotMatch(text(), /Person One/);
  unmount();
});

// بيئة jsdom تُبقي مؤقّتاتها حيّة، فيُغلق الإطار ويُنهى العملية بعد المجموعة
// (نفس ما تفعله اختبارات jsdom الأخرى في المستودع).
after(() => {
  unmountEveryRoot();
  dom.window.close();
  setTimeout(() => process.exit(0), 50);
});
