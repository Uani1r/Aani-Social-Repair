/**
 * عزل نتيجة كل وحدة إعلان ويب — اختبار نقي بلا شبكة وبلا GPT حقيقي.
 *
 * يثبت:
 *  1. `slotRenderEnded` لا يُنهي الطلب إلا عندما `event.slot` هو slot الطلب
 *     نفسه؛ حدث وحدة أخرى لا يُقبل ولا يخلط النتائج.
 *  2. يُزال المستمع ويُدمَّر الـslot بعد كل انتهاء (نجاح/فراغ/مهلة)، فلا تتراكم
 *     المستمعات ولا الوحدات عند إعادة الرسم.
 *  3. الرد الناجح يحمل مسار وحدة الطلب نفسه لا مسار غيره.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { awaitGptLoad, gptLoadOnce, requestRewardedSlot, requestSlotRender, type Googletag } from './providerWeb';
import { isVerticalSlotSize, webSlotSizes, type WebSlotSize } from './formats';
import type { AdResult } from './types';

type FakeSlot = {
  id: string;
  path: string;
  elementId: string;
  sizes: WebSlotSize[];
  addService: (service: unknown) => FakeSlot;
};

type RenderEvent = { isEmpty?: boolean; slot?: FakeSlot };

function createFakeGpt() {
  const handlers = new Map<string, Array<(event: RenderEvent) => void>>();
  const slots: FakeSlot[] = [];
  const destroyedSlots: string[] = [];
  const displayed: string[] = [];
  let seq = 0;

  const list = (name: string) => {
    const found = handlers.get(name) ?? [];
    handlers.set(name, found);
    return found;
  };

  const pubads = {
    addEventListener(name: string, handler: (event: RenderEvent) => void) {
      list(name).push(handler);
    },
    removeEventListener(name: string, handler: (event: RenderEvent) => void) {
      const found = list(name);
      const index = found.indexOf(handler);
      if (index >= 0) found.splice(index, 1);
    },
  };

  const api = {
    cmd: { push: (fn: () => void) => fn() },
    pubads: () => pubads,
    enableServices() {
      /* لا شيء: المكتبة الحقيقية تفعّل الخدمات فقط. */
    },
    display(elementId: string) {
      displayed.push(elementId);
    },
    destroySlots(targets: FakeSlot[]) {
      for (const slot of targets) destroyedSlots.push(slot.id);
    },
    defineSlot(path: string, size: unknown, elementId: string): FakeSlot {
      seq += 1;
      const slot: FakeSlot = {
        id: `${elementId}#${seq}`,
        path,
        elementId,
        sizes: Array.isArray(size) ? (size as WebSlotSize[]) : [],
        addService: () => slot,
      };
      slots.push(slot);
      return slot;
    },
  };

  const emitTo = (name: string, event: RenderEvent) => {
    for (const handler of [...list(name)]) handler(event);
  };

  return {
    gpt: api as unknown as Googletag,
    slots,
    destroyedSlots,
    displayed,
    handlerCount: (name = 'slotRenderEnded') => list(name).length,
    slotFor: (elementId: string): FakeSlot => {
      const slot = slots.find((item) => item.elementId === elementId);
      assert.ok(slot, `لم تُعرَّف وحدة للحاوية ${elementId}`);
      return slot as FakeSlot;
    },
    emit(event: RenderEvent) {
      emitTo('slotRenderEnded', event);
    },
    emitViewable(event: RenderEvent) {
      emitTo('impressionViewable', event);
    },
  };
}

test('حدث وحدة أخرى لا يُنهي طلب هذه الوحدة ولا يخلط النتائج', async () => {
  const fake = createFakeGpt();
  const feed = requestSlotRender({ gpt: fake.gpt, path: '/net/feed', elementId: 'el-feed' });
  const reels = requestSlotRender({ gpt: fake.gpt, path: '/net/reels', elementId: 'el-reels' });

  const feedSlot = fake.slotFor('el-feed');
  const reelsSlot = fake.slotFor('el-reels');

  let feedResult: AdResult | null = null;
  let reelsResult: AdResult | null = null;
  void feed.then((result) => { feedResult = result; });
  void reels.then((result) => { reelsResult = result; });

  // حدث وحدة الريلز أولاً: طلب التغذية يبقى معلّقاً، والريلز يأخذ نتيجته.
  fake.emit({ isEmpty: false, slot: reelsSlot });
  await Promise.resolve();
  assert.equal(feedResult, null, 'حدث وحدة أخرى أنهى طلب التغذية');
  assert.equal(reelsResult?.kind, 'ad');

  fake.emit({ isEmpty: false, slot: feedSlot });
  await Promise.resolve();
  assert.equal(feedResult?.kind, 'ad');
  assert.equal(
    feedResult && feedResult.kind === 'ad' ? feedResult.adUnit : null,
    '/net/feed',
    'النتيجة يجب أن تحمل مسار وحدة الطلب نفسه',
  );
  assert.equal(
    reelsResult && reelsResult.kind === 'ad' ? reelsResult.adUnit : null,
    '/net/reels',
  );
});

test('slotRenderEnded يُنهي وعد العرض ولا يدمّر الوحدة التي ظهرت', async () => {
  const fake = createFakeGpt();
  const first = requestSlotRender({ gpt: fake.gpt, path: '/net/feed', elementId: 'el-a' });
  assert.equal(fake.handlerCount(), 1, 'مستمع واحد لكل طلب');
  fake.emit({ isEmpty: false, slot: fake.slotFor('el-a') });
  assert.equal((await first).kind, 'ad');
  // العرض ليس نهاية حياة العنصر: المستمع يُزال والوحدة تبقى حيّة.
  assert.equal(fake.handlerCount(), 0, 'المستمع لم يُزل بعد الانتهاء');
  assert.equal(fake.handlerCount('impressionViewable'), 1, 'مستمع الظهور لم يُسجَّل');
  assert.deepEqual(fake.destroyedSlots, [], 'دُمّرت وحدة إعلان ظهر');

  // طلب ثانٍ لا يترك مستمعاً متراكماً من الطلب الأول.
  const second = requestSlotRender({ gpt: fake.gpt, path: '/net/reels', elementId: 'el-b' });
  assert.equal(fake.handlerCount('slotRenderEnded'), 1);
  fake.emit({ isEmpty: false, slot: fake.slotFor('el-b') });
  assert.equal((await second).kind, 'ad');
  assert.equal(fake.handlerCount('slotRenderEnded'), 0);
  assert.equal(fake.destroyedSlots.length, 0, 'دُمّرت وحدة ثانية ظهرت');
});

test('إلغاء التركيب بعد ظهور الإعلان يدمّر الوحدة مرة واحدة', async () => {
  const fake = createFakeGpt();
  const controller = new AbortController();
  const pending = requestSlotRender({
    gpt: fake.gpt,
    path: '/net/feed',
    elementId: 'el-life',
    signal: controller.signal,
  });
  fake.emit({ isEmpty: false, slot: fake.slotFor('el-life') });
  await pending;
  assert.deepEqual(fake.destroyedSlots, [], 'دُمّرت الوحدة عند العرض لا عند الإزالة');

  // إزالة العنصر (unmount) وحدها تنظّف الوحدة والمستمع.
  controller.abort();
  assert.deepEqual(fake.destroyedSlots, [fake.slotFor('el-life').id]);
  assert.equal(fake.handlerCount('impressionViewable'), 0, 'مستمع الظهور بقي بعد الإزالة');
  assert.equal(fake.handlerCount('slotRenderEnded'), 0);
});

test('الظهور لا يُبلَّغ عند العرض، بل عند impressionViewable لوحدة الطلب وحدها', async () => {
  const fake = createFakeGpt();
  const viewable: string[] = [];
  const other = requestSlotRender({
    gpt: fake.gpt,
    path: '/net/reels',
    elementId: 'el-other',
    onViewable: () => viewable.push('other'),
  });
  const mine = requestSlotRender({
    gpt: fake.gpt,
    path: '/net/feed',
    elementId: 'el-mine',
    onViewable: () => viewable.push('mine'),
  });

  fake.emit({ isEmpty: false, slot: fake.slotFor('el-mine') });
  fake.emit({ isEmpty: false, slot: fake.slotFor('el-other') });
  assert.equal((await mine).kind, 'ad');
  assert.equal((await other).kind, 'ad');
  // العرض وحده ليس ظهوراً.
  assert.deepEqual(viewable, []);

  // حدث وحدة أخرى لا يُبلَّغ لطلب هذه الوحدة.
  fake.emitViewable({ slot: fake.slotFor('el-other') });
  assert.deepEqual(viewable, ['other']);

  fake.emitViewable({ slot: fake.slotFor('el-mine') });
  fake.emitViewable({ slot: fake.slotFor('el-mine') });
  assert.deepEqual(viewable, ['other', 'mine'], 'الظهور أُبلغ مرتين');
});

test('مهلة العرض تُنظّف المستمع والـslot وتُعيد no_inventory', async () => {
  const fake = createFakeGpt();
  let scheduled: (() => void) | null = null;
  const pending = requestSlotRender({
    gpt: fake.gpt,
    path: '/net/stories',
    elementId: 'el-stories',
    schedule: (callback) => {
      scheduled = callback;
      return 1;
    },
    cancelSchedule: () => {
      scheduled = null;
    },
  });

  assert.equal(fake.handlerCount(), 1);
  assert.ok(scheduled, 'لم تُجدول المهلة');
  (scheduled as () => void)();

  const result = await pending;
  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'no_inventory');
  assert.equal(fake.handlerCount(), 0, 'المستمع بقي بعد المهلة');
  assert.deepEqual(fake.destroyedSlots, [fake.slotFor('el-stories').id]);
});

test('وحدة بلا مخزون (isEmpty) تعطي no_inventory وتُزيل المستمع', async () => {
  const fake = createFakeGpt();
  const pending = requestSlotRender({ gpt: fake.gpt, path: '/net/feed', elementId: 'el-x' });
  fake.emit({ isEmpty: true, slot: fake.slotFor('el-x') });

  const result = await pending;
  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'no_inventory');
  assert.equal(fake.handlerCount(), 0);
  assert.deepEqual(fake.destroyedSlots, [fake.slotFor('el-x').id]);
});

test('حدث وحدة ثالثة غير معروفة لا يُنهي طلباً معلّقاً', async () => {
  const fake = createFakeGpt();
  let settled = false;
  void requestSlotRender({
    gpt: fake.gpt,
    path: '/net/feed',
    elementId: 'el-z',
    // مهلة لا تُنفَّذ: يبقى الطلب معلّقاً بلا مؤقّت يُبقي العملية حيّة.
    schedule: () => 1,
    cancelSchedule: () => undefined,
  }).then(() => { settled = true; });

  const foreign = {
    id: 'foreign',
    path: '/net/other',
    elementId: 'el-other',
    addService: () => undefined,
  } as unknown as Parameters<typeof fake.emit>[0]['slot'];

  fake.emit({ isEmpty: false, slot: undefined });
  fake.emit({ isEmpty: false, slot: foreign });
  await Promise.resolve();
  assert.equal(settled, false, 'حدث وحدة أخرى أنهى الطلب');
});



// ——— تحميل GPT: مهلة وفشل وإلغاء بلا وعد معلّق ———

type FakeScript = {
  handle: { addEventListener(name: 'load' | 'error', handler: () => void): void; removeEventListener(name: 'load' | 'error', handler: () => void): void };
  emit: (name: 'load' | 'error') => void;
  listenerCount: () => number;
};

function createFakeScript(): FakeScript {
  const listeners = new Map<string, Set<() => void>>();
  const all = () => new Set([...(listeners.get('load') ?? []), ...(listeners.get('error') ?? [])]);
  return {
    handle: {
      addEventListener(name, handler) {
        const current = listeners.get(name) ?? new Set<() => void>();
        current.add(handler);
        listeners.set(name, current);
      },
      removeEventListener(name, handler) {
        listeners.get(name)?.delete(handler);
      },
    },
    emit(name) {
      for (const handler of [...(listeners.get(name) ?? [])]) handler();
    },
    listenerCount: () => all().size,
  };
}

test('مهلة تحميل GPT تُنظّف المستمع والمؤقت وتُعيد false', async () => {
  const script = createFakeScript();
  let scheduled: (() => void) | null = null;
  let cancelled = 0;
  const pending = gptLoadOnce({
    ready: () => false,
    existing: () => script.handle,
    create: () => script.handle,
    schedule: (callback) => {
      scheduled = callback;
      return 7;
    },
    cancelSchedule: () => {
      cancelled += 1;
      scheduled = null;
    },
  });

  assert.equal(script.listenerCount(), 2, 'مستمعان: load و error');
  assert.ok(scheduled, 'لم تُجدول مهلة التحميل');
  (scheduled as () => void)();

  assert.equal(await pending, false, 'المهلة يجب أن تُنهي الوعد بـfalse');
  assert.equal(script.listenerCount(), 0, 'المستمعان لم يُزالا بعد المهلة');
  assert.equal(cancelled, 1, 'مؤقت التحميل لم يُلغَ');

  // حدث متأخر بعد المهلة لا يغيّر النتيجة ولا يعيد تركيب مستمع.
  script.emit('load');
  assert.equal(script.listenerCount(), 0);
});

test('فشل تحميل المكتبة (error) يُعيد false بلا انتظار المهلة', async () => {
  const script = createFakeScript();
  let cancelled = 0;
  const pending = gptLoadOnce({
    ready: () => false,
    existing: () => script.handle,
    create: () => script.handle,
    schedule: () => 1,
    cancelSchedule: () => {
      cancelled += 1;
    },
  });

  script.emit('error');
  assert.equal(await pending, false);
  assert.equal(script.listenerCount(), 0, 'المستمعان لم يُزالا بعد الفشل');
  assert.equal(cancelled, 1, 'مهلة الفشل لم تُلغَ');
});

test('load بلا مكتبة جاهزة فعلاً لا يُعدّ نجاحاً', async () => {
  const script = createFakeScript();
  const pending = gptLoadOnce({
    ready: () => false,
    existing: () => script.handle,
    create: () => script.handle,
    schedule: () => 1,
    cancelSchedule: () => undefined,
  });
  script.emit('load');
  assert.equal(await pending, false, 'load وحده بلا googletag ليس نجاحاً');
  assert.equal(script.listenerCount(), 0);
});

test('مكتبة جاهزة مسبقاً تُعيد true بلا سكربت ولا مستمع', async () => {
  let created = 0;
  const loaded = await gptLoadOnce({
    ready: () => true,
    existing: () => null,
    create: () => {
      created += 1;
      return createFakeScript().handle;
    },
  });
  assert.equal(loaded, true);
  assert.equal(created, 0, 'لا يُنشأ سكربت إذا كانت المكتبة جاهزة');
});

test('إلغاء الطلب قبل بدء العرض ينهي الطلب ويكشف الموارد', async () => {
  const fake = createFakeGpt();
  const controller = new AbortController();
  let cancelledTimer = 0;
  const pending = requestSlotRender({
    gpt: fake.gpt,
    path: '/net/feed',
    elementId: 'el-abort',
    signal: controller.signal,
    schedule: () => 3,
    cancelSchedule: () => {
      cancelledTimer += 1;
    },
  });

  assert.equal(fake.handlerCount(), 1);
  controller.abort();

  const result = await pending;
  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'cancelled');
  assert.equal(fake.handlerCount(), 0, 'المستمع بقي بعد الإلغاء');
  assert.deepEqual(fake.destroyedSlots, [fake.slotFor('el-abort').id], 'الـslot لم يُدمَّر');
  assert.equal(cancelledTimer, 1, 'مؤقت العرض لم يُلغَ');

  // حدث متأخر بعد الإلغاء لا يثبّت ظهوراً.
  fake.emit({ isEmpty: false, slot: fake.slotFor('el-abort') });
  assert.equal(fake.handlerCount(), 0);
});

test('طلب مُلغى سلفاً لا يُنشئ slot ولا مستمعاً', async () => {
  const fake = createFakeGpt();
  const controller = new AbortController();
  controller.abort();
  const result = await requestSlotRender({
    gpt: fake.gpt,
    path: '/net/reels',
    elementId: 'el-preset',
    signal: controller.signal,
    schedule: () => 1,
    cancelSchedule: () => undefined,
  });
  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'cancelled');
  assert.equal(fake.slots.length, 0, 'أُنشئ slot لطلب مُلغى');
  assert.equal(fake.handlerCount(), 0);
  assert.deepEqual(fake.destroyedSlots, []);
});



// ——— إلغاء انتظار تحميل GPT: نهاية فورية بلا انتظار المهلة ———

/** وعد تحميل لا ينتهي حتى نُنهيه يدوياً (يحاكي شبكة بطيئة أو حجباً صامتاً). */
function createPendingLoad() {
  let settle: (loaded: boolean) => void = () => undefined;
  const promise = new Promise<boolean>((resolve) => {
    settle = resolve;
  });
  return { promise, settle: (loaded: boolean) => settle(loaded) };
}

test('إلغاء أثناء تحميل GPT ينهي الانتظار فوراً بلا انتظار المهلة', async () => {
  const pending = createPendingLoad();
  const controller = new AbortController();
  const waiting = awaitGptLoad(pending.promise, controller.signal);

  controller.abort();
  // لا نُنهي التحميل أبداً: الوعد يجب أن ينتهي بالإلغاء وحده.
  assert.equal(await waiting, 'cancelled', 'الانتظار لم ينتهِ عند الإلغاء');

  // نتيجة متأخرة بعد الإلغاء لا تغيّر شيئاً (الوعد انتهى مرة واحدة).
  pending.settle(true);
  await Promise.resolve();
});

test('إلغاء قبل بدء الانتظار يعيد cancelled بلا انتظار', async () => {
  const pending = createPendingLoad();
  const controller = new AbortController();
  controller.abort();

  assert.equal(await awaitGptLoad(pending.promise, controller.signal), 'cancelled');
  pending.settle(true);
});

test('اكتمال التحميل قبل الإلغاء يبقى loaded والإلغاء بعده لا يقلبه', async () => {
  const pending = createPendingLoad();
  const controller = new AbortController();
  const waiting = awaitGptLoad(pending.promise, controller.signal);

  pending.settle(true);
  assert.equal(await waiting, 'loaded');
  // إلغاء بعد الانتهاء: لا يقلب النتيجة ولا يترك مستمعاً يرمي.
  controller.abort();
  assert.equal(await waiting, 'loaded');
});

test('فشل تحميل GPT أو مهلته يُعيد failed بلا التباس', async () => {
  const failed = createPendingLoad();
  const failedWaiting = awaitGptLoad(failed.promise);
  failed.settle(false);
  assert.equal(await failedWaiting, 'failed');

  const passed = createPendingLoad();
  const passedWaiting = awaitGptLoad(passed.promise, new AbortController().signal);
  passed.settle(true);
  assert.equal(await passedWaiting, 'loaded');
});

test('طلبان متزامنان: إلغاء أحدهما لا يؤثر في الآخر ولا في التحميل المشترك', async () => {
  const pending = createPendingLoad();
  const first = new AbortController();
  const second = new AbortController();

  const firstWaiting = awaitGptLoad(pending.promise, first.signal);
  const secondWaiting = awaitGptLoad(pending.promise, second.signal);

  first.abort();
  assert.equal(await firstWaiting, 'cancelled');

  // الطلب الآخر ما زال ينتظر التحميل المشترك نفسه وينجح.
  pending.settle(true);
  assert.equal(await secondWaiting, 'loaded');
});



// ——— أحجام الموضع: القصص عمودية 9:16 والتدفق fluid ———

test('حجم الوحدة يأتي من إعداد الموضع: القصص عمودية والتدفق بلا نسبة', async () => {
  const fake = createFakeGpt();
  const stories = requestSlotRender({
    gpt: fake.gpt,
    path: '/net/stories',
    elementId: 'el-stories',
    sizes: webSlotSizes('stories'),
  });
  const feed = requestSlotRender({
    gpt: fake.gpt,
    path: '/net/feed',
    elementId: 'el-feed',
    sizes: webSlotSizes('home_feed'),
  });

  const storiesSlot = fake.slotFor('el-stories');
  assert.deepEqual(storiesSlot.sizes, [[360, 640], [320, 480]]);
  // لا بانر أفقي يُمدَّد أو يُقصّ ليبدو عمودياً.
  for (const size of storiesSlot.sizes) {
    assert.equal(isVerticalSlotSize(size), true, `مقاس غير عمودي في القصص: ${String(size)}`);
    assert.notDeepEqual(size, [320, 100], 'بانر أفقي مُرِّر لإعلان القصص');
  }
  assert.deepEqual(fake.slotFor('el-feed').sizes, ['fluid'], 'التدفق لا نسبة مفروضة له');

  // إغلاق الطلبين بحدثيهما: لا مؤقت معلّق.
  fake.emit({ isEmpty: true, slot: storiesSlot });
  fake.emit({ isEmpty: true, slot: fake.slotFor('el-feed') });
  assert.equal((await stories).kind, 'none');
  assert.equal((await feed).kind, 'none');
});



// ——— إعلان مكافأة الويب: out-of-page REWARDED (GAM) ———

type RewardedEvent = {
  makeRewardedVisible?: () => boolean;
  payload?: unknown;
  isEmpty?: boolean;
  slot?: unknown;
};

function createRewardedGpt() {
  const handlers = new Map<string, Array<(event: RewardedEvent) => void>>();
  let destroyed = 0;
  let visibleCalls = 0;
  let created: { id: string; addService(service: unknown): unknown } | null = null;

  const targeting: Array<{ key: string; value: string }> = [];
  const cleared: string[] = [];

  const pubads = {
    addEventListener(name: string, handler: (event: RewardedEvent) => void) {
      const list = handlers.get(name) ?? [];
      list.push(handler);
      handlers.set(name, list);
    },
    removeEventListener(name: string, handler: (event: RewardedEvent) => void) {
      const list = handlers.get(name) ?? [];
      const index = list.indexOf(handler);
      if (index >= 0) list.splice(index, 1);
    },
    setTargeting(key: string, value: string) {
      targeting.push({ key, value });
    },
    clearTargeting(key: string) {
      cleared.push(key);
    },
  };

  const api: Googletag = {
    cmd: { push: (fn) => fn() },
    pubads: () => pubads,
    enableServices() {
      /* لا شيء: المكتبة الحقيقية تفعّل الخدمات فقط. */
    },
    display(target: string | { getSlotElementId(): string }) {
      void target;
    },
    destroySlots(slots) {
      destroyed += slots.length;
    },
    defineSlot: () => null,
    defineOutOfPageSlot: () => {
      const slot = {
        id: 'rewarded-slot',
        addService: () => slot,
        getSlotElementId: () => 'rewarded',
      };
      created = slot;
      return slot;
    },
    enums: { OutOfPageFormat: { REWARDED: 'REWARDED' } },
  };

  return {
    gpt: api,
    makeVisible() {
      visibleCalls += 1;
      return true;
    },
    visibleCalls: () => visibleCalls,
    created: () => created,
    emit(name: string, event: RewardedEvent) {
      for (const handler of [...(handlers.get(name) ?? [])]) handler(event);
    },
    handlerCount: (name: string) => (handlers.get(name) ?? []).length,
    totalHandlers: () => [...handlers.values()].reduce((sum, list) => sum + list.length, 0),
    destroyedCount: () => destroyed,
    targeting: () => targeting,
    clearedKeys: () => cleared,
  };
}

test('إعلان مكافأة ويب: جهوز → عرض → منح → إغلاق يعيد granted بلا منح من العميل', async () => {
  const fake = createRewardedGpt();
  const pending = requestRewardedSlot({
    gpt: fake.gpt,
    path: '/net/rewarded',
    onReady: () => true,
    timeoutMs: 1000,
    schedule: () => 1,
    cancelSchedule: () => undefined,
  });

  assert.ok(fake.created(), 'لم يُنشأ slot المكافأة');
  fake.emit('rewardedSlotReady', { slot: fake.created(), makeRewardedVisible: fake.makeVisible });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(fake.visibleCalls(), 1, 'makeRewardedVisible يُستدعى مرة واحدة');

  fake.emit('rewardedSlotGranted', {
    slot: fake.created(),
    payload: { reward_amount: '5', reward_type: 'coins' },
  });
  fake.emit('rewardedSlotClosed', { slot: fake.created() });
  const outcome = await pending;
  assert.equal(outcome.status, 'granted');
  assert.equal(outcome.status === 'granted' ? outcome.payload.includes('5') : false, true);
  // لا منح من العميل: النتيجة وصف فقط، والعملات تُمنح على الخادم عبر SSV.
  assert.equal(fake.totalHandlers(), 0, 'المستمعات لم تُنظّف');
  assert.equal(fake.destroyedCount(), 1, 'slot المكافأة لم يُدمَّر');
});

test('رفض العرض في الواجهة (onReady=false) يلغي الطلب ويدمّر slot بلا عرض', async () => {
  const fake = createRewardedGpt();
  const pending = requestRewardedSlot({
    gpt: fake.gpt,
    path: '/net/rewarded',
    onReady: () => false,
    schedule: () => 1,
    cancelSchedule: () => undefined,
  });

  fake.emit('rewardedSlotReady', { slot: fake.created(), makeRewardedVisible: fake.makeVisible });
  const outcome = await pending;
  assert.equal(outcome.status, 'none');
  assert.equal(outcome.status === 'none' ? outcome.reason : null, 'cancelled');
  assert.equal(fake.visibleCalls(), 0, 'عُرض إعلان بعد رفض الواجهة');
  assert.equal(fake.destroyedCount(), 1);
  assert.equal(fake.totalHandlers(), 0);
});

test('إغلاق بلا منح يعيد closed ولا يدّعي مكافأة', async () => {
  const fake = createRewardedGpt();
  const pending = requestRewardedSlot({
    gpt: fake.gpt,
    path: '/net/rewarded',
    onReady: () => true,
    schedule: () => 1,
    cancelSchedule: () => undefined,
  });

  fake.emit('rewardedSlotReady', { slot: fake.created(), makeRewardedVisible: fake.makeVisible });
  await Promise.resolve();
  fake.emit('rewardedSlotClosed', { slot: fake.created() });
  const outcome = await pending;
  assert.equal(outcome.status, 'closed');
  assert.equal(fake.destroyedCount(), 1);
});

test('عدم المخزون ورفض makeRewardedVisible والمهلة: لا إعلان ولا مكافأة', async () => {
  const empty = createRewardedGpt();
  const emptyPending = requestRewardedSlot({
    gpt: empty.gpt,
    path: '/net/rewarded',
    onReady: () => true,
    schedule: () => 1,
    cancelSchedule: () => undefined,
  });
  empty.emit('slotRenderEnded', { isEmpty: true, slot: empty.created() });
  const emptyOutcome = await emptyPending;
  assert.equal(emptyOutcome.status, 'none');
  assert.equal(emptyOutcome.status === 'none' ? emptyOutcome.reason : null, 'no_inventory');
  assert.equal(empty.destroyedCount(), 1);

  const refused = createRewardedGpt();
  const refusedPending = requestRewardedSlot({
    gpt: refused.gpt,
    path: '/net/rewarded',
    onReady: () => true,
    schedule: () => 1,
    cancelSchedule: () => undefined,
  });
  refused.emit('rewardedSlotReady', { slot: refused.created(), makeRewardedVisible: () => false });
  const refusedOutcome = await refusedPending;
  assert.equal(refusedOutcome.status, 'none');
  assert.equal(refusedOutcome.status === 'none' ? refusedOutcome.reason : null, 'no_inventory');

  const timedOut = createRewardedGpt();
  let fireTimeout: (() => void) | null = null;
  const timedOutPending = requestRewardedSlot({
    gpt: timedOut.gpt,
    path: '/net/rewarded',
    onReady: () => true,
    schedule: (callback) => {
      fireTimeout = callback;
      return 1;
    },
    cancelSchedule: () => undefined,
  });
  (fireTimeout as (() => void) | null)?.();
  const timedOutOutcome = await timedOutPending;
  assert.equal(timedOutOutcome.status, 'none');
  assert.equal(timedOutOutcome.status === 'none' ? timedOutOutcome.reason : null, 'no_inventory');
  assert.equal(timedOut.destroyedCount(), 1);
  assert.equal(timedOut.totalHandlers(), 0);
});


test('custom_data الموقّع يُمرَّر استهدافاً إلى GAM ولا يمنح شيئاً', async () => {
  const fake = createRewardedGpt();
  const pending = requestRewardedSlot({
    gpt: fake.gpt,
    path: '/net/rewarded',
    customData: 'signed-session-data',
    onReady: () => true,
    timeoutMs: 1000,
    schedule: () => 1,
    cancelSchedule: () => undefined,
  });

  assert.deepEqual(fake.targeting(), [
    { key: 'custom_data', value: 'signed-session-data' },
  ]);

  fake.emit('rewardedSlotReady', { slot: fake.created(), makeRewardedVisible: fake.makeVisible });
  await Promise.resolve();
  await Promise.resolve();
  fake.emit('rewardedSlotClosed', { slot: fake.created() });
  const outcome = await pending;
  // الوصف هنا ليس دليلاً: SSV في الخادم وحده يتحقق من الجلسة ويمنح.
  assert.equal(outcome.status, 'closed');
  // جلسة هذه المكافأة وحدها: لا يبقى custom_data استهدافاً لطلب لاحق.
  assert.deepEqual(fake.clearedKeys(), ['custom_data']);
  assert.equal(fake.destroyedCount(), 1);
  assert.equal(fake.totalHandlers(), 0);
});

test('تكرار rewardedSlotGranted لا يضاعف النتيجة ولا يعيد العرض', async () => {
  const fake = createRewardedGpt();
  const pending = requestRewardedSlot({
    gpt: fake.gpt,
    path: '/net/rewarded',
    customData: 'signed-session-data',
    onReady: () => true,
    timeoutMs: 1000,
    schedule: () => 1,
    cancelSchedule: () => undefined,
  });

  fake.emit('rewardedSlotReady', { slot: fake.created(), makeRewardedVisible: fake.makeVisible });
  await Promise.resolve();
  await Promise.resolve();
  fake.emit('rewardedSlotGranted', { slot: fake.created(), payload: { reward_amount: '5' } });
  fake.emit('rewardedSlotGranted', { slot: fake.created(), payload: { reward_amount: '5' } });
  fake.emit('rewardedSlotClosed', { slot: fake.created() });
  const outcome = await pending;
  assert.equal(outcome.status, 'granted');
  // حدثان لا يعنيان مكافأتين: لا شيء يُضاف هنا، والمنح على الخادم وحده.
  assert.equal(fake.visibleCalls(), 1, 'عُرض الإعلان أكثر من مرة');
  assert.equal(fake.destroyedCount(), 1);
  assert.equal(fake.totalHandlers(), 0);
});
