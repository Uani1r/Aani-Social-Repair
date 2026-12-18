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
