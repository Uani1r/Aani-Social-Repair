/**
 * اختبار بانر الشعبية — نقي بلا SDK ولا شبكة.
 *
 * يثبت:
 *  1. البانر على Android وحده، وبلا وحدة لا طلب ولا مساحة وهمية.
 *  2. غياب الوحدة يُحسم قبل سؤال الموافقة.
 *  3. الموافقة شرط للعرض، ورفضها يعني لا بانر.
 *  4. بانر واحد لكل فتح: الطلب المتزامن أو الثاني عند إعادة الرسم لا يطلب ثانياً.
 *  5. فشل العرض يزيل أي بقايا ويعيد `error`، والإغلاق يزيل البانر.
 *  6. الإغلاق idempotent: الإغلاق الثاني لا ينفّذ `remove` آخر.
 *  7. الإغلاق أثناء انتظار الموافقة: لا عرض ولا إزالة (لا شيء أُنشئ بعد).
 *  8. الإغلاق أثناء العرض: إزالة واحدة، ولا بانر يبقى بعد إغلاق النافذة.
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

function api(options: {
  consent?: boolean;
  shown?: boolean;
  consentThrows?: boolean;
  showThrows?: boolean;
  consentGate?: Promise<boolean>;
  showGate?: Promise<boolean>;
} = {}) {
  const calls = { consent: 0, show: 0, remove: 0, units: [] as string[] };
  return {
    calls,
    api: {
      ensureConsent: () => {
        calls.consent += 1;
        if (options.consentThrows) return Promise.reject(new Error('consent'));
        if (options.consentGate) return options.consentGate;
        return Promise.resolve(options.consent ?? true);
      },
      show: (unit: string) => {
        calls.show += 1;
        calls.units.push(unit);
        if (options.showThrows) return Promise.reject(new Error('show'));
        if (options.showGate) return options.showGate;
        return Promise.resolve(options.shown ?? true);
      },
      remove: () => {
        calls.remove += 1;
        return Promise.resolve();
      },
    },
  };
}

test('بانر واحد لكل فتح: إعادة الرسم لا تطلب بانراً ثانياً', async () => {
  const { api: bannerApi, calls } = api({});
  const controller = createPopularityBannerController(bannerApi);

  assert.equal(await controller.present(UNIT), 'shown');
  assert.equal(controller.isPresented(), true);
  assert.equal(await controller.present(UNIT), 'already_presented');
  assert.equal(calls.show, 1, 'طلب البانر أكثر من مرة');
  assert.equal(calls.consent, 1);
  assert.deepEqual(calls.units, [UNIT]);
});

test('الطلب المتزامن لا يبدأ محاولة ثانية', async () => {
  const gate = deferred<boolean>();
  const { api: bannerApi, calls } = api({ consentGate: gate.promise });
  const controller = createPopularityBannerController(bannerApi);

  const first = controller.present(UNIT);
  const second = controller.present(UNIT);
  assert.equal(await second, 'already_presented');
  assert.equal(calls.consent, 1, 'محاولة موافقة مكررة');
  assert.equal(calls.show, 0);

  gate.resolve(true);
  assert.equal(await first, 'shown');
  assert.equal(calls.show, 1);
});

test('فشل العرض يزيل أي بقايا ويعيد error بلا استثناء', async () => {
  const { api: bannerApi, calls } = api({ shown: false });
  const controller = createPopularityBannerController(bannerApi);

  assert.equal(await controller.present(UNIT), 'error');
  assert.equal(controller.isPresented(), false);
  assert.equal(calls.remove, 1, 'لم تُزل بقايا بانر فاشل');
  // بعد الإزالة لا إزالة أخرى عند الإغلاق.
  assert.equal(await controller.dismiss(), false);
  assert.equal(calls.remove, 1);
});

test('استثناء المزوّد يُحوَّل إلى نتيجة لا إلى رمي', async () => {
  const showFailed = createPopularityBannerController(api({ showThrows: true }).api);
  assert.equal(await showFailed.present(UNIT), 'error');

  const consentFailed = createPopularityBannerController(api({ consentThrows: true }).api);
  assert.equal(await consentFailed.present(UNIT), 'consent');
  assert.equal(consentFailed.isPresented(), false);
});

test('الإغلاق يزيل البانر ولا يُعيده، والإغلاق الثاني بلا أثر', async () => {
  const { api: bannerApi, calls } = api({});
  const controller = createPopularityBannerController(bannerApi);

  await controller.present(UNIT);
  assert.equal(await controller.dismiss(), true);
  assert.equal(controller.isPresented(), false);
  assert.equal(calls.remove, 1);

  // إغلاق نافذة لم يُعرض فيها بانر: لا إزالة عبثية.
  assert.equal(await controller.dismiss(), false);
  assert.equal(calls.remove, 1);
});

test('الإغلاق أثناء انتظار الموافقة: لا عرض ولا إزالة', async () => {
  const gate = deferred<boolean>();
  const { api: bannerApi, calls } = api({ consentGate: gate.promise });
  const controller = createPopularityBannerController(bannerApi);

  const presenting = controller.present(UNIT);
  // النافذة أُغلقت قبل أن تنتهي الموافقة.
  assert.equal(await controller.dismiss(), false);
  gate.resolve(true);
  assert.equal(await presenting, 'dismissed');
  assert.equal(calls.show, 0, 'عرض بعد إغلاق النافذة');
  assert.equal(calls.remove, 0, 'إزالة بلا بانر');
  assert.equal(controller.isPresented(), false);
});

test('الإغلاق أثناء العرض: إزالة واحدة ولا بانر يبقى بعده', async () => {
  const gate = deferred<boolean>();
  const { api: bannerApi, calls } = api({ showGate: gate.promise });
  const controller = createPopularityBannerController(bannerApi);

  const presenting = controller.present(UNIT);
  // حتى تصل الموافقة وتُنادى show
  await flush();
  assert.equal(calls.show, 1);

  await controller.dismiss();
  assert.equal(calls.remove, 1, 'لم تُزل بقايا العرض الجاري');
  gate.resolve(true);
  assert.equal(await presenting, 'dismissed');
  assert.equal(calls.remove, 1, 'إزالة مكررة بعد الإغلاق');
  assert.equal(controller.isPresented(), false);

  // إغلاق ثالث بلا بانر: لا إزالة جديدة.
  assert.equal(await controller.dismiss(), false);
  assert.equal(calls.remove, 1);
});

test('بلا وحدة لا يبدأ المتحكّم أي عرض ولا إزالة', async () => {
  const { api: bannerApi, calls } = api({});
  const controller = createPopularityBannerController(bannerApi);

  assert.equal(await controller.present('   '), 'no_provider');
  assert.equal(calls.consent, 0);
  assert.equal(calls.show, 0);
  assert.equal(calls.remove, 0);
});
