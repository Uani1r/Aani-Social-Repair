/**
 * اختبار دورة حياة NativeAdFeed — نقي بلا Capacitor وبلا شبكة.
 *
 * يثبت:
 *  1. الويب أو غياب واجهة الإضافة → `unsupported` بلا عنصر فارغ.
 *  2. بلا وحدة إعلان → `no_provider` بلا `create`.
 *  3. فشل `create` (لا مخزون/حجب/شبكة) → `error` بلا إعلان.
 *  4. النجاح: `create` بوحدة الموضع وقالب Medium، ثم `attach` بمفتاح ثابت،
 *     و`destroy` مرة واحدة: detach ثم إزالة مستمع الدفع ثم destroy.
 *  5. `pause`/`resume` يُمرَّران للإضافة (إخفاء أثناء الغلاف).
 *  6. فشل `attach` يُدمّر الجلسة ويعيد `error`.
 *  7. حدث دفع SDK يُمرَّر للرصد فقط، ولا يمنح شيئاً بذاته.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  openNativeFeed,
  type NativeFeedApi,
  type NativeFeedSessionHandle,
} from './nativeFeed';

function createFakeApi(overrides: { failCreate?: boolean; failAttach?: boolean } = {}) {
  const calls: string[] = [];
  let paidListener: ((event: { valueMicros?: number }) => void) | null = null;
  let removed = 0;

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
      paidListener = listener;
      return {
        async remove() {
          removed += 1;
          calls.push('remove-paid');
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
    removed: () => removed,
    emitPaid(event: { valueMicros?: number }) {
      paidListener?.(event);
    },
  };
}

const element = { id: 'native-slot' };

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
    'listen:adPaid',
    'attach:aani-home_feed-slot:element',
  ]);

  if (!result.ok) return;
  fake.emitPaid({ valueMicros: 1200 });
  assert.deepEqual(paid, [1200], 'حدث الدفع لم يُرصد');
  await result.session.pause();
  result.session.resume();
  assert.ok(fake.calls.includes('pause'));
  assert.ok(fake.calls.includes('resume'));

  await result.session.destroy();
  assert.equal(fake.removed(), 1, 'مستمع الدفع لم يُزل');
  assert.ok(fake.calls.includes('detach:element'), 'detach لم يُستدع قبل التدمير');
  assert.ok(fake.calls.includes('destroy'), 'destroy لم يُستدع');

  // إعادة التدمير لا تكرر detach/remove/destroy (إزالة مكوّن مرتين).
  const before = fake.calls.length;
  await result.session.destroy();
  assert.equal(fake.calls.length, before, 'تدمير مكرر');
});

test('فشل attach يدمّر الجلسة ويعيد error', async () => {
  const fake = createFakeApi({ failAttach: true });
  const result = await openNativeFeed({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId: 'aani-home_feed',
    slotKey: 'aani-home_feed-slot',
    element,
    // المكوّن يرصد حدث الدفع دائماً؛ فشل الإرفاق يجب أن يزيل مستمعه.
    onPaid: () => undefined,
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'error');
  assert.ok(fake.calls.includes('remove-paid'), 'مستمع الدفع بقي بعد فشل الإرفاق');
  assert.ok(fake.calls.includes('destroy'), 'الجلسة لم تُدمَّر بعد فشل الإرفاق');
});
