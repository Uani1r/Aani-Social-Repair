/**
 * اختبار دورة حياة NativeAdFeed — نقي بلا Capacitor وبلا شبكة.
 *
 * يثبت:
 *  1. الويب أو غياب واجهة الإضافة → `unsupported` بلا عنصر فارغ.
 *  2. بلا وحدة إعلان → `no_provider` بلا `create`.
 *  3. فشل `create` (لا مخزون/حجب/شبكة) → `error` بلا إعلان.
 *  4. النجاح: `create` بوحدة الموضع وقالب Medium، ثم `attach` بمفتاح ثابت،
 *     و`destroy` مرة واحدة: detach ثم إزالة المستمعين ثم destroy.
 *  5. `pause`/`resume` يُمرَّران للإضافة (إخفاء أثناء الغلاف).
 *  6. فشل `attach` يُدمّر الجلسة ويعيد `error` ويُزيل المستمعين.
 *  7. حدث الظهور الموثّق `nativeAdImpression` وحده يُرصد، وحدث شريحة أخرى
 *     لا يؤكد هذه الشريحة، و`nativeAdPaid` حدث إيراد لا ظهور.
 *  8. متتبع الحجز: لا تأكيد بلا حدث، ولا تأكيد مرتين، ولا تحرير بعد تأكيد،
 *     ولا إعلان إذا رُفض الحجز (السقف اليومي).
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createNativeFeedImpressionTracker,
  openNativeFeed,
  type NativeFeedApi,
  type NativeFeedImpressionEvent,
  type NativeFeedReservation,
  type NativeFeedSessionHandle,
} from './nativeFeed';

type Listener = (event: unknown) => void;

function createFakeApi(overrides: { failCreate?: boolean; failAttach?: boolean } = {}) {
  const calls: string[] = [];
  const listeners = new Map<string, Listener>();
  const removed: string[] = [];

  const handle: NativeFeedSessionHandle = {
    attach(slotKey, element) {
      calls.push(`attach:${slotKey}:${element === null ? 'null' : 'element'}`);
      if (overrides.failAttach) throw new Error('attach');
    },
    detach(element) {
      calls.push(`detach:${element === null ? 'null' : 'element'}`);
    },
    async addListener(event, listener) {
      calls.push(`listen:${event}`);
      listeners.set(event, listener as unknown as Listener);
      return {
        async remove() {
          removed.push(event);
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
    async destroy() {
      calls.push('destroy');
    },
  };

  const api: NativeFeedApi = {
    async create(options) {
      calls.push(`create:${options.adId}:${options.feedId}:${String(options.template)}`);
      if (overrides.failCreate) throw new Error('create');
      return handle;
    },
    mediumTemplate: 'Medium',
  };

  return {
    api,
    calls,
    removed,
    emit(event: string, payload: { valueMicros?: number; feedId?: string; slotKey?: string }) {
      listeners.get(event)?.(payload);
    },
  };
}

const element = { id: 'native-slot' };

const ALLOWED: NativeFeedReservation = { allowed: true, impressionId: 'imp-1' };

function createReservationFakes(reservation: NativeFeedReservation = ALLOWED) {
  const calls: string[] = [];
  let confirmResult = true;
  return {
    calls,
    deps: {
      reserve: async () => {
        calls.push('reserve');
        return reservation;
      },
      confirm: async (impressionId: string) => {
        calls.push(`confirm:${impressionId}`);
        return confirmResult;
      },
      cancel: async (impressionId: string) => {
        calls.push(`cancel:${impressionId}`);
        return true;
      },
    },
    failConfirm(value: boolean) {
      confirmResult = value;
    },
  };
}

test('على الويب (بلا واجهة إضافة) لا إعلان Native: unsupported', async () => {
  const result = await openNativeFeed({
    api: null,
    unitId: 'ca-app-pub-1/2',
    feedId: 'aani-home_feed',
    slotKey: 'aani-home_feed-slot',
    element,
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'unsupported');
});

test('بلا وحدة إعلان: no_provider بلا create', async () => {
  const fake = createFakeApi();
  const result = await openNativeFeed({
    api: fake.api,
    unitId: '   ',
    feedId: 'aani-home_feed',
    slotKey: 'aani-home_feed-slot',
    element,
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'no_provider');
  assert.deepEqual(fake.calls, [], 'طُلب إعلان بلا وحدة');
});

test('فشل create (لا مخزون/حجب) يعيد error بلا جلسة', async () => {
  const fake = createFakeApi({ failCreate: true });
  const result = await openNativeFeed({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId: 'aani-home_feed',
    slotKey: 'aani-home_feed-slot',
    element,
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'error');
  assert.equal(fake.calls.some((call) => call.startsWith('attach:')), false, 'أُرفق إعلان فاشل');
});

test('النجاح: Medium بوحدة الموضع، attach بمفتاح ثابت، وتدمير كامل مرة واحدة', async () => {
  const fake = createFakeApi();
  const paid: number[] = [];
  const result = await openNativeFeed({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId: 'aani-home_feed',
    slotKey: 'aani-home_feed-slot',
    element,
    onPaid: (event) => {
      if (typeof event.valueMicros === 'number') paid.push(event.valueMicros);
    },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(fake.calls, [
    'create:ca-app-pub-1/2:aani-home_feed:Medium',
    'listen:nativeAdPaid',
    'attach:aani-home_feed-slot:element',
  ]);

  if (!result.ok) return;
  fake.emit('nativeAdPaid', { valueMicros: 1200 });
  assert.deepEqual(paid, [1200], 'حدث الدفع لم يُرصد');
  await result.session.pause();
  result.session.resume();
  assert.ok(fake.calls.includes('pause'));
  assert.ok(fake.calls.includes('resume'));

  await result.session.destroy();
  assert.deepEqual(fake.removed, ['nativeAdPaid'], 'مستمع الدفع لم يُزل');
  assert.ok(fake.calls.includes('detach:element'), 'detach لم يُستدع قبل التدمير');
  assert.ok(fake.calls.includes('destroy'), 'destroy لم يُستدع');

  // إعادة التدمير لا تكرر detach/remove/destroy (إزالة مكوّن مرتين).
  const before = fake.calls.length;
  await result.session.destroy();
  assert.equal(fake.calls.length, before, 'تدمير مكرر');
});

test('فشل attach يدمّر الجلسة ويعيد error ويُزيل المستمعين', async () => {
  const fake = createFakeApi({ failAttach: true });
  const result = await openNativeFeed({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId: 'aani-home_feed',
    slotKey: 'aani-home_feed-slot',
    element,
    // المكوّن يرصد الحدثين؛ فشل الإرفاق يجب أن يزيل مستمعيهما.
    onPaid: () => undefined,
    onImpression: () => undefined,
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'error');
  assert.deepEqual(
    [...fake.removed].sort(),
    ['nativeAdImpression', 'nativeAdPaid'],
    'مستمع بقي بعد فشل الإرفاق',
  );
  assert.ok(fake.calls.includes('destroy'), 'الجلسة لم تُدمَّر بعد فشل الإرفاق');
});

test('حدث الظهور يجب أن يحمل التدفق والشريحة الصحيحين', async () => {
  const fake = createFakeApi();
  const impressions: NativeFeedImpressionEvent[] = [];
  const result = await openNativeFeed({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId: 'aani-home_feed',
    slotKey: 'aani-home_feed-slot',
    element,
    onImpression: (event) => impressions.push(event),
  });
  assert.equal(result.ok, true);
  assert.ok(fake.calls.includes('listen:nativeAdImpression'));

  // حدث بلا شريحة أو بلا تدفق: غير موثوق فلا يُحتسب.
  fake.emit('nativeAdImpression', { feedId: 'aani-home_feed' });
  fake.emit('nativeAdImpression', { slotKey: 'aani-home_feed-slot' });
  assert.deepEqual(impressions, []);

  // تدفق آخر أو شريحة أخرى: لا يُحتسب لهذه البطاقة.
  fake.emit('nativeAdImpression', {
    feedId: 'aani-reels',
    slotKey: 'aani-home_feed-slot',
  });
  fake.emit('nativeAdImpression', {
    feedId: 'aani-home_feed',
    slotKey: 'aani-home_feed-slot-2',
  });
  assert.deepEqual(impressions, []);

  // التدفق والشريحة الصحيحان: ظهور واحد.
  fake.emit('nativeAdImpression', {
    feedId: 'aani-home_feed',
    slotKey: 'aani-home_feed-slot',
  });
  assert.deepEqual(impressions, [
    { feedId: 'aani-home_feed', slotKey: 'aani-home_feed-slot' },
  ]);

  // حدث الدفع ليس حدث ظهور: لا يزيد عدّ الظهور ولا يستدعيه.
  fake.emit('nativeAdPaid', { valueMicros: 900 });
  assert.equal(impressions.length, 1, 'الدفع عُدّ ظهوراً');
  assert.deepEqual(fake.removed, []);
});

test('المتتبع: لا تأكيد بلا حجز مسموح، وتكرار حدث الظهور يؤكد مرة واحدة', async () => {
  const denied = createReservationFakes({ allowed: false, reason: 'daily_cap' });
  const deniedTracker = createNativeFeedImpressionTracker(denied.deps);
  assert.deepEqual(await deniedTracker.start(), { allowed: false, reason: 'daily_cap' });
  await deniedTracker.impression();
  await deniedTracker.cancel();
  assert.deepEqual(denied.calls, ['reserve'], 'تأكيد أو تحرير بلا حجز');

  const fakes = createReservationFakes();
  const tracker = createNativeFeedImpressionTracker(fakes.deps);
  assert.deepEqual(await tracker.start(), ALLOWED);
  assert.equal(tracker.confirmed(), false);
  // لا تأكيد عند الحجز ولا عند الإنشاء أو الإرفاق: الحدث وحده يؤكد.
  assert.deepEqual(fakes.calls, ['reserve']);

  await tracker.impression();
  await tracker.impression();
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1']);
  assert.equal(tracker.confirmed(), true);

  // بعد التأكيد لا تحرير: الصف صار ظهوراً محتسباً.
  await tracker.cancel();
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1']);
});

test('المتتبع: تحرير الحجز عند الفشل أو الإزالة، ولا تأكيد بعد التحرير', async () => {
  const fakes = createReservationFakes();
  const tracker = createNativeFeedImpressionTracker(fakes.deps);
  await tracker.start();
  // إزالة البطاقة قبل الظهور: تحرير واحد فقط.
  await tracker.cancel();
  await tracker.cancel();
  assert.deepEqual(fakes.calls, ['reserve', 'cancel:imp-1']);
  // حدث ظهور متأخر بعد التحرير لا يمنح ظهوراً.
  await tracker.impression();
  assert.deepEqual(fakes.calls, ['reserve', 'cancel:imp-1']);
  assert.equal(tracker.confirmed(), false);
});

test('المتتبع: فشل تأكيد الشبكة لا يعلن ظهوراً ولا يعيد المحاولة', async () => {
  const fakes = createReservationFakes();
  fakes.failConfirm(false);
  const tracker = createNativeFeedImpressionTracker(fakes.deps);
  await tracker.start();
  await tracker.impression();
  await tracker.impression();
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1']);
  assert.equal(tracker.confirmed(), false);
  // بقاء الحجز بلا تأكيد يعني انتهاءه بمدته دقيقتين في الخادم.
  await tracker.cancel();
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1', 'cancel:imp-1']);
});


test('الإزالة أثناء الحجز: تحرير بعد وصوله، ولا تأكيد بعده', async () => {
  const calls: string[] = [];
  let settle: ((value: NativeFeedReservation) => void) | undefined;
  const tracker = createNativeFeedImpressionTracker({
    reserve: () => {
      calls.push('reserve');
      return new Promise<NativeFeedReservation>((resolve) => {
        settle = resolve;
      });
    },
    confirm: async (impressionId: string) => {
      calls.push(`confirm:${impressionId}`);
      return true;
    },
    cancel: async (impressionId: string) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
  });

  // طلبان متزامنان لا يكرران الحجز.
  const first = tracker.start();
  const second = tracker.start();
  assert.equal(first, second, 'حجزان متزامنان لنفس البطاقة');
  assert.deepEqual(calls, ['reserve']);

  // أُزيلت البطاقة قبل وصول الحجز: لا إنشاء ولا تأكيد، ويُحرَّر عند وصوله.
  await tracker.cancel();
  assert.equal(tracker.confirmed(), false);
  assert.deepEqual(calls, ['reserve']);

  settle?.(ALLOWED);
  assert.deepEqual(await first, ALLOWED);
  assert.deepEqual(await second, ALLOWED);
  // التحرير وقع بعد وصول الحجز، مرة واحدة.
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1']);

  // حدث ظهور متأخر بعد الإزالة: لا تأكيد.
  await tracker.impression();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1']);
  assert.equal(tracker.confirmed(), false);
});
