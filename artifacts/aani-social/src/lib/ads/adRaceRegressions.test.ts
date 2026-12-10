/**
 * انحدارات مسارات الإعلانات السباقية — نقي بلا شبكة وبلا DOM.
 *
 * يثبت:
 *  1. مهلة الظهور في الويب: تحرير حجز واحد، بلا تثبيت ظهور، والوعد يُحل false
 *     فتسقط البطاقة؛ ووصول ظهور متأخر بعد المهلة لا يثبت ولا يحرر ثانياً.
 *  2. ظهور قبل المهلة: تثبيت واحد والوعد true؛ وفشل التثبيت يُحرر مرة واحدة.
 *  3. إلغاء أثناء انتظار الظهور: تحرير واحد والوعد false بلا تثبيت.
 *  4. مكافأة الويب: حدث وحدة أخرى لا يعرض ولا يغلق ولا يمنح، وطلب واحد
 *     للجهوزية، والإغلاق يُحسم بعد منح متأخر بلا فقد ولا تكرار.
 *  5. تحميل GPT: سكربت ميت لا يُستخدم لاحقاً، والمحاولة التالية تُنشئ تحميلاً
 *     صالحاً وتنجح.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  gptLoadOnce,
  requestRewardedSlot,
  type GptScriptHandle,
  type Googletag,
  type RewardedOutcome,
} from './providerWeb';
import { adSlotDecision, runReservedAdFlow } from './rules';
import {
  NATIVE_FEED_PLACEMENTS,
  nativeFormatFor,
  nativePlacementIssue,
  nativePlacementSupported,
} from './formats';
import { adNoAdReason } from './types';
import type { AdResult, AdsSettings } from './types';

test('سبب «لا إعلان» من طبقة أخرى يُضبط إلى نوعه المعروف', () => {
  assert.equal(adNoAdReason('daily_cap'), 'daily_cap');
  assert.equal(adNoAdReason('no_provider'), 'no_provider');
  // سبب حر غير معروف أو غير نصي: error (fail-closed) لا تمرير أعمى.
  assert.equal(adNoAdReason('weird'), 'error');
  assert.equal(adNoAdReason(undefined), 'error');
  assert.equal(adNoAdReason(3), 'error');
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function settingsFor(placement: 'home_feed' | 'reels' | 'stories'): AdsSettings {
  const base = {
    enabled: true,
    maxPerDay: 10,
    insertAfterItems: 2,
    minIntervalItems: 2,
    usedToday: 0,
  };
  return {
    globalEnabled: true,
    placements: {
      home_feed: { ...base, placement: 'home_feed' },
      reels: { ...base, placement: 'reels' },
      stories: { ...base, placement: 'stories' },
    },
  };
}

/** مؤقّت يدوي: يُسجّل الاستدعاءات ولا ينفّذها إلا عند الطلب. */
function manualTimers() {
  const queue: Array<{ id: number; callback: () => void }> = [];
  let seq = 0;
  return {
    schedule(callback: () => void): number {
      seq += 1;
      queue.push({ id: seq, callback });
      return seq;
    },
    cancelSchedule(id: number): void {
      const index = queue.findIndex((entry) => entry.id === id);
      if (index >= 0) queue.splice(index, 1);
    },
    runAll(): void {
      const pending = queue.splice(0, queue.length);
      for (const entry of pending) entry.callback();
    },
    /** ينفّذ آخر مؤقت مُجدول وحده (نافذة تسوية المنح) بلا مهلة العرض. */
    runLast(): void {
      const entry = queue.pop();
      entry?.callback();
    },
    size: () => queue.length,
  };
}

function webFlow(viewable: Promise<boolean>) {
  const calls = { reserve: 0, confirm: 0, cancel: 0 };
  return {
    calls,
    flow: {
      async reserve() {
        calls.reserve += 1;
        return { allowed: true as const, impressionId: 'imp-1' };
      },
      async show(): Promise<AdResult> {
        return { kind: 'ad', provider: 'gam', adUnit: '/net/unit', viewable };
      },
      async confirm() {
        calls.confirm += 1;
        return true;
      },
      async cancel() {
        calls.cancel += 1;
        return true;
      },
    },
  };
}

test('مهلة الظهور: تحرير واحد بلا تثبيت، ووصول متأخر لا يثبت', async () => {
  const viewable = deferred<boolean>();
  const timers = manualTimers();
  const { flow, calls } = webFlow(viewable.promise);

  const result = await runReservedAdFlow(flow, {
    viewableTimeoutMs: 10_000,
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
    // نافذة تسوية قصيرة في الاختبار: الإنتاج يستخدم 1500ms افتراضياً،
    // والاختبار يتحقق من نتيجة الإغلاق لا من طول النافذة.
    grantGraceMs: 0,
  });
  if (result.kind !== 'ad') {
    assert.fail('لم يُعرض إعلان الويب');
    return;
  }
  const seen = result.viewable;
  assert.ok(seen, 'لا وعد ظهور للواجهة');

  timers.runAll();
  assert.equal(await seen, false, 'المهلة لم تُسقط البطاقة');
  assert.equal(calls.confirm, 0, 'تثبيت ظهور بلا ظهور');
  assert.equal(calls.cancel, 1, 'تحرير الحجز لم يقع مرة واحدة');

  // ظهور متأخر بعد المهلة: لا تثبيت ولا تحرير ثانٍ.
  viewable.resolve(true);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.confirm, 0, 'تثبيت بعد انتهاء المهلة');
  assert.equal(calls.cancel, 1, 'تحرير مكرر');
});

test('ظهور قبل المهلة: تثبيت واحد والوعد true، والمهلة بعده لا تحرر', async () => {
  const viewable = deferred<boolean>();
  const timers = manualTimers();
  const { flow, calls } = webFlow(viewable.promise);

  const result = await runReservedAdFlow(flow, {
    viewableTimeoutMs: 10_000,
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
    // نافذة تسوية قصيرة في الاختبار: الإنتاج يستخدم 1500ms افتراضياً،
    // والاختبار يتحقق من نتيجة الإغلاق لا من طول النافذة.
    grantGraceMs: 0,
  });
  if (result.kind !== 'ad') {
    assert.fail('لم يُعرض إعلان الويب');
    return;
  }
  assert.ok(result.viewable);
  viewable.resolve(true);
  assert.equal(await result.viewable, true, 'الظهور الموثّق لم يُعتمد');
  assert.equal(calls.confirm, 1, 'تثبيت الظهور لم يقع مرة واحدة');
  assert.equal(calls.cancel, 0, 'تحرير بعد تثبيت ناجح');

  timers.runAll();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.cancel, 0, 'تحرير بعد تثبيت ناجح');
  assert.equal(calls.confirm, 1, 'تثبيت مكرر');
});

test('فشل التثبيت الخادمي: تحرير واحد والوعد false', async () => {
  const viewable = deferred<boolean>();
  const timers = manualTimers();
  const calls = { confirm: 0, cancel: 0 };
  const result = await runReservedAdFlow({
    reserve: async () => ({ allowed: true as const, impressionId: 'imp-2' }),
    show: async (): Promise<AdResult> => ({
      kind: 'ad', provider: 'gam', adUnit: '/net/unit', viewable: viewable.promise,
    }),
    async confirm() {
      calls.confirm += 1;
      return false;
    },
    async cancel() {
      calls.cancel += 1;
      return true;
    },
  }, {
    viewableTimeoutMs: 10_000,
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
    // نافذة تسوية قصيرة في الاختبار: الإنتاج يستخدم 1500ms افتراضياً،
    // والاختبار يتحقق من نتيجة الإغلاق لا من طول النافذة.
    grantGraceMs: 0,
  });
  if (result.kind !== 'ad') {
    assert.fail('لم يُعرض إعلان الويب');
    return;
  }
  assert.ok(result.viewable);
  viewable.resolve(true);
  assert.equal(await result.viewable, false, 'رفض التثبيت لم يُسقط البطاقة');
  assert.equal(calls.confirm, 1, 'تثبيت مكرر');
  assert.equal(calls.cancel, 1, 'تحرير الحجز لم يقع');
});

test('إلغاء أثناء انتظار الظهور: تحرير واحد والوعد false', async () => {
  const viewable = deferred<boolean>();
  const timers = manualTimers();
  const controller = new AbortController();
  const { flow, calls } = webFlow(viewable.promise);

  const result = await runReservedAdFlow(flow, {
    signal: controller.signal,
    viewableTimeoutMs: 10_000,
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
    // نافذة تسوية قصيرة في الاختبار: الإنتاج يستخدم 1500ms افتراضياً،
    // والاختبار يتحقق من نتيجة الإغلاق لا من طول النافذة.
    grantGraceMs: 0,
  });
  if (result.kind !== 'ad') {
    assert.fail('لم يُعرض إعلان الويب');
    return;
  }
  assert.ok(result.viewable);
  controller.abort();
  assert.equal(await result.viewable, false, 'الإلغاء لم يُسقط البطاقة');
  assert.equal(calls.cancel, 1, 'تحرير الحجز لم يقع');
  assert.equal(calls.confirm, 0, 'تثبيت بعد الإلغاء');

  viewable.resolve(true);
  timers.runAll();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.cancel, 1, 'تحرير مكرر بعد الإلغاء');
  assert.equal(calls.confirm, 0, 'تثبيت بعد الإلغاء');
});

test('Reels الأصلية: Interstitial على Android وحده، لا NativeAdFeed ولا إعلان على iOS', () => {
  // الصيغة الجديدة: Interstitial بين المقاطع، لا Native (NativeAdFeed لا يدعم pager).
  assert.equal(nativeFormatFor('reels'), 'interstitial');
  assert.notEqual(nativeFormatFor('reels'), 'native');
  // NativeAdFeed يبقى للتدفق وحده: Reels لا يُسلم إليه.
  assert.equal(NATIVE_FEED_PLACEMENTS.includes('reels'), false);
  // Android: Interstitial مدعوم. iOS: غير مدعوم في هذا الإصدار ولو كانت الوحدة مضبوطة.
  assert.equal(nativePlacementSupported('reels', 'android'), true);
  assert.equal(nativePlacementIssue('reels', 'android'), null);
  assert.equal(nativePlacementIssue('reels', 'ios'), 'unsupported_platform');
  assert.equal(nativePlacementSupported('reels', 'ios'), false, 'Reels على iOS مدعومة زوراً');
  // سلوك Feed وStories لم يتغيّر: Feed أصلي على المنصتين، وStories Interstitial.
  assert.equal(nativeFormatFor('home_feed'), 'native');
  assert.equal(nativeFormatFor('stories'), 'interstitial');
  for (const platform of ['android', 'ios'] as const) {
    assert.equal(nativePlacementSupported('home_feed', platform), true, platform);
    assert.equal(nativePlacementSupported('stories', platform), true, platform);
  }

  // بطاقة الإعلان تتبع القرار نفسه: بلا وحدة أو بلا دعم منصة تُبلَّغ «لا إعلان»
  // فيُسقط الأب شريحتها، ولا يبقى مسار إعلان معلّقاً.
  const iosDecision = adSlotDecision({
    settings: settingsFor('reels'),
    placement: 'reels',
    hasUnit: nativePlacementSupported('reels', 'ios'),
  });
  assert.deepEqual(iosDecision, { canRequest: false, reason: 'no_provider' });

  const androidNoUnit = adSlotDecision({
    settings: settingsFor('reels'),
    placement: 'reels',
    hasUnit: false,
  });
  assert.deepEqual(androidNoUnit, { canRequest: false, reason: 'no_provider' });

  const androidWithUnit = adSlotDecision({
    settings: settingsFor('reels'),
    placement: 'reels',
    hasUnit: nativePlacementSupported('reels', 'android'),
  });
  assert.deepEqual(androidWithUnit, { canRequest: true });
});

type RewardedSlot = { id: string; addService: (service: unknown) => RewardedSlot };

function createRewardedGpt() {
  const handlers = new Map<string, Array<(event: unknown) => void>>();
  const destroyed: string[] = [];
  const targeting: string[] = [];
  let seq = 0;
  let lastSlot: RewardedSlot | null = null;
  const pubads = {
    addEventListener(name: string, handler: (event: unknown) => void) {
      const list = handlers.get(name) ?? [];
      list.push(handler);
      handlers.set(name, list);
    },
    removeEventListener(name: string, handler: (event: unknown) => void) {
      const list = handlers.get(name) ?? [];
      const index = list.indexOf(handler);
      if (index >= 0) list.splice(index, 1);
    },
    setTargeting(key: string, value: string) {
      targeting.push(`${key}=${value}`);
    },
    clearTargeting(key: string) {
      targeting.push(`${key}=cleared`);
    },
  };
  const api = {
    cmd: { push: (fn: () => void) => fn() },
    pubads: () => pubads,
    enableServices() {
      /* لا شيء */
    },
    display() {
      /* لا شيء */
    },
    destroySlots(slots: RewardedSlot[]) {
      for (const slot of slots) destroyed.push(slot.id);
    },
    defineOutOfPageSlot() {
      seq += 1;
      const slot: RewardedSlot = { id: `slot-${seq}`, addService: () => slot };
      lastSlot = slot;
      return slot;
    },
    enums: { OutOfPageFormat: { REWARDED: 'REWARDED' } },
  };
  return {
    api: api as unknown as Googletag,
    targeting,
    destroyed,
    slot: () => lastSlot,
    emit(name: string, event: unknown) {
      for (const handler of [...(handlers.get(name) ?? [])]) handler(event);
    },
    handlerCount: (name: string) => (handlers.get(name) ?? []).length,
  };
}

test('مكافأة الويب: حدث وحدة أخرى لا يعرض ولا يغلق ولا يمنح', async () => {
  const fake = createRewardedGpt();
  const timers = manualTimers();
  let readyCalls = 0;
  let visibleCalls = 0;
  const pending = requestRewardedSlot({
    gpt: fake.api,
    path: '/net/rewarded',
    onReady: () => {
      readyCalls += 1;
      return true;
    },
    customData: 'signed-session',
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
    // نافذة تسوية قصيرة في الاختبار: الإنتاج يستخدم 1500ms افتراضياً،
    // والاختبار يتحقق من نتيجة الإغلاق لا من طول النافذة.
    grantGraceMs: 0,
  });
  const other = { id: 'other-slot', makeRewardedVisible: () => true };
  fake.emit('rewardedSlotReady', {
    slot: other,
    makeRewardedVisible: () => {
      visibleCalls += 1;
      return true;
    },
  });
  fake.emit('rewardedSlotGranted', { slot: other, payload: 'other' });
  fake.emit('rewardedSlotClosed', { slot: other });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(readyCalls, 0, 'جهوزية وحدة أخرى استُخدمت');
  assert.equal(visibleCalls, 0, 'عرض وحدة أخرى استُخدم');
  assert.deepEqual(fake.targeting, ['custom_data=signed-session']);

  const target = fake.slot();
  assert.ok(target);
  fake.emit('rewardedSlotReady', { slot: target, makeRewardedVisible: () => true });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(readyCalls, 1, 'الجهوزية لم تُعالج مرة واحدة');
  // جهوزية مكررة: لا قرار ثانٍ.
  fake.emit('rewardedSlotReady', { slot: target, makeRewardedVisible: () => true });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(readyCalls, 1, 'جهوزية مكررة عُوملت');
  fake.emit('rewardedSlotGranted', { slot: target, payload: 'target' });
  fake.emit('rewardedSlotClosed', { slot: target });
  // الإغلاق يفتح نافذة تسوية محدودة: تُنفَّذ وحدها (لا مهلة العرض).
  // الإغلاق يُحسم مؤقتاً حقيقياً قصيراً (grantGraceMs: 0): يُنتظر الطلب.
  assert.deepEqual(await pending, { status: 'granted', payload: 'target' });
  // تنظيف كامل: الاستهداف أُزيل والوحدة دُمّرت والمستمعات أُزيلت.
  assert.deepEqual(fake.targeting, ['custom_data=signed-session', 'custom_data=cleared']);
  assert.deepEqual(fake.destroyed, [target.id]);
  assert.equal(fake.handlerCount('rewardedSlotReady'), 0, 'مستمع جهوزية بقي');
  assert.equal(fake.handlerCount('rewardedSlotClosed'), 0, 'مستمع إغلاق بقي');
});

test('مكافأة الويب: منح متأخر بعد الإغلاق لا يُفقد ولا يُكرر', async () => {
  const fake = createRewardedGpt();
  const timers = manualTimers();
  const pending = requestRewardedSlot({
    gpt: fake.api,
    path: '/net/rewarded',
    onReady: () => true,
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
    // نافذة تسوية قصيرة في الاختبار: الإنتاج يستخدم 1500ms افتراضياً،
    // والاختبار يتحقق من نتيجة الإغلاق لا من طول النافذة.
    grantGraceMs: 0,
  });
  const target = fake.slot();
  assert.ok(target);
  // الإغلاق يصل قبل المنح: الحسم مؤجل دورة واحدة، فلا تُفقد مكافأة وقعت.
  fake.emit('rewardedSlotClosed', { slot: target });
  fake.emit('rewardedSlotGranted', { slot: target, payload: 'late' });
  fake.emit('rewardedSlotGranted', { slot: target, payload: 'again' });
  fake.emit('rewardedSlotClosed', { slot: target });
  const outcome: RewardedOutcome = await pending;
  assert.deepEqual(outcome, { status: 'granted', payload: 'late' });
  assert.deepEqual(fake.destroyed, [target.id], 'الوحدة لم تُدمر مرة واحدة');
});

test('إغلاق بلا منح: لا مكافأة ولا استهداف متبقٍّ', async () => {
  const fake = createRewardedGpt();
  const timers = manualTimers();
  const pending = requestRewardedSlot({
    gpt: fake.api,
    path: '/net/rewarded',
    onReady: () => true,
    customData: 'signed-session',
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
    // نافذة تسوية قصيرة في الاختبار: الإنتاج يستخدم 1500ms افتراضياً،
    // والاختبار يتحقق من نتيجة الإغلاق لا من طول النافذة.
    grantGraceMs: 0,
  });
  const target = fake.slot();
  assert.ok(target);
  fake.emit('rewardedSlotClosed', { slot: target });
  // بلا منح داخل نافذة التسوية: ينتهي الطلب بـclosed بلا مكافأة.
  assert.deepEqual(await pending, { status: 'closed' });
  assert.deepEqual(fake.targeting, ['custom_data=signed-session', 'custom_data=cleared']);
});

test('تحميل GPT: سكربت ميت لا يُستخدم والمحاولة التالية تنجح', async () => {
  const timers = manualTimers();
  let created = 0;
  const dead: GptScriptHandle = {
    addEventListener() {
      /* سكربت ميت: لا حدث load ولا error */
    },
  };

  // المحاولة الأولى: تجد سكربتاً ميتاً في الصفحة → مهلة بلا انتظار حقيقي.
  const first = gptLoadOnce({
    ready: () => false,
    existing: () => dead,
    create: () => {
      created += 1;
      return dead;
    },
    timeoutMs: 8000,
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
  });
  timers.runAll();
  assert.equal(await first, false, 'السكربت الميت نجح زوراً');
  assert.equal(created, 0, 'أُنشئ تحميل ثانٍ مع وجود سكربت');

  // المحاولة الثانية (بعد إزالة السكربت الفاشل): تحميل جديد وينجح.
  let loadedListener: (() => void) | null = null;
  let gptReady = false;
  const second = gptLoadOnce({
    ready: () => gptReady,
    existing: () => null,
    create: () => {
      created += 1;
      return {
        addEventListener(name, handler) {
          if (name === 'load') loadedListener = handler;
        },
      };
    },
    timeoutMs: 8000,
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
  });
  assert.equal(created, 1, 'لم يُنشأ تحميل صالح بعد الفشل');
  gptReady = true;
  loadedListener?.();
  assert.equal(await second, true, 'المحاولة التالية لم تنجح');
});


test('مكافأة الويب: حدث بلا slot لا يُقبل كحدث موثوق للطلب', async () => {
  const fake = createRewardedGpt();
  const timers = manualTimers();
  let readyCalls = 0;
  const pending = requestRewardedSlot({
    gpt: fake.api,
    path: '/net/rewarded',
    onReady: () => {
      readyCalls += 1;
      return true;
    },
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
    // نافذة تسوية قصيرة في الاختبار: الإنتاج يستخدم 1500ms افتراضياً،
    // والاختبار يتحقق من نتيجة الإغلاق لا من طول النافذة.
    grantGraceMs: 0,
  });
  // بلا هوية وحدة: لا جهوزية ولا منح ولا إغلاق يُنسب إلى الطلب.
  fake.emit('rewardedSlotReady', { makeRewardedVisible: () => true });
  fake.emit('rewardedSlotGranted', { payload: 'anon' });
  fake.emit('rewardedSlotClosed', {});
  await Promise.resolve();
  assert.equal(readyCalls, 0, 'حدث بلا slot عُومل كجهوزية');
  // الوحدة الحقيقية تُغلق الطلب بلا مكافأة.
  const target = fake.slot();
  assert.ok(target);
  fake.emit('rewardedSlotClosed', { slot: target });
  // الإغلاق يُحسم مؤقتاً حقيقياً قصيراً (grantGraceMs: 0): يُنتظر الطلب.
  assert.deepEqual(await pending, { status: 'closed' });
});

test('مكافأة الويب: حدث متأخر بعد انتهاء الطلب لا يمنح ولا يعيد فتحه', async () => {
  const fake = createRewardedGpt();
  const timers = manualTimers();
  const pending = requestRewardedSlot({
    gpt: fake.api,
    path: '/net/rewarded',
    onReady: () => true,
    schedule: (callback) => timers.schedule(callback),
    cancelSchedule: (id) => timers.cancelSchedule(id),
    // نافذة تسوية قصيرة في الاختبار: الإنتاج يستخدم 1500ms افتراضياً،
    // والاختبار يتحقق من نتيجة الإغلاق لا من طول النافذة.
    grantGraceMs: 0,
  });
  const target = fake.slot();
  assert.ok(target);
  fake.emit('rewardedSlotClosed', { slot: target });
  // الإغلاق يُحسم مؤقتاً حقيقياً قصيراً (grantGraceMs: 0): يُنتظر الطلب.
  assert.deepEqual(await pending, { status: 'closed' });
  // منح متأخر بعد الحسم: لا يغيّر النتيجة المحسومة ولا يعيد فتح الطلب.
  fake.emit('rewardedSlotGranted', { slot: target, payload: 'late' });
  await Promise.resolve();
  assert.deepEqual(await pending, { status: 'closed' });
  assert.deepEqual(fake.destroyed, [target.id], 'الوحدة دُمّرت أكثر من مرة');
});
