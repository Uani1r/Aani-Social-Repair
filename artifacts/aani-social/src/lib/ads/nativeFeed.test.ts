/**
 * اختبار مدير NativeAdFeed المشترك — نقي بلا Capacitor وبلا شبكة.
 *
 * يثبت:
 *  1. الويب أو غياب واجهة الإضافة → `unsupported`، وبلا وحدة → `no_provider`.
 *  2. فشل `create` → `error` بلا مدير ولا إرفاق.
 *  3. مدير واحد لكل تدفق: حصولان متزامنان لا ينشئان مديرين، ويُدمَّر مع
 *     آخر بطاقة فقط.
 *  4. مفتاح شريحة ثابت وفريد: شرائح متعددة تُرفق بمفاتيحها، وتُفصل وحدها.
 *  5. حدث `nativeAdImpression` يُقبل بتدفق الشريحة ومفتاحها فقط؛ الحدث
 *     الناقص أو المخالف أو لشريحة غير مرفقة لا يُحتسب.
 *  6. `nativeAdFailedToLoad` يُبلَّغ لشريحته وحدها (فتُخفى البطاقة ويُحرَّر
 *     حجزها)، و`nativeAdPaid` إيراد فقط.
 *  7. `pause`/`resume` يُمرَّران للإضافة عند وجود شريحة، وبعد التدمير لا شيء.
 *  8. متتبع الحجز: لا تأكيد بلا حدث، ولا تأكيد مرتين، ولا تأكيد بعد التحرير،
 *     وتحرير الحجز بعد وصوله إن أُزيلت البطاقة أثناء الحجز.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  acquireNativeFeedManager,
  createNativeFeedImpressionTracker,
  type NativeFeedApi,
  type NativeFeedManager,
  type NativeFeedReservation,
  type NativeFeedSessionHandle,
} from './nativeFeed';

type Listener = (event: unknown) => void;

function createFakeApi(overrides: { failCreate?: boolean } = {}) {
  const calls: string[] = [];
  const listeners = new Map<string, Listener[]>();
  const listenersRemoved: string[] = [];
  let created = 0;
  let destroyed = 0;

  const handle: NativeFeedSessionHandle = {
    attach(slotKey, element) {
      calls.push(`attach:${slotKey}:${element === null ? 'null' : 'element'}`);
    },
    detach(element) {
      calls.push(`detach:${element === null ? 'null' : 'element'}`);
    },
    async addListener(event, listener) {
      calls.push(`listen:${event}`);
      const list = listeners.get(event) ?? [];
      list.push(listener as Listener);
      listeners.set(event, list);
      return {
        async remove() {
          listenersRemoved.push(event);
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
      destroyed += 1;
      calls.push('destroy');
    },
  };

  const api: NativeFeedApi = {
    async create(options) {
      created += 1;
      calls.push(`create:${options.adId}:${options.feedId}:${String(options.template)}`);
      if (overrides.failCreate) throw new Error('create');
      return handle;
    },
    mediumTemplate: 'Medium',
  };

  return {
    api,
    calls,
    listenersRemoved,
    createCalls: () => created,
    destroyCalls: () => destroyed,
    emit(event: string, payload: unknown) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(payload);
    },
    listenerCount: (event: string) => (listeners.get(event) ?? []).length,
  };
}

const element = { id: 'native-slot' };

/** مدير واحد لتدفق اختباري، مع تنظيف مضمون بعد الاختبار. */
async function withManager(
  feedId: string,
  run: (input: {
    manager: NativeFeedManager;
    fake: ReturnType<typeof createFakeApi>;
  }) => Promise<void>,
  overrides: { failCreate?: boolean } = {},
): Promise<void> {
  const fake = createFakeApi(overrides);
  const acquired = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  try {
    if (!acquired.ok) throw new Error(`manager was not acquired: ${acquired.reason}`);
    await run({ manager: acquired.manager, fake });
  } finally {
    if (acquired.ok) {
      await acquired.manager.destroy();
      acquired.release();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
}

test('على الويب (بلا واجهة إضافة) لا مدير Native: unsupported', async () => {
  const result = await acquireNativeFeedManager({
    api: null,
    unitId: 'ca-app-pub-1/2',
    feedId: 'aani-test-unsupported',
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'unsupported');
});

test('بلا وحدة إعلان: no_provider بلا create', async () => {
  const fake = createFakeApi();
  const result = await acquireNativeFeedManager({
    api: fake.api,
    unitId: '   ',
    feedId: 'aani-test-no-provider',
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'no_provider');
  assert.deepEqual(fake.calls, [], 'طُلب مدير بلا وحدة');
});

test('فشل create يعيد error بلا مدير ولا إرفاق', async () => {
  const fake = createFakeApi({ failCreate: true });
  const result = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId: 'aani-test-create-fails',
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'error');
  assert.equal(fake.createCalls(), 1);
  assert.equal(fake.calls.some((call) => call.startsWith('attach:')), false);
  assert.equal(fake.listenerCount('nativeAdImpression'), 0);
});

test('مدير واحد لكل تدفق: حصولان لا ينشئان مديرين، وتدمير مع آخر بطاقة', async () => {
  const feedId = 'aani-test-single-manager';
  const fake = createFakeApi();
  const first = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  const second = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(
    first.ok && second.ok ? first.manager === second.manager : null,
    true,
    'مديران لتدفق واحد',
  );
  assert.equal(fake.createCalls(), 1, 'أُنشئ مدير لكل بطاقة');

  if (first.ok && second.ok) {
    // إزالة بطاقة واحدة لا تُدمّر المدير المشترك.
    first.release();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    assert.equal(fake.destroyCalls(), 0, 'دُمّر المدير وبطاقة ما زالت تستخدمه');

    second.release();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    assert.equal(fake.destroyCalls(), 1, 'المدير لم يُدمَّر مع آخر بطاقة');
  }
});

test('مفاتيح شرائح فريدة: إرفاق وفصل كل شريحة بمفتاحها', async () => {
  await withManager('aani-test-slots', async ({ manager, fake }) => {
    assert.equal(await manager.attach('slot-a', { id: 'a' }), true);
    assert.equal(await manager.attach('slot-b', { id: 'b' }), true);
    assert.equal(manager.attached(), 2);
    assert.ok(fake.calls.includes('attach:slot-a:element'));
    assert.ok(fake.calls.includes('attach:slot-b:element'));

    await manager.detach('slot-a');
    assert.equal(manager.attached(), 1, 'فُصلت شريحة أخرى');

    await manager.detach('slot-b');
    assert.equal(manager.attached(), 0);
  });
});

test('حدث الظهور: التدفق والشريحة معاً فقط، ولا حدث لشريحة غير مرفقة', async () => {
  await withManager('aani-test-impression', async ({ manager, fake }) => {
    const impressions: string[] = [];
    const failures: string[] = [];
    await manager.attach('slot-a', { id: 'a' }, {
      onImpression: (event) => impressions.push(`${event.feedId}:${event.slotKey}`),
      onFailed: () => failures.push('slot-a'),
    });
    await manager.attach('slot-b', { id: 'b' }, {
      onImpression: (event) => impressions.push(`${event.feedId}:${event.slotKey}`),
    });
    assert.equal(fake.listenerCount('nativeAdImpression'), 1, 'مستمع واحد لكل مدير');

    // حدث ناقص الهوية أو لتدفق آخر أو لشريحة غير مرفقة: لا يُحتسب.
    fake.emit('nativeAdImpression', { slotKey: 'slot-a' });
    fake.emit('nativeAdImpression', { feedId: 'aani-test-impression' });
    fake.emit('nativeAdImpression', { feedId: 'aani-other', slotKey: 'slot-a' });
    fake.emit('nativeAdImpression', {
      feedId: 'aani-test-impression',
      slotKey: 'slot-missing',
    });
    assert.deepEqual(impressions, []);

    fake.emit('nativeAdImpression', {
      feedId: 'aani-test-impression',
      slotKey: 'slot-b',
    });
    assert.deepEqual(impressions, ['aani-test-impression:slot-b']);
    assert.deepEqual(failures, [], 'فشل بلا فشل تحميل');
  });
});

test('فشل التحميل والدفع: كل حدث لشريحته وحدها', async () => {
  await withManager('aani-test-failed', async ({ manager, fake }) => {
    const failed: string[] = [];
    const paid: string[] = [];
    await manager.attach('slot-a', { id: 'a' }, {
      onFailed: () => failed.push('slot-a'),
      onPaid: (event) => paid.push(`${event.valueMicros ?? 0}`),
    });
    await manager.attach('slot-b', { id: 'b' }, {
      onFailed: () => failed.push('slot-b'),
    });
    assert.equal(fake.listenerCount('nativeAdFailedToLoad'), 1, 'مستمعان لفشل التحميل');

    fake.emit('nativeAdFailedToLoad', {
      feedId: 'aani-test-failed',
      slotKey: 'slot-b',
    });
    assert.deepEqual(failed, ['slot-b'], 'فشل شريحة أُبلغ عن شريحة أخرى');

    fake.emit('nativeAdFailedToLoad', {
      feedId: 'aani-other',
      slotKey: 'slot-a',
    });
    fake.emit('nativeAdFailedToLoad', { slotKey: 'slot-a' });
    assert.deepEqual(failed, ['slot-b'], 'فشل بلا هوية أو لتدفق آخر');

    fake.emit('nativeAdFailedToLoad', {
      feedId: 'aani-test-failed',
      slotKey: 'slot-a',
    });
    assert.deepEqual(failed, ['slot-b', 'slot-a']);

    // الدفع إيراد فقط: لا يظهر ظهوراً ولا فشلاً.
    fake.emit('nativeAdPaid', {
      feedId: 'aani-test-failed',
      slotKey: 'slot-a',
      valueMicros: 1200,
    });
    assert.deepEqual(paid, ['1200']);
    assert.deepEqual(failed, ['slot-b', 'slot-a'], 'الدفع عُدّ فشلاً');
  });
});

test('pause/resume عند النوافذ المغطية: مع شريحة فقط، وبعد التدمير لا شيء', async () => {
  await withManager('aani-test-pause', async ({ manager, fake }) => {
    // بلا شريحة مرفقة: لا إيقاف ولا استئناف (لا إعلان معروض).
    await manager.pause();
    manager.resume();
    assert.equal(fake.calls.includes('pause'), false);
    assert.equal(fake.calls.includes('resume'), false);

    await manager.attach('slot-a', { id: 'a' });
    await manager.pause();
    manager.resume();
    assert.equal(fake.calls.filter((call) => call === 'pause').length, 1);
    assert.equal(fake.calls.filter((call) => call === 'resume').length, 1);

    await manager.destroy();
    await manager.pause();
    manager.resume();
    assert.equal(fake.calls.filter((call) => call === 'pause').length, 1, 'إيقاف بعد التدمير');
    assert.equal(fake.calls.filter((call) => call === 'resume').length, 1, 'استئناف بعد التدمير');
  });
});

test('التدمير: إزالة المستمعين مرة واحدة، والأحداث المتأخرة لا تُبلَّغ', async () => {
  await withManager('aani-test-destroy', async ({ manager, fake }) => {
    const impressions: string[] = [];
    await manager.attach('slot-a', { id: 'a' }, {
      onImpression: (event) => impressions.push(String(event.slotKey)),
    });
    await manager.destroy();
    await manager.destroy();

    assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر');
    assert.deepEqual(
      fake.listenersRemoved,
      ['nativeAdImpression', 'nativeAdFailedToLoad', 'nativeAdPaid'],
      'مستمع لم يُزل أو أُزيل مرتين',
    );

    fake.emit('nativeAdImpression', {
      feedId: 'aani-test-destroy',
      slotKey: 'slot-a',
    });
    assert.deepEqual(impressions, [], 'حدث بعد التدمير');
    assert.equal(await manager.attach('slot-b', { id: 'b' }), false, 'إرفاق بعد التدمير');
  });
});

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
  assert.deepEqual(fakes.calls, ['reserve'], 'تأكيد قبل حدث الظهور');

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
  await tracker.cancel();
  await tracker.cancel();
  assert.deepEqual(fakes.calls, ['reserve', 'cancel:imp-1']);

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

  const first = tracker.start();
  const second = tracker.start();
  assert.equal(first, second, 'حجزان متزامنان لنفس البطاقة');
  assert.deepEqual(calls, ['reserve']);

  // أُزيلت البطاقة قبل وصول الحجز: لا إنشاء ولا تأكيد، ويُحرَّر عند وصوله.
  await tracker.cancel();
  assert.deepEqual(calls, ['reserve']);

  settle?.(ALLOWED);
  assert.deepEqual(await first, ALLOWED);
  assert.deepEqual(await second, ALLOWED);
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1']);

  await tracker.impression();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1']);
  assert.equal(tracker.confirmed(), false);
});
