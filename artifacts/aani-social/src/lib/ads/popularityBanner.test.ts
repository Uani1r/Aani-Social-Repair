/**
 * اختبار بانر الشعبية — نقي بلا SDK ولا شبكة.
 *
 * يثبت:
 *  1. البانر على Android وحده، وبلا وحدة لا طلب ولا مساحة وهمية.
 *  2. غياب الوحدة يُحسم قبل سؤال الموافقة.
 *  3. الموافقة شرط للعرض، ورفضها يعني لا بانر.
 *  4. بانر واحد لكل فتح: الطلب المتزامن أو الثاني عند إعادة الرسم لا يطلب ثانياً.
 *  5. فشل العرض أو رفضه يزيل أي بقايا ويعيد `error` بلا حالة معلّقة.
 *  6. الإغلاق idempotent: الإغلاق الثاني لا ينفّذ `remove` آخر.
 *  7. الإغلاق أثناء انتظار الموافقة: لا عرض ولا إزالة (لا شيء أُنشئ بعد).
 *  8. سباق العرض والإزالة: إغلاق قبل اكتمال `showBanner` — الإزالة تُنفَّذ بعد
 *     العرض المتأخر نفسه، فلا بانر يبقى ظاهراً (الحالة النهائية، لا عدّ الاستدعاءات).
 *  9. إعادة الفتح بعد الإغلاق، وإعادة الفتح قبل انتهاء إزالة المحاولة السابقة:
 *     التسلسل يحفظ الترتيب فلا بانر قديم يظهر بعد بانر جديد.
 * 10. ترتيب عمليات الـSDK: لا `show` بعد `remove`، وآخر عملية بعد الإغلاق إزالة.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  POPULARITY_BANNER_UNIT_ENV,
  createPopularityBannerController,
  popularityBannerDecision,
  readPopularityBannerUnit,
} from './popularityBanner';

const UNIT = 'ca-app-pub-0000000000000000/1111111111';

test('متغير الوحدة العام معروف وقراءته آمنة', () => {
  assert.equal(
    POPULARITY_BANNER_UNIT_ENV,
    'VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER',
  );
  assert.equal(readPopularityBannerUnit('  ' + UNIT + ' '), UNIT);
  assert.equal(readPopularityBannerUnit(undefined), '');
  assert.equal(readPopularityBannerUnit(42), '');
});

test('Android وحده: iOS والويب بلا بانر', () => {
  assert.deepEqual(
    popularityBannerDecision({ platform: 'ios', unit: UNIT, consentGranted: true }),
    { show: false, reason: 'unsupported' },
  );
  assert.deepEqual(
    popularityBannerDecision({ platform: 'web', unit: UNIT, consentGranted: true }),
    { show: false, reason: 'unsupported' },
  );
  assert.deepEqual(
    popularityBannerDecision({ platform: 'android', unit: UNIT, consentGranted: true }),
    { show: true, unit: UNIT },
  );
});

test('بلا وحدة: لا بانر ولا مساحة وهمية، ويُحسم قبل سؤال الموافقة', () => {
  assert.deepEqual(
    popularityBannerDecision({ platform: 'android', unit: '', consentGranted: true }),
    { show: false, reason: 'no_provider' },
  );
  assert.deepEqual(
    popularityBannerDecision({ platform: 'android', unit: undefined, consentGranted: false }),
    { show: false, reason: 'no_provider' },
  );
});

test('الموافقة شرط العرض', () => {
  assert.deepEqual(
    popularityBannerDecision({ platform: 'android', unit: UNIT, consentGranted: false }),
    { show: false, reason: 'consent' },
  );
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** ينتظر دورة مهام دقيقة: يحسم وعود المتحكّم الداخلية بلا مؤقتات. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * مزوّد Banner وهمي بسلوك الإضافة الفعلي:
 *  - `show` يصبح البانر ظاهراً عند اكتمال العرض الناجح فقط، ويمكن أن يُعلَّق
 *    (بوّابة) أو يفشل أو يرمي.
 *  - `remove` يزيل أي بانر ظاهر الآن، ولا يقدر أن يُلغي `show` معلّقاً — وهذا
 *    بالضبط سبب السباق الذي يغطيه الاختبار.
 */
function nativeBanner(options: {
  consent?: boolean;
  consentThrows?: boolean;
  consentGate?: Promise<boolean>;
  showMode?: 'ok' | 'false' | 'throw';
  showGate?: Promise<boolean>;
} = {}) {
  const state = {
    /** هل البانر ظاهر على الشاشة الآن؟ (الحالة النهائية المقصودة) */
    visible: false,
    showCount: 0,
    removeCount: 0,
    consentCount: 0,
    units: [] as string[],
    ops: [] as string[],
  };
  return {
    state,
    api: {
      ensureConsent: () => {
        state.consentCount += 1;
        state.ops.push('consent');
        if (options.consentThrows) return Promise.reject(new Error('consent'));
        if (options.consentGate) return options.consentGate;
        return Promise.resolve(options.consent ?? true);
      },
      show: async (unit: string) => {
        state.showCount += 1;
        state.units.push(unit);
        state.ops.push('show:start');
        let shown: boolean;
        if (options.showGate) {
          shown = await options.showGate;
        } else if (options.showMode === 'throw') {
          state.ops.push('show:threw');
          throw new Error('show');
        } else {
          shown = options.showMode !== 'false';
        }
        state.ops.push(shown ? 'show:end' : 'show:failed');
        if (shown) state.visible = true;
        return shown;
      },
      remove: async () => {
        state.removeCount += 1;
        state.ops.push('remove:start');
        state.visible = false;
        state.ops.push('remove:end');
      },
    },
  };
}

test('بانر واحد لكل فتح: إعادة الرسم لا تطلب بانراً ثانياً', async () => {
  const { state, api: bannerApi } = nativeBanner();
  const controller = createPopularityBannerController(bannerApi);

  assert.equal(await controller.present(UNIT), 'shown');
  assert.equal(controller.isPresented(), true);
  assert.equal(state.visible, true);
  assert.equal(await controller.present(UNIT), 'already_presented');
  assert.equal(state.showCount, 1, 'طلب البانر أكثر من مرة');
  assert.equal(state.consentCount, 1);
  assert.deepEqual(state.units, [UNIT]);
});

test('الطلب المتزامن لا يبدأ محاولة ثانية', async () => {
  const gate = deferred<boolean>();
  const { state, api: bannerApi } = nativeBanner({ consentGate: gate.promise });
  const controller = createPopularityBannerController(bannerApi);

  const first = controller.present(UNIT);
  const second = controller.present(UNIT);
  assert.equal(await second, 'already_presented');
  assert.equal(state.consentCount, 1, 'محاولة موافقة مكررة');
  assert.equal(state.showCount, 0);

  gate.resolve(true);
  assert.equal(await first, 'shown');
  assert.equal(state.showCount, 1);
});

test('فشل العرض يزيل أي بقايا ويعيد error بلا استثناء', async () => {
  const { state, api: bannerApi } = nativeBanner({ showMode: 'false' });
  const controller = createPopularityBannerController(bannerApi);

  assert.equal(await controller.present(UNIT), 'error');
  assert.equal(controller.isPresented(), false);
  assert.equal(state.visible, false, 'بقايا بانر فاشل');
  assert.equal(state.removeCount, 1, 'لم تُزل بقايا بانر فاشل');
  // بعد الإزالة لا إزالة أخرى عند الإغلاق.
  assert.equal(await controller.dismiss(), false);
  assert.equal(state.removeCount, 1);
});

test('استثناء المزوّد يُحوَّل إلى نتيجة لا إلى رمي', async () => {
  const throwing = nativeBanner({ showMode: 'throw' });
  const showFailed = createPopularityBannerController(throwing.api);
  assert.equal(await showFailed.present(UNIT), 'error');
  assert.equal(throwing.state.visible, false);
  assert.equal(throwing.state.removeCount, 1);

  const consentFailed = createPopularityBannerController(
    nativeBanner({ consentThrows: true }).api,
  );
  assert.equal(await consentFailed.present(UNIT), 'consent');
  assert.equal(consentFailed.isPresented(), false);
});

test('الإغلاق بعد اكتمال العرض: يزيل البانر ولا يُعيده', async () => {
  const { state, api: bannerApi } = nativeBanner();
  const controller = createPopularityBannerController(bannerApi);

  await controller.present(UNIT);
  assert.equal(state.visible, true);

  assert.equal(await controller.dismiss(), true);
  assert.equal(controller.isPresented(), false);
  assert.equal(state.visible, false);
  assert.equal(state.removeCount, 1);
});

test('الإغلاق الثاني بلا بانر: لا إزالة غير لازمة', async () => {
  const { state, api: bannerApi } = nativeBanner();
  const controller = createPopularityBannerController(bannerApi);

  // إغلاق نافذة لم يُعرض فيها بانر: لا إزالة عبثية.
  assert.equal(await controller.dismiss(), false);
  assert.equal(state.removeCount, 0);

  await controller.present(UNIT);
  assert.equal(await controller.dismiss(), true);
  assert.equal(await controller.dismiss(), false);
  assert.equal(state.visible, false);
  assert.equal(state.removeCount, 1);
});

test('الإغلاق أثناء انتظار الموافقة: لا عرض ولا إزالة', async () => {
  const gate = deferred<boolean>();
  const { state, api: bannerApi } = nativeBanner({ consentGate: gate.promise });
  const controller = createPopularityBannerController(bannerApi);

  const presenting = controller.present(UNIT);
  // النافذة أُغلقت قبل أن تنتهي الموافقة.
  assert.equal(await controller.dismiss(), false);
  gate.resolve(true);
  assert.equal(await presenting, 'dismissed');
  assert.equal(state.showCount, 0, 'عرض بعد إغلاق النافذة');
  assert.equal(state.removeCount, 0, 'إزالة بلا بانر');
  assert.equal(state.visible, false);
  assert.equal(controller.isPresented(), false);
});

test('إغلاق قبل اكتمال showBanner: لا بانر يبقى ظاهراً بعد الإغلاق', async () => {
  const gate = deferred<boolean>();
  const { state, api: bannerApi } = nativeBanner({ showGate: gate.promise });
  const controller = createPopularityBannerController(bannerApi);

  const presenting = controller.present(UNIT);
  await flush();
  assert.equal(state.showCount, 1, 'لم يبدأ العرض');

  // الإغلاق وقع والعرض لم يكتمل بعد: الإزالة لا تسبق show في التسلسل.
  const closing = controller.dismiss();
  assert.equal(state.removeCount, 0, 'إزالة سبقت العرض المعلّق');

  // اكتمل العرض متأخراً بعد بدء الإغلاق.
  gate.resolve(true);
  assert.equal(await closing, false);
  assert.equal(await presenting, 'dismissed');

  // الحالة النهائية بعد انتهاء جميع العمليات غير المتزامنة: لا بانر ظاهر.
  assert.equal(state.visible, false, 'بانر بقي ظاهراً بعد إغلاق النافذة');
  assert.equal(controller.isPresented(), false);
  assert.equal(state.removeCount, 1);
});

test('اكتمال showBanner بعد بدء الإزالة: التنظيف النهائي يزيل البانر', async () => {
  const gate = deferred<boolean>();
  const { state, api: bannerApi } = nativeBanner({ showGate: gate.promise });
  const controller = createPopularityBannerController(bannerApi);

  const presenting = controller.present(UNIT);
  await flush();
  const closing = controller.dismiss();
  gate.resolve(true);
  await closing;

  // ترتيب الـSDK: العرض اكتمل أولاً، ثم الإزالة — ولا show بعد الإزالة.
  assert.deepEqual(state.ops, [
    'consent',
    'show:start',
    'show:end',
    'remove:start',
    'remove:end',
  ]);
  assert.equal(state.ops[state.ops.length - 1], 'remove:end');
  assert.equal(state.visible, false);
  assert.equal(await presenting, 'dismissed');
});

test('إعادة الفتح بعد الإغلاق: بانر جديد واحد فقط', async () => {
  const { state, api: bannerApi } = nativeBanner();
  const controller = createPopularityBannerController(bannerApi);

  assert.equal(await controller.present(UNIT), 'shown');
  assert.equal(await controller.dismiss(), true);
  assert.equal(state.visible, false);

  // إعادة فتح النافذة: عرض جديد مسموح بعد أن صارت الحالة idle.
  assert.equal(await controller.present(UNIT), 'shown');
  assert.equal(state.showCount, 2);
  assert.equal(state.removeCount, 1);
  assert.equal(state.visible, true);

  assert.equal(await controller.dismiss(), true);
  assert.equal(state.visible, false);
  assert.equal(state.removeCount, 2);
});

test('إعادة الفتح قبل انتهاء إزالة المحاولة السابقة: الترتيب محفوظ', async () => {
  const gate = deferred<boolean>();
  const { state, api: bannerApi } = nativeBanner({ showGate: gate.promise });
  const controller = createPopularityBannerController(bannerApi);

  const firstPresenting = controller.present(UNIT);
  await flush();
  const closing = controller.dismiss();
  // أُعيد فتح النافذة قبل أن تكتمل إزالة المحاولة السابقة.
  const secondPresenting = controller.present(UNIT);

  gate.resolve(true);
  await closing;
  assert.equal(await firstPresenting, 'dismissed');
  assert.equal(await secondPresenting, 'shown');

  // التسلسل: عرض أول ← إزالته ← عرض ثانٍ. لا بانر قديم يُزال بعد الجديد.
  const ops = state.ops;
  assert.ok(
    ops.lastIndexOf('remove:end') < ops.lastIndexOf('show:start'),
    'عرض ثانٍ بدأ قبل انتهاء إزالة المحاولة الأولى',
  );
  assert.equal(ops[ops.length - 1], 'show:end', 'الترتيب النهائي غير محفوظ');
  assert.equal(state.visible, true);
  assert.equal(state.showCount, 2);
  assert.equal(state.removeCount, 1);
});

test('فشل العرض لا يترك حالة داخلية معلقة: عرض تالٍ يعمل', async () => {
  const failing = nativeBanner({ showMode: 'false' });
  const failed = createPopularityBannerController(failing.api);
  assert.equal(await failed.present(UNIT), 'error');
  assert.equal(failed.isPresented(), false);
  assert.equal(failing.state.visible, false);
  // لا محاولة معلّقة: طلب جديد بعد الفشل يبدأ من جديد.
  assert.notEqual(await failed.present(UNIT), 'already_presented');

  const healthy = nativeBanner();
  const controller = createPopularityBannerController(healthy.api);
  assert.equal(await controller.present(UNIT), 'shown');
  assert.equal(healthy.state.visible, true);
});

test('ترتيب عمليات SDK النهائي: لا show بعد remove وآخر عملية إزالة', async () => {
  const gate = deferred<boolean>();
  const { state, api: bannerApi } = nativeBanner({ showGate: gate.promise });
  const controller = createPopularityBannerController(bannerApi);

  const presenting = controller.present(UNIT);
  await flush();
  const closing = controller.dismiss();
  gate.resolve(true);
  await closing;
  await presenting;
  await flush();

  const firstRemoveStart = state.ops.indexOf('remove:start');
  assert.notEqual(firstRemoveStart, -1, 'لم تبدأ الإزالة');
  // لا يبدأ عرض بعد بدء الإزالة ضمن المحاولة نفسها.
  const showAfterRemove = state.ops
    .slice(firstRemoveStart)
    .some((op) => op === 'show:start');
  assert.equal(showAfterRemove, false, 'عرض بعد الإزالة');
  // الحالة النهائية: الإزالة اكتملت، ولا بانر ظاهر.
  assert.equal(state.ops[state.ops.length - 1], 'remove:end');
  assert.equal(state.visible, false);
});

test('بلا وحدة لا يبدأ المتحكّم أي عرض ولا إزالة', async () => {
  const { state, api: bannerApi } = nativeBanner();
  const controller = createPopularityBannerController(bannerApi);

  assert.equal(await controller.present('   '), 'no_provider');
  assert.equal(state.consentCount, 0);
  assert.equal(state.showCount, 0);
  assert.equal(state.removeCount, 0);
});
