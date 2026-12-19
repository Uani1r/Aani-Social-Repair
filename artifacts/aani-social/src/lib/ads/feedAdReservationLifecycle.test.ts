/**
 * دورة حجز الظهور مع التجهيز المسبق — اختبار سلوكي نقي (بلا SDK ولا شبكة).
 *
 * يثبت:
 *  1. تجديد الحجز قبل انتهاء صلاحيته (دقيقتان) أثناء انتظار المستخدم أطول من
 *     دقيقتين، ثم تأكيد خادمي صالح مرة واحدة عند حدث الظهور.
 *  2. تجديد الحجز المنتهي عند الظهور إن تعذّر التجديد المؤقّت (خلفية)، وتأكيد
 *     صالح مرة واحدة؛ ورفض التجديد = لا تأكيد بلا حجز صالح.
 *  3. عدم تأكيد إعلان بحجز منتهٍ بلا تجديد.
 *  4. عدم بدء حجز لفتحة تنتظر مقعد الطابور (ثلاث فتحات وسقف 2).
 *  5. تحرير الحجز عند الإلغاء والفشل والإغلاق بلا تكرار.
 *  6. عدم تكرار الحجز أو التحميل أو التأكيد.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AD_RESERVATION_RENEW_BEFORE_MS,
  createNativeFeedImpressionTracker,
  type NativeFeedLoadOutcome,
  type NativeFeedReservation,
} from './nativeFeed';
import { createPlacementRun, type PlacementLease } from './placementRun';
import { createAdPreloadQueue, type AdPreloadQueue } from './preload';
import { AD_RESERVATION_TTL_MS } from './types';

const tick = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function manualTimer() {
  const pending = new Map<number, { run: () => void; ms: number }>();
  let seq = 0;
  return {
    timer: {
      set(run: () => void, ms: number) {
        seq += 1;
        pending.set(seq, { run, ms });
        return seq;
      },
      clear(handle: unknown) {
        pending.delete(handle as number);
      },
    },
    fireAll() {
      const queued = [...pending.values()];
      pending.clear();
      for (const entry of queued) entry.run();
    },
    count: () => pending.size,
    delay: () => [...pending.values()][0]?.ms ?? 0,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function makeLease(tag: string, log: {
  attach: string[];
  reload: string[];
  dispose: string[];
}) {
  let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
  const loaded = new Promise<NativeFeedLoadOutcome>((resolve) => {
    resolveLoad = resolve;
  });
  const lease: PlacementLease = {
    async attach() {
      log.attach.push(tag);
      return true;
    },
    async reload() {
      log.reload.push(tag);
      return true;
    },
    loaded: () => loaded,
    async dispose() {
      log.dispose.push(tag);
    },
  };
  return { lease, resolveLoad };
}

test('انتظار أطول من دقيقتين مع تجديد مؤقّت: تأكيد خادمي صالح مرة واحدة', async () => {
  const calls: string[] = [];
  let nextId = 0;
  let now = 10_000;
  const timers = manualTimer();
  const tracker = createNativeFeedImpressionTracker({
    reserve: async () => {
      calls.push('reserve');
      nextId += 1;
      return { allowed: true, impressionId: `imp-${nextId}` };
    },
    confirm: async (impressionId) => {
      calls.push(`confirm:${impressionId}`);
      return true;
    },
    cancel: async (impressionId) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
    now: () => now,
    timer: timers.timer,
    renewOnImpression: true,
  });

  assert.deepEqual(await tracker.start(), { allowed: true, impressionId: 'imp-1' });
  assert.deepEqual(calls, ['reserve']);
  assert.equal(timers.count(), 1, 'لم يُجدَّل مؤقّت التجديد');
  const delay = timers.delay();
  assert.ok(delay > 0 && delay < AD_RESERVATION_TTL_MS, 'مؤقّت التجديد ليس قبل الانتهاء');
  assert.equal(
    AD_RESERVATION_TTL_MS - delay,
    Math.min(AD_RESERVATION_RENEW_BEFORE_MS, Math.floor(AD_RESERVATION_TTL_MS / 2)),
    'هامش التجديد غير متوقع',
  );

  // قبل انتهاء الحجز (دقيقتان): التجديد يحرّر القديم ويحجز جديداً.
  now += delay;
  timers.fireAll();
  await tick(20);
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1', 'reserve'], 'التجديد لم يحرّر ثم يحجز');
  assert.equal(timers.count(), 1, 'لم يُجدَّل مؤقّت التجديد بعد التجديد');

  // مضى أطول من دقيقتين على التجهيز الأول، لكن الحجز الجديد صالح.
  now += 60_000;
  await tracker.impression();
  assert.deepEqual(
    calls,
    ['reserve', 'cancel:imp-1', 'reserve', 'confirm:imp-2'],
    'تأكيد خادمي صالح مرة واحدة بعد انتظار أطول من دقيقتين',
  );
  assert.equal(tracker.confirmed(), true);
  assert.equal(timers.count(), 0, 'مؤقّت التجديد لم يُلغَ بعد التأكيد');

  // تكرار حدث الظهور والإلغاء بعد التأكيد لا يضيفان حجزاً/تأكيداً/تحريراً.
  await tracker.impression();
  await tracker.cancel();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1', 'reserve', 'confirm:imp-2']);
});

test('تأخر المؤقّت (خلفية) والحجز منتهٍ: تجديد عند الظهور ثم تأكيد صالح مرة واحدة', async () => {
  const calls: string[] = [];
  let nextId = 0;
  let now = 20_000;
  const timers = manualTimer();
  const tracker = createNativeFeedImpressionTracker({
    reserve: async () => {
      calls.push('reserve');
      nextId += 1;
      return { allowed: true, impressionId: `imp-${nextId}` };
    },
    confirm: async (impressionId) => {
      calls.push(`confirm:${impressionId}`);
      return true;
    },
    cancel: async (impressionId) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
    now: () => now,
    timer: timers.timer,
    renewOnImpression: true,
  });
  await tracker.start();
  // لم ينفّذ المؤقّت في الخلفية: انتهت صلاحية الحجز الأول.
  now += AD_RESERVATION_TTL_MS + 1;
  await tracker.impression();
  assert.deepEqual(
    calls,
    ['reserve', 'cancel:imp-1', 'reserve', 'confirm:imp-2'],
    'لم يُجدَّد الحجز المنتهي ثم يُؤكَّد',
  );
  assert.equal(tracker.confirmed(), true);
  assert.equal(timers.count(), 0);
});

test('حجز منتهٍ بلا تجديد: لا تأكيد خادمي ولا ظهور محتسب', async () => {
  const calls: string[] = [];
  let now = 30_000;
  const tracker = createNativeFeedImpressionTracker({
    reserve: async () => {
      calls.push('reserve');
      return { allowed: true, impressionId: 'imp-expired' };
    },
    confirm: async (impressionId) => {
      calls.push(`confirm:${impressionId}`);
      return true;
    },
    cancel: async (impressionId) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
    now: () => now,
  });
  await tracker.start();
  now += AD_RESERVATION_TTL_MS;
  await tracker.impression();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-expired'], 'تأكيد بعد انتهاء الحجز');
  assert.equal(tracker.confirmed(), false);
  await tracker.impression();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-expired'], 'تأكيد بعد تحرير الحجز');
});

test('رفض التجديد: لا تأكيد بلا حجز صالح', async () => {
  const calls: string[] = [];
  let nextId = 0;
  let now = 40_000;
  const timers = manualTimer();
  const tracker = createNativeFeedImpressionTracker({
    reserve: async () => {
      calls.push('reserve');
      nextId += 1;
      return nextId === 1
        ? { allowed: true as const, impressionId: 'imp-1' }
        : { allowed: false as const, reason: 'daily_cap' };
    },
    confirm: async (impressionId) => {
      calls.push(`confirm:${impressionId}`);
      return true;
    },
    cancel: async (impressionId) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
    now: () => now,
    timer: timers.timer,
    renewOnImpression: true,
  });
  await tracker.start();
  now += timers.delay();
  timers.fireAll();
  await tick(20);
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1', 'reserve'], 'التجديد المرفوض');
  now += 60_000;
  await tracker.impression();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1', 'reserve'], 'تأكيد بلا حجز صالح');
  assert.equal(tracker.confirmed(), false);
  await tracker.cancel();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1', 'reserve'], 'تحرير حجز مرفوض');
});

test('إلغاء أثناء التجديد: يُحرَّر الحجز الجديد ولا تأكيد بعده', async () => {
  const calls: string[] = [];
  let nextId = 0;
  let now = 50_000;
  let releaseSecond: ((value: NativeFeedReservation) => void) | null = null;
  const timers = manualTimer();
  const tracker = createNativeFeedImpressionTracker({
    reserve: () => {
      calls.push('reserve');
      nextId += 1;
      if (nextId === 1) {
        return Promise.resolve({ allowed: true as const, impressionId: 'imp-1' });
      }
      return new Promise<NativeFeedReservation>((resolve) => {
        releaseSecond = resolve;
      });
    },
    confirm: async (impressionId) => {
      calls.push(`confirm:${impressionId}`);
      return true;
    },
    cancel: async (impressionId) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
    now: () => now,
    timer: timers.timer,
    renewOnImpression: true,
  });
  await tracker.start();
  now += timers.delay();
  timers.fireAll();
  await tick(20);
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1', 'reserve'], 'لم يبدأ التجديد');
  await tracker.cancel();
  releaseSecond?.({ allowed: true, impressionId: 'imp-2' });
  await tick(20);
  assert.deepEqual(
    calls,
    ['reserve', 'cancel:imp-1', 'reserve', 'cancel:imp-2'],
    'الحجز الجديد لم يُحرَّر عند الإلغاء',
  );
  await tracker.impression();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1', 'reserve', 'cancel:imp-2']);
  assert.equal(tracker.confirmed(), false);
  assert.equal(timers.count(), 0);
});

test('طابور التجهيز: ثلاث فتحات، الثالثة تنتظر (سقف 2) بلا حجز', async () => {
  const queue: AdPreloadQueue = createAdPreloadQueue(2);
  const seatReleases: Array<() => void> = [];
  const hold = (key: string) => queue.prepare(key, () => new Promise<void>((resolve) => {
    seatReleases.push(resolve);
  }));
  void hold('hold-a');
  void hold('hold-b');
  await tick();
  assert.equal(queue.running(), 2, 'المقعدان لم يُحجَزا');

  const log = { attach: [] as string[], reload: [] as string[], dispose: [] as string[] };
  const reserves: string[] = [];
  const acquires: string[] = [];
  const loads: Array<() => void> = [];
  const makeRun = (key: string) => {
    const { lease, resolveLoad } = makeLease(key, log);
    loads.push(() => resolveLoad('loaded'));
    const run = createPlacementRun({
      queue,
      key,
      timer: manualTimer().timer,
      consent: async () => true,
      acquire: async () => {
        acquires.push(key);
        return lease;
      },
      reserve: async () => {
        reserves.push(key);
        return { allowed: true, impressionId: `imp-${key}` };
      },
      settle: () => undefined,
    });
    return run;
  };
  const runs = [makeRun('one'), makeRun('two'), makeRun('three')];
  const outcomes = runs.map((run) => run.start());
  await tick(20);

  assert.equal(queue.running(), 2, 'السقف تجاوز 2');
  assert.deepEqual(reserves, [], 'فتحة تنتظر مقعد الطابور استهلكت حجزاً');
  assert.deepEqual(log.attach, [], 'إرفاق قبل مقعد الطابور');
  assert.equal(acquires.length, 3, 'تهيئة المدير المشترك للفتحات');

  // مقعد واحد يُحرَّر: فتحة واحدة فقط تبدأ الحجز والإرفاق.
  seatReleases.shift()?.();
  await tick(20);
  assert.equal(queue.running(), 2, 'السقف تجاوز 2 بعد تحرير مقعد');
  assert.deepEqual(reserves, ['one'], 'أكثر من فتحة حجزت بعد مقعد واحد');
  assert.deepEqual(log.attach, ['one'], 'أكثر من فتحة أرفقت');

  // المقعد الثاني يُحرَّر: الفتحة الثانية تحجز، والثالثة ما زالت تنتظر بلا حجز.
  seatReleases.shift()?.();
  await tick(20);
  assert.equal(queue.running(), 2, 'السقف تجاوز 2 بعد تحرير المقعدين');
  assert.deepEqual(reserves, ['one', 'two'], 'الفتحة الثالثة حجزت قبل مقعدها');
  assert.deepEqual(log.attach, ['one', 'two'], 'إرفاق لفتحة تنتظر');

  // انتهاء تحميل الأولى يحرّر مقعدها: الثالثة تبدأ حجزها الآن فقط.
  loads[0]?.();
  await tick(20);
  assert.equal(queue.running(), 2, 'السقف تجاوز 2 بعد بدء الثالثة');
  assert.deepEqual(reserves, ['one', 'two', 'three'], 'الفتحة الثالثة لم تبدأ بعد المقعد');
  assert.deepEqual(log.attach, ['one', 'two', 'three']);
  assert.equal(await outcomes[0], 'shown');

  loads[1]?.();
  loads[2]?.();
  await tick(20);
  assert.equal(await outcomes[1], 'shown');
  assert.equal(await outcomes[2], 'shown');
  for (const run of runs) await run.close();
  await tick(20);
  assert.equal(queue.running(), 0, 'مقعد عالق بعد إغلاق الجميع');
  assert.equal(queue.size(), 0, 'مهام عالقة في الطابور');
  assert.deepEqual(reserves, ['one', 'two', 'three'], 'حجز مكرر');
  assert.deepEqual(log.reload, ['one', 'two', 'three'], 'تحميل مكرر');
});
