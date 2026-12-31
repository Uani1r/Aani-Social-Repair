import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/' });
globalThis.window = dom.window as unknown as Window & typeof globalThis;
globalThis.document = dom.window.document as unknown as Document;
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  writable: true,
  configurable: true,
});
globalThis.HTMLElement = dom.window.HTMLElement as unknown as typeof HTMLElement;
globalThis.Node = dom.window.Node as unknown as typeof Node;
globalThis.Event = dom.window.Event as unknown as typeof Event;
globalThis.MouseEvent = dom.window.MouseEvent as unknown as typeof MouseEvent;
globalThis.KeyboardEvent = dom.window.KeyboardEvent as unknown as typeof KeyboardEvent;
Object.defineProperty(globalThis, 'location', {
  value: dom.window.location,
  writable: true,
  configurable: true,
});
for (const name of ['addEventListener', 'removeEventListener', 'dispatchEvent'] as const) {
  Object.defineProperty(globalThis, name, {
    value: dom.window[name].bind(dom.window),
    writable: true,
    configurable: true,
  });
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import('react');
const { act } = React;
Object.defineProperty(globalThis, 'React', {
  value: React,
  writable: true,
  configurable: true,
});
const { createRoot } = await import('react-dom/client');
const { default: UsernamePopover } = await import('../components/UsernamePopover');
const { default: UserIdentity } = await import('../components/UserIdentity');
const {
  formatAccountCreatedDate,
  formatAccountCreatedTime,
  loadAccountMiniInfo,
  resetAccountMiniInfoCache,
} = await import('./accountMiniInfo');
const { supabase } = await import('./supabase');

after(() => {
  dom.window.close();
  setTimeout(() => process.exit(0), 50);
});

type RpcCall = { name: string; params: Record<string, unknown> };
const rpcCalls: RpcCall[] = [];
let rpcImpl: (name: string, params: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> =
  async () => ({ data: [], error: null });

const supabaseTarget = supabase as unknown as {
  rpc: (name: string, params: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
};
supabaseTarget.rpc = async (name: string, params: Record<string, unknown>) => {
  rpcCalls.push({ name, params });
  return rpcImpl(name, params);
};

function rowFor(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    username: `user_${id}`,
    founder_number: 0,
    created_at: '2020-05-15T17:08:00.000Z',
    show_founder_number: false,
    ...overrides,
  };
}

async function flush() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

function mount(node: React.ReactNode) {
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return {
    container,
    rerender: (nextNode: React.ReactNode) => {
      act(() => root.render(nextNode));
    },
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function click(element: Element) {
  act(() => {
    element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

function keydown(key: string) {
  act(() => {
    dom.window.document.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  });
}

function pointerDown(element: Element) {
  act(() => {
    element.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
  });
}

const popovers = () => Array.from(dom.window.document.querySelectorAll('.micro-account-popover'));

test('الضغط على اليوزر يفتح القائمة، والضغط مرة أخرى يغلقها', async () => {
  resetAccountMiniInfoCache();
  rpcCalls.length = 0;
  rpcImpl = async () => ({ data: [rowFor('u-1')], error: null });
  const view = mount(
    React.createElement(UsernamePopover, { userId: 'u-1', username: 'u_1' }, 'u_1'),
  );
  const trigger = view.container.querySelector('.js-username-trigger')!;
  assert.ok(trigger, 'عنصر الضغط موجود');
  assert.equal(trigger.textContent, 'u_1');
  assert.equal(trigger.querySelector('svg'), null, 'لا أيقونة أو سهم بجانب اليوزر');
  click(trigger);
  await flush();
  assert.equal(popovers().length, 1, 'القائمة مفتوحة');
  assert.ok(popovers()[0].classList.contains('is-open'));
  const select = dom.window.document.querySelector('.js-username-trigger');
  click(select!);
  assert.equal(popovers().length, 0, 'الضغط على اليوزر نفسه يغلق القائمة');
  view.unmount();
});

test('الضغط على يوزر آخر يغلق القائمة السابقة ويفتح قائمة الحساب الآخر', async () => {
  resetAccountMiniInfoCache();
  rpcCalls.length = 0;
  rpcImpl = async (_name, params) => {
    const id = String(params.p_user_id);
    return { data: [rowFor(id, { founder_number: id === 'u-1' ? 1 : 2 })], error: null };
  };
  const view = mount(
    React.createElement(
      'div',
      null,
      React.createElement(UsernamePopover, { userId: 'u-1', username: 'first' }, 'first'),
      React.createElement(UsernamePopover, { userId: 'u-2', username: 'second' }, 'second'),
    ),
  );
  const triggers = view.container.querySelectorAll('.js-username-trigger');
  click(triggers[0]);
  await flush();
  assert.equal(popovers().length, 1);
  assert.match(popovers()[0].querySelector('.mp-number')!.textContent ?? '', /#1$/);

  click(triggers[1]);
  await flush();
  const open = popovers().filter(p => p.classList.contains('is-open'));
  assert.equal(open.length, 1, 'قائمة واحدة مفتوحة فقط');
  assert.match(open[0].querySelector('.mp-number')!.textContent ?? '', /#2$/);
  view.unmount();
});

test('الضغط خارج القائمة وEscape يغلقانها', async () => {
  resetAccountMiniInfoCache();
  rpcImpl = async () => ({ data: [rowFor('u-1')], error: null });
  const view = mount(
    React.createElement(
      'div',
      null,
      React.createElement(UsernamePopover, { userId: 'u-1', username: 'u_1' }, 'u_1'),
      React.createElement('button', { id: 'outside' }, 'outside'),
    ),
  );
  const trigger = view.container.querySelector('.js-username-trigger')!;
  click(trigger);
  await flush();
  assert.equal(popovers().length, 1);
  pointerDown(view.container.querySelector('#outside')!);
  assert.equal(popovers().length, 0, 'الضغط خارج القائمة يغلقها');

  click(trigger);
  await flush();
  assert.equal(popovers().length, 1);
  keydown('Escape');
  assert.equal(popovers().length, 0, 'Escape يغلق القائمة');
  view.unmount();
});

test('الرقم #0 و#1 يظهران مع show_founder_number=false، وتاريخ ووقت الإنشاء من created_at الفعلي', async () => {
  resetAccountMiniInfoCache();
  const createdAt = '2020-05-15T17:08:00.000Z';
  rpcImpl = async (_name, params) => {
    const id = String(params.p_user_id);
    return {
      data: [{
        ...rowFor(id, {
          founder_number: id === 'zero' ? 0 : 1,
          show_founder_number: false,
          created_at: createdAt,
        }),
      }],
      error: null,
    };
  };
  const view = mount(
    React.createElement(
      'div',
      null,
      React.createElement(UsernamePopover, { userId: 'zero', username: 'zero_user' }, 'zero_user'),
      React.createElement(UsernamePopover, { userId: 'one', username: 'one_user' }, 'one_user'),
    ),
  );
  const triggers = view.container.querySelectorAll('.js-username-trigger');

  click(triggers[0]);
  await flush();
  const zero = popovers()[0];
  assert.match(zero.querySelector('.mp-number')!.textContent ?? '', /#0$/);
  assert.equal(zero.querySelector('.mp-number span')!.textContent, '#');
  assert.equal(zero.querySelector('.mp-divider') !== null, true);
  assert.equal(zero.querySelector('.mp-date')!.textContent, formatAccountCreatedDate(createdAt));
  assert.equal(zero.querySelector('.mp-time')!.textContent, formatAccountCreatedTime(createdAt));
  assert.notEqual(formatAccountCreatedDate(createdAt), '');
  assert.notEqual(formatAccountCreatedTime(createdAt), '');

  click(triggers[1]);
  await flush();
  const one = popovers().find(p => p.classList.contains('is-open'))!;
  assert.match(one.querySelector('.mp-number')!.textContent ?? '', /#1$/);
  // mock يتجاهل show_founder_number=false عن قصد: العرض لا يعتمد عليه.
  view.unmount();
});

test('البيانات الممرّرة من الأب (بما فيها 0) تُستخدم بلا طلب إضافي', async () => {
  resetAccountMiniInfoCache();
  rpcCalls.length = 0;
  const view = mount(
    React.createElement(
      UsernamePopover,
      { userId: 'direct', username: 'direct_user', founderNumber: 0, createdAt: '2020-05-15T17:08:00.000Z' },
      'direct_user',
    ),
  );
  click(view.container.querySelector('.js-username-trigger')!);
  await flush();
  assert.match(popovers()[0].querySelector('.mp-number')!.textContent ?? '', /#0$/);
  assert.equal(rpcCalls.length, 0, 'لا طلب عند توفر البيانات في الأب');
  view.unmount();
});

test('فشل التحميل لا يعرض رقماً أو تاريخاً وهمياً ويعرض إعادة المحاولة', async () => {
  resetAccountMiniInfoCache();
  rpcImpl = async () => ({ data: null, error: { message: 'rpc failed' } });
  const view = mount(
    React.createElement(UsernamePopover, { userId: 'broken', username: 'broken_user' }, 'broken_user'),
  );
  click(view.container.querySelector('.js-username-trigger')!);
  await flush();
  const pop = popovers()[0];
  assert.ok(pop, 'القائمة مفتوحة');
  assert.equal(pop.querySelector('.mp-number'), null, 'لا رقم وهمي');
  assert.equal(pop.querySelector('.mp-date'), null, 'لا تاريخ وهمي');
  assert.equal(pop.querySelector('.mp-time'), null, 'لا وقت وهمي');
  assert.match(pop.textContent ?? '', /تعذر تحميل البيانات/);
  assert.ok(pop.querySelector('.mp-retry'), 'زر إعادة المحاولة موجود');
  view.unmount();
});

test('الطلب واحد لكل حساب: دمج الطلبات المتزامنة وذاكرة الجلسة تمنع تكرار الطلبات (لا N+1)', async () => {
  resetAccountMiniInfoCache();
  rpcCalls.length = 0;
  rpcImpl = async () => ({ data: [rowFor('cached')], error: null });
  const [first, second] = await Promise.all([
    loadAccountMiniInfo('cached'),
    loadAccountMiniInfo('cached'),
  ]);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(rpcCalls.length, 1, 'طلبان متزامنان لنفس الحساب = طلب RPC واحد');
  await loadAccountMiniInfo('cached');
  assert.equal(rpcCalls.length, 1, 'القراءة التالية من الذاكرة');
});

test('مصدر البيانات المرتبط بالحساب لا بالاسم: نفس الاسم بحسابين لا يخلط البيانات', async () => {
  resetAccountMiniInfoCache();
  rpcCalls.length = 0;
  rpcImpl = async (_name, params) => {
    const id = String(params.p_user_id);
    return { data: [rowFor(id, { founder_number: id === 'same-1' ? 1 : 2 })], error: null };
  };
  const first = await loadAccountMiniInfo('same-1');
  const second = await loadAccountMiniInfo('same-2');
  assert.equal(first.ok && first.info.founderNumber, 1);
  assert.equal(second.ok && second.info.founderNumber, 2);
  assert.equal(rpcCalls.length, 2, 'حسابان مختلفان = طلبان مختلفان');
});

test('شكل اليوزر الأصلي لم يتغير: العنصر شفاف ويرث الخط واللون وبلا أيقونة أو سهم', () => {
  const component = readFileSync(new URL('../components/UsernamePopover.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../components/UsernamePopover.css', import.meta.url), 'utf8');
  const identity = readFileSync(new URL('../components/UserIdentity.tsx', import.meta.url), 'utf8');
  // لا svg ولا أيقونة داخل عنصر الضغط أو القائمة.
  assert.equal(/<svg|lucide|Chevron|Arrow/i.test(component), false, 'لا أيقونة أو سهم في القائمة');
  // عنصر الضغط الشفاف يرث كل خصائص اليوزر ولا يضبط حجماً أو لوناً.
  const trigger = /\.js-username-trigger\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(trigger, /background:\s*transparent/);
  assert.match(trigger, /color:\s*inherit/);
  assert.match(trigger, /font:\s*inherit/);
  assert.equal(/font-size:\s*\d/.test(trigger), false, 'لا تغيير لحجم الخط');
  // أبعاد القائمة المعدلة المطلوبة.
  const popover = /\.micro-account-popover\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(popover, /width:\s*132px/);
  assert.match(popover, /padding:\s*9px 10px/);
  const number = /\.micro-account-popover \.mp-number\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(number, /font-size:\s*18px/);
  const date = /\.micro-account-popover \.mp-date\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(date, /font-size:\s*10px/);
  const time = /\.micro-account-popover \.mp-time\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(time, /font-size:\s*9px/);
  // القائمة تعمل لأي حساب وUserIdentity يمرّر معرّف الحساب.
  assert.match(identity, /userId\?: string \| null/);
  assert.match(identity, /<UsernamePopover[\s\S]*?userId=\{userId\}/);
  // لا document.addEventListener عام خارج دورة حياة React ولا innerHTML/سكربت خام.
  assert.equal(/document\.addEventListener\('click'/.test(component), false);
  assert.equal(/innerHTML|dangerouslySetInnerHTML|<script/.test(component), false);
  assert.match(component, /useEffect\(\(\) => \{[\s\S]*?return \(\) => \{[\s\S]*?removeEventListener/);
});

test('الرقم التأسيسي أُزيل من معلومات الملف ومن Edit Profile، وخيار الإظهار لم يعد موجوداً', () => {
  const profile = readFileSync(new URL('../pages/ProfilePage.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../pages/ProfilePage.css', import.meta.url), 'utf8');
  assert.equal(profile.includes('founder-number-row'), false);
  assert.equal(profile.includes('founder-number-icon'), false);
  assert.equal(profile.includes('showFounderNumberDraft'), false);
  assert.equal(profile.includes('showPublicFounderNumber'), false);
  assert.equal(profile.includes('profile-edit-founder-number'), false);
  assert.equal(profile.includes('إظهار الرقم التأسيسي'), false);
  assert.equal(profile.includes('الرقم التأسيسي'), false);
  assert.equal(/show_founder_number\s*:/.test(profile), false, 'لا يُرسل show_founder_number في تحديث الملف');
  assert.equal(css.includes('.founder-number-row'), false);
  assert.equal(css.includes('.founder-number-icon'), false);
  // حقول الخصوصية الأخرى بقيت كما هي.
  for (const kept of ['showPhoneDraft', 'showWebsiteDraft', 'showCityDraft', 'showJobDraft', 'showBirthDateDraft']) {
    assert.ok(profile.includes(kept), `حقل ${kept} باقٍ`);
  }
});

test('جميع مواضع عرض username المحددة تمرّر userId (أو تستخدم UsernamePopover مباشرة)', () => {
  const userIdentityFiles = [
    'pages/SearchPage.tsx',
    'pages/MessagesPage.tsx',
    'pages/ProfilePage.tsx',
    'components/CommentItem.tsx',
    'components/FollowListView.tsx',
    'components/SettingsModal.tsx',
    'components/StoryDmCard.tsx',
    'components/PostHeaderIdentity.tsx',
    'components/NearbyUsersSheet.tsx',
    'components/StoryMentionPicker.tsx',
    'components/SoundDetailSheet.tsx',
    'components/CloseFriendsSheet.tsx',
    'components/CustomAllowedCommentersModal.tsx',
    'components/VideoPreviewModal.tsx',
    'components/CreatePostModal.tsx',
    'components/ImagePreviewModal.jsx',
    'components/comments/CommentMentionSuggestions.tsx',
    'components/story/StoryHeader.tsx',
    'components/story/StoryViewersPanel.tsx',
  ];
  for (const file of userIdentityFiles) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const usageCount = (source.match(/<UserIdentity\b/g) ?? []).length;
    const userIdCount = (source.match(/\buserId=/g) ?? []).length;
    assert.ok(usageCount > 0, `${file}: يستخدم UserIdentity`);
    assert.ok(userIdCount >= usageCount, `${file}: كل UserIdentity يحمل userId`);
  }
  const directPopoverFiles = [
    'pages/ProfilePage.tsx',
    'pages/MessagesPage.tsx',
    'components/LikesListSheet.tsx',
    'components/UserSuggestionCard.tsx',
    'components/story/StoryHeader.tsx',
    'components/PostHeaderIdentity.tsx',
    'features/profile-visitors/ProfileVisitorsScreen.tsx',
  ];
  for (const file of directPopoverFiles) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(source.includes('UsernamePopover'), `${file}: يربط username بقائمة الحساب`);
  }
  const likes = readFileSync(new URL('../components/LikesListSheet.tsx', import.meta.url), 'utf8');
  const visitors = readFileSync(new URL('../features/profile-visitors/ProfileVisitorsScreen.tsx', import.meta.url), 'utf8');
  assert.match(likes, /<UsernamePopover userId=\{user\.id\}/);
  assert.match(visitors, /<UsernamePopover userId=\{visitor\.userId\}/);
});

test('النص البديل لاسم المستخدم غير متاح يبقى نصاً عادياً بلا قائمة ولا طلب', async () => {
  const viewers = readFileSync(new URL('../components/story/StoryViewersPanel.tsx', import.meta.url), 'utf8');
  assert.equal(
    viewers.includes("username={cleanUsername(item.viewer?.username) || 'اسم المستخدم غير متاح'}"),
    false,
    'لا يُمرَّر النص البديل بوصفه username حقيقياً',
  );
  assert.match(viewers, /username=\{viewerUsername \|\| undefined\}/);
  assert.match(viewers, /usernameFallback="اسم المستخدم غير متاح"/);

  resetAccountMiniInfoCache();
  rpcCalls.length = 0;
  const fallbackView = mount(
    React.createElement(UserIdentity, {
      userId: 'missing-username',
      name: 'مستخدم بلا اسم',
      username: undefined,
      usernameFallback: 'اسم المستخدم غير متاح',
    }),
  );
  assert.match(fallbackView.container.textContent ?? '', /اسم المستخدم غير متاح/);
  assert.equal(fallbackView.container.querySelector('.js-username-trigger'), null, 'النص البديل ليس عنصر ضغط');
  assert.equal(fallbackView.container.querySelector('[role="button"]'), null, 'لا دور زر للنص البديل');
  assert.equal(fallbackView.container.querySelector('[role="link"]'), null, 'لا دور رابط للنص البديل');
  click(fallbackView.container.querySelector('.user-identity-username')!);
  await flush();
  assert.equal(popovers().length, 0, 'الضغط على النص البديل لا يفتح القائمة');
  assert.equal(rpcCalls.length, 0, 'الضغط على النص البديل لا يطلب RPC');
  fallbackView.unmount();

  const realView = mount(
    React.createElement(UserIdentity, {
      userId: 'real-username',
      name: 'مستخدم حقيقي',
      username: 'real_user',
      usernameFallback: 'اسم المستخدم غير متاح',
    }),
  );
  assert.ok(realView.container.querySelector('.js-username-trigger'), 'اليوزر الحقيقي وحده داخل قائمة الحساب');
  realView.unmount();
});

test('تغيّر userId يمحو بيانات الحساب السابق ولا تعرض نتيجة طلب قديم متأخر', async () => {
  resetAccountMiniInfoCache();
  rpcCalls.length = 0;
  let resolveOld: (() => void) | null = null;
  rpcImpl = async (_name, params) => {
    const id = String(params.p_user_id);
    if (id === 'account-old') {
      return await new Promise(resolve => {
        resolveOld = () => resolve({ data: [rowFor('account-old', { founder_number: 3 })], error: null });
      }) as { data: unknown; error: unknown };
    }
    return { data: [rowFor(id, { founder_number: 9 })], error: null };
  };
  const view = mount(
    React.createElement(UsernamePopover, { userId: 'account-old', username: 'old_user' }, 'old_user'),
  );
  click(view.container.querySelector('.js-username-trigger')!);
  await flush();
  assert.equal(typeof resolveOld, 'function', 'طلب الحساب السابق ما زال معلقاً');

  view.rerender(
    React.createElement(UsernamePopover, { userId: 'account-new', username: 'new_user' }, 'new_user'),
  );
  await flush();
  assert.equal(popovers().length, 0, 'تغيّر الحساب يغلق القائمة ويمحو بيانات السابق');

  click(view.container.querySelector('.js-username-trigger')!);
  await flush();
  const open = popovers().find(p => p.classList.contains('is-open'))!;
  assert.match(open.querySelector('.mp-number')!.textContent ?? '', /#9$/);

  // تصل نتيجة الحساب القديم متأخرة بعد عرض الحساب الجديد: يجب تجاهلها.
  resolveOld!();
  await flush();
  const stillOpen = popovers().find(p => p.classList.contains('is-open'))!;
  assert.match(stillOpen.querySelector('.mp-number')!.textContent ?? '', /#9$/);
  assert.equal(stillOpen.textContent?.includes('#3'), false, 'لا تظهر بيانات الحساب السابق');
  view.unmount();
});

