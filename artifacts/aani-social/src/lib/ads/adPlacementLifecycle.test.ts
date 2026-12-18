/**
 * مسارات المواضع الأربعة مستقلة: الصيغة والوحدة والقالب ومسار التحميل.
 * فحص نقيّ + مصدر المزوّد/المكوّنات، بلا DOM وبلا SDK أصلي.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  NATIVE_UNIT_ENV,
  nativeFormatFor,
  nativePlacementIssue,
  readNativeUnitFor,
} from './formats';
import {
  POPULARITY_BANNER_ANDROID_UNIT_ENV,
  readPopularityBannerUnitFor,
} from './popularityBanner';
import { REELS_AD_FEED_ID } from './reelsNativeAd';
import { createStoryAdPreload } from './preload';
import { createPlacementRun, type PlacementLease } from './placementRun';
import { createAdPreloadQueue } from './preload';
import { runReservedAdFlow } from './rules';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const APP_DIR = fileURLToPath(new URL('../../..', import.meta.url));
const read = (relative: string): string => readFileSync(join(APP_DIR, relative), 'utf8');

test('home_feed: Native Feed وMedium ووحدته وحدها بلا خلط', () => {
  assert.equal(nativeFormatFor('home_feed'), 'native');
  assert.equal(nativePlacementIssue('home_feed', 'android'), null);
  assert.equal(nativePlacementIssue('home_feed', 'ios'), null);
  const env = { [NATIVE_UNIT_ENV.android.home_feed!]: 'android-feed', [NATIVE_UNIT_ENV.ios.home_feed!]: 'ios-feed' };
  assert.equal(readNativeUnitFor('home_feed', 'android', env), 'android-feed');
  assert.equal(readNativeUnitFor('home_feed', 'ios', env), 'ios-feed');
  const frame = read('src/components/ads/NativeAdFrame.tsx');
  assert.equal(frame.includes('NativeAdFeed'), true);
  assert.equal(frame.includes('NativeAdTemplate'), true);
  assert.equal(frame.includes('Medium'), true);
  assert.equal(frame.includes('feedId: `aani-${placement}`'), true);
});

test('reels: Native Feed وMedium داخل التسلسل على Android وحده', () => {
  assert.equal(nativeFormatFor('reels'), 'native');
  assert.equal(nativePlacementIssue('reels', 'android'), null);
  assert.equal(nativePlacementIssue('reels', 'ios'), 'unsupported_platform');
  const env = { [NATIVE_UNIT_ENV.android.reels!]: 'android-reels', [NATIVE_UNIT_ENV.ios.reels!]: 'ios-reels' };
  assert.equal(readNativeUnitFor('reels', 'android', env), 'android-reels');
  assert.equal(readNativeUnitFor('reels', 'ios', env), '');
  assert.equal(REELS_AD_FEED_ID, 'aani-reels');
  const reel = read('src/components/ads/ReelAdSlide.tsx');
  assert.equal(reel.includes('REELS_AD_FEED_ID'), true);
  assert.equal(reel.includes('androidScrollSnapshot: usesScrollSnapshot('), true);
  assert.equal(reel.includes('NativeAdFeed'), true);
  assert.equal(reel.includes('Medium'), true);
});

test('stories: Interstitial ووحدته وحدها ومسار prepareInterstitial/showInterstitial', () => {
  assert.equal(nativeFormatFor('stories'), 'interstitial');
  assert.equal(nativePlacementIssue('stories', 'android'), null);
  assert.equal(nativePlacementIssue('stories', 'ios'), null);
  const env = { [NATIVE_UNIT_ENV.android.stories!]: 'android-stories', [NATIVE_UNIT_ENV.ios.stories!]: 'ios-stories' };
  assert.equal(readNativeUnitFor('stories', 'android', env), 'android-stories');
  assert.equal(readNativeUnitFor('stories', 'ios', env), 'ios-stories');
  const provider = read('src/lib/ads/providerNative.ts');
  assert.equal(provider.includes('prepareInterstitial({ adId: unit })'), true);
  assert.equal(provider.includes('await admob.showInterstitial()'), true);
  assert.equal(provider.includes("nativeFormatFor(placement) !== 'interstitial'"), true);
});

test('popularity_sheet: Native Small ووحدته وحدها وfeedId الخاص بالنافذة', () => {
  const env = { [POPULARITY_BANNER_ANDROID_UNIT_ENV]: 'android-popularity' };
  assert.equal(readPopularityBannerUnitFor('android', env), 'android-popularity');
  assert.equal(readPopularityBannerUnitFor('ios', env), '');
  const banner = read('src/components/ads/PopularityAdBanner.tsx');
  assert.equal(banner.includes('NativeAdTemplate?.Small'), true);
  assert.equal(banner.includes('createOptions: { template: api.smallTemplate }'), true);
  assert.equal(banner.includes("POPULARITY_SHEET_FEED_ID = 'aani-popularity-sheet'"), true);
  assert.equal(banner.includes("POPULARITY_SHEET_OWNER = '[data-ad-owner=\"popularity-sheet\"]'"), true);
});

test('stories: تجهيز مستقل يفشل ثم يُعاد بلا استهلاك إعلان قديم', async () => {
  let prepared = 0;
  let fail = true;
  const preload = createStoryAdPreload({
    consent: () => 'granted',
    unit: () => 'stories-unit',
    prepareAd: async () => {
      prepared += 1;
      if (fail) throw new Error('prepareInterstitial failed');
    },
  });
  assert.equal(await preload.prepare(), false);
  assert.equal(preload.failure()?.state, 'error');
  assert.equal(preload.consume('stories-unit'), false);
  fail = false;
  assert.equal(await preload.prepare(), true);
  assert.equal(preload.consume('stories-unit'), true);
  assert.equal(prepared, 2);
});


test('خيارات الخصوصية: القراءة عبر single-flight والمهلة ولا نداء UMP ثانٍ', () => {
  const rewards = read('src/lib/adRewards.ts');
  assert.equal(rewards.includes('showPrivacyOptionsFormShared = createSingleFlightOperation('), true);
  assert.equal(rewards.includes('requestConsentInfo: () => requestConsentInfoShared()'), true);
  assert.equal(rewards.includes('showPrivacyOptionsForm: () => showPrivacyOptionsFormShared()'), true);
  // لا نداء مباشر من showAdPrivacyOptions/isAdPrivacyOptionsRequired.
  const start = rewards.indexOf('export async function showAdPrivacyOptions');
  const end = rewards.indexOf('export async function showAdPrivacyOptions') + 2500;
  const privacy = rewards.slice(start, end);
  assert.equal(privacy.includes('waitConsentOperation('), true);
  assert.equal(privacy.includes('AdMob.requestConsentInfo()'), false, 'قراءة UMP مباشرة في خيارات الخصوصية');
  assert.equal(privacy.includes('AdMob.showPrivacyOptionsForm()'), false, 'نموذج مباشر في خيارات الخصوصية');
});

const NATIVE_PLACEMENTS = ['home_feed', 'reels', 'popularity_sheet'] as const;

for (const placement of NATIVE_PLACEMENTS) {
  test(`${placement}: رفض الموافقة يمنع acquire ولا نهاية مكررة`, async () => {
    const queue = createAdPreloadQueue(2);
    let acquires = 0;
    const settles: string[] = [];
    const run = createPlacementRun({
      queue,
      key: `consent:${placement}`,
      consent: async () => false,
      acquire: async () => {
        acquires += 1;
        return null;
      },
      settle: (outcome, reason) => settles.push(`${outcome}:${reason}`),
    });
    assert.equal(await run.start(), 'none');
    assert.equal(acquires, 0, 'حصول مدير بعد رفض الموافقة');
    assert.deepEqual(settles, ['none:consent']);
  });

  test(`${placement}: مهلة التحميل لا تعرض إعلاناً متأخراً وتُفرّغ مرة`, async () => {
    const queue = createAdPreloadQueue(2);
    const load = deferred<'loaded' | 'failed'>();
    let disposes = 0;
    const settles: string[] = [];
    const lease: PlacementLease = {
      attach: async () => true,
      reload: async () => true,
      loaded: () => load.promise,
      dispose: async () => { disposes += 1; },
    };
    const run = createPlacementRun({
      queue,
      key: `timeout:${placement}`,
      deadlineMs: 20,
      consent: async () => true,
      acquire: async () => lease,
      settle: (outcome, reason) => settles.push(`${outcome}:${reason}`),
    });
    const outcome = run.start();
    await sleep(60);
    assert.equal(await outcome, 'none');
    assert.deepEqual(settles, ['none:deadline']);
    // الحدث المتأخر لا يعرض ولا يُغيّر النتيجة.
    load.resolve('loaded');
    await sleep(20);
    assert.equal(run.outcome(), 'none');
    assert.equal(disposes, 1, 'تفريغ المدير ليس مرة واحدة');
    assert.equal(queue.running(), 0, 'مقعد الطابور بقي محجوزاً');
  });

  test(`${placement}: الإلغاء أثناء التحميل يحرّر ولا يحتسب ظهوراً`, async () => {
    const queue = createAdPreloadQueue(2);
    const load = deferred<'loaded' | 'failed'>();
    let cancels = 0;
    let confirms = 0;
    let disposes = 0;
    const settles: string[] = [];
    const lease: PlacementLease = {
      attach: async () => true,
      reload: async () => true,
      loaded: () => load.promise,
      cancel: () => { cancels += 1; },
      dispose: async () => { disposes += 1; },
    };
    const run = createPlacementRun({
      queue,
      key: `cancel:${placement}`,
      consent: async () => true,
      acquire: async () => lease,
      reserve: async () => {
        confirms += 1;
        return { allowed: true, impressionId: 'imp' };
      },
      cancelReservation: async () => undefined,
      settle: (outcome, reason) => settles.push(`${outcome}:${reason}`),
    });
    const outcome = run.start();
    await sleep(15);
    run.close('cancelled');
    load.resolve('loaded');
    assert.equal(await outcome, 'none');
    assert.equal(cancels, 1);
    assert.equal(confirms, 1, 'حجز واحد');
    assert.equal(disposes, 1, 'تفريغ ليس مرة واحدة');
    assert.deepEqual(settles, ['none:cancelled']);
  });
}

test('stories: انتهاء المهلة أثناء showInterstitial لا يثبّت ظهوراً ولا يعرض متأخراً', async () => {
  const controller = new AbortController();
  let confirm = 0;
  let cancel = 0;
  const pending = runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-stories' }),
    show: async () => {
      await sleep(20);
      // المزوّد يعيد cancelled بعد الإلغاء: لا NativeAdView متأخر ولا ظهور.
      return controller.signal.aborted
        ? { kind: 'none', reason: 'cancelled' }
        : { kind: 'ad', provider: 'admob', adUnit: 'stories-unit', fullscreen: true };
    },
    confirm: async () => { confirm += 1; return true; },
    cancel: async () => { cancel += 1; return true; },
  }, { signal: controller.signal });
  controller.abort();
  const result = await pending;
  assert.equal(result.kind, 'none');
  assert.equal(confirm, 0, 'تثبيت ظهور بعد انتهاء المهلة');
  assert.equal(cancel, 1, 'الحجز لم يُحرَّر مرة واحدة');
  const provider = read('src/lib/ads/providerNative.ts');
  assert.equal(
    provider.includes("if (isCancelled(signal)) return CANCELLED;\n        // Interstitial يعرض ملء الشاشة"),
    true,
    'المزوّد لا يقطع إعلان المتصفح المتأخر بعد الإلغاء',
  );
});
