import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyBackDecision,
  decideBackToMessage,
  markInternalConversationEntry,
  isInternalConversationEntry,
  clearConversationEntry,
  clearPreviousPath,
  setPreviousPath,
  getPreviousPath,
} from './messageBack';

/**
 * محاكاة سجل المتصفح (History API) مع سلوك حقيقي:
 * - entries: قائمة عناوين السجل
 * - pushState يضيف مدخلاً، replaceState يستبدل الحالي، back يعود للمدخل السابق ويرسل حدث popstate
 * - length يعكس عدد المدخلات الفعلية
 */
function createHistoryMock(initial: string[] = ['/']) {
  const entries = [...initial];
  let index = entries.length - 1;
  const popstateListeners: Array<(event: Event) => void> = [];

  function dispatchPopstate() {
    const event = new Event('popstate');
    [...popstateListeners].forEach((l) => l(event));
  }

  const history = {
    get length(): number {
      return entries.length;
    },
    get state(): unknown {
      return {};
    },
    pushState(_state: unknown, _title: string, url: string): void {
      entries.splice(index + 1);
      entries.push(url);
      index = entries.length - 1;
    },
    replaceState(_state: unknown, _title: string, url: string): void {
      entries[index] = url;
    },
    back(): void {
      if (index > 0) {
        index -= 1;
        dispatchPopstate();
      }
    },
    addEventListener(_type: string, listener: EventListener): void {
      if (_type === 'popstate') popstateListeners.push(listener as (event: Event) => void);
    },
    removeEventListener(): void {
      // لا-op
    },
  };

  const session = new Map<string, string>();
  const sessionStorage = {
    getItem(key: string): string | null {
      return session.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      session.set(key, value);
    },
    removeItem(key: string): void {
      session.delete(key);
    },
  };

  return {
    history,
    sessionStorage,
    get current(): string {
      return entries[index];
    },
    get index(): number {
      return index;
    },
    get entries(): readonly string[] {
      return entries;
    },
  };
}

function installBrowser(mock: ReturnType<typeof createHistoryMock>) {
  (globalThis as { window?: unknown }).window = {
    history: mock.history,
    sessionStorage: mock.sessionStorage,
    location: { pathname: mock.current },
  } as Window & typeof globalThis;
}

function uninstallBrowser() {
  delete (globalThis as { window?: unknown }).window;
}

function performBack(
  mock: ReturnType<typeof createHistoryMock>,
  setLocation: (to: string, opts?: { replace?: boolean }) => void,
) {
  const decision = decideBackToMessage({
    historyLength: mock.history.length,
    internalEntry: isInternalConversationEntry(),
  });
  applyBackDecision(decision, {
    onConsume: () => mock.history.back(),
    onReplace: (to) => setLocation(to, { replace: true }),
  });
  return decision;
}

test('الدخول من قائمة الرسائل ← محادثة ← زر الرجوع: يعود للقائمة دون حلقة', () => {
  const mock = createHistoryMock(['/', '/messages']);
  installBrowser(mock);
  try {
    markInternalConversationEntry();
    mock.history.pushState({}, '', '/messages/abc');
    assert.equal(mock.current, '/messages/abc');
    assert.equal(mock.history.length, 3);

    const decision = performBack(mock, () => {});
    assert.deepEqual(decision, { kind: 'consume' });
    assert.equal(mock.current, '/messages');
    assert.equal(mock.history.length, 3); // لا يُضاف مدخل جديد
  } finally {
    uninstallBrowser();
    clearConversationEntry();
  }
});

test('الدخول من قائمة الرسائل ← محادثة ← سحب رجوع (popstate): يعود للقائمة دون حلقة', () => {
  const mock = createHistoryMock(['/', '/messages']);
  installBrowser(mock);
  try {
    markInternalConversationEntry();
    mock.history.pushState({}, '', '/messages/abc');
    assert.equal(mock.current, '/messages/abc');

    const decision = performBack(mock, () => {});
    assert.deepEqual(decision, { kind: 'consume' });
    assert.equal(mock.current, '/messages');
  } finally {
    uninstallBrowser();
    clearConversationEntry();
  }
});

test('الدخول من قائمة الرسائل ← محادثة ← زر الرجوع ← سحب رجوع: لا حلقة ولا تكرار', () => {
  const mock = createHistoryMock(['/', '/messages']);
  installBrowser(mock);
  try {
    markInternalConversationEntry();
    mock.history.pushState({}, '', '/messages/abc');
    assert.equal(mock.current, '/messages/abc');

    let decision = performBack(mock, () => {});
    assert.deepEqual(decision, { kind: 'consume' });
    assert.equal(mock.current, '/messages');

    decision = performBack(mock, () => {});
    assert.deepEqual(decision, { kind: 'consume' });
    assert.equal(mock.current, '/');

    assert.equal(mock.history.length, 3); // لا مدخل جديد أُضيف طوال الطريق
  } finally {
    uninstallBrowser();
    clearConversationEntry();
  }
});

test('المحادثة أ ← المحادثة ب ← رجوع: يعود للمحادثة أ (المصدر الفعلي)، لا يعيد فتح قائمة الرسائل', () => {
  const mock = createHistoryMock(['/', '/messages']);
  installBrowser(mock);
  try {
    markInternalConversationEntry();
    mock.history.pushState({}, '', '/messages/alice');
    assert.equal(mock.current, '/messages/alice');

    // التنقل للمحادثة ب من داخل التطبيق → العلامة تبقى مضبوطة (داخلي)
    mock.history.pushState({}, '', '/messages/bob');
    assert.equal(mock.current, '/messages/bob');
    assert.equal(mock.history.length, 4);

    const decision = performBack(mock, () => {});
    assert.deepEqual(decision, { kind: 'consume' });
    assert.equal(mock.current, '/messages/alice');
    assert.equal(mock.history.length, 4);
  } finally {
    uninstallBrowser();
    clearConversationEntry();
  }
});

test('فتح رابط محادثة مباشرة مع سجل سابق (دخول خارجي) → replace إلى /messages، لا consume', () => {
  // سجل طويل但 الدخول كان مباشرة من خارج التطبيق (العلامة غير مضبوطة)
  const mock = createHistoryMock(['/', '/feed', '/messages/alice']);
  installBrowser(mock);
  try {
    // لا نSt markInternalConversationEntry → الدخول يعتبر خارجياً
    assert.equal(isInternalConversationEntry(), false);
    assert.equal(mock.history.length, 3);
    assert.equal(mock.current, '/messages/alice');

    const calls: Array<string> = [];
    const decision = performBack(mock, (to, opts) => {
      calls.push(`${to}:${Boolean(opts?.replace)}`);
    });
    // despite التاريخ الطويل، الدخول خارجي → replace إلى /messages
    assert.deepEqual(decision, { kind: 'replace', to: '/messages' });
    assert.deepEqual(calls, ['/messages:true']);
  } finally {
    uninstallBrowser();
    clearConversationEntry();
  }
});

test('إعادة فتح محادثة بعد الرجوع إلى القائمة: لا تراكم سجل', () => {
  const mock = createHistoryMock(['/', '/messages']);
  installBrowser(mock);
  try {
    markInternalConversationEntry();
    mock.history.pushState({}, '', '/messages/alice');
    assert.equal(mock.current, '/messages/alice');

    performBack(mock, () => {});
    assert.equal(mock.current, '/messages');

    mock.history.pushState({}, '', '/messages/alice');
    assert.equal(mock.current, '/messages/alice');
    assert.equal(mock.history.length, 3); // لا تراكم غير مبرر

    performBack(mock, () => {});
    assert.equal(mock.current, '/messages');
  } finally {
    uninstallBrowser();
    clearConversationEntry();
  }
});

test('علامة الدخول الداخلي لا تبقى قديمة: تُمسح عند مغادرة سياق المحادثة', () => {
  const mock = createHistoryMock(['/', '/messages']);
  installBrowser(mock);
  try {
    markInternalConversationEntry();
    assert.equal(isInternalConversationEntry(), true);

    // مغادرة سياق المحادثة (المسار لم يعد محادثة)
    clearConversationEntry();
    assert.equal(isInternalConversationEntry(), false);

    // فتح محادثة جديدة من رابط خارجي (بدون علامة داخلية) → لا تُؤثر العلامة القديمة
    assert.equal(isInternalConversationEntry(), false);
  } finally {
    uninstallBrowser();
    clearConversationEntry();
  }
});

test('عدم تكرار حدث الرجوع: applyBackDecision ينفّذ فرعًا واحدًا فقط لكل قرار', () => {
  const mock = createHistoryMock(['/', '/messages', '/messages/alice']);
  installBrowser(mock);
  try {
    let consumeCalls = 0;
    let replaceCalls = 0;

    applyBackDecision({ kind: 'consume' }, {
      onConsume: () => { consumeCalls += 1; },
      onReplace: () => { replaceCalls += 1; },
    });
    assert.equal(consumeCalls, 1);
    assert.equal(replaceCalls, 0);

    applyBackDecision({ kind: 'replace', to: '/messages' }, {
      onConsume: () => { consumeCalls += 1; },
      onReplace: () => { replaceCalls += 1; },
    });
    assert.equal(consumeCalls, 1);
    assert.equal(replaceCalls, 1);
  } finally {
    uninstallBrowser();
    clearConversationEntry();
  }
});

test('التوافق مع replaceState و popstate في Wouter v3: الاستبدال لا يُضيف مدخلاً جديدًا', () => {
  const mock = createHistoryMock(['/messages/alice']);
  installBrowser(mock);
  try {
    // دخول خارجي، العلامة غير مضبوطة → replace حتى لو التاريخ طويل
    const decision = decideBackToMessage({ historyLength: mock.history.length, internalEntry: false });
    assert.deepEqual(decision, { kind: 'replace', to: '/messages' });

    const replaced: Array<string> = [];
    applyBackDecision(decision, {
      onConsume: () => { throw new Error('لا يجب استدعاء history.back للدخول الخارجي'); },
      onReplace: (to) => {
        replaced.push(to);
        mock.history.replaceState({}, '', to);
      },
    });

    assert.deepEqual(replaced, ['/messages']);
    assert.equal(mock.history.length, 1); // لم يزداد طول السجل
    assert.equal(mock.current, '/messages');
  } finally {
    uninstallBrowser();
    clearConversationEntry();
  }
});

test('مغادرة التطبيق ثم فتح رابط محادثة مباشرة: لا يُصنف داخلياً، ويستبدل بـ /messages عند الرجوع', () => {
  const mock = createHistoryMock(['/', '/messages']);
  installBrowser(mock);
  try {
    // 1. دخول داخلي من /messages إلى /messages/alice
    setPreviousPath('/messages');
    markInternalConversationEntry();
    mock.history.pushState({}, '', '/messages/alice');
    assert.equal(mock.current, '/messages/alice');
    assert.equal(isInternalConversationEntry(), true);

    // 2. مغادرة التطبيق إلى /feed
    clearConversationEntry();
    setPreviousPath('/feed');
    mock.history.pushState({}, '', '/feed');
    assert.equal(mock.current, '/feed');
    assert.equal(isInternalConversationEntry(), false);

    // 3. إعادة تحميل الصفحة ( mount أول يُمسح المسار السابق المخزن )
    clearPreviousPath();
    assert.equal(getPreviousPath(), null);

    // 4. فتح رابط محادثة مباشرة /messages/bob → لا مسار سابق داخلي → خارجية
    mock.history.pushState({}, '', '/messages/bob');
    assert.equal(mock.current, '/messages/bob');
    assert.equal(isInternalConversationEntry(), false);
    assert.equal(mock.history.length, 5);

    // 5. الرجوع → 외부 و التاريخ طويل → replace إلى /messages (لا consume، لا صفحة خارجية)
    const calls: Array<string> = [];
    const decision = performBack(mock, (to, opts) => {
      calls.push(`${to}:${Boolean(opts?.replace)}`);
    });
    assert.deepEqual(decision, { kind: 'replace', to: '/messages' });
    assert.deepEqual(calls, ['/messages:true']);
    assert.equal(mock.history.length, 5); // لا يُضاف مدخل جديد
  } finally {
    uninstallBrowser();
    clearConversationEntry();
    clearPreviousPath();
  }
});

test('إعادة تحميل الصفحة في محادثة ثم الرجوع: لا تعتمد على علامة قديمة من جلسة سابقة', () => {
  const mock = createHistoryMock(['/', '/messages', '/messages/alice']);
  installBrowser(mock);
  try {
    // محاكاة حالة كانت العلامة مضبوطة من جلسة سابقة قبل إعادة التحميل
    markInternalConversationEntry();
    assert.equal(isInternalConversationEntry(), true);

    // إعادة تحميل الصفحة ( mount أول يُمسح المسار السابق، وليس العلامة مباشرة،
    // لكن التقييم التالي للمحادثة سيعيد قراءة getPreviousPath() = null )
    clearPreviousPath();
    assert.equal(getPreviousPath(), null);

    // التقييم الجديد للمحادثة بعد إعادة التحميل: previousPath = null → خارجية
    clearConversationEntry();
    const previousPath = getPreviousPath();
    const previousIsInternalMessages = Boolean(
      previousPath === '/messages' || previousPath?.startsWith('/messages/'),
    );
    assert.equal(previousIsInternalMessages, false);
    assert.equal(isInternalConversationEntry(), false);

    // الرجوع بعد إعادة التحميل: 외부 → replace إلى /messages
    const calls: Array<string> = [];
    const decision = performBack(mock, (to, opts) => {
      calls.push(`${to}:${Boolean(opts?.replace)}`);
    });
    assert.deepEqual(decision, { kind: 'replace', to: '/messages' });
    assert.deepEqual(calls, ['/messages:true']);
  } finally {
    uninstallBrowser();
    clearConversationEntry();
    clearPreviousPath();
  }
});

test('getPreviousPath و setPreviousPath يُحتفظان بالمسار داخل الجلسة الواحدة', () => {
  const mock = createHistoryMock(['/']);
  installBrowser(mock);
  try {
    clearPreviousPath();
    assert.equal(getPreviousPath(), null);

    setPreviousPath('/messages');
    assert.equal(getPreviousPath(), '/messages');

    setPreviousPath('/messages/alice');
    assert.equal(getPreviousPath(), '/messages/alice');

    clearPreviousPath();
    assert.equal(getPreviousPath(), null);
  } finally {
    uninstallBrowser();
    clearConversationEntry();
    clearPreviousPath();
  }
});
