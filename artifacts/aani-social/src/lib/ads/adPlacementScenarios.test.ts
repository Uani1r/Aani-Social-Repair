/**
 * سيناريوهات المواضع الإعلانية — نقي بلا SDK وبلا DOM.
 *
 * يشغّل وحدات الإنتاج نفسها التي تستعملها المكوّنات، بالترتيب نفسه:
 *  - Feed/Reels: الطابور المشترك (`createAdPreloadQueue`) ← متتبع الظهور
 *    (`createNativeFeedImpressionTracker`) ← مدير `createNativeFeedManager`
 *    ← الحدّ الشامل (`createAdDeadline`) — كما في `NativeAdFrame`/`ReelAdSlide`.
 *  - نافذة الشعبية: دورة `createPopularitySlotLifecycle` + الحدّ الشامل.
 *  - القصص: `runReservedAdFlow` نفسه الذي يستدعيه `requestAd` + الحدّ الشامل.
 * ولصق هذه الوحدات في المكوّنات بلا إعلان نجاح قبل `nativeAdLoaded` يُثبته
 * فحص المصدر في `adsIntegration.test.ts`.
 *
 * الحالات لكل موضع: نجاح، فشل، استجابة بطيئة، مهلة، انقطاع شبكة، إلغاء أثناء
 * التحميل، واستجابة متأخرة بعد الإلغاء. ثم استقلال المواضع، وتثبيت الظهور بحدث
 * الظهور الموثّق وحده.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { createAdDeadline, type AdDeadlineTimer } from './loadGate';
import {
  createNativeFeedImpressionTracker,
  createNativeFeedManager,
  type NativeFeedManager,
  type NativeFeedReservation,
  type NativeFeedSessionHandle,
  type NativeFeedSlotHandlers,
} from './nativeFeed';
import { createAdPreloadQueue, type AdPreloadQueue } from './preload';
import { createPopularitySlotLifecycle } from './popularitySlot';
import { runReservedAdFlow } from './rules';
import type { AdResult } from './types';

type Listener = (payload: unknown) => void;

/** مقبض جلسة SDK وهمي: يسجّل الاستدعاءات ويُدفع إليه الحدث كما تفعل الإضافة. */
function createSession(options: { attachFails?: boolean; reloadFails?: boolean } = {}) {
  const listeners = new Map<string, Listener[]>();
  const calls: string[] = [];
  const session: NativeFeedSessionHandle = {
    attach(slotKey) {
      calls.push(`attach:${slotKey}`);
      if (options.attachFails) throw new Error('attach');
    },
    detach() {
      calls.push('detach');
    },
    async reload(slotKey) {
      calls.push(`reload:${slotKey}`);
      if (options.reloadFails) throw new Error('reload');
    },
    async addListener(event, listener) {
      const list = listeners.get(event) ?? [];
      list.push(listener);
      listeners.set(event, list);
      return {
        async remove() {
          calls.push(`remove:${event}`);
        },
      };
    },
    async pause() {
      calls.push('pause');
    },
    resume() {
      calls.push('resume');
    },
    async invalidateLayout() {
      calls.push('invalidate');
    },
    async destroy() {
      calls.push('destroy');
    },
  };
  return {
    session,
    calls,
    emit(event: string, payload: unknown) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(payload);
    },
  };
}

/** مؤقت الحدّ الشامل يدوياً: لا انتهاء إلا عند `fireAll`. */
function manualTimer() {
  const pending = new Map<number, () => void>();
  let seq = 0;
  const timer: AdDeadlineTimer = {
    set(run) {
      seq += 1;
      pending.set(seq, run);
      return seq;
    },
    clear(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    timer,
    fireAll() {
      const queued = [...pending.values()];
      pending.clear();
      for (const run of queued) run();
    },
    count: () => pending.size,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const tick = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface NativeSlotInput {
  queue: AdPreloadQueue;
  manager: NativeFeedManager;
  /** مفتاح الطابور المشترك. */
  key: string;
  slotKey: string;
  timer: AdDeadlineTimer;
  reserve: () => Promise<NativeFeedReservation>;
  confirm: (impressionId: string) => Promise<boolean>;
  cancel: (impressionId: string) => Promise<boolean>;
}

/**
 * مسار شريحة Native كما في `NativeAdFrame`/`ReelAdSlide`: حجز ← إرفاق ←
 * reload ← انتظار `nativeAdLoaded`، ولا عرض قبل الحدث.
 */
function createNativeSlot(input: NativeSlotInput) {
  const tracker = createNativeFeedImpressionTracker({
    reserve: input.reserve,
    confirm: input.confirm,
    cancel: input.cancel,
  });
  const reports: string[] = [];
  let state: 'idle' | 'ad' | 'none' = 'idle';
  let active = true;
  let attached = false;
  let loadOutcome: 'loaded' | 'failed' | null = null;
  let settleLoad!: (outcome: 'loaded' | 'failed') => void;
  const loadPromise = new Promise<'loaded' | 'failed'>((resolve) => {
    settleLoad = resolve;
  });
  const settleOnce = (outcome: 'loaded' | 'failed') => {
    if (loadOutcome !== null) return;
    loadOutcome = outcome;
    settleLoad(outcome);
  };
  let failedHandled = false;
  const fail = () => {
    if (failedHandled) return;
    failedHandled = true;
    settleOnce('failed');
    void tracker.cancel();
    if (!active) return;
    reports.push('none');
    state = 'none';
  };
  const deadline = createAdDeadline({
    timer: input.timer,
    onExpire: () => {
      fail();
      active = false;
      if (attached) {
        attached = false;
        void input.manager.detach(input.slotKey);
      }
    },
  });

  const task = input.queue.prepare(input.key, async () => {
    const handlers: NativeFeedSlotHandlers = {
      onImpression: () => {
        void tracker.impression();
      },
      onFailed: fail,
      onLoadSettled: (outcome) => {
        settleOnce(outcome);
        if (outcome === 'failed') fail();
      },
      onPaid: () => undefined,
    };
    try {
      const reservation = await tracker.start();
      if (!reservation.allowed) {
        if (active) {
          reports.push('none');
          state = 'none';
        }
        return false;
      }
      if (!active) {
        void tracker.cancel();
        return false;
      }
      const attachedOk = await input.manager.attach(input.slotKey, null, handlers);
      if (!attachedOk) {
        // فشل الإرفاق أو تسجيل المستمعات: لا إعلان ولا حجز معلّق (مرة واحدة).
        fail();
        return false;
      }
      attached = true;
      // أُلغيت الشريحة أثناء الإرفاق: فصل بلا تحميل ولا حجز معلّق.
      if (!active) {
        settleOnce('failed');
        void tracker.cancel();
        attached = false;
        await input.manager.detach(input.slotKey);
        return false;
      }
      const started = await input.manager.reload(input.slotKey);
      if (!started) {
        fail();
        return false;
      }
      const outcome = await loadPromise;
      deadline.clear();
      if (outcome === 'loaded' && active) {
        reports.push('ad');
        state = 'ad';
      }
      return outcome === 'loaded';
    } catch {
      fail();
      return false;
    } finally {
      if (!active && attached) {
        attached = false;
        await input.manager.detach(input.slotKey);
      }
    }
  });

  return {
    task,
    start() {
      deadline.start();
    },
    cancel() {
      active = false;
      deadline.clear();
      input.queue.drop(input.key);
      if (attached) {
        attached = false;
        void input.manager.detach(input.slotKey);
      }
      void tracker.cancel();
    },
    state: () => state,
    reports: () => [...reports],
    attached: () => (attached ? 1 : 0),
    deadlineRunning: () => deadline.running(),
  };
}

/** عدّادات الحجز: لا تأكيد بلا حدث ظهور، وتحرير واحد عند عدم الظهور. */
function reservationCounters() {
  const calls = { reserve: 0, confirm: 0, cancel: 0 };
  return {
    calls,
    reserve: async (): Promise<NativeFeedReservation> => {
      calls.reserve += 1;
      return { allowed: true, impressionId: 'imp-1' };
    },
    confirm: async (): Promise<boolean> => {
      calls.confirm += 1;
      return true;
    },
    cancel: async (): Promise<boolean> => {
      calls.cancel += 1;
      return true;
    },
  };
}

const PLACEMENTS: { placement: 'home_feed' | 'reels'; feedId: string }[] = [
  { placement: 'home_feed', feedId: 'aani-home_feed' },
  { placement: 'reels', feedId: 'aani-reels' },
];

function setupPlacement(placement: { placement: string; feedId: string }, options: {
  queue?: AdPreloadQueue;
  session?: ReturnType<typeof createSession>;
  loadTimeoutMs?: number;
} = {}) {
  const queue = options.queue ?? createAdPreloadQueue(2);
  const fake = options.session ?? createSession();
  const manager = createNativeFeedManager({
    feedId: placement.feedId,
    handle: fake.session,
    loadTimeoutMs: options.loadTimeoutMs ?? 1_000,
  });
  const slotKey = `${placement.placement}-slot`;
  const timers = manualTimer();
  const counters = reservationCounters();
  const slot = createNativeSlot({
    queue,
    manager,
    key: `native:${placement.placement}:${slotKey}`,
    slotKey,
    timer: timers.timer,
    reserve: counters.reserve,
    confirm: counters.confirm,
    cancel: counters.cancel,
  });
  return {
    queue,
    fake,
    manager,
    slot,
    timers,
    // عدّادات الحجز كأرقام (الدوال تُمرَّر إلى المتتبع أعلاه).
    counters: counters.calls,
    slotKey,
  };
}

for (const placement of PLACEMENTS) {
  test(`${placement.placement}: النجاح يعرض بعد nativeAdLoaded وحده ويثبت الظهور بحدثه`, async () => {
    const { fake, slot, slotKey, counters, timers } = setupPlacement(placement);
    slot.start();
    await tick();
    // الإرفاق والتحميل جاريان: لا إعلان ولا تثبيت ظهور بعد.
    assert.deepEqual(slot.reports(), [], 'إعلان قبل نهاية التحميل');
    assert.equal(counters.confirm, 0, 'تثبيت ظهور قبل حدث الظهور');
    assert.equal(slot.deadlineRunning(), true, 'الحدّ الشامل لم يبدأ');

    fake.emit('nativeAdLoaded', { feedId: placement.feedId, slotKey });
    assert.equal(await slot.task, true, 'التحميل الناجح لم يُحسم');
    assert.equal(slot.state(), 'ad', 'البطاقة لم تظهر بعد الحدث');
    assert.deepEqual(slot.reports(), ['ad'], 'إبلاغ غير واحد للننجاح');
    // الظهور يُثبت بحدث الظهور الموثّق وحده، والتكرار لا يزيده.
    assert.equal(counters.confirm, 0, 'تثبيت ظهور بلا حدث ظهور');
    fake.emit('nativeAdImpression', { feedId: placement.feedId, slotKey });
    fake.emit('nativeAdImpression', { feedId: placement.feedId, slotKey });
    await tick();
    assert.equal(counters.confirm, 1, 'تثبيت الظهور ليس مرة واحدة');
    assert.equal(slot.deadlineRunning(), false, 'الحدّ الشامل بقي بعد نهاية التحميل');
    assert.equal(timers.count(), 0, 'مؤقت الحدّ لم يُلغَ');
  });

  test(`${placement.placement}: فشل التحميل يُخفي الشريحة ويُحرّر الحجز ولا يُثبّت ظهوراً`, async () => {
    const { fake, slot, slotKey, counters } = setupPlacement(placement);
    slot.start();
    await tick();
    fake.emit('nativeAdFailedToLoad', { feedId: placement.feedId, slotKey });
    assert.equal(await slot.task, false, 'الفشل لم يُحسم');
    assert.equal(slot.state(), 'none', 'الشريحة لم تُسقط');
    assert.deepEqual(slot.reports(), ['none'], 'إبلاغ الفشل ليس مرة واحدة');
    assert.equal(counters.confirm, 0, 'تثبيت ظهور على فشل');
    assert.equal(counters.cancel, 1, 'الحجز لم يُحرَّر مرة واحدة');
  });

  test(`${placement.placement}: استجابة بطيئة داخل الحدّ تُعرض مرة واحدة`, async () => {
    const { fake, slot, slotKey } = setupPlacement(placement);
    slot.start();
    await tick(40);
    assert.deepEqual(slot.reports(), [], 'إعلان قبل نهاية التحميل البطيء');
    fake.emit('nativeAdLoaded', { feedId: placement.feedId, slotKey });
    assert.equal(await slot.task, true, 'التحميل البطيء لم يُحسم نجاحاً');
    assert.deepEqual(slot.reports(), ['ad'], 'عرض مكرر أو ناقص');
  });

  test(`${placement.placement}: مهلة تحميل SDK تُسقط الشريحة وتُحرّر المقعد`, async () => {
    const { queue, slot, counters } = setupPlacement(placement, { loadTimeoutMs: 25 });
    slot.start();
    await tick(60);
    assert.deepEqual(slot.reports(), ['none'], 'الشريحة لم تُسقط عند المهلة');
    assert.equal(slot.state(), 'none', 'الحالة بعد المهلة');
    assert.equal(counters.confirm, 0, 'تثبيت ظهور عند المهلة');
    assert.equal(counters.cancel, 1, 'الحجز لم يُحرَّر عند المهلة');
    assert.equal(queue.running(), 0, 'مقعد الطابور بقي محجوزاً بعد المهلة');
  });

  test(`${placement.placement}: انقطاع الشبكة عند الإرفاق لا يُعلّق الشريحة`, async () => {
    const { queue, slot, counters } = setupPlacement(placement, {
      session: createSession({ attachFails: true }),
    });
    slot.start();
    assert.equal(await slot.task, false, 'إرفاق فاشل لم يُحسم');
    assert.deepEqual(slot.reports(), ['none'], 'إبلاغ الإرفاق الفاشل');
    assert.equal(counters.confirm, 0, 'تثبيت ظهور على انقطاع');
    assert.equal(counters.cancel, 1, 'الحجز لم يُحرَّر بعد الإرفاق الفاشل');
    assert.equal(queue.running(), 0, 'مقعد محجوز بعد الإرفاق الفاشل');
  });

  test(`${placement.placement}: الإلغاء أثناء التحميل لا يعرض، والاستجابة المتأخرة تُهمل`, async () => {
    const { fake, slot, slotKey, counters, queue } = setupPlacement(placement);
    slot.start();
    await tick();
    slot.cancel();
    // استجابة متأخرة بعد الإلغاء: لا عرض ولا تثبيت.
    fake.emit('nativeAdLoaded', { feedId: placement.feedId, slotKey });
    await tick();
    assert.deepEqual(slot.reports(), [], 'عرض بعد الإلغاء');
    assert.equal(slot.state(), 'idle', 'حالة عرض بعد الإلغاء');
    assert.equal(counters.confirm, 0, 'تثبيت ظهور بعد الإلغاء');
    assert.equal(counters.cancel, 1, 'تحرير الحجز بعد الإلغاء';
    assert.equal(queue.running(), 0, 'مقعد محجوز بعد الإلغاء');
  });

  test(`${placement.placement}: انتهاء الحدّ الشامل يُلغي الطلب ولا يعرض استجابة متأخرة`, async () => {
    const { fake, slot, slotKey, counters, timers } = setupPlacement(placement);
    slot.start();
    await tick();
    timers.fireAll();
    assert.deepEqual(slot.reports(), ['none'], 'الحدّ لم يُسقط الشريحة');
    assert.equal(counters.confirm, 0, 'تثبيت ظهور عند انتهاء الحدّ');
    assert.equal(counters.cancel, 1, 'الحجز لم يُحرَّر عند انتهاء الحدّ');
    // استجابة تحميل متأخرة بعد انتهاء الحدّ: لا بطاقة ولا تثبيت.
    fake.emit('nativeAdLoaded', { feedId: placement.feedId, slotKey });
    await tick();
    assert.deepEqual(slot.reports(), ['none'], 'عرض بعد انتهاء الحدّ');
    assert.equal(slot.state(), 'none', 'حالة عرض بعد انتهاء الحدّ');
    assert.equal(counters.confirm, 0, 'تثبيت ظهور بعد انتهاء الحدّ');
  });
}

test('استقلال المواضع: فشل موضع لا يمنع تحميل موضع آخر', async () => {
  const queue = createAdPreloadQueue(1);
  const feed = setupPlacement(PLACEMENTS[0], {
    queue,
    session: createSession({ attachFails: true }),
  });
  const reels = setupPlacement(PLACEMENTS[1], { queue });
  feed.slot.start();
  reels.slot.start();
  // مقعد واحد: الريلز تنتظر مقعد التدفق الفاشل.
  assert.equal(queue.running(), 1, 'السقف لم يُحترم');
  await tick(20);
  assert.equal(await feed.slot.task, false, 'فشل التدفق لم يُحسم');
  await tick(20);
  reels.fake.emit('nativeAdLoaded', {
    feedId: PLACEMENTS[1].feedId,
    slotKey: reels.slotKey,
  });
  assert.equal(await reels.slot.task, true, 'الموضع الثاني لم يُحمَّل بعد فشل الأول');
  assert.deepEqual(feed.slot.reports(), ['none'], 'إبلاغ الموضع الفاشل');
  assert.deepEqual(reels.slot.reports(), ['ad'], 'الموضع الثاني لم يظهر');
  assert.equal(feed.counters.cancel, 1, 'حجز الموضع الفاشل لم يُحرَّر');
  assert.equal(queue.running(), 0, 'مقعد بقي محجوزاً بعد الموضعين');
});

test('وسم الشعبية: الفشل والحدّ الشامل لا يتركان مساحة ولا يعرضان بعد الإغلاق', async () => {
  const timers = manualTimer();
  const disposals = { count: 0 };
  const load = deferred<boolean>();
  const lifecycle = createPopularitySlotLifecycle({
    load: () => load.promise,
    pause: async () => true,
    resume: () => true,
    dispose: async () => {
      disposals.count += 1;
    },
  });
  // كما في المكوّن: انتهاء الحدّ يُغلق الدورة (تُفرّغ المدير والحجز).
  const deadline = createAdDeadline({
    timer: timers.timer,
    onExpire: () => {
      void lifecycle.close();
    },
  });
  deadline.start();
  const started = lifecycle.start();
  assert.equal(lifecycle.shown(), false, 'إعلان معروض أثناء التحميل');
  timers.fireAll();
  await tick();
  assert.equal(lifecycle.closed(), true, 'الإغلاق بعد الحدّ لم يقع');
  assert.equal(lifecycle.shown(), false, 'إعلان معروض بعد انتهاء الحدّ');
  assert.equal(disposals.count, 1, 'التفريغ لم يقع مرة واحدة');
  // استجابة تحميل متأخرة بعد الإغلاق: لا عرض ولا تفريغ ثانٍ.
  load.resolve(true);
  assert.equal(await started, 'dismissed', 'الإغلاق بعد الحدّ لم يُبطل المحاولة');
  assert.equal(lifecycle.shown(), false, 'عرض بعد الإغلاق');
  assert.equal(disposals.count, 1, 'تفريغ مكرر بعد الإغلاق');
  await lifecycle.close();
  assert.equal(disposals.count, 1, 'تفريغ مكرر بعد الإغلاق');
});

test('وسم الشعبية: فشل التحميل يُخفى ولا يُعاد الطلب', async () => {
  let loads = 0;
  const lifecycle = createPopularitySlotLifecycle({
    load: async () => {
      loads += 1;
      return false;
    },
    pause: async () => true,
    resume: () => true,
    dispose: async () => undefined,
  });
  assert.equal(await lifecycle.start(), 'failed', 'الفشل لم يُحسم');
  assert.equal(lifecycle.shown(), false, 'إعلان معروض على فشل');
  // لا إعادة محاولة تلقائية على الوحدة نفسها بعد الفشل.
  assert.equal(await lifecycle.start(), 'failed', 'إعادة محاولة بعد الفشل');
  assert.equal(loads, 1, 'تحميل ثانٍ بعد الفشل');
});

test('القصص: فشل الطلب يُحرّر الحجز ولا يُثبّت ظهوراً', async () => {
  const calls = { reserve: 0, confirm: 0, cancel: 0 };
  const result = await runReservedAdFlow({
    async reserve() {
      calls.reserve += 1;
      return { allowed: true, impressionId: 'imp-stories' };
    },
    async show(): Promise<AdResult> {
      return { kind: 'none', reason: 'no_inventory' };
    },
    async confirm() {
      calls.confirm += 1;
      return true;
    },
    async cancel() {
      calls.cancel += 1;
      return true;
    },
  });
  // النتيجة `none` تُغلق مسار الإعلان في الغلاف وتُستأنف القصص بلا ظهور محتسب.
  assert.equal(result.kind, 'none', 'فشل الطلب أعاد إعلاناً');
  assert.deepEqual(calls, { reserve: 1, confirm: 0, cancel: 1 }, 'عدّاد الحجز عند الفشل');
});

test('القصص: انتهاء الحدّ الشامل يُلغي الطلب قبل العرض', async () => {
  const timers = manualTimer();
  const controller = new AbortController();
  const calls = { reserve: 0, confirm: 0, cancel: 0 };
  let finished = 0;
  const show = deferred<AdResult>();
  const deadline = createAdDeadline({
    timer: timers.timer,
    onExpire: () => {
      controller.abort();
      finished += 1;
    },
  });
  deadline.start();
  const pending = runReservedAdFlow({
    async reserve() {
      calls.reserve += 1;
      return { allowed: true, impressionId: 'imp-stories-2' };
    },
    show: () => show.promise,
    async confirm() {
      calls.confirm += 1;
      return true;
    },
    async cancel() {
      calls.cancel += 1;
      return true;
    },
  }, { signal: controller.signal });
  await tick();
  timers.fireAll();
  assert.equal(finished, 1, 'الحدّ لم يُغلق مسار الإعلان');
  // عرض متأخر بعد الإلغاء: لا تثبيت ظهور، وتحرير واحد فقط.
  show.resolve({ kind: 'ad', provider: 'gam', adUnit: '/net/stories' });
  const result = await pending;
  assert.equal(result.kind, 'none', 'عرض بعد انتهاء الحدّ');
  assert.deepEqual(calls, { reserve: 1, confirm: 0, cancel: 1 }, 'عدّاد الحجز بعد الإلغاء');
});
