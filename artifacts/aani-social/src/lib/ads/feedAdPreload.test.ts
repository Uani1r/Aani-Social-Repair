/**
 * تجهيز Feed الأصلي: الحجز بعد قبول مقعد الطابور (لا لفتحة تنتظر)، وخيارات اللقطة.
 * نقي بلا SDK ولا شبكة.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  acquireNativeFeedManager,
  createNativeFeedImpressionTracker,
  destroyNativeFeedManagers,
  type NativeFeedApi,
  type NativeFeedLoadOutcome,
  type NativeFeedReservation,
  type NativeFeedSessionHandle,
} from './nativeFeed';
import { createPlacementRun, type PlacementLease } from './placementRun';
import { createAdPreloadQueue } from './preload';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const tick = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const manualTimer = () => ({
  set() {
    return 1;
  },
  clear() {
    // لا مؤقت حقيقي: الحدّ لا ينتهي في هذه الاختبارات.
  },
});

function makeLease() {
  const calls = { attach: 0, reload: 0, cancel: 0, dispose: 0 };
  let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
  const loaded = new Promise<NativeFeedLoadOutcome>((resolve) => {
    resolveLoad = resolve;
  });
  const lease: PlacementLease = {
    async attach() {
      calls.attach += 1;
      return true;
    },
    async reload() {
      calls.reload += 1;
      return true;
    },
    loaded: () => loaded,
    cancel() {
      calls.cancel += 1;
    },
    async dispose() {
      calls.dispose += 1;
    },
  };
  return { lease, calls, resolveLoad };
}

test('Feed: الموافقة ثم المدير ثم مقعد الطابور ثم الحجز ثم الإرفاق', async () => {
  const queue = createAdPreloadQueue(2);
  const consent = deferred<boolean>();
  const reserve = deferred<NativeFeedReservation>();
  const acquire = deferred<PlacementLease | null>();
  const { lease, calls, resolveLoad } = makeLease();
  const order: string[] = [];
  const settles: Array<{ outcome: string; reason: string }> = [];
  const run = createPlacementRun({
    queue,
    key: 'feed:admission',
    timer: manualTimer(),
    consent: () => consent.promise,
    acquire: () => {
      order.push('acquire');
      return acquire.promise;
    },
    reserve: () => {
      order.push('reserve');
      return reserve.promise;
    },
    cancelReservation: () => {
      order.push('cancel-reservation');
    },
    settle: (outcome, reason) => {
      settles.push({ outcome, reason });
    },
  });
  const outcome = run.start();
  await tick();
  assert.deepEqual(order, [], 'تهيئة أو حجز قبل الموافقة');
  assert.equal(queue.size(), 0, 'مهمة طابور قبل الموافقة');

  consent.resolve(true);
  await tick();
  assert.deepEqual(order, ['acquire'], 'الحجز بدأ قبل تهيئة المدير أو مقعد الطابور');
  // تهيئة المدير تسبق مقعد الطابور: لا مهمة ولا مقعد طابور أثناء انتظارها.
  assert.equal(queue.size(), 0, 'دخلت مهمة الطابور قبل اكتمال تهيئة المدير');
  assert.equal(queue.running(), 0, 'احتُجز مقعد طابور قبل اكتمال تهيئة المدير');

  acquire.resolve(lease);
  await tick();
  assert.deepEqual(order, ['acquire', 'reserve'], 'الحجز لم يبدأ بعد قبول مقعد الطابور');
  assert.equal(calls.attach, 0, 'إرفاق قبل إذن الحجز');
  assert.equal(queue.running(), 1, 'المهمة لم تبدأ مع انتظار الحجز');

  reserve.resolve({ allowed: true, impressionId: 'imp-admission' });
  await tick();
  assert.equal(calls.attach, 1, 'الإرفاق ليس بعد الحجز');
  assert.equal(calls.reload, 1, 'طلب SDK ليس بعد الإرفاق');
  resolveLoad('loaded');
  assert.equal(await outcome, 'shown');
  assert.deepEqual(settles, [{ outcome: 'shown', reason: 'shown' }]);
  assert.equal(queue.running(), 0, 'مقعد الطابور لم يُحرَّر');
  assert.equal(calls.dispose, 0, 'تفريغ قبل إغلاق الدورة');
  await run.close();
  await tick();
  assert.equal(calls.dispose, 1, 'تفريغ المدير ليس مرة واحدة');
});

test('Feed: تهيئة المدير قبل مقعد الطابور — لا مقعد ولا حجز أثناء انتظارها', async () => {
  const queue = createAdPreloadQueue(2);
  const holds: Array<() => void> = [];
  const hold = (key: string) => queue.prepare(key, () => new Promise<void>((resolve) => {
    holds.push(resolve);
  }));
  void hold('hold-a');
  void hold('hold-b');
  await tick();
  assert.equal(queue.running(), 2, 'المقعدان لم يُشغلا');

  const acquire = deferred<PlacementLease | null>();
  const { lease, calls, resolveLoad } = makeLease();
  let reserves = 0;
  const run = createPlacementRun({
    queue,
    key: 'feed:manager-before-seat',
    timer: manualTimer(),
    consent: async () => true,
    acquire: () => acquire.promise,
    reserve: async () => {
      reserves += 1;
      return { allowed: true, impressionId: 'imp-order' };
    },
    settle: () => undefined,
  });
  const outcome = run.start();
  await tick(20);
  // المدير ما زال معلّقاً: لا مهمة للتدفق في الطابور أصلاً، ولا حجز.
  assert.equal(queue.size(), 2, 'دخل التدفق الطابور قبل اكتمال تهيئة المدير');
  assert.equal(queue.running(), 2, 'تجاوز السقف قبل اكتمال تهيئة المدير');
  assert.equal(reserves, 0, 'حجز قبل اكتمال تهيئة المدير');
  assert.equal(calls.attach, 0, 'إرفاق قبل اكتمال تهيئة المدير');

  // اكتملت تهيئة المدير: يدخل الطابور الآن وينتظر المقعد الممتلئ بلا حجز.
  acquire.resolve(lease);
  await tick(20);
  assert.equal(queue.running(), 2, 'تجاوز السقف بعد اكتمال تهيئة المدير');
  assert.equal(queue.size(), 3, 'لم ينتظر التدفق مقعداً بعد اكتمال المدير');
  assert.equal(reserves, 0, 'حجز قبل قبول مقعد الطابور');
  assert.equal(calls.attach, 0, 'إرفاق قبل قبول مقعد الطابور');

  // تحرير مقعد واحد: يبدأ الحجز ثم الإرفاق والتحميل الآن فقط.
  holds.shift()?.();
  await tick(20);
  assert.equal(reserves, 1, 'الحجز لم يبدأ بعد قبول المقعد');
  assert.equal(calls.attach, 1, 'الإرفاق لم يبدأ بعد الحجز');
  assert.equal(calls.reload, 1, 'التحميل لم يبدأ بعد الإرفاق');
  resolveLoad('loaded');
  assert.equal(await outcome, 'shown', 'الدورة لم تظهر بعد التحميل');
  await run.close();
  // تحرير المقعد الآخر فلا تبقى مهمة معلّقة في الطابور المحلي.
  holds.shift()?.();
  await tick(20);
  assert.equal(queue.running(), 0, 'مقعد عالق بعد نهاية الاختبار');
});

test('Feed: رفض الحجز بعد تهيئة المدير لا يُرفق ولا يحمّل ويُفرَّغ المدير مرة واحدة', async () => {
  const queue = createAdPreloadQueue(2);
  const { lease, calls } = makeLease();
  let cancels = 0;
  const settles: Array<{ outcome: string; reason: string }> = [];
  const run = createPlacementRun({
    queue,
    key: 'feed:denied',
    timer: manualTimer(),
    consent: async () => true,
    acquire: async () => lease,
    reserve: async () => ({ allowed: false, reason: 'daily_cap' }),
    cancelReservation: () => {
      cancels += 1;
    },
    settle: (outcome, reason) => {
      settles.push({ outcome, reason });
    },
  });
  assert.equal(await run.start(), 'none');
  await tick(20);
  assert.deepEqual(settles, [{ outcome: 'none', reason: 'no_inventory' }]);
  assert.equal(calls.attach, 0, 'إرفاق رغم رفض الحجز');
  assert.equal(calls.reload, 0, 'تحميل رغم رفض الحجز');
  assert.equal(calls.dispose, 1, 'تفريغ المدير ليس مرة واحدة');
  assert.equal(cancels, 1, 'تحرير الحجز ليس مرة واحدة');
  assert.equal(queue.running(), 0, 'مقعد عالق بعد رفض الحجز');
});

test('Feed: فشل الحجز بعد قبول المقعد = لا إرفاق ولا تحميل وتفريغ مرة واحدة', async () => {
  const queue = createAdPreloadQueue(2);
  const { lease, calls } = makeLease();
  const error = new Error('reserve failed');
  let cancels = 0;
  const settles: Array<{ outcome: string; reason: string; error?: unknown }> = [];
  const run = createPlacementRun({
    queue,
    key: 'feed:reserve-error',
    timer: manualTimer(),
    consent: async () => true,
    acquire: async () => lease,
    reserve: async () => {
      throw error;
    },
    cancelReservation: () => {
      cancels += 1;
    },
    settle: (outcome, reason, failure) => {
      settles.push({ outcome, reason, error: failure?.error });
    },
  });
  assert.equal(await run.start(), 'none');
  await tick(20);
  assert.equal(settles.length, 1);
  assert.equal(settles[0].reason, 'error');
  assert.equal(settles[0].error, error, 'خطأ الحجز الأصلي لم يُحفظ');
  assert.equal(calls.attach, 0, 'إرفاق بعد فشل الحجز');
  assert.equal(calls.reload, 0, 'تحميل بعد فشل الحجز');
  assert.equal(calls.dispose, 1, 'تفريغ المدير ليس مرة واحدة');
  assert.equal(cancels, 1, 'تحرير الحجز ليس مرة واحدة');
  assert.equal(queue.running(), 0, 'مقعد عالق بعد فشل الحجز');
});

test('Feed: إغلاق الدورة أثناء انتظار الحجز المتأخر = لا إرفاق ولا حجز معلّق', async () => {
  const queue = createAdPreloadQueue(2);
  const { lease, calls } = makeLease();
  const reserve = deferred<NativeFeedReservation>();
  const trackerCalls = { confirm: 0, cancel: 0 };
  const tracker = createNativeFeedImpressionTracker({
    reserve: () => reserve.promise,
    confirm: async () => {
      trackerCalls.confirm += 1;
      return true;
    },
    cancel: async () => {
      trackerCalls.cancel += 1;
      return true;
    },
  });
  const settles: string[] = [];
  const run = createPlacementRun({
    queue,
    key: 'feed:late-reserve',
    timer: manualTimer(),
    consent: async () => true,
    acquire: async () => lease,
    reserve: () => tracker.start(),
    cancelReservation: () => tracker.cancel(),
    settle: (outcome) => settles.push(outcome),
  });
  const outcome = run.start();
  await tick();
  assert.equal(calls.attach, 0, 'إرفاق قبل الحجز');
  run.close();
  await tick(20);
  assert.equal(await outcome, 'none');
  assert.equal(settles.length, 1, 'نهاية غير واحدة');
  assert.equal(calls.attach, 0, 'إرفاق بعد الإغلاق');
  assert.equal(calls.reload, 0, 'طلب SDK بعد الإغلاق');
  assert.equal(calls.dispose, 1, 'تفريغ المدير ليس مرة واحدة');
  assert.equal(queue.running(), 0, 'مقعد عالق بعد الإغلاق');
  // الحجز المتأخر بعد الإغلاق يُحرَّر مرة واحدة (لا يوم كامل بلا إعلان).
  reserve.resolve({ allowed: true, impressionId: 'late-reserve' });
  await tick(20);
  assert.equal(trackerCalls.cancel, 1, 'الحجز المتأخر لم يُحرَّر');
  assert.equal(trackerCalls.confirm, 0, 'تأكيد ظهور بلا حدث ظهور');
  assert.equal(calls.attach, 0, 'إرفاق بحجز متأخر بعد الإغلاق');
  assert.equal(calls.dispose, 1, 'تفريغ ثانٍ للحجز المتأخر');
  assert.equal(settles.length, 1, 'نهاية ثانية بعد الحجز المتأخر');
});

test('Feed: خطأ حصول المدير = لا حجز ولا مهمة طابور ولا إرفاق', async () => {
  const queue = createAdPreloadQueue(2);
  const error = new Error('manager import failed');
  let resolves = 0;
  let cancels = 0;
  const settles: Array<{ outcome: string; reason: string; error?: unknown }> = [];
  const run = createPlacementRun({
    queue,
    key: 'feed:acquire-error',
    timer: manualTimer(),
    consent: async () => true,
    acquire: async () => {
      throw error;
    },
    reserve: async () => {
      resolves += 1;
      return { allowed: true, impressionId: 'unused-reserve' };
    },
    cancelReservation: () => {
      cancels += 1;
    },
    settle: (outcome, reason, failure) => {
      settles.push({ outcome, reason, error: failure?.error });
    },
  });
  assert.equal(await run.start(), 'none');
  await tick(20);
  assert.equal(settles.length, 1);
  assert.equal(settles[0].reason, 'error');
  assert.equal(settles[0].error, error, 'خطأ المدير الأصلي لم يُحفظ');
  assert.equal(resolves, 0, 'حجز بلا مدير أُدخل الطابور');
  assert.equal(queue.size(), 0, 'مهمة طابور بلا مدير');
  assert.equal(queue.running(), 0, 'مقعد عالق بعد خطأ المدير');
  assert.equal(cancels, 1, 'تحرير الحجز ليس مرة واحدة');
});

test('Feed: إعادة نداء start لا تكرر الحجز ولا التهيئة ولا الإرفاق ولا التحميل', async () => {
  const queue = createAdPreloadQueue(2);
  const { lease, calls, resolveLoad } = makeLease();
  let acquires = 0;
  let reserves = 0;
  const run = createPlacementRun({
    queue,
    key: 'feed:once',
    timer: manualTimer(),
    consent: async () => true,
    acquire: async () => {
      acquires += 1;
      return lease;
    },
    reserve: async () => {
      reserves += 1;
      return { allowed: true, impressionId: 'imp-once' };
    },
    settle: () => undefined,
  });
  const first = run.start();
  const second = run.start();
  await tick(20);
  assert.equal(acquires, 1, 'تهيئة ثانية');
  assert.equal(reserves, 1, 'حجز ثانٍ');
  assert.equal(calls.attach, 1, 'إرفاق ثانٍ');
  assert.equal(calls.reload, 1, 'تحميل ثانٍ');
  resolveLoad('loaded');
  assert.equal(await first, 'shown');
  assert.equal(await second, 'shown');
  assert.equal(calls.reload, 1, 'تحميل ثانٍ بعد الظهور');
  await run.close();
});

test('Feed Android: androidScrollSnapshot تصل إلى NativeAdFeed.create بلا visibleArea', async () => {
  const calls: Array<Record<string, unknown>> = [];
  const api: NativeFeedApi = {
    create(options) {
      calls.push(options as unknown as Record<string, unknown>);
      const session: NativeFeedSessionHandle = {
        attach() {
          return undefined;
        },
        detach() {
          return undefined;
        },
        async reload() {
          return undefined;
        },
        async addListener() {
          return { remove: async () => undefined };
        },
        async pause() {
          return undefined;
        },
        resume() {
          return undefined;
        },
        async destroy() {
          return undefined;
        },
      };
      return Promise.resolve(session);
    },
    mediumTemplate: 'Medium',
  };
  const acquired = await acquireNativeFeedManager({
    api,
    unitId: 'ca-test/native-feed',
    feedId: 'aani-home_feed-snapshot-options',
    createOptions: { androidScrollSnapshot: true },
  });
  assert.equal(acquired.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.feedId, 'aani-home_feed-snapshot-options');
  assert.equal(calls[0]?.template, 'Medium');
  assert.equal(calls[0]?.androidScrollSnapshot, true);
  assert.equal(Object.hasOwn(calls[0] ?? {}, 'visibleArea'), false, 'visibleArea يعطل اللقطة في 8.5.1');
  if (acquired.ok) acquired.release();
  await destroyNativeFeedManagers();

  const plain: Array<Record<string, unknown>> = [];
  const plainApi: NativeFeedApi = {
    create(options) {
      plain.push(options as unknown as Record<string, unknown>);
      return api.create(options);
    },
    mediumTemplate: 'Medium',
  };
  const withoutSnapshot = await acquireNativeFeedManager({
    api: plainApi,
    unitId: 'ca-test/native-feed',
    feedId: 'aani-home_feed-no-snapshot',
  });
  assert.equal(withoutSnapshot.ok, true);
  assert.equal(Object.hasOwn(plain[0] ?? {}, 'androidScrollSnapshot'), false);
  if (withoutSnapshot.ok) withoutSnapshot.release();
  await destroyNativeFeedManagers();
});
