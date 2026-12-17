/**
 * سيناريوهات دورة الطلب — على الوحدة نفسها التي تستخدمها المكوّنات.
 *
 * لا تُعيد هذه الاختبارات كتابة منطق المكوّنات: دورة الطلب (الموافقة ← المدير ←
 * الطابور ← الحجز ← الإرفاق ← التحميل ← نهاية واحدة) كلها في
 * `createPlacementRun`، وهي التي يستدعيها `NativeAdFrame` و`ReelAdSlide`
 * و`PopularityAdBanner`. ما هنا محوّل SDK صغير (جلسة وهمية + مدير حقيقي) يُحقن
 * في الوحدة، مع طابور حقيقي (`createAdPreloadQueue`) ومتتبع حجز حقيقي.
 *
 * يثبت لكل موضع (Feed وReels): نجاح، فشل، حجز معلّق مع انتهاء الحدّ، حصول مدير
 * معلّق، إرفاق معلّق، إغلاق أثناء الموافقة، وتحميل جارٍ عند انتهاء الحدّ. ثم
 * استقلال المواضع، ونافذة الشعبية، والقصص.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createNativeFeedImpressionTracker,
  createNativeFeedManager,
  type NativeFeedLoadOutcome,
  type NativeFeedManager,
  type NativeFeedSessionHandle,
} from './nativeFeed';
import { createPlacementRun, type PlacementLease } from './placementRun';
import { createAdPreloadQueue, type AdPreloadQueue } from './preload';
import { createPopularitySlotLifecycle } from './popularitySlot';
import { adImpressionSettlement, adShownSettlement } from './renderGate';
import { runReservedAdFlow } from './rules';
import type { AdResult } from './types';

type Listener = (payload: unknown) => void;

/** جلسة SDK وهمية: تُسجّل الاستدعاءات ويُدفع إليها الحدث كما تفعل الإضافة. */
function createSession(options: {
  attachFails?: boolean;
  attachHangs?: boolean;
  /** تسجيل المستمعات معلّق مرة واحدة: يُحرَّر بالاختبار (مهلة التجهيز). */
  listenerHangs?: boolean;
  /** `handle.pause` معلّق: يُحرَّر بالاختبار (مهلة التجهيز). */
  pauseHangs?: boolean;
} = {}) {
  const listeners = new Map<string, Listener[]>();
  const calls: string[] = [];
  let releaseAttach: () => void = () => undefined;
  let releaseListener: () => void = () => undefined;
  let releasePause: () => void = () => undefined;
  let listenerHangUsed = false;
  const session: NativeFeedSessionHandle = {
    attach(slotKey) {
      calls.push(`attach:${slotKey}`);
      if (options.attachFails) throw new Error('attach');
      // إرفاق أصلي معلّق: يُحرّره الاختبار، فمهلة التحميل قد تنتهي قبله.
      if (options.attachHangs) {
        return new Promise<void>((resolve) => {
          releaseAttach = () => {
            calls.push(`attached:${slotKey}`);
            resolve();
          };
        });
      }
      return undefined;
    },
    detach() {
      calls.push('detach');
    },
    async reload(slotKey) {
      calls.push(`reload:${slotKey}`);
    },
    async addListener(event, listener) {
      calls.push(`listen:${event}`);
      // تسجيل معلّق مرة واحدة: مهلة التجهيز تُحسم قبله، ونتيجته المتأخرة تُهمل.
      if (options.listenerHangs && !listenerHangUsed) {
        listenerHangUsed = true;
        await new Promise<void>((resolve) => {
          releaseListener = () => {
            const list = listeners.get(event) ?? [];
            list.push(listener);
            listeners.set(event, list);
            resolve();
          };
        });
      } else {
        const list = listeners.get(event) ?? [];
        list.push(listener);
        listeners.set(event, list);
      }
      return {
        async remove() {
          calls.push(`remove:${event}`);
        },
      };
    },
    async pause() {
      calls.push('pause');
      // إخفاء معلّق: يُحرَّر بالاختبار، فلا يُحسم الإرفاق قبله إلا بحدّه.
      if (options.pauseHangs) {
        await new Promise<void>((resolve) => {
          releasePause = resolve;
        });
        calls.push('paused');
      }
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
    releaseAttach() {
      releaseAttach();
    },
    /** يحرّر تسجيل المستمع المعلّق: نتيجته المتأخرة لا تبدأ إرفاقاً. */
    releaseListener() {
      const run = releaseListener;
      releaseListener = () => undefined;
      run();
    },
    /** يحرّر الإخفاء المعلّق: نتيجته المتأخرة لا تبدأ إرفاقاً. */
    releasePause() {
      const run = releasePause;
      releasePause = () => undefined;
      run();
    },
    emit(event: string, payload: unknown) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(payload);
    },
  };
}

function manualTimer() {
  const pending = new Map<number, () => void>();
  let seq = 0;
  return {
    timer: {
      set(run: () => void) {
        seq += 1;
        pending.set(seq, run);
        return seq;
      },
      clear(handle: unknown) {
        pending.delete(handle as number);
      },
    },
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

const PLACEMENTS = [
  { placement: 'home_feed', feedId: 'aani-home_feed' },
  { placement: 'reels', feedId: 'aani-reels' },
] as const;

interface HarnessOptions {
  queue?: AdPreloadQueue;
  session?: ReturnType<typeof createSession>;
  loadTimeoutMs?: number;
  /** مهلة التجهيز قبل الإرفاق (تعليق ensureReady/pause). */
  prepareTimeoutMs?: number;
  /** يحل محل `acquire` (مدير معلّق أو رفض). */
  acquire?: () => Promise<PlacementLease | null>;
  /** يحل محل الموافقة (موافقة معلّقة). */
  consent?: () => Promise<boolean>;
}

/** محوّل SDK صغير + الدورة الحقيقية `createPlacementRun`. */
function createHarness(
  input: { placement: string; feedId: string },
  options: HarnessOptions = {},
) {
  const queue = options.queue ?? createAdPreloadQueue(2);
  const fake = options.session ?? createSession();
  const manager: NativeFeedManager = createNativeFeedManager({
    feedId: input.feedId,
    handle: fake.session,
    loadTimeoutMs: options.loadTimeoutMs ?? 1_000,
    prepareTimeoutMs: options.prepareTimeoutMs ?? 1_000,
  });
  const timers = manualTimer();
  const trackerCalls = { reserve: 0, confirm: 0, cancel: 0 };
  const tracker = createNativeFeedImpressionTracker({
    reserve: async () => {
      trackerCalls.reserve += 1;
      return { allowed: true, impressionId: 'imp-1' };
    },
    confirm: async () => {
      trackerCalls.confirm += 1;
      return true;
    },
    cancel: async () => {
      trackerCalls.cancel += 1;
      return true;
    },
  });
  const settles: { outcome: string; reason: string }[] = [];
  const paid: string[] = [];
  let attaches = 0;
  let disposes = 0;
  let attached = false;
  let loadOutcome: NativeFeedLoadOutcome | null = null;
  let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
  const loadPromise = new Promise<NativeFeedLoadOutcome>((resolve) => {
    resolveLoad = resolve;
  });
  const settleLoad = (outcome: NativeFeedLoadOutcome) => {
    if (loadOutcome !== null) return;
    loadOutcome = outcome;
    resolveLoad(outcome);
  };
  const slotKey = `${input.placement}-slot`;
  const lease: PlacementLease = {
    async attach() {
      attaches += 1;
      const attachedOk = await manager.attach(slotKey, null, {
        onImpression: () => {
          // كما في المكوّنات: لا احتساب ظهور قبل نجاح التحميل فعلاً.
          if (loadOutcome !== 'loaded') return;
          void tracker.impression();
        },
        onFailed: () => settleLoad('failed'),
        onLoadSettled: (outcome) => settleLoad(outcome),
        // الإيراد يُسجَّل فقط (لا ظهور)؛ ويُمرَّر للشريحة النشطة وحدها.
        onPaid: (event) => paid.push(String(event.valueMicros ?? 0)),
      });
      if (attachedOk) attached = true;
      return attachedOk;
    },
    async reload() {
      return manager.reload(slotKey);
    },
    loaded: () => loadPromise,
    cancel() {
      // إلغاء الشريحة عند نهاية الدورة: لا ظهور ولا إيراد متأخر بعدها.
      manager.cancel(slotKey);
    },
    failure: () => manager.failure(slotKey),
    async dispose() {
      disposes += 1;
      if (attached) {
        attached = false;
        try {
          await manager.detach(slotKey);
        } catch {
          // فصل فاشل لا يمنع الإفراغ.
        }
      }
    },
  };
  const run = createPlacementRun({
    queue,
    key: `native:${input.placement}:${slotKey}`,
    timer: timers.timer,
    consent: options.consent ?? (async () => true),
    acquire: options.acquire ?? (async () => lease),
    reserve: () => tracker.start(),
    cancelReservation: () => tracker.cancel(),
    settle: (outcome, reason) => {
      settles.push({ outcome, reason });
    },
  });
  return {
    queue,
    fake,
    manager,
    timers,
    trackerCalls,
    settles,
    run,
    slotKey,
    emitLoaded() {
      fake.emit('nativeAdLoaded', { feedId: input.feedId, slotKey });
    },
    emitFailed() {
      fake.emit('nativeAdFailedToLoad', { feedId: input.feedId, slotKey });
    },
    emitImpression() {
      fake.emit('nativeAdImpression', { feedId: input.feedId, slotKey });
    },
    emitPaid(valueMicros = 1_200) {
      fake.emit('nativeAdPaid', { feedId: input.feedId, slotKey, valueMicros });
    },
    paid,
    resolveLoad(outcome: NativeFeedLoadOutcome) {
      settleLoad(outcome);
    },
    attaches: () => attaches,
    disposes: () => disposes,
  };
}

for (const placement of PLACEMENTS) {
  test(`${placement.placement}: نجاح واحد بعد nativeAdLoaded وتثبيت الظهور بحدثه`, async () => {
    const harness = createHarness(placement);
    const outcome = harness.run.start();
    await tick();
    // الموافقة والمدير والطابور والحجز والإرفاق والتحميل: لا نهاية بعد.
    assert.deepEqual(harness.settles, [], 'نهاية قبل نهاية التحميل');
    assert.equal(harness.run.deadlineRunning(), true, 'الحدّ الشامل لم يبدأ');
    assert.equal(harness.attaches(), 1, 'الإرفاق لم يقع');
    harness.emitLoaded();
    assert.equal(await outcome, 'shown', 'النجاح لم يُحسم');
    assert.deepEqual(harness.settles, [{ outcome: 'shown', reason: 'shown' }], 'نهاية غير واحدة');
    assert.equal(harness.queue.running(), 0, 'مقعد الطابور لم يُحرَّر');
    assert.equal(harness.run.deadlineRunning(), false, 'الحدّ الشامل بقي');
    assert.equal(harness.timers.count(), 0, 'مؤقت الحدّ لم يُلغَ');
    // الظهور يُثبت بحدث الظهور وحده، والتكرار لا يزيده.
    assert.equal(harness.trackerCalls.confirm, 0, 'تثبيت ظهور بلا حدث ظهور');
    harness.emitImpression();
    harness.emitImpression();
    await tick();
    assert.equal(harness.trackerCalls.confirm, 1, 'تثبيت الظهور ليس مرة واحدة');
  });

  test(`${placement.placement}: فشل التحميل نهاية واحدة وتحرير حجز واحد`, async () => {
    const harness = createHarness(placement);
    const outcome = harness.run.start();
    await tick();
    harness.emitFailed();
    assert.equal(await outcome, 'none', 'الفشل لم يُحسم');
    assert.equal(harness.settles.length, 1, 'نهاية مكررة');
    assert.equal(harness.settles[0].reason, 'error', 'سبب النهاية');
    assert.equal(harness.trackerCalls.cancel, 1, 'الحجز لم يُحرَّر مرة واحدة');
    assert.equal(harness.trackerCalls.confirm, 0, 'تثبيت ظهور على فشل');
    assert.equal(harness.queue.running(), 0, 'مقعد محجوز بعد الفشل');
  });
}

test('استقلال المواضع: فشل موضع لا يمنع تحميل موضع آخر', async () => {
  const queue = createAdPreloadQueue(1);
  const feed = createHarness(PLACEMENTS[0], {
    queue,
    session: createSession({ attachFails: true }),
  });
  const reels = createHarness(PLACEMENTS[1], { queue });
  const feedOutcome = feed.run.start();
  const reelsOutcome = reels.run.start();
  await tick(20);
  assert.equal(await feedOutcome, 'none', 'فشل التدفق لم يُحسم');
  await tick(20);
  reels.emitLoaded();
  assert.equal(await reelsOutcome, 'shown', 'الموضع الثاني لم يظهر بعد فشل الأول');
  assert.equal(feed.settles.length, 1, 'نهاية غير واحدة للموضع الفاشل');
  assert.deepEqual(reels.settles, [{ outcome: 'shown', reason: 'shown' }], 'نهاية الموضع الثاني');
  assert.equal(queue.running(), 0, 'مقعد بقي محجوزاً بعد الموضعين');
});

test('وسم الشعبية: انتهاء الحدّ أثناء الموافقة يُبطلها ولا مساحة بعده', async () => {
  const timers = manualTimer();
  const disposals = { count: 0 };
  const consent = deferred<boolean>();
  const settles: { outcome: string; reason: string }[] = [];
  const queue = createAdPreloadQueue(2);
  const probe = createSession();
  const manager = createNativeFeedManager({
    feedId: 'aani-popularity-sheet',
    handle: probe.session,
  });
  let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
  const loadPromise = new Promise<NativeFeedLoadOutcome>((resolve) => {
    resolveLoad = resolve;
  });
  let attached = false;
  const lease: PlacementLease = {
    async attach() {
      const attachedOk = await manager.attach('popularity-slot', null, {
        onLoadSettled: (outcome) => resolveLoad(outcome),
      });
      if (attachedOk) attached = true;
      return attachedOk;
    },
    reload: () => manager.reload('popularity-slot'),
    loaded: () => loadPromise,
    async dispose() {
      if (attached) {
        attached = false;
        try {
          await manager.detach('popularity-slot');
        } catch {
          // فصل فاشل لا يمنع الإفراغ.
        }
      }
    },
  };
  const run = createPlacementRun({
    queue,
    key: 'popularity:unit',
    timer: timers.timer,
    consent: () => consent.promise,
    acquire: async () => lease,
    settle: (outcome, reason) => {
      settles.push({ outcome, reason });
    },
  });
  const lifecycle = createPopularitySlotLifecycle({
    load: async () => (await run.start()) === 'shown',
    pause: async () => true,
    resume: () => true,
    dispose: async () => {
      disposals.count += 1;
      run.close();
    },
  });
  const started = lifecycle.start();
  await tick();
  // مهلة أثناء الموافقة: تُنهي الدورة قبل أي مهمة طابور أو إرفاق.
  timers.fireAll();
  assert.equal(await started, 'failed', 'الحدّ لم يُحسم فشلاً');
  assert.equal(lifecycle.shown(), false, 'إعلان معروض بعد انتهاء الحدّ');
  assert.equal(queue.size(), 0, 'مهمة طابور بعد انتهاء الحدّ');
  // موافقة متأخرة: لا إرفاق ولا مهمة بعد إغلاق الدورة.
  consent.resolve(true);
  await tick(20);
  assert.equal(queue.size(), 0, 'مهمة بعد موافقة متأخرة');
  assert.equal(settles.length, 1, 'نهاية مكررة');
  await lifecycle.close();
  assert.equal(disposals.count, 1, 'التفريغ لم يقع مرة واحدة');
});

test('القصص: إلغاء أثناء حجز معلّق يُحرّر الحجز ولا يعرض', async () => {
  const calls = { reserve: 0, confirm: 0, cancel: 0 };
  const pendingReserve = deferred<{ allowed: true; impressionId: string }>();
  const controller = new AbortController();
  const pending = runReservedAdFlow({
    async reserve() {
      calls.reserve += 1;
      return pendingReserve.promise;
    },
    async show(): Promise<AdResult> {
      return { kind: 'none', reason: 'cancelled' };
    },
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
  controller.abort();
  // حجز متأخر بعد الإلغاء: لا يُثبَّت ظهور ولا يُعرض شيء.
  pendingReserve.resolve({ allowed: true, impressionId: 'late' });
  const result = await pending;
  assert.equal(result.kind, 'none', 'عرض بحجز متأخر بعد الإلغاء');
  assert.equal(calls.confirm, 0, 'تثبيت ظهور بلا عرض');
  assert.equal(calls.cancel, 1, 'الحجز لم يُحرَّر بعد الإلغاء');
});

test('القصص: إلغاء أثناء عرض معلّق يُحرّر الحجز ولا يعرض', async () => {
  const calls = { reserve: 0, confirm: 0, cancel: 0 };
  const show = deferred<AdResult>();
  const controller = new AbortController();
  const pending = runReservedAdFlow({
    async reserve() {
      calls.reserve += 1;
      return { allowed: true, impressionId: 'imp-stories' };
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
  controller.abort();
  show.resolve({ kind: 'none', reason: 'no_inventory' });
  const result = await pending;
  assert.equal(result.kind, 'none', 'عرض بعد الإلغاء');
  assert.equal(calls.confirm, 0, 'تثبيت ظهور بعد الإلغاء');
  assert.equal(calls.cancel, 1, 'الحجز لم يُحرَّر بعد الإلغاء');
});


for (const placement of PLACEMENTS) {
  test(`${placement.placement}: حجز معلّق + الحدّ = نهاية واحدة ولا مقعد عالق`, async () => {
    const harness = createHarness(placement);
    const pending = deferred<{ allowed: true; impressionId: string }>();
    const run = createPlacementRun({
      queue: harness.queue,
      key: `reserve:${placement.placement}`,
      timer: harness.timers.timer,
      consent: async () => true,
      acquire: async () => ({
        attach: async () => false,
        reload: async () => false,
        loaded: async () => 'failed' as NativeFeedLoadOutcome,
        dispose: async () => undefined,
      }),
      reserve: () => pending.promise,
      settle: (outcome, reason) => harness.settles.push({ outcome, reason }),
    });
    const outcome = run.start();
    await tick();
    assert.equal(harness.queue.running(), 1, 'المهمة لم تبدأ');
    harness.timers.fireAll();
    assert.equal(await outcome, 'none', 'الحدّ لم يُنهِ الطلب');
    await tick(20);
    assert.equal(harness.queue.running(), 0, 'مقعد عالق بعد انتهاء الحدّ');
    // حجز متأخر بعد الحدّ: يُحرَّر ولا يُرفق ولا يُنهي الطلب مرتين.
    pending.resolve({ allowed: true, impressionId: 'late' });
    await tick(20);
    assert.equal(harness.settles.length, 1, 'نهاية ثانية بعد حجز متأخر');
    assert.equal(harness.attaches(), 0, 'إرفاق بحجز متأخر');
    assert.equal(harness.queue.running(), 0, 'مقعد عالق بعد الحجز المتأخر');
  });

  test(`${placement.placement}: مدير معلّق + الحدّ = لا مهمة طابور ولا إرفاق`, async () => {
    const harness = createHarness(placement);
    const pending = deferred<PlacementLease | null>();
    const run = createPlacementRun({
      queue: harness.queue,
      key: `acquire:${placement.placement}`,
      timer: harness.timers.timer,
      consent: async () => true,
      acquire: () => pending.promise,
      settle: (outcome, reason) => harness.settles.push({ outcome, reason }),
    });
    const outcome = run.start();
    await tick();
    harness.timers.fireAll();
    assert.equal(await outcome, 'none', 'الحدّ لم يُنهِ الطلب');
    assert.equal(harness.queue.size(), 0, 'مهمة طابور بلا مدير');
    // مدير متأخر بعد الإغلاق: يُفرَّغ ولا يُرفق ولا يبدأ مهمة.
    pending.resolve(null);
    await tick(20);
    assert.equal(harness.queue.size(), 0, 'مهمة بعد مدير متأخر');
    assert.equal(harness.attaches(), 0, 'إرفاق بلا مدير');
    assert.equal(harness.settles.length, 1, 'نهاية مكررة');
  });

  test(`${placement.placement}: إغلاق أثناء الموافقة = لا مهمة ولا حجز بعدها`, async () => {
    const harness = createHarness(placement);
    const consent = deferred<boolean>();
    const run = createPlacementRun({
      queue: harness.queue,
      key: `consent:${placement.placement}`,
      timer: harness.timers.timer,
      consent: () => consent.promise,
      acquire: async () => null,
      reserve: async () => {
        harness.trackerCalls.reserve += 1;
        return { allowed: true, impressionId: 'never' };
      },
      cancelReservation: () => {
        harness.trackerCalls.cancel += 1;
      },
      settle: (outcome, reason) => harness.settles.push({ outcome, reason }),
    });
    const outcome = run.start();
    await tick();
    run.close();
    assert.equal(await outcome, 'none', 'الإغلاق لم يُنهِ الطلب');
    assert.equal(run.settled(), true, 'الدورة لم تنته');
    assert.equal(harness.queue.size(), 0, 'مهمة طابور بعد الإغلاق');
    // موافقة متأخرة: لا مهمة ولا حجز ولا إرفاق بعد الإغلاق.
    consent.resolve(true);
    await tick(20);
    assert.equal(harness.queue.size(), 0, 'مهمة بعد موافقة متأخرة');
    assert.equal(harness.trackerCalls.reserve, 0, 'حجز بعد موافقة متأخرة');
    assert.equal(harness.settles.length, 1, 'نهاية مكررة بعد موافقة متأخرة');
  });

  test(`${placement.placement}: تحميل جارٍ لا يُحرَّر مقعده قبل نهايته`, async () => {
    const harness = createHarness(placement);
    const outcome = harness.run.start();
    await tick();
    assert.equal(harness.queue.running(), 1, 'المقعد لم يُحجز');
    harness.timers.fireAll();
    // الحدّ أنهى الطلب مرة واحدة، لكن تحميل SDK الجاري يُبقي المقعد.
    assert.equal(harness.run.settled(), true, 'الحدّ لم يُنهِ الطلب');
    assert.equal(harness.settles.length, 1, 'نهاية غير واحدة عند الحدّ');
    assert.equal(harness.settles[0].reason, 'deadline', 'سبب انتهاء الحدّ');
    assert.equal(harness.queue.running(), 1, 'مقعد تحميل جارٍ حُرِّر قبل نهايته');
    harness.resolveLoad('loaded');
    // `start` تنتهي بعد نهاية التحميل وتحرير المقعد فعلاً.
    assert.equal(await outcome, 'none', 'start لم تنتهِ بعد نهاية التحميل');
    assert.equal(harness.queue.running(), 0, 'المقعد لم يُحرَّر بعد نهاية التحميل');
    // استجابة متأخرة بعد الحدّ: لا نهاية ثانية ولا تثبيت ظهور.
    assert.equal(harness.settles.length, 1, 'نهاية ثانية بعد استجابة متأخرة');
    harness.emitImpression();
    await tick();
    assert.equal(harness.trackerCalls.confirm, 0, 'تثبيت ظهور بعد الحدّ');
  });
}


for (const placement of PLACEMENTS) {
  test(`${placement.placement}: موافقة معلّقة + الإغلاق = start ينتهي ولا مدير ولا طلب`, async () => {
    const harness = createHarness(placement);
    const consent = deferred<boolean>();
    let acquires = 0;
    const queue = createAdPreloadQueue(2);
    const run = createPlacementRun({
      queue,
      key: `consent:${placement.placement}`,
      timer: harness.timers.timer,
      consent: () => consent.promise,
      acquire: async () => {
        acquires += 1;
        return null;
      },
      settle: (outcome, reason) => harness.settles.push({ outcome, reason }),
    });
    const started = run.start();
    await tick();
    // الإغلاق يقطع انتظار الموافقة: `start` لا تبقى معلّقة بعده.
    run.close();
    assert.equal(await started, 'none', 'start بقيت معلّقة بعد الإغلاق');
    assert.equal(run.settled(), true, 'الدورة لم تنته');
    // موافقة متأخرة: لا مدير ولا مهمة طابور بعد الإغلاق.
    consent.resolve(true);
    await tick(20);
    assert.equal(acquires, 0, 'مدير بعد موافقة متأخرة');
    assert.equal(queue.size(), 0, 'مهمة بعد موافقة متأخرة');
    assert.equal(harness.settles.length, 1, 'نهاية مكررة');
  });

  test(`${placement.placement}: مدير معلّق + المهلة = start ينتهي والمدير المتأخر يُفرَّغ مرة`, async () => {
    const harness = createHarness(placement);
    const pending = deferred<PlacementLease | null>();
    const calls = { attach: 0, reload: 0, dispose: 0 };
    const lateLease: PlacementLease = {
      async attach() {
        calls.attach += 1;
        return false;
      },
      async reload() {
        calls.reload += 1;
        return false;
      },
      loaded: async () => 'failed' as NativeFeedLoadOutcome,
      async dispose() {
        calls.dispose += 1;
      },
    };
    const queue = createAdPreloadQueue(2);
    const run = createPlacementRun({
      queue,
      key: `acquire:${placement.placement}`,
      timer: harness.timers.timer,
      consent: async () => true,
      acquire: () => pending.promise,
      settle: (outcome, reason) => harness.settles.push({ outcome, reason }),
    });
    const started = run.start();
    await tick();
    harness.timers.fireAll();
    assert.equal(await started, 'none', 'start بقيت معلّقة بعد المهلة');
    // مدير متأخر بعد انتهاء المهلة: يُفرَّغ مرة واحدة، ولا إرفاق ولا reload.
    pending.resolve(lateLease);
    await tick(20);
    assert.equal(calls.dispose, 1, 'المدير المتأخر لم يُفرَّغ مرة واحدة');
    assert.equal(calls.attach, 0, 'إرفاق بمدير متأخر بعد الإغلاق');
    assert.equal(calls.reload, 0, 'طلب SDK بمدير متأخر بعد الإغلاق');
    assert.equal(queue.size(), 0, 'مهمة بعد مدير متأخر');
    assert.equal(harness.settles.length, 1, 'نهاية مكررة');
  });
}


/** محوّل SDK لنافذة الشعبية: مدير حقيقي + عقد تفريغ واحد. */
function createPopularityHarness(options: { loadTimeoutMs?: number } = {}) {
  const probe = createSession();
  const feedId = 'aani-popularity-sheet';
  const slotKey = 'popularity-slot';
  const manager = createNativeFeedManager({
    feedId,
    handle: probe.session,
    loadTimeoutMs: options.loadTimeoutMs ?? 1_000,
  });
  const calls = { dispose: 0, detach: 0 };
  let attached = false;
  let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
  const load = new Promise<NativeFeedLoadOutcome>((resolve) => {
    resolveLoad = resolve;
  });
  const lease: PlacementLease = {
    async attach() {
      const attachedOk = await manager.attach(slotKey, null, {
        onFailed: () => resolveLoad('failed'),
        onLoadSettled: (outcome) => resolveLoad(outcome),
      });
      if (attachedOk) attached = true;
      return attachedOk;
    },
    reload: () => manager.reload(slotKey),
    loaded: () => load,
    cancel() {
      manager.cancel(slotKey);
    },
    failure: () => manager.failure(slotKey),
    async dispose() {
      calls.dispose += 1;
      if (!attached) return;
      attached = false;
      calls.detach += 1;
      try {
        await manager.detach(slotKey);
      } catch {
        // فصل فاشل لا يمنع الإفراغ.
      }
    },
  };
  const settles: { outcome: string; reason: string }[] = [];
  const queue = createAdPreloadQueue(2);
  const run = createPlacementRun({
    queue,
    key: 'popularity:unit',
    timer: manualTimer().timer,
    consent: async () => true,
    acquire: async () => lease,
    settle: (outcome, reason) => settles.push({ outcome, reason }),
  });
  return {
    queue,
    probe,
    run,
    settles,
    calls,
    feedId,
    slotKey,
    resolveLoad: (outcome: NativeFeedLoadOutcome) => resolveLoad(outcome),
    emitFailed() {
      probe.emit('nativeAdFailedToLoad', { feedId, slotKey });
    },
  };
}

test('وسم الشعبية: فشل التحميل يحرر المقعد قبل نهاية start ولا يعرض', async () => {
  const harness = createPopularityHarness();
  const started = harness.run.start();
  await tick();
  assert.equal(harness.queue.running(), 1, 'المقعد لم يُحجز');
  harness.emitFailed();
  // `start` لا تنتهي قبل انتهاء مهمة الطابور وتحرير مقعدها.
  assert.equal(await started, 'none', 'start لم تنتهِ بعد الفشل');
  assert.equal(harness.queue.running(), 0, 'المقعد لم يُحرَّر بعد نهاية start');
  assert.deepEqual(harness.settles, [{ outcome: 'none', reason: 'error' }], 'نهاية غير واحدة');
  assert.equal(harness.calls.dispose, 1, 'تفريغ المدير ليس مرة واحدة');
  assert.equal(harness.calls.detach, 1, 'فصل العنصر ليس مرة واحدة');
  // إغلاق النافذة بعد النهاية: لا تفريغ ولا نهاية ثانية.
  await harness.run.close();
  assert.equal(harness.calls.dispose, 1, 'تفريغ مكرر عند الإغلاق');
  assert.equal(harness.settles.length, 1, 'نهاية ثانية عند الإغلاق');
  assert.equal(harness.queue.running(), 0, 'مقعد عالق بعد الإغلاق');
});

test('وسم الشعبية: إغلاق أثناء تحميل جارٍ لا يعرض ويحرر الموارد مرة واحدة', async () => {
  const harness = createPopularityHarness();
  const started = harness.run.start();
  await tick();
  assert.equal(harness.queue.running(), 1, 'المقعد لم يُحجز');
  harness.run.close();
  // الإغلاق ينهي انتظار `start` فوراً: لا طلب معلّق بعده. والعملية الأصلية
  // (تحميل SDK) ما زالت جارية: مقعدها ومديرها يبقى حتى تنتهي.
  assert.equal(await started, 'none', 'الإغلاق لم يُنهِ انتظار start');
  assert.equal(harness.settles.length, 1, 'الإغلاق لم يُنهِ الدورة');
  assert.equal(harness.queue.running(), 1, 'مقعد تحميل جارٍ حُرِّر قبل نهايته');
  assert.equal(harness.calls.dispose, 0, 'تفريغ قبل نهاية التحميل');
  // استجابة تحميل متأخرة بعد الإغلاق: لا عرض، وتفريغ واحد، والمقعد يتحرر.
  harness.resolveLoad('loaded');
  await tick(20);
  assert.equal(harness.queue.running(), 0, 'المقعد لم يُحرَّر بعد نهاية التحميل');
  assert.equal(harness.settles.length, 1, 'نهاية ثانية بعد استجابة متأخرة');
  assert.equal(harness.calls.dispose, 1, 'تفريغ المدير ليس مرة واحدة');
  await harness.run.close();
  assert.equal(harness.calls.dispose, 1, 'تفريغ مكرر عند إغلاق ثانٍ');
});


/** عقد SDK تحكّم به الاختبار: لتعليق أي مرحلة قبل مهلة SDK أو بعدها. */
function pendingLease(input: {
  attach?: () => Promise<boolean>;
  reload?: () => Promise<boolean>;
  loaded: () => Promise<NativeFeedLoadOutcome>;
  onDispose?: () => void;
}): PlacementLease {
  return {
    attach: input.attach ?? (async () => true),
    reload: input.reload ?? (async () => true),
    loaded: input.loaded,
    async dispose() {
      input.onDispose?.();
    },
  };
}

test('تعليق attach قبل مهلة SDK: الحدّ يُنهي الطلب ويُبقي المقعد حتى تنتهي العملية', async () => {
  const timers = manualTimer();
  const queue = createAdPreloadQueue(2);
  const native = deferred<NativeFeedLoadOutcome>();
  const attach = deferred<boolean>();
  let disposes = 0;
  const run = createPlacementRun({
    queue,
    key: 'native:home_feed:attach-hang',
    timer: timers.timer,
    consent: async () => true,
    acquire: async () => pendingLease({
      // `ensureReady`/الإرفاق معلّق قبل أن تبدأ مهلة تحميل SDK.
      attach: () => attach.promise,
      loaded: () => native.promise,
      onDispose: () => {
        disposes += 1;
      },
    }),
  });
  const outcome = run.start();
  await tick();
  assert.equal(queue.running(), 1, 'المقعد لم يُحجز');

  timers.fireAll();
  assert.equal(await outcome, 'none', 'الحدّ لم يُنهِ انتظار الإرفاق');
  // العملية الأصلية (الإرفاق والتحميل) ما زالت معلّقة: المقعد يبقى محجوزاً.
  assert.equal(queue.running(), 1, 'حُرّر مقعد عملية ما زالت معلّقة');
  assert.equal(disposes, 0, 'فُصل المدير قبل نهاية العملية');

  native.resolve('failed');
  await tick(20);
  assert.equal(queue.running(), 1, 'حُرّر المقعد والإرفاق ما زال معلّقاً');
  assert.equal(disposes, 0, 'فُصل المدير والإرفاق ما زال معلّقاً');

  // انتهاء الإرفاق الأصلي وحده يحرّر المقعد ويفرّغ مرة واحدة.
  attach.resolve(true);
  await tick(20);
  assert.equal(queue.running(), 0, 'المقعد لم يُحرَّر بعد نهاية الإرفاق');
  assert.equal(disposes, 1, 'التفريغ ليس مرة واحدة');
  // الطابور يعود للعمل بعد نهاية العملية.
  assert.equal(await queue.prepare('after-attach-hang', async () => 'ok'), 'ok');
});

test('تعليق reload بعد مهلة التحميل: لا عرض، والمقعد يبقى حتى نهاية العملية', async () => {
  const timers = manualTimer();
  const queue = createAdPreloadQueue(2);
  const native = deferred<NativeFeedLoadOutcome>();
  let disposes = 0;
  const run = createPlacementRun({
    queue,
    key: 'native:reels:reload-hang',
    timer: timers.timer,
    consent: async () => true,
    acquire: async () => pendingLease({
      reload: () => new Promise<boolean>(() => undefined),
      loaded: () => native.promise,
      onDispose: () => {
        disposes += 1;
      },
    }),
  });
  const outcome = run.start();
  await tick();
  assert.equal(queue.running(), 1, 'المقعد لم يُحجز');

  timers.fireAll();
  assert.equal(await outcome, 'none', 'الحدّ لم يُنهِ انتظار reload');
  assert.equal(queue.running(), 1, 'حُرّر مقعد طلب SDK معلّق');
  assert.equal(disposes, 0, 'فُصل المدير قبل نهاية الطلب');

  native.resolve('failed');
  await tick(20);
  assert.equal(queue.running(), 0, 'المقعد لم يُحرَّر بعد نهاية الطلب');
  assert.equal(disposes, 1, 'التفريغ ليس مرة واحدة');
});

test('إغلاق أثناء تحميل جارٍ: لا عرض ولا احتساب، والمقعد حتى نهاية العملية', async () => {
  const timers = manualTimer();
  const queue = createAdPreloadQueue(2);
  const native = deferred<NativeFeedLoadOutcome>();
  let disposes = 0;
  let cancels = 0;
  const settles: string[] = [];
  const run = createPlacementRun({
    queue,
    key: 'native:reels:close-hang',
    timer: timers.timer,
    consent: async () => true,
    acquire: async () => pendingLease({
      loaded: () => native.promise,
      onDispose: () => {
        disposes += 1;
      },
    }),
    reserve: async () => ({ allowed: true, impressionId: 'imp-close' }),
    cancelReservation: () => {
      cancels += 1;
    },
    settle: (outcome) => settles.push(outcome),
  });
  const outcome = run.start();
  await tick();
  assert.equal(queue.running(), 1, 'المقعد لم يُحجز');

  run.close();
  assert.equal(await outcome, 'none', 'الإغلاق لم يُنهِ الطلب');
  assert.deepEqual(settles, ['none'], 'شفرة نهاية غير واحدة أو عرض بعد الإغلاق');
  // التحميل الجاري يبقى محجوز المقعد، ولا يُفصل المدير قبل نهايته.
  assert.equal(queue.running(), 1, 'حُرّر مقعد تحميل جارٍ عند الإغلاق');
  assert.equal(disposes, 0, 'فُصل المدير قبل نهاية التحميل');

  // استجابة متأخرة بعد الإغلاق: لا عرض ولا احتساب، وتفريغ واحد وتحرير المقعد.
  native.resolve('loaded');
  await tick(20);
  assert.equal(queue.running(), 0, 'المقعد لم يُحرَّر بعد نهاية التحميل');
  assert.equal(disposes, 1, 'تفريغ المدير ليس مرة واحدة');
  assert.equal(settles.length, 1, 'نهاية ثانية بعد استجابة متأخرة');
  assert.equal(cancels, 1, 'الحجز لم يُحرَّر مرة واحدة');
});

test('تعليقان معاً: لا تحميل ثالث فوق السقف، ويعود الطابور بعد نهايتهما', async () => {
  const queue = createAdPreloadQueue(2);
  const first = deferred<NativeFeedLoadOutcome>();
  const second = deferred<NativeFeedLoadOutcome>();
  const runs = ['one', 'two'].map((name, index) => createPlacementRun({
    queue,
    key: `hang:${name}`,
    timer: manualTimer().timer,
    consent: async () => true,
    acquire: async () => pendingLease({
      loaded: () => (index === 0 ? first.promise : second.promise),
    }),
  }));
  const thirdStart = createPlacementRun({
    queue,
    key: 'hang:three',
    timer: manualTimer().timer,
    consent: async () => true,
    acquire: async () => pendingLease({ loaded: async () => 'failed' as NativeFeedLoadOutcome }),
  });
  void runs[0].start();
  void runs[1].start();
  await tick();
  assert.equal(queue.running(), 2, 'السقف لم يُملأ');

  void thirdStart.start();
  await tick(20);
  assert.equal(queue.running(), 2, 'تحميل ثالث فوق السقف أثناء تعليق عمليتين');

  // نهاية العمليتين تحرّر المقعدين، فيبدأ الثالث ولا يتجاوز السقف.
  first.resolve('failed');
  second.resolve('failed');
  await tick(40);
  assert.equal(await thirdStart.start(), 'none', 'الموضع الثالث لم يبدأ بعد تحرير المقعدين');
  await tick(40);
  assert.ok(queue.running() <= 2, `تجاوز السقف: ${queue.running()}`);
});


test('مهلة التحميل تنتهي وhandle.attach معلّق: لا تحرير للمقعد ولا نهاية قبل الإرفاق', async () => {
  // مهلة تحميل SDK قصيرة: تنتهي قبل أن يعود الإرفاق الأصلي.
  const harness = createHarness(PLACEMENTS[0], {
    session: createSession({ attachHangs: true }),
    loadTimeoutMs: 20,
  });
  const outcome = harness.run.start();
  await tick(60);
  // التحميل أُحسم فشلاً (مهلة SDK) والإرفاق الأصلي ما زال معلّقاً.
  assert.equal(harness.attaches(), 1, 'الإرفاق لم يبدأ');
  assert.equal(harness.settles.length, 0, 'نهاية قبل انتهاء الإرفاق');
  assert.equal(harness.queue.running(), 1, 'حُرّر مقعد إرفاق معلّق');
  assert.equal(harness.disposes(), 0, 'فُصل المدير قبل انتهاء الإرفاق');

  // إرفاق آخر لا يبدأ فوقه، والسقف لم يُتجاوز.
  const next = harness.queue.prepare('native:after-attach-hang', async () => 'ok');
  await tick(20);
  assert.equal(harness.attaches(), 1, 'إرفاق ثانٍ فوق إرفاق معلّق');

  // انتهاء الإرفاق الأصلي: النهاية، وتحرير المقعد، وتفريغ واحد، ثم يبدأ التالي.
  harness.fake.releaseAttach();
  assert.equal(await outcome, 'none', 'النهاية بعد انتهاء الإرفاق');
  await tick(20);
  assert.equal(harness.queue.running(), 0, 'المقعد لم يُحرَّر بعد انتهاء الإرفاق');
  assert.equal(harness.disposes(), 1, 'التفريغ ليس مرة واحدة');
  assert.equal(await next, 'ok', 'الطابور لم يعد بعد انتهاء الإرفاق');
});

test('إرفاق متأخر بعد الإغلاق: لا عرض ولا احتساب ظهور، وتفريغ واحد', async () => {
  const harness = createHarness(PLACEMENTS[1], {
    session: createSession({ attachHangs: true }),
    loadTimeoutMs: 5_000,
  });
  const outcome = harness.run.start();
  await tick(20);
  assert.equal(harness.attaches(), 1, 'الإرفاق لم يبدأ');

  harness.run.close();
  assert.equal(await outcome, 'none', 'الإغلاق لم يُنهِ انتظار start');
  assert.equal(harness.queue.running(), 1, 'حُرّر مقعد إرفاق معلّق عند الإغلاق');
  assert.equal(harness.disposes(), 0, 'فُصل المدير قبل انتهاء الإرفاق');

  // إرفاق متأخر بعد الإغلاق: لا شريحة تبقى، ولا ظهور يُثبَّت.
  harness.fake.releaseAttach();
  harness.resolveLoad('failed');
  harness.emitImpression();
  await tick(30);
  assert.equal(harness.queue.running(), 0, 'المقعد لم يُحرَّر بعد الإرفاق المتأخر');
  assert.equal(harness.disposes(), 1, 'التفريغ ليس مرة واحدة');
  assert.equal(harness.trackerCalls.confirm, 0, 'ظهور محتسب بعد الإغلاق');
  assert.equal(harness.settles.length, 1, 'نهاية ثانية بعد إرفاق متأخر');
  assert.equal(harness.fake.calls.filter((call) => call === 'detach').length, 1, 'الشريحة لم تُفصل مرة واحدة');
});

for (const placement of PLACEMENTS) {
  test(`${placement.placement}: الظهور المتأخر بعد إغلاق الدورة لا يُحتسب`, async () => {
    const harness = createHarness(placement);
    const outcome = harness.run.start();
    await tick();
    assert.equal(harness.queue.running(), 1, 'المقعد لم يُحجز');

    harness.run.close();
    assert.equal(await outcome, 'none', 'الإغلاق لم يُنهِ الدورة');
    // العملية الأصلية ما زالت جارية: الشريحة ملغاة لا مفصولة، ومقعدها محجوز.
    assert.equal(harness.queue.running(), 1, 'حُرّر مقعد تحميل جارٍ عند الإغلاق');
    assert.equal(harness.disposes(), 0, 'فُصل المدير قبل نهاية التحميل');

    // حدث الظهور المتأخر: لا يُمرَّر ولا يُثبَّت، ولا يمنع نهاية العملية.
    harness.emitImpression();
    await tick();
    assert.equal(harness.trackerCalls.confirm, 0, 'ظهور بعد إغلاق الدورة احتُسب');
    assert.equal(harness.disposes(), 0, 'تفريغ قبل نهاية التحميل');

    // نهاية العملية الأصلية: تفريغ واحد وتحرير مقعد واحد، ولا ظهور بعدها.
    harness.resolveLoad('loaded');
    harness.emitImpression();
    await tick(30);
    assert.equal(harness.queue.running(), 0, 'المقعد لم يُحرَّر بعد نهاية التحميل');
    assert.equal(harness.disposes(), 1, 'التفريغ ليس مرة واحدة');
    assert.equal(harness.trackerCalls.confirm, 0, 'ظهور بعد نهاية العملية احتُسب');
    assert.equal(harness.settles.length, 1, 'نهاية مكررة');
    assert.equal(
      harness.fake.calls.filter((call) => call === 'detach').length,
      1,
      'فصل العنصر ليس مرة واحدة',
    );

    // إغلاق ثانٍ بعد النهاية: لا تفريغ ولا نهاية إضافية.
    harness.run.close();
    await tick(20);
    assert.equal(harness.disposes(), 1, 'تفريغ مكرر عند إغلاق ثانٍ');
    assert.equal(harness.settles.length, 1, 'نهاية ثانية عند إغلاق ثانٍ');
  });

  test(`${placement.placement}: الإيراد يُمرَّر للشريحة النشطة ولا يُمرَّر بعد الإغلاق`, async () => {
    const harness = createHarness(placement);
    const outcome = harness.run.start();
    await tick();
    harness.emitLoaded();
    assert.equal(await outcome, 'shown', 'النجاح لم يُحسم');

    // إعلان نشط معروض: إيراده يُمرَّر (حدث إيراد لا ظهور).
    harness.emitPaid(1_200);
    assert.deepEqual(harness.paid, ['1200'], 'إيراد الإعلان النشط لم يُمرَّر');

    // الإغلاق بفصل العنصر: لا إيراد بعد الآن.
    harness.run.close();
    await tick(20);
    harness.emitPaid(900);
    assert.deepEqual(harness.paid, ['1200'], 'إيراد بعد الإغلاق مُرِّر');
    assert.equal(harness.settles.length, 1, 'نهاية مكررة عند الإغلاق');
  });
}

test('استقلال المواضع: إلغاء موضع لا يمنع ظهور موضع آخر ولا يحتسب ظهوره', async () => {
  const queue = createAdPreloadQueue(2);
  const feed = createHarness(PLACEMENTS[0], { queue });
  const reels = createHarness(PLACEMENTS[1], { queue });
  const feedOutcome = feed.run.start();
  const reelsOutcome = reels.run.start();
  await tick(20);

  feed.run.close();
  assert.equal(await feedOutcome, 'none', 'الإغلاق لم يُنهِ دورة التدفق');
  feed.emitImpression();
  // الموضع الآخر يكمل طريقه ويظهر رغم إلغاء الأول.
  reels.emitLoaded();
  assert.equal(await reelsOutcome, 'shown', 'إلغاء موضع منع ظهور موضع آخر');
  reels.emitImpression();
  await tick();
  assert.equal(feed.trackerCalls.confirm, 0, 'ظهور الموضع الملغى احتُسب');
  assert.equal(reels.trackerCalls.confirm, 1, 'ظهور الموضع الآخر لم يُثبَّت');
  assert.equal(feed.settles.length, 1, 'نهاية غير واحدة للموضع الملغى');
  assert.equal(feed.disposes(), 0, 'فُصل الموضع الملغى قبل نهاية عمليته');
  assert.equal(reels.disposes(), 0, 'فُصل الموضع المعروض');

  // نهاية عملية الموضع الملغى تحرّر مقعده وحده.
  feed.resolveLoad('failed');
  await tick(30);
  assert.equal(queue.running(), 0, 'مقعد بقي محجوزاً بعد نهاية الموضعين');
  assert.equal(feed.disposes(), 1, 'تفريغ الموضع الملغى ليس مرة واحدة');
});

for (const placement of PLACEMENTS) {
  test(`${placement.placement}: تجهيز معلّق + مهلة التجهيز = لا إرفاق ولا مقعد محجوز`, async () => {
    const fake = createSession({ listenerHangs: true });
    const harness = createHarness(placement, {
      session: fake,
      prepareTimeoutMs: 20,
      loadTimeoutMs: 5_000,
    });
    const outcome = harness.run.start();
    await tick(60);
    // تسجيل المستمعات لا يُحسم: التجهيز يُحدّ فلا تبقى الدورة معلّقة.
    assert.equal(await outcome, 'none', 'الدورة لم تنتهِ بمهلة التجهيز');
    assert.equal(harness.settles.length, 1, 'نهاية غير واحدة');
    assert.equal(harness.settles[0].reason, 'deadline', 'سبب النهاية');
    assert.equal(harness.attaches(), 1, 'الإرفاق لم يُحاول');
    assert.equal(
      fake.calls.includes(`attach:${harness.slotKey}`),
      false,
      'طلب SDK بعد مهلة التجهيز',
    );
    assert.equal(harness.queue.running(), 0, 'مقعد الطابور لم يُحرَّر بعد مهلة التجهيز');
    assert.equal(harness.disposes(), 1, 'التفريغ ليس مرة واحدة');

    // تسجيل متأخر بعد المهلة: لا يبدأ إرفاقاً ولا طلباً ولا نهاية ثانية.
    fake.releaseListener();
    await tick(40);
    assert.equal(
      fake.calls.includes(`attach:${harness.slotKey}`),
      false,
      'إرفاق بعد تسجيل متأخر',
    );
    assert.equal(harness.settles.length, 1, 'نهاية ثانية بعد تسجيل متأخر');
    assert.equal(harness.queue.running(), 0, 'مقعد عالق بعد تسجيل متأخر');
  });

  test(`${placement.placement}: إلغاء أثناء تجهيز معلّق = لا إرفاق ولا طلب SDK`, async () => {
    const fake = createSession({ listenerHangs: true });
    const harness = createHarness(placement, {
      session: fake,
      prepareTimeoutMs: 200,
      loadTimeoutMs: 5_000,
    });
    const outcome = harness.run.start();
    await tick(20);
    harness.run.close();
    assert.equal(await outcome, 'none', 'الإغلاق لم يُنهِ الدورة');
    // تسجيل يعود بعد الإلغاء: لا يرفق عنصراً ولا يبدأ طلباً.
    fake.releaseListener();
    await tick(60);
    assert.equal(
      fake.calls.includes(`attach:${harness.slotKey}`),
      false,
      'إرفاق رغم الإلغاء',
    );
    assert.equal(harness.queue.running(), 0, 'مقعد بقي محجوزاً بعد الإلغاء');
    assert.equal(harness.settles.length, 1, 'نهاية مكررة');
    assert.equal(harness.disposes(), 1, 'التفريغ ليس مرة واحدة');
  });

  test(`${placement.placement}: إلغاء أثناء pause معلّق = لا إرفاق`, async () => {
    const fake = createSession({ pauseHangs: true });
    const harness = createHarness(placement, {
      session: fake,
      prepareTimeoutMs: 40,
      loadTimeoutMs: 5_000,
    });
    // إخفاء جارٍ (نافذة/خلفية): الإرفاق ينتظره، والإلغاء يقطعه.
    void harness.manager.pause();
    await tick();
    const outcome = harness.run.start();
    await tick(20);
    harness.run.close();
    assert.equal(await outcome, 'none', 'الإغلاق لم يُنهِ الدورة');
    fake.releasePause();
    await tick(80);
    assert.equal(
      fake.calls.includes(`attach:${harness.slotKey}`),
      false,
      'إرفاق بعد إخفاء متأخر',
    );
    assert.equal(harness.queue.running(), 0, 'مقعد بقي محجوزاً بعد الإخفاء المتأخر');
    assert.equal(harness.settles.length, 1, 'نهاية مكررة');
  });

  test(`${placement.placement}: onAdLoaded بعد الإلغاء لا يعرض`, async () => {
    const harness = createHarness(placement, { loadTimeoutMs: 5_000 });
    const outcome = harness.run.start();
    await tick();
    harness.run.close();
    assert.equal(await outcome, 'none', 'الإغلاق لم يُنهِ الدورة');
    // حدث التحميل المتأخر لا يعرض ولا يحتسب ظهوراً، وينتهي المقعد مرة واحدة.
    harness.emitLoaded();
    await tick(40);
    assert.equal(harness.settles.length, 1, 'نهاية ثانية بعد تحميل متأخر');
    assert.equal(harness.settles[0].outcome, 'none', 'عرض بعد الإلغاء');
    assert.equal(harness.trackerCalls.confirm, 0, 'ظهور بعد الإلغاء');
    assert.equal(harness.queue.running(), 0, 'مقعد عالق بعد تحميل متأخر');
    assert.equal(harness.disposes(), 1, 'التفريغ ليس مرة واحدة');
  });
}

test('عملية SDK قديمة ما زالت تعمل ثم إعلان جديد: تحرير مستقل للمقاعد', async () => {
  const queue = createAdPreloadQueue(1);
  const oldSession = createSession({ attachHangs: true });
  const oldHarness = createHarness(PLACEMENTS[0], {
    queue,
    session: oldSession,
    loadTimeoutMs: 5_000,
  });
  const oldOutcome = oldHarness.run.start();
  await tick(20);
  assert.equal(queue.running(), 1, 'مقعد العملية القديمة لم يُحجز');
  oldHarness.run.close();
  assert.equal(await oldOutcome, 'none', 'الإغلاق لم يُنهِ العملية القديمة');
  assert.equal(queue.running(), 1, 'حُرّر مقعد إرفاق معلّق عند الإغلاق');

  // العملية القديمة ما زالت تعمل: لا تحميل ثانٍ فوقها ولا إرفاق قبله.
  const nextHarness = createHarness(PLACEMENTS[1], {
    queue,
    loadTimeoutMs: 5_000,
  });
  const nextOutcome = nextHarness.run.start();
  await tick(30);
  assert.equal(queue.running(), 1, 'تحميل ثانٍ فوق عملية قديمة');
  assert.equal(nextHarness.attaches(), 0, 'إرفاق ثانٍ فوق عملية قديمة');

  // نهاية العملية القديمة تحرّر مقعدها وحده فيبدأ الجديد.
  oldSession.releaseAttach();
  oldHarness.resolveLoad('failed');
  await tick(40);
  assert.equal(nextHarness.attaches(), 1, 'الموضع التالي لم يبدأ بعد نهاية القديم');
  assert.equal(queue.running(), 1, 'حُرّر مقعد الجديد بنهاية القديمة');

  // الجديد يُحسم بتحميله هو، وتحرير القديم لا يمسّه.
  nextHarness.emitLoaded();
  assert.equal(await nextOutcome, 'shown', 'الإعلان الجديد لم يظهر');
  await tick(20);
  assert.equal(queue.running(), 0, 'مقعد الجديد لم يُحرَّر بعد نهايته');
  assert.equal(nextHarness.disposes(), 0, 'فُصل مدير الإعلان المعروض');
  await nextHarness.run.close();
  await tick(20);
  assert.equal(queue.running(), 0, 'مقعد عالق بعد إغلاق الجديد');
  assert.equal(nextHarness.disposes(), 1, 'تفريغ الإعلان المعروض ليس مرة واحدة');
});

test('استقلال المواضع: إلغاء التدفق لا يمسّ وسم الشعبية', async () => {
  const popularity = createPopularityHarness();
  const feed = createHarness(PLACEMENTS[0]);
  const feedOutcome = feed.run.start();
  const popularityOutcome = popularity.run.start();
  await tick(20);

  feed.run.close();
  feed.emitImpression();
  assert.equal(await feedOutcome, 'none', 'إغلاق التدفق لم يُحسم');
  // وسم الشعبية يكمل طريقه ويظهر رغم إلغاء التدفق.
  popularity.resolveLoad('loaded');
  assert.equal(await popularityOutcome, 'shown', 'إلغاء التدفق منع ظهور الشعبية');
  await tick(20);
  assert.equal(feed.trackerCalls.confirm, 0, 'ظهور موضع ملغى احتُسب');
  assert.equal(popularity.calls.dispose, 0, 'فُصل مدير وسم الشعبية');
  // نهاية عملية التدفق الملغاة تحرّر مقعده وحده.
  feed.resolveLoad('failed');
  await tick(30);
  await popularity.run.close();
  await tick(20);
  assert.equal(popularity.calls.dispose, 1, 'تفريغ الشعبية ليس مرة واحدة');
});

test('وسم الشعبية: التحميل لا يُظهر وnativeAdImpression يُظهره ويُثبِّت الظهور مرة واحدة', async () => {
  const queue = createAdPreloadQueue(2);
  const fake = createSession();
  const manager = createNativeFeedManager({
    feedId: 'aani-popularity-sheet',
    handle: fake.session,
    loadTimeoutMs: 1_000,
  });
  const trackerCalls = { start: 0, confirm: 0, cancel: 0 };
  const tracker = createNativeFeedImpressionTracker({
    reserve: async () => {
      trackerCalls.start += 1;
      return { allowed: true, impressionId: 'local-popularity' };
    },
    confirm: async () => {
      trackerCalls.confirm += 1;
      return true;
    },
    cancel: async () => {
      trackerCalls.cancel += 1;
      return true;
    },
  });
  let impressed = false;
  let state: 'idle' | 'loading' | 'ad' | 'none' = 'loading';
  let renderPending = false;
  let outcome: string | null = null;
  let impressionPending = false;
  let loadOutcome: 'loaded' | 'failed' | null = null;
  let resolveLoad: (outcome: 'loaded' | 'failed') => void = () => undefined;
  const loadPromise = new Promise<'loaded' | 'failed'>((resolve) => {
    resolveLoad = resolve;
  });
  const settleLoad = (next: 'loaded' | 'failed') => {
    if (loadOutcome !== null) return;
    loadOutcome = next;
    resolveLoad(next);
  };
  const applyImpression = () => {
    const decision = adImpressionSettlement({
      status: loadOutcome === null ? 'loading' : loadOutcome,
      impressed,
    });
    if (!decision.confirm) return;
    if (decision.show) {
      impressed = true;
      state = 'ad';
      renderPending = false;
    }
    void tracker.impression();
  };
  const lease: PlacementLease = {
    attach: async () => manager.attach('popularity-slot', null, {
      onImpression: () => {
        const decision = adImpressionSettlement({
          status: loadOutcome === null ? 'loading' : loadOutcome,
          impressed,
        });
        impressionPending = decision.pending;
        applyImpression();
      },
      onFailed: () => {
        impressionPending = false;
        settleLoad('failed');
      },
      onLoadSettled: (next) => {
        settleLoad(next);
        if (next === 'loaded' && impressionPending) {
          impressionPending = false;
          applyImpression();
        }
      },
    }),
    reload: () => manager.reload('popularity-slot'),
    loaded: () => loadPromise,
    dispose: async () => {
      await manager.detach('popularity-slot');
      await tracker.cancel();
    },
    failure: () => manager.failure('popularity-slot'),
  };
  const run = createPlacementRun({
    queue,
    key: 'popularity:slot',
    consent: async () => true,
    acquire: async () => lease,
    reserve: () => tracker.start(),
    cancelReservation: () => tracker.cancel(),
    settle: (next) => {
      outcome = next;
      if (next === 'shown') {
        const settled = adShownSettlement(impressed);
        state = settled.state;
        renderPending = settled.renderPending;
      } else {
        state = 'none';
      }
    },
  });
  const started = run.start();
  await tick(20);
  assert.equal(fake.calls.includes('attach:popularity-slot'), true, 'الإعلان لم يُرفق');
  assert.equal(trackerCalls.start, 1, 'لم يبدأ الحجز المحلي');

  // نجاح التحميل وحده: لا ظهور ولا تأكيد حتى `nativeAdImpression`.
  fake.emit('nativeAdLoaded', {
    feedId: 'aani-popularity-sheet',
    slotKey: 'popularity-slot',
  });
  assert.equal(await started, 'shown');
  assert.equal(outcome, 'shown');
  assert.equal(state, 'loading', 'ظهر الإعلان قبل nativeAdImpression');
  assert.equal(renderPending, true, 'لم تبدأ نافذة الرسم بعد التحميل');
  assert.equal(impressed, false);
  assert.equal(trackerCalls.confirm, 0, 'تأكيد ظهور بلا حدث ظهور');

  // الظهور البصري الموثّق: يُظهر مرة واحدة ويُثبِّت الظهور مرة واحدة.
  fake.emit('nativeAdImpression', {
    feedId: 'aani-popularity-sheet',
    slotKey: 'popularity-slot',
  });
  await tick();
  assert.equal(state, 'ad');
  assert.equal(impressed, true);
  assert.equal(renderPending, false);
  assert.equal(trackerCalls.confirm, 1, 'الظهور الموثّق لم يُثبَّت مرة واحدة');

  // حدث ظهور مكرر: لا تأكيد ثانٍ.
  fake.emit('nativeAdImpression', {
    feedId: 'aani-popularity-sheet',
    slotKey: 'popularity-slot',
  });
  await tick();
  assert.equal(trackerCalls.confirm, 1, 'تأكيد ظهور مكرر');

  // الإغلاق بعد ظهور موثّق: لا تحرير للحجز المؤكد، وفصل العنصر مرة واحدة.
  await run.close();
  await tick(20);
  assert.equal(state, 'ad', 'الإغلاق بعد الظهور غيّر الحالة');
  assert.equal(manager.attached(), 0);
  assert.equal(trackerCalls.cancel, 0, 'تحرير حجز بعد تأكيد الظهور');
});
