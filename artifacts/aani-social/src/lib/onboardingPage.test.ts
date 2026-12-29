import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { JSDOM } from 'jsdom';

import { MIN_PASSWORD_LENGTH } from './accountAuth';
import { USERNAME_HINT } from './usernameRules';
import type { Profile } from './types';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/' });
globalThis.window = dom.window as unknown as Window & typeof globalThis;
globalThis.document = dom.window.document as unknown as Document;
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  writable: true,
  configurable: true,
});
globalThis.HTMLElement = dom.window.HTMLElement as unknown as typeof HTMLElement;
globalThis.HTMLInputElement = dom.window.HTMLInputElement as unknown as typeof HTMLInputElement;
globalThis.Event = dom.window.Event as unknown as typeof Event;
// لا شبكة في الاختبار: فحص توفر اسم المستخدم في الخلفية يفشل فوراً محلياً
// بدل انتظار طلب حقيقي إلى Supabase.
Object.defineProperty(globalThis, 'fetch', {
  value: () => Promise.reject(new Error('offline-test')),
  writable: true,
  configurable: true,
});
// wouter يقرأ location/history العامّين لا window.location فقط.
Object.defineProperty(globalThis, 'location', {
  value: dom.window.location,
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, 'history', {
  value: dom.window.history,
  writable: true,
  configurable: true,
});
// wouter يقرأ location/history ويستدعي addEventListener/dispatchEvent العامة،
// لا خصائص window وحدها.
for (const name of ['addEventListener', 'removeEventListener', 'dispatchEvent'] as const) {
  Object.defineProperty(globalThis, name, {
    value: dom.window[name].bind(dom.window),
    writable: true,
    configurable: true,
  });
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// react-dom يقرأ window لحظة استيراده (canUseDOM)، فيُستورد بعد تهيئة jsdom
// وإلا تجاهل أحداث input على حقول الكتابة.
const React = await import('react');
const { act, createElement } = React;
const { createRoot } = await import('react-dom/client');
const { Router } = await import('wouter');
const { OnboardingPage } = await import('../pages/OnboardingPage');

// tsconfig يستخدم "jsx": "preserve"، فيحوّل tsx الـ JSX إلى React.createElement.
// الصفحة تستورد الخطافات فقط، فيُتاح React عالمياً لهذا الملف.
Object.defineProperty(globalThis, 'React', {
  value: React,
  writable: true,
  configurable: true,
});
// بعد انتهاء الاختبارات يبقى مؤقّت jsdom مفتوحاً فلا يخرج Node من نفسه.
after(() => {
  dom.window.close();
  setTimeout(() => process.exit(0), 50);
});

const USER_ID = 'google-user-1';
const PASSWORD = 'Aani-pass-1234';

const PROFILE = {
  id: USER_ID,
  username: 'chosen',
  full_name: 'اسم كامل',
  birth_date: '1995-04-12',
  gender: 'male',
} as unknown as Profile;

type CompleteResult =
  | { ok: true; username: string }
  | { ok: false; field: 'save'; code: string; message: string };

type MountOptions = {
  updateError?: unknown;
  completeResult?: CompleteResult;
  completeSequence?: CompleteResult[];
  user?: { id?: string | null } | null;
};

function mountPage(options: MountOptions = {}) {
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  const calls: string[] = [];
  const passwords: string[] = [];
  let sessionUser: { id?: string | null } | null =
    options.user === undefined ? { id: USER_ID } : options.user;
  const flowDeps = {
    getUser: async () => {
      calls.push('getUser');
      return {
        data: { user: sessionUser },
        error: null,
      };
    },
    updateUser: async (password: string) => {
      calls.push('updateUser');
      passwords.push(password);
      return { error: options.updateError ?? null };
    },
    completeOnboarding: async () => {
      calls.push('completeOnboarding');
      const next = options.completeSequence?.shift() ?? options.completeResult;
      return next ?? { ok: true as const, username: 'chosen' };
    },
  };

  dom.window.history.replaceState({}, '', '/');
  const root = createRoot(container);
  act(() => {
    root.render(createElement(Router, { base: '' }, createElement(OnboardingPage, {
      profile: PROFILE,
      userId: USER_ID,
      providerFullName: 'اسم كامل',
      suggestedUsername: 'chosen',
      onCompleted: async () => {
        calls.push('onCompleted');
        return { ok: true };
      },
      onSignOut: () => { calls.push('onSignOut'); },
      flowDeps,
    })));
  });

  const query = <T extends Element>(selector: string): T => {
    const element = container.querySelector<T>(selector);
    assert.notEqual(element, null, `element ${selector} must render`);
    return element as T;
  };
  const input = (selector: string) => query<HTMLInputElement>(selector);
  const setInputValue = (element: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(
      dom.window.HTMLInputElement.prototype,
      'value',
    )?.set;
    if (setter) setter.call(element, value);
    else element.value = value;
    act(() => {
      element.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      // React قد يعتمد حدث change بدل input هنا، فيُرسلان معاً كما يفعل المتصفح.
      element.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
  };
  const submit = () => {
    const form = query<HTMLFormElement>('form');
    act(() => {
      form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    });
  };

  return {
    container,
    calls,
    passwords,
    query,
    input,
    setInputValue,
    submit,
    setSessionUser: (next: { id?: string | null } | null) => { sessionUser = next; },
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

const flush = async () => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
    await Promise.resolve();
    await Promise.resolve();
  });
};

test('شاشة الإكمال: بلا النص التعريفي ولا عبارة التحميل ولا شرح اسم المستخدم أو @', () => {
  const view = mountPage();
  try {
    const text = view.container.textContent ?? '';
    assert.equal(text.includes('دخولك عبر Google تم'), false);
    assert.equal(text.includes('بلا بريد ولا كلمة مرور'), false);
    assert.equal(text.includes('جارٍ تحميل حسابك'), false);
    assert.equal(text.includes(USERNAME_HINT), false);
    assert.equal(text.includes('أكمل ملفك'), true);
    assert.equal(text.includes('خطوة أخيرة'), true);
    assert.equal(text.includes('حفظ ومتابعة'), true);
    const prefix = Array.from(view.container.querySelectorAll('span'))
      .some(span => span.textContent === '@');
    assert.equal(prefix, false, 'the @ prefix is not rendered in the onboarding screen');
    assert.equal(view.query<HTMLInputElement>('#auth-username').value, 'chosen');
  } finally {
    view.unmount();
  }
});

test('حقل كلمة المرور يظهر بعد اسم المستخدم وقبل تاريخ الميلاد بخواصه المطلوبة', () => {
  const view = mountPage();
  try {
    const username = view.query('#auth-username');
    const password = view.input('#auth-password');
    const birthDay = view.query('#auth-birth-day');
    assert.ok(username.compareDocumentPosition(password) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.ok(password.compareDocumentPosition(birthDay) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.equal(password.getAttribute('type'), 'password');
    assert.equal(password.autocomplete, 'new-password');
    assert.equal(password.minLength, MIN_PASSWORD_LENGTH);
    assert.equal(password.required, true);
    const label = view.container.querySelector('label[for="auth-password"]');
    assert.equal(label?.textContent, 'كلمة المرور');
    assert.equal(view.container.querySelectorAll('input[type="password"]').length, 1, 'one password field only');
  } finally {
    view.unmount();
  }
});

test('زر العين يُظهر كلمة المرور ويخفيها ولا يرسل النموذج', () => {
  const view = mountPage();
  try {
    const password = view.input('#auth-password');
    const toggle = view.query<HTMLButtonElement>('button[aria-label="إظهار كلمة المرور"]');
    assert.equal(toggle.getAttribute('type'), 'button');
    act(() => { toggle.click(); });
    assert.equal(password.getAttribute('type'), 'text');
    const hide = view.query<HTMLButtonElement>('button[aria-label="إخفاء كلمة المرور"]');
    act(() => { hide.click(); });
    assert.equal(password.getAttribute('type'), 'password');
    assert.equal(view.query<HTMLButtonElement>('button[aria-label="إظهار كلمة المرور"]').getAttribute('type'), 'button');
    assert.deepEqual(view.calls, [], 'toggling never submits the form');
  } finally {
    view.unmount();
  }
});

test('كلمة مرور أقصر من الحد الأدنى تظهر خطأً ولا تبدأ تعيين كلمة المرور', async () => {
  const view = mountPage();
  try {
    view.setInputValue(view.input('#auth-password'), '123');
    view.submit();
    await flush();
    // الجلسة تُتحقق أولاً، ثم يُرفض الطول قبل أي تحديث أو حفظ.
    assert.deepEqual(view.calls, ['getUser']);
    assert.equal(view.calls.includes('updateUser'), false);
    assert.equal(view.calls.includes('completeOnboarding'), false);
    assert.equal(view.calls.includes('onCompleted'), false);
    const alert = view.query('[role="alert"]');
    assert.equal(alert.textContent?.includes(String(MIN_PASSWORD_LENGTH)), true);
    assert.equal(view.input('#auth-password').value, '123');
  } finally {
    view.unmount();
  }
});

test('فشل تحديث كلمة المرور يبقي النموذج ويعرض خطأً ولا يكمل الملف', async () => {
  const view = mountPage({ updateError: new Error('boom') });
  try {
    view.setInputValue(view.input('#auth-password'), PASSWORD);
    view.submit();
    await flush();
    assert.deepEqual(view.calls, ['getUser', 'updateUser']);
    assert.equal(view.container.querySelector('[role="alert"]')?.textContent, 'تعذر تعيين كلمة المرور. أعد المحاولة.');
    assert.notEqual(view.container.querySelector('form'), null, 'the form stays visible');
    assert.equal(dom.window.location.pathname, '/');
  } finally {
    view.unmount();
  }
});

test('اختلاف هوية الجلسة يمنع التحديث والحفظ', async () => {
  const view = mountPage({ user: { id: 'someone-else' } });
  try {
    view.setInputValue(view.input('#auth-password'), PASSWORD);
    view.submit();
    await flush();
    assert.deepEqual(view.calls, ['getUser']);
    assert.equal(view.query('[role="alert"]').textContent?.includes('تعذر تأكيد جلستك'), true);
  } finally {
    view.unmount();
  }
});

test('النجاح: تعيين كلمة المرور ثم إكمال الملف ثم التحقق ثم الانتقال إلى /feed', async () => {
  const view = mountPage();
  try {
    view.setInputValue(view.input('#auth-password'), PASSWORD);
    view.submit();
    await flush();
    assert.deepEqual(view.calls, ['getUser', 'updateUser', 'completeOnboarding', 'onCompleted']);
    assert.deepEqual(view.passwords, [PASSWORD]);
    assert.equal(dom.window.location.pathname, '/feed');
  } finally {
    view.unmount();
  }
});

test('الإرسال المكرر أثناء الطلب لا ينشئ تحديثين ولا حفظين', async () => {
  const view = mountPage();
  try {
    view.setInputValue(view.input('#auth-password'), PASSWORD);
    const form = view.query<HTMLFormElement>('form');
    act(() => {
      form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();
    assert.deepEqual(view.calls, ['getUser', 'updateUser', 'completeOnboarding', 'onCompleted']);
    assert.equal(dom.window.location.pathname, '/feed');
  } finally {
    view.unmount();
  }
});

test('نجاح تعيين كلمة المرور وفشل حفظ الملف: تبقى الشاشة وإعادة المحاولة لا تعيد تحديث كلمة المرور', async () => {
  const view = mountPage({
    completeResult: { ok: false, field: 'save', code: 'failed', message: 'تعذر حفظ بياناتك. أعد المحاولة.' },
  });
  try {
    view.setInputValue(view.input('#auth-password'), PASSWORD);
    view.submit();
    await flush();
    assert.deepEqual(view.calls, ['getUser', 'updateUser', 'completeOnboarding']);
    assert.equal(view.query('[role="alert"]').textContent, 'تعذر حفظ بياناتك. أعد المحاولة.');
    assert.equal(view.input('#auth-password').value, '', 'the password is cleared after it is set');

    view.submit();
    await flush();
    // إعادة المحاولة تتحقق من الجلسة مرة أخرى ولا تعيد تحديث كلمة المرور.
    assert.deepEqual(view.calls, ['getUser', 'updateUser', 'completeOnboarding', 'getUser', 'completeOnboarding']);
    assert.deepEqual(view.passwords, [PASSWORD], 'the password is never sent twice');
    assert.equal(dom.window.location.pathname, '/');
  } finally {
    view.unmount();
  }
});

test('إعادة المحاولة بعد فشل الحفظ تتحقق من الجلسة ثم تكمل الملف وتنتقل إلى /feed', async () => {
  const view = mountPage({
    completeSequence: [
      { ok: false, field: 'save', code: 'failed', message: 'تعذر حفظ بياناتك. أعد المحاولة.' },
      { ok: true, username: 'chosen' },
    ],
  });
  try {
    view.setInputValue(view.input('#auth-password'), PASSWORD);
    view.submit();
    await flush();
    assert.deepEqual(view.calls, ['getUser', 'updateUser', 'completeOnboarding']);
    assert.equal(view.input('#auth-password').value, '', 'the password is cleared after it is set');
    assert.equal(view.input('#auth-password').disabled, true, 'the field stays disabled after it is set');
    assert.equal(dom.window.location.pathname, '/');

    view.submit();
    await flush();
    assert.deepEqual(view.calls, [
      'getUser',
      'updateUser',
      'completeOnboarding',
      'getUser',
      'completeOnboarding',
      'onCompleted',
    ]);
    assert.deepEqual(view.passwords, [PASSWORD], 'the retry never updates the password again');
    assert.equal(view.calls.includes('onSignOut'), false);
    assert.equal(dom.window.location.pathname, '/feed');
  } finally {
    view.unmount();
  }
});

test('إعادة المحاولة مع جلسة مفقودة أو هوية مختلفة لا تكمل الملف ولا تنتقل إلى /feed', async () => {
  for (const user of [null, { id: 'someone-else' }]) {
    dom.window.history.replaceState({}, '', '/');
    const view = mountPage({
      completeSequence: [
        { ok: false, field: 'save', code: 'failed', message: 'تعذر حفظ بياناتك. أعد المحاولة.' },
        { ok: true, username: 'chosen' },
      ],
    });
    try {
      view.setInputValue(view.input('#auth-password'), PASSWORD);
      view.submit();
      await flush();
      assert.deepEqual(view.calls, ['getUser', 'updateUser', 'completeOnboarding']);

      // الجلسة تتغير قبل إعادة المحاولة: تُتحقق من جديد وتمنع الحفظ.
      view.setSessionUser(user);
      view.submit();
      await flush();
      assert.deepEqual(view.calls, ['getUser', 'updateUser', 'completeOnboarding', 'getUser']);
      assert.equal(
        view.query('[role="alert"]').textContent?.includes('تعذر تأكيد جلستك'),
        true,
        JSON.stringify(user),
      );
      assert.equal(dom.window.location.pathname, '/');
    } finally {
      view.unmount();
    }
  }
});
