/**
 * سلوك جدولة تحديث لوحة مشاهدي الستوري — وحدات تحكم وهمية بلا شبكة.
 * تثبت: فترات polling حسب حالة Realtime، وإيقافها في الخلفية، ومدخلات
 * التحديث الموحدة بتحميل واحد + trailing واحد، وإعادة الاشتراك عند reconnect،
 * وفشل التحميل الأولي، ومسح الخطأ عند النجاح، والتنظيف الكامل مرة واحدة.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createStoryViewerRefreshScheduler,
  STORY_VIEWER_POLL_FALLBACK_MS,
  STORY_VIEWER_POLL_SUBSCRIBED_MS,
  type StoryViewerChannelLike,
  type StoryViewerRefreshScheduler,
  type StoryViewerRemoveChannelResponse,
  type StoryViewerTimerFns,
  type StoryViewerVisibilityDocument,
} from './storyViewerRefreshScheduler';

async function flushAsync(): Promise<void> {
  for (let index = 0; index < 10; index += 1) {
    await Promise.resolve();
  }
}

function createDeferred<T = unknown>() {
  let resolve!: (value?: T) => void;
  let reject!: (error?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = value => res(value as T);
    reject = error => rej(error);
  });
  return { promise, resolve, reject };
}

function createFakeTimers() {
  let now = 0;
  let nextId = 0;
  const entries = new Map<number, { fn: () => void; ms: number; nextAt: number }>();
  const timers: StoryViewerTimerFns = {
    setInterval: (fn, ms) => {
      const id = ++nextId;
      entries.set(id, { fn, ms, nextAt: now + ms });
      return id;
    },
    clearInterval: handle => {
      entries.delete(handle as number);
    },
  };
  return {
    timers,
    activeMs: () => Array.from(entries.values()).map(entry => entry.ms),
    activeCount: () => entries.size,
    advance: (ms: number) => {
      const target = now + ms;
      while (true) {
        let earliest = Infinity;
        for (const entry of entries.values()) {
          if (entry.nextAt < earliest) earliest = entry.nextAt;
        }
        if (earliest > target) break;
        now = earliest;
        for (const [id, entry] of Array.from(entries.entries())) {
          if (entry.nextAt !== now) continue;
          if (!entries.has(id)) continue;
          entry.nextAt += entry.ms;
          entry.fn();
        }
      }
      now = target;
    },
  };
}

function createFakeDocument() {
  let visibilityState = 'visible';
  const listeners = new Set<() => void>();
  let addCalls = 0;
  let removeCalls = 0;
  const documentRef = {
    get visibilityState() {
      return visibilityState;
    },
    set visibilityState(value: string) {
      visibilityState = value;
    },
    addEventListener: (_type: 'visibilitychange', listener: () => void) => {
      addCalls += 1;
      listeners.add(listener);
    },
    removeEventListener: (_type: 'visibilitychange', listener: () => void) => {
      removeCalls += 1;
      listeners.delete(listener);
    },
  };
  return {
    ref: documentRef as unknown as StoryViewerVisibilityDocument,
    setVisibility: (value: 'visible' | 'hidden', dispatch = true) => {
      visibilityState = value;
      if (dispatch) {
        for (const listener of Array.from(listeners)) listener();
      }
    },
    listenerCount: () => listeners.size,
    addCalls: () => addCalls,
    removeCalls: () => removeCalls,
  };
}

interface FakeChannel {
  name: string;
  api: StoryViewerChannelLike;
  state: string;
  setState: (state: string) => void;
  emitEvent: (table: string, event?: string) => void;
  emitStatus: (status: string, nextState?: string) => void;
  handlerCount: () => number;
}

function createFakeChannel(name: string): FakeChannel {
  let state = 'closed';
  let subscribeCallback: ((status: string) => void) | null = null;
  const handlers: Array<{
    filter: { event: string; schema: string; table: string; filter: string };
    callback: () => void;
  }> = [];
  const api: StoryViewerChannelLike = {
    get state() {
      return state;
    },
    on(_event, filter, callback) {
      handlers.push({ filter, callback });
      return api;
    },
    subscribe(callback) {
      subscribeCallback = callback ?? null;
      return api;
    },
  };
  return {
    name,
    api,
    get state() {
      return state;
    },
    setState: next => {
      state = next;
    },
    emitEvent: (table, event = 'INSERT') => {
      for (const handler of handlers) {
        if (handler.filter.table !== table) continue;
        if (handler.filter.event !== '*' && handler.filter.event !== event) continue;
        handler.callback();
      }
    },
    emitStatus: (status, nextState) => {
      if (nextState) state = nextState;
      subscribeCallback?.(status);
    },
    handlerCount: () => handlers.length,
  };
}

function createFakeReconnect() {
  const listeners = new Set<() => void>();
  let registerCalls = 0;
  let unregisterCalls = 0;
  return {
    register: (listener: () => void) => {
      registerCalls += 1;
      listeners.add(listener);
      let unregistered = false;
      return () => {
        if (unregistered) return;
        unregistered = true;
        unregisterCalls += 1;
        listeners.delete(listener);
      };
    },
    trigger: () => {
      for (const listener of Array.from(listeners)) listener();
    },
    listenerCount: () => listeners.size,
    registerCalls: () => registerCalls,
    unregisterCalls: () => unregisterCalls,
  };
}

function createHarness(options: {
  load?: (storyId: string, requestId: number, callIndex: number) => Promise<unknown>;
  removeHandler?: (channel: StoryViewerChannelLike) => Promise<StoryViewerRemoveChannelResponse> | StoryViewerRemoveChannelResponse;
} = {}) {
  const timers = createFakeTimers();
  const documentRef = createFakeDocument();
  const reconnect = createFakeReconnect();
  const channels: FakeChannel[] = [];
  const removed: StoryViewerChannelLike[] = [];
  const loadCalls: Array<{ storyId: string; requestId: number }> = [];
  const pendingLoads: Array<ReturnType<typeof createDeferred>> = [];
  const successes: Array<{ initial: boolean }> = [];
  const errors: Array<{ error: unknown; initial: boolean }> = [];
  const channelChanges: Array<StoryViewerChannelLike | null> = [];
  let initialSettled = 0;
  let activeLoads = 0;
  let maxActiveLoads = 0;
  let callIndex = 0;
  let errorState = false;
  const requestRef = { current: 0 };

  const supabaseClient = {
    channel: (name: string) => {
      const fake = createFakeChannel(name);
      channels.push(fake);
      return fake.api;
    },
    removeChannel: (channel: StoryViewerChannelLike) => {
      removed.push(channel);
      if (options.removeHandler) {
        // استدعاء متزامن كي يصل الاستثناء المتزامن كما في العميل الحقيقي.
        return Promise.resolve(options.removeHandler(channel));
      }
      return Promise.resolve('ok');
    },
  };

  const scheduler: StoryViewerRefreshScheduler = createStoryViewerRefreshScheduler({
    storyId: 'story-1',
    requestRef,
    supabaseClient,
    loadEntries: (storyId, requestId) => {
      const index = callIndex++;
      loadCalls.push({ storyId, requestId });
      activeLoads += 1;
      maxActiveLoads = Math.max(maxActiveLoads, activeLoads);
      let result: Promise<unknown>;
      if (options.load) {
        result = options.load(storyId, requestId, index);
      } else {
        const deferred = createDeferred();
        pendingLoads.push(deferred);
        result = deferred.promise;
      }
      return result.finally(() => {
        activeLoads -= 1;
      });
    },
    registerReconnect: reconnect.register,
    documentRef: documentRef.ref,
    timers: timers.timers,
    onChannelChange: next => {
      channelChanges.push(next);
    },
    onSuccess: meta => {
      errorState = false;
      successes.push({ initial: meta.initial });
    },
    onError: (error, meta) => {
      errorState = true;
      errors.push({ error, initial: meta.initial });
    },
    onInitialSettled: () => {
      initialSettled += 1;
    },
  });

  return {
    scheduler,
    requestRef,
    timers,
    documentRef,
    reconnect,
    channels,
    removed,
    loadCalls,
    pendingLoads,
    successes,
    errors,
    channelChanges,
    hasError: () => errorState,
    initialSettled: () => initialSettled,
    maxActiveLoads: () => maxActiveLoads,
    activeLoads: () => activeLoads,
    resolveLoad: (index: number, value: unknown = []) => {
      pendingLoads[index]?.resolve(value);
    },
    rejectLoad: (index: number, error: unknown) => {
      pendingLoads[index]?.reject(error);
    },
  };
}

/** تشغيل بتحميل أولي ناجح فوراً (بلا انتظار). */
async function startReady(options: {
  removeHandler?: (channel: StoryViewerChannelLike) => Promise<StoryViewerRemoveChannelResponse> | StoryViewerRemoveChannelResponse;
} = {}) {
  const harness = createHarness({
    load: async () => [],
    removeHandler: options.removeHandler,
  });
  harness.scheduler.start();
  await flushAsync();
  assert.equal(harness.loadCalls.length, 1);
  return harness;
}

test('1. عند SUBSCRIBED لا يحدث polling عند 4 ثوانٍ، ويحدث عند 15 ثانية', async () => {
  const harness = await startReady();
  const channel = harness.channels[0];
  assert.ok(channel);
  channel.emitStatus('SUBSCRIBED', 'joined');
  assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_SUBSCRIBED_MS]);

  harness.timers.advance(3999);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 1);

  // عند 4 ثوانٍ من بدء المؤقت لا يوجد تحديث.
  harness.timers.advance(1);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 1);

  harness.timers.advance(11000);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 2);

  // المؤقت الوحيد بقي 15 ثانية بلا مؤقتات إضافية.
  assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_SUBSCRIBED_MS]);
  harness.scheduler.dispose();
});

test('2. عند عدم الاشتراك أو CHANNEL_ERROR أو TIMED_OUT أو CLOSED يحدث polling عند 4 ثوانٍ', async () => {
  // عدم الاشتراك: لا SUBSCRIBED بعد.
  {
    const harness = await startReady();
    assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS]);
    harness.timers.advance(3999);
    await flushAsync();
    assert.equal(harness.loadCalls.length, 1);
    harness.timers.advance(1);
    await flushAsync();
    assert.equal(harness.loadCalls.length, 2);
    harness.scheduler.dispose();
  }

  for (const status of ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'] as const) {
    const harness = await startReady();
    const channel = harness.channels[0];
    assert.ok(channel);
    channel.emitStatus('SUBSCRIBED', 'joined');
    assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_SUBSCRIBED_MS]);
    channel.emitStatus(status, 'closed');
    assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS]);
    const before = harness.loadCalls.length;
    harness.timers.advance(4000);
    await flushAsync();
    assert.equal(harness.loadCalls.length, before + 1, `expected 4s polling after ${status}`);
    harness.scheduler.dispose();
  }
});

test('3. الانتقال من الخطأ إلى SUBSCRIBED يغيّر المؤقت إلى 15 ثانية والعكس يعيده إلى 4 ثوانٍ', async () => {
  const harness = await startReady();
  const channel = harness.channels[0];
  assert.ok(channel);
  // البداية غير مشتركة: 4 ثوانٍ.
  assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS]);

  channel.emitStatus('CHANNEL_ERROR', 'errored');
  assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS]);
  const afterError = harness.loadCalls.length;
  harness.timers.advance(4000);
  await flushAsync();
  assert.equal(harness.loadCalls.length, afterError + 1);

  channel.emitStatus('SUBSCRIBED', 'joined');
  assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_SUBSCRIBED_MS]);
  const afterSubscribed = harness.loadCalls.length;
  harness.timers.advance(4000);
  await flushAsync();
  assert.equal(harness.loadCalls.length, afterSubscribed);
  harness.timers.advance(11000);
  await flushAsync();
  assert.equal(harness.loadCalls.length, afterSubscribed + 1);

  channel.emitStatus('CLOSED', 'closed');
  assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS]);
  const afterClosed = harness.loadCalls.length;
  harness.timers.advance(4000);
  await flushAsync();
  assert.equal(harness.loadCalls.length, afterClosed + 1);

  // مؤقت واحد فقط طوال الوقت.
  assert.equal(harness.timers.activeCount(), 1);
  harness.scheduler.dispose();
});

test('4. وصول Realtime ينفذ تحديثاً دون انتظار المؤقت', async () => {
  const harness = await startReady();
  const channel = harness.channels[0];
  assert.ok(channel);
  channel.emitStatus('SUBSCRIBED', 'joined');
  assert.equal(channel.handlerCount(), 2);
  assert.equal(harness.loadCalls.length, 1);

  channel.emitEvent('story_views', 'INSERT');
  await flushAsync();
  assert.equal(harness.loadCalls.length, 2);

  channel.emitEvent('story_likes', 'UPDATE');
  await flushAsync();
  assert.equal(harness.loadCalls.length, 3);

  // لم يتقدم المؤقت إطلاقاً.
  harness.scheduler.dispose();
});

test('5. وصول عدة أحداث أثناء تحميل نشط ينتج تحميل trailing واحداً فقط بعد انتهائه', async () => {
  const harness = createHarness();
  harness.scheduler.start();
  await flushAsync(); // يزيل نافذة دمج المصادر المتزامنة
  const channel = harness.channels[0];
  assert.ok(channel);
  channel.emitStatus('SUBSCRIBED', 'joined');

  // التحميل الأولي ما زال نشطاً.
  assert.equal(harness.loadCalls.length, 1);
  channel.emitEvent('story_views', 'INSERT');
  channel.emitEvent('story_likes', 'INSERT');
  channel.emitEvent('story_views', 'INSERT');
  assert.equal(harness.loadCalls.length, 1, 'must not start concurrent loads');

  harness.resolveLoad(0, []);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 2, 'exactly one trailing load');

  harness.resolveLoad(1, []);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 2, 'no further trailing loads');
  assert.equal(harness.maxActiveLoads(), 1);
  harness.scheduler.dispose();
});

test('5b. أحداث Realtime في نفس دورة التحميل الأولي لا تُسقط وتنتج trailing واحداً فقط', async () => {
  const harness = createHarness();
  harness.scheduler.start();
  // التحميل الأولي نشط فوراً؛ لا flushAsync بين الخطوات.
  assert.equal(harness.loadCalls.length, 1);
  assert.equal(harness.activeLoads(), 1);
  const channel = harness.channels[0];
  assert.ok(channel);
  channel.emitStatus('SUBSCRIBED', 'joined');

  channel.emitEvent('story_views', 'INSERT');
  channel.emitEvent('story_likes', 'INSERT');

  assert.equal(harness.loadCalls.length, 1, 'no concurrent load during initial load');
  assert.equal(harness.activeLoads(), 1);
  assert.equal(harness.maxActiveLoads(), 1);

  harness.resolveLoad(0, []);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 2, 'exactly one trailing load after initial');
  assert.equal(harness.maxActiveLoads(), 1);

  harness.resolveLoad(1, []);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 2, 'no extra load after trailing');
  assert.equal(harness.maxActiveLoads(), 1);
  harness.scheduler.dispose();
});

test('6. لا يحدث تحميلان متزامنان', async () => {
  const harness = createHarness();
  harness.scheduler.start();
  await flushAsync();
  const channel = harness.channels[0];
  assert.ok(channel);
  channel.emitStatus('SUBSCRIBED', 'joined');

  // مصدر polling + Realtime + visibility + reconnect أثناء تحميل نشط.
  harness.timers.advance(STORY_VIEWER_POLL_SUBSCRIBED_MS);
  channel.emitEvent('story_views', 'INSERT');
  harness.documentRef.setVisibility('hidden');
  harness.documentRef.setVisibility('visible');
  harness.reconnect.trigger();
  await flushAsync();
  assert.equal(harness.activeLoads(), 1);
  assert.equal(harness.loadCalls.length, 1);
  assert.equal(harness.maxActiveLoads(), 1);

  harness.resolveLoad(0, []);
  await flushAsync();
  // تحميل trailing واحد فقط بعد انتهاء النشط.
  assert.equal(harness.loadCalls.length, 2);
  assert.equal(harness.maxActiveLoads(), 1);
  harness.resolveLoad(1, []);
  await flushAsync();
  assert.equal(harness.maxActiveLoads(), 1);
  assert.equal(harness.loadCalls.length, 2);
  harness.scheduler.dispose();
});

test('7. إخفاء الصفحة يوقف polling، والعودة للظهور تنفذ تحديثاً فورياً واحداً فقط', async () => {
  const harness = await startReady();
  const channel = harness.channels[0];
  assert.ok(channel);
  channel.emitStatus('SUBSCRIBED', 'joined');
  assert.equal(harness.timers.activeCount(), 1);

  harness.documentRef.setVisibility('hidden');
  assert.equal(harness.timers.activeCount(), 0);
  harness.timers.advance(60000);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 1, 'no polling while hidden');

  harness.documentRef.setVisibility('visible');
  await flushAsync();
  assert.equal(harness.loadCalls.length, 2, 'one immediate refresh on visible');
  assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_SUBSCRIBED_MS]);

  // المؤقت الجديد لا يضاعف التحديث الفوري.
  harness.timers.advance(STORY_VIEWER_POLL_SUBSCRIBED_MS - 1);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 2);
  harness.timers.advance(1);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 3);
  harness.scheduler.dispose();
});

test('8. وصول visibility وreconnect معاً لا ينتج تحديثين مكررين', async () => {
  const harness = await startReady();
  const channel = harness.channels[0];
  assert.ok(channel);
  channel.emitStatus('SUBSCRIBED', 'joined');
  channel.setState('joined');

  harness.documentRef.setVisibility('hidden');
  assert.equal(harness.loadCalls.length, 1);

  // عودة الظهور وcallback إعادة الاتصال في نفس اللحظة.
  harness.documentRef.setVisibility('visible', false);
  harness.documentRef.setVisibility('visible');
  harness.reconnect.trigger();
  await flushAsync();
  assert.equal(harness.loadCalls.length, 2, 'only one combined refresh');
  assert.equal(harness.maxActiveLoads(), 1);
  assert.equal(harness.removed.length, 0, 'healthy joined channel must not be rebuilt');
  assert.equal(harness.channels.length, 1);
  harness.scheduler.dispose();
});

test('8b. reconnect لا يزيل قناة joined/joining ولا يبني قناة ثانية، ويعيد البناء لقناة غير سليمة مرة واحدة', async () => {
  // قناة صحية: لا إعادة بناء.
  {
    const harness = await startReady();
    const channel = harness.channels[0];
    assert.ok(channel);
    channel.emitStatus('SUBSCRIBED', 'joining');
    assert.equal(channel.state, 'joining');
    harness.reconnect.trigger();
    await flushAsync();
    assert.equal(harness.channels.length, 1);
    assert.equal(harness.removed.length, 0);
    assert.equal(harness.loadCalls.length, 2, 'refresh still runs on reconnect');
    harness.scheduler.dispose();
  }

  // قناة غير سليمة: إزالة مرة واحدة ثم بناء بديل واحد فقط.
  {
    const removal = createDeferred<StoryViewerRemoveChannelResponse>();
    const harness = await startReady({ removeHandler: async () => removal.promise });
    const oldChannel = harness.channels[0];
    assert.ok(oldChannel);
    oldChannel.setState('errored');

    // إشارتا reconnect متزامنتان لا تنشئان قناتين متزامنتين.
    harness.reconnect.trigger();
    harness.reconnect.trigger();
    await flushAsync();
    assert.equal(harness.removed.length, 1);
    assert.equal(harness.channels.length, 1);

    removal.resolve('ok');
    await flushAsync();
    assert.equal(harness.channels.length, 2);
    const newChannel = harness.channels[1];
    assert.ok(newChannel);
    assert.equal(newChannel.handlerCount(), 2);

    // callback من القناة القديمة لا يغير المؤقت ولا يطلق تحديثاً.
    const before = harness.loadCalls.length;
    oldChannel.emitStatus('SUBSCRIBED', 'joined');
    oldChannel.emitEvent('story_views', 'INSERT');
    await flushAsync();
    assert.equal(harness.loadCalls.length, before);
    assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS]);

    // القناة البديلة تعمل وتستطيع الوصول إلى SUBSCRIBED.
    newChannel.emitStatus('SUBSCRIBED', 'joined');
    newChannel.emitEvent('story_views', 'INSERT');
    await flushAsync();
    assert.equal(harness.loadCalls.length, before + 1);
    assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_SUBSCRIBED_MS]);
    harness.scheduler.dispose();
  }
});

test('9. فشل التحميل الأولي لا يمنع إنشاء وسائل التحديث الاحتياطية', async () => {
  const harness = createHarness();
  harness.scheduler.start();
  await flushAsync();

  // القناة والمؤقت الاحتياطي وreconnect أُنشئت قبل اكتمال التحميل الأولي.
  assert.equal(harness.channels.length, 1);
  assert.equal(harness.channels[0]?.handlerCount(), 2);
  assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS]);
  assert.equal(harness.reconnect.registerCalls(), 1);
  assert.equal(harness.reconnect.listenerCount(), 1);
  assert.equal(harness.documentRef.listenerCount(), 1);

  const failure = new Error('initial load failed');
  harness.rejectLoad(0, failure);
  await flushAsync();
  assert.equal(harness.errors.length, 1);
  assert.equal(harness.errors[0]?.initial, true);
  assert.equal(harness.errors[0]?.error, failure);
  assert.equal(harness.initialSettled(), 1);
  assert.equal(harness.hasError(), true);
  // الفشل لا يزيل القناة ولا المؤقت ولا تسجيل reconnect.
  assert.equal(harness.channels.length, 1);
  assert.equal(harness.reconnect.listenerCount(), 1);
  assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS]);

  // المحاولة التالية عبر polling الاحتياطي تنجح.
  harness.timers.advance(STORY_VIEWER_POLL_FALLBACK_MS);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 2);
  harness.resolveLoad(1, []);
  await flushAsync();
  assert.equal(harness.successes.length, 1);
  assert.equal(harness.successes[0]?.initial, false);
  harness.scheduler.dispose();
});

test('10. نجاح تحديث بعد فشل سابق يمسح حالة الخطأ', async () => {
  const harness = createHarness();
  harness.scheduler.start();
  await flushAsync();
  harness.resolveLoad(0, []);
  await flushAsync();
  assert.equal(harness.hasError(), false);

  const channel = harness.channels[0];
  assert.ok(channel);
  channel.emitStatus('SUBSCRIBED', 'joined');
  channel.emitEvent('story_views', 'INSERT');
  await flushAsync();
  harness.rejectLoad(1, new Error('refresh failed'));
  await flushAsync();
  assert.equal(harness.hasError(), true);
  assert.equal(harness.errors.length, 1);
  assert.equal(harness.errors[0]?.initial, false);

  channel.emitEvent('story_likes', 'INSERT');
  await flushAsync();
  harness.resolveLoad(2, []);
  await flushAsync();
  assert.equal(harness.hasError(), false, 'success must clear prior error');
  assert.equal(harness.successes.at(-1)?.initial, false);
  harness.scheduler.dispose();
});

test('11. إغلاق اللوحة أو تبديل القصة يمنع callbacks والنتائج القديمة من تعديل الواجهة أو بدء طلب جديد', async () => {
  const harness = createHarness();
  harness.scheduler.start();
  await flushAsync();
  const oldChannel = harness.channels[0];
  assert.ok(oldChannel);
  oldChannel.emitStatus('SUBSCRIBED', 'joined');
  const requestBeforeDispose = harness.requestRef.current;

  // إغلاق/تبديل القصة أثناء تحميل أولي نشط.
  harness.scheduler.dispose();
  assert.ok(harness.requestRef.current > requestBeforeDispose);

  // callbacks قديمة لا تصل إلى الواجهة.
  oldChannel.emitEvent('story_views', 'INSERT');
  oldChannel.emitStatus('SUBSCRIBED', 'joined');
  harness.reconnect.trigger();
  harness.documentRef.setVisibility('hidden');
  harness.documentRef.setVisibility('visible');
  harness.timers.advance(60000);
  await flushAsync();
  assert.equal(harness.loadCalls.length, 1);
  assert.equal(harness.successes.length, 0);
  assert.equal(harness.errors.length, 0);

  // وصول نتيجة التحميل القديم بعد الإغلاق لا يغير الواجهة.
  harness.resolveLoad(0, [{ user_id: 'old' }]);
  await flushAsync();
  assert.equal(harness.successes.length, 0);
  assert.equal(harness.errors.length, 0);
  assert.equal(harness.initialSettled(), 0);

  // جلسة جديدة (قصة أخرى) تستخدم نفس requestRef ولا تتأثر بالقديمة.
  const newSuccesses: boolean[] = [];
  const newScheduler = createStoryViewerRefreshScheduler({
    storyId: 'story-2',
    requestRef: harness.requestRef,
    supabaseClient: {
      channel: name => {
        const fake = createFakeChannel(name);
        harness.channels.push(fake);
        return fake.api;
      },
      removeChannel: () => Promise.resolve('ok'),
    },
    loadEntries: async () => [],
    registerReconnect: () => () => undefined,
    documentRef: harness.documentRef.ref,
    timers: harness.timers.timers,
    onSuccess: meta => newSuccesses.push(meta.initial),
  });
  newScheduler.start();
  await flushAsync();
  assert.deepEqual(newSuccesses, [true]);
  // القديم disposed مسبقاً: القناة الجديدة فقط هي النشطة.
  const newChannel = harness.channels[1];
  assert.ok(newChannel);
  assert.equal(harness.channels.length, 2);
  assert.equal(harness.removed.length, 1);
  newScheduler.dispose();
});

test('12. إزالة القناة وتسجيل reconnect والمؤقتات تتم مرة واحدة وبلا تسريب', async () => {
  const harness = await startReady();
  const channel = harness.channels[0];
  assert.ok(channel);
  channel.emitStatus('SUBSCRIBED', 'joined');
  assert.equal(harness.documentRef.listenerCount(), 1);
  assert.equal(harness.reconnect.listenerCount(), 1);
  assert.equal(harness.timers.activeCount(), 1);

  harness.scheduler.dispose();
  await flushAsync();

  assert.equal(harness.removed.length, 1);
  assert.equal(harness.removed[0], channel.api);
  assert.equal(harness.reconnect.unregisterCalls(), 1);
  assert.equal(harness.reconnect.listenerCount(), 0);
  assert.equal(harness.documentRef.removeCalls(), 1);
  assert.equal(harness.documentRef.listenerCount(), 0);
  assert.equal(harness.timers.activeCount(), 0);

  // إغلاق مكرر لا يكرر الإزالة أو إلغاء التسجيل.
  harness.scheduler.dispose();
  await flushAsync();
  assert.equal(harness.removed.length, 1);
  assert.equal(harness.reconnect.unregisterCalls(), 1);
  assert.equal(harness.documentRef.removeCalls(), 1);
  assert.equal(harness.timers.activeCount(), 0);

  // لا تحديثات أو مؤقتات بعد التنظيف.
  const loadsAfterDispose = harness.loadCalls.length;
  channel.emitEvent('story_views', 'INSERT');
  harness.timers.advance(60000);
  await flushAsync();
  assert.equal(harness.loadCalls.length, loadsAfterDispose);
  assert.equal(harness.timers.activeCount(), 0);
});

test('13. فشل إزالة القناة (error/timed out/رفض/استثناء/نتيجة غير متوقعة) يمنع البديل ويُبقي القديم ويعيد المحاولة', async () => {
  const scenarios = ['error', 'timed out', 'rejected', 'throws', 'unexpected'] as const;
  for (const scenario of scenarios) {
    let release: (() => void) | null = null;
    let attempts = 0;
    const harness = createHarness({
      load: async () => [],
      removeHandler: () => {
        attempts += 1;
        if (attempts > 1) return Promise.resolve('ok');
        if (scenario === 'throws') throw new Error('removeChannel threw synchronously');
        return new Promise<StoryViewerRemoveChannelResponse>((resolve, reject) => {
          release = () => {
            if (scenario === 'error') resolve('error');
            else if (scenario === 'timed out') resolve('timed out');
            else if (scenario === 'rejected') reject(new Error('removeChannel rejected'));
            else resolve(undefined as unknown as StoryViewerRemoveChannelResponse);
          };
        });
      },
    });
    harness.scheduler.start();
    await flushAsync();
    const oldChannel = harness.channels[0];
    assert.ok(oldChannel);
    assert.equal(harness.loadCalls.length, 1);
    oldChannel.setState('errored');

    // reconnect متكرر أثناء الإزالة لا يسبب إزالة أو قناة متزامنة.
    harness.reconnect.trigger();
    harness.reconnect.trigger();
    harness.reconnect.trigger();
    await flushAsync();
    assert.equal(harness.removed.length, 1, `${scenario}: no concurrent removal`);
    assert.equal(harness.channels.length, 1, `${scenario}: no channel while removal pending`);

    if (release) {
      release();
      await flushAsync();
    }

    assert.equal(harness.channels.length, 1, `${scenario}: must not build replacement`);
    assert.equal(harness.removed.length, 1, `${scenario}: old channel removed only once`);
    assert.equal(harness.channelChanges.at(-1), oldChannel.api, `${scenario}: old channel ref kept`);
    assert.equal(harness.channelChanges.includes(null), false, `${scenario}: no null channel change`);
    assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS], `${scenario}: fallback polling kept`);

    // callbacks القناة القديمة لا تعدل الواجهة ولا المؤقت.
    const loadsBeforeOldCallbacks = harness.loadCalls.length;
    oldChannel.emitStatus('SUBSCRIBED');
    oldChannel.emitEvent('story_views', 'INSERT');
    oldChannel.emitEvent('story_likes', 'INSERT');
    await flushAsync();
    assert.equal(harness.loadCalls.length, loadsBeforeOldCallbacks, `${scenario}: old callbacks ignored`);
    assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS], `${scenario}: timer unchanged`);

    // polling الاحتياطي يعمل كل 4 ثوانٍ после الفشل.
    harness.timers.advance(STORY_VIEWER_POLL_FALLBACK_MS);
    await flushAsync();
    assert.equal(harness.loadCalls.length, loadsBeforeOldCallbacks + 1, `${scenario}: fallback poll runs at 4s`);

    // reconnect لاحق يعيد محاولة إزالة القناة القديمة نفسها وينجح.
    harness.reconnect.trigger();
    await flushAsync();
    assert.equal(harness.removed.length, 2, `${scenario}: later reconnect retries removal`);
    assert.equal(harness.removed[1], oldChannel.api, `${scenario}: retries old channel`);
    assert.equal(harness.channels.length, 2, `${scenario}: exactly one replacement built`);
    assert.ok(harness.channelChanges.includes(null), `${scenario}: null reported after success`);
    const newChannel = harness.channels[1];
    assert.ok(newChannel);
    assert.equal(newChannel.handlerCount(), 2);
    assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_FALLBACK_MS]);

    // القناة البديلة وحدها تستجيب وتغيّر polling إلى 15 ثانية.
    const loadsBeforeNew = harness.loadCalls.length;
    oldChannel.emitEvent('story_views', 'INSERT');
    await flushAsync();
    assert.equal(harness.loadCalls.length, loadsBeforeNew, `${scenario}: old channel stays disabled`);
    newChannel.emitStatus('SUBSCRIBED', 'joined');
    assert.deepEqual(harness.timers.activeMs(), [STORY_VIEWER_POLL_SUBSCRIBED_MS]);
    newChannel.emitEvent('story_views', 'INSERT');
    await flushAsync();
    assert.equal(harness.loadCalls.length, loadsBeforeNew + 1, `${scenario}: replacement handles events`);
    harness.scheduler.dispose();
  }
});

test('14. إغلاق اللوحة أثناء انتظار الإزالة لا ينشئ قناة بعد انتهاء Promise', async () => {
  const removal = createDeferred<StoryViewerRemoveChannelResponse>();
  const harness = await startReady({ removeHandler: async () => removal.promise });
  const oldChannel = harness.channels[0];
  assert.ok(oldChannel);
  oldChannel.setState('errored');

  harness.reconnect.trigger();
  await flushAsync();
  assert.equal(harness.removed.length, 1);

  harness.scheduler.dispose();
  removal.resolve('ok');
  await flushAsync();
  assert.equal(harness.channels.length, 1, 'no replacement after dispose');
  assert.equal(harness.removed.length, 1, 'dispose reuses in-flight removal');
});
