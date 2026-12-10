/**
 * اختبار بانر الشعبية — نقي بلا SDK ولا شبكة.
 *
 * يثبت:
 *  1. البانر على Android وحده، وبلا وحدة لا طلب ولا مساحة وهمية.
 *  2. غياب الوحدة يُحسم قبل سؤال الموافقة.
 *  3. الموافقة شرط للعرض، ورفضها يعني لا بانر.
 *  4. بانر واحد لكل فتح: الاستدعاء الثاني عند إعادة الرسم لا يطلب ثانياً.
 *  5. فشل العرض يزيل أي بقايا ويعيد `error`، والإغلاق يزيل البانر.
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

function api(options: {
  consent?: boolean;
  shown?: boolean;
  consentThrows?: boolean;
  showThrows?: boolean;
}) {
  const calls = { consent: 0, show: 0, remove: 0 };
  return {
    calls,
    api: {
      ensureConsent: () => {
        calls.consent += 1;
        if (options.consentThrows) return Promise.reject(new Error('consent'));
        return Promise.resolve(options.consent ?? true);
      },
      show: () => {
        calls.show += 1;
        if (options.showThrows) return Promise.reject(new Error('show'));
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
});

test('فشل العرض يزيل أي بقايا ويعيد error بلا استثناء', async () => {
  const { api: bannerApi, calls } = api({ shown: false });
  const controller = createPopularityBannerController(bannerApi);

  assert.equal(await controller.present(UNIT), 'error');
  assert.equal(controller.isPresented(), false);
  assert.equal(calls.remove, 1, 'لم تُزل بقايا بانر فاشل');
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
