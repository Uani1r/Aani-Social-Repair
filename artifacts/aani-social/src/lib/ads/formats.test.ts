/**
 * اختبار صيغ الإعلانات وأحجام المواضع — نقي بلا شبكة وبلا SDK.
 *
 * يثبت:
 *  1. القصص تُطلب بأحجام عمودية فقط (9:16 و2:3)، فلا يُمدَّد بانر أفقي
 *     ولا يُقصّ ليبدو عمودياً.
 *  2. التدفق والريلز لا تُفرض عليهما نسبة (fluid).
 *  3. صيغة كل موضع: Feed وReels أصلي (NativeAdFeed)، وStories Interstitial
 *     ملء الشاشة — إعلان الريلز شريحة داخل التسلسل، لا Interstitial فوقه.
 *  4. دعم المنصة صريح: إعلان Reels داخل التسلسل على Android، وغير مدعوم على
 *     iOS في هذا الإصدار، وFeed وStories مدعومان على المنصتين.
 *  5. الويب يدعم Banner/Native عبر GPT، ولا يدعم Interstitial ويب.
 *  6. وحدة كل موضع من منصته وحدها: معرّف Android لا يُستخدم على iOS ولا
 *     العكس، والمتغيّر القديم توافق Android وحده ولا يُقرأ لـiOS.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LEGACY_NATIVE_UNIT_ENV,
  NATIVE_FEED_PLACEMENTS,
  NATIVE_UNIT_ENV,
  PLACEMENT_FORMATS,
  REELS_NATIVE_PLATFORMS,
  VERTICAL_STORY_ASPECT,
  WEB_SDK_FORMATS,
  WEB_SLOT_SIZES,
  isNativeFormatSupported,
  isVerticalSlotSize,
  isWebFormatSupported,
  nativeFormatFor,
  nativePlacementIssue,
  nativePlacementSupported,
  nativeUnitEnvName,
  readNativeUnitFor,
  slotAspect,
  slotSizesMatchPlacement,
  webSlotSizes,
} from './formats';
import { AD_PLACEMENTS } from './types';

test('أحجام القصص عمودية فقط: 9:16 و2:3 بلا بانر أفقي', () => {
  assert.equal(slotSizesMatchPlacement('stories'), true);
  const sizes = WEB_SLOT_SIZES.stories;
  assert.ok(sizes.length > 0, 'لا أحجام للقصص');
  for (const size of sizes) {
    assert.equal(isVerticalSlotSize(size), true, `مقاس أفقي في القصص: ${String(size)}`);
  }
  assert.deepEqual(VERTICAL_STORY_ASPECT, { width: 9, height: 16 });
  assert.equal(slotAspect('stories')?.width, 9, 'نسبة القصص يجب أن تكون 9:16');
  assert.equal(slotAspect('stories')?.height, 16);
});

test('التدفق والريلز بلا نسبة مفروضة: fluid وحده', () => {
  for (const placement of ['home_feed', 'reels'] as const) {
    assert.equal(slotAspect(placement), null, `فرض نسبة على ${placement}`);
    assert.deepEqual(WEB_SLOT_SIZES[placement], ['fluid']);
    assert.equal(slotSizesMatchPlacement(placement), true);
  }
  // نسخة قابلة للتعديل: تعديلها لا يغيّر الإعداد المشترك.
  const sizes = webSlotSizes('stories');
  sizes.push([300, 100]);
  assert.equal(slotSizesMatchPlacement('stories'), true, 'الإعداد المشترك تغيّر');
});

test('إعلان أفقي لا يُقبل كإعلان قصص عمودي', () => {
  // البانر الأفقي المعتاد 320×100 ليس عمودياً.
  assert.equal(isVerticalSlotSize([320, 100]), false);
  assert.equal(isVerticalSlotSize('fluid'), false);
  assert.equal(isVerticalSlotSize([360]), false);
  assert.equal(isVerticalSlotSize([0, 640]), false);
  assert.equal(isVerticalSlotSize([360, 640]), true);
});

test('صيغة كل موضع: القصص Interstitial والتدفق والريلز Native', () => {
  assert.equal(nativeFormatFor('stories'), 'interstitial');
  assert.equal(nativeFormatFor('home_feed'), 'native');
  // Reels: شريحة Native داخل التسلسل العمودي نفسه، لا Interstitial فوقه.
  assert.equal(nativeFormatFor('reels'), 'native');
  assert.deepEqual(Object.keys(PLACEMENT_FORMATS).sort(), [...AD_PLACEMENTS].sort());
});

test('الإضافة المثبَّتة (8.5.1) تدعم Native على المنصتين: Feed وReels عبر NativeAdFeed', () => {
  // NativeAdFeed موجود في الإضافة ويدعم iOS وAndroid: Feed مدعوم فعلاً.
  assert.equal(nativePlacementSupported('home_feed', 'android'), true);
  assert.equal(nativePlacementSupported('home_feed', 'ios'), true);
  assert.equal(nativePlacementIssue('home_feed', 'android'), null);
  // القصص Interstitial مدعوم على المنصتين.
  assert.equal(nativePlacementSupported('stories', 'android'), true);
  assert.equal(nativePlacementSupported('stories', 'ios'), true);
  // Reels صيغته Native داخل التسلسل، وهي على Android وحده الآن
  // (iOS كما هو بلا إعلان Reels، فلا يُعلن دعماً بلا اختبار جهاز).
  assert.equal(nativePlacementSupported('reels', 'android'), true);
  assert.equal(nativePlacementIssue('reels', 'android'), null);
  assert.equal(nativePlacementIssue('reels', 'ios'), 'unsupported_platform');
  assert.equal(nativePlacementSupported('reels', 'ios'), false);
  assert.deepEqual([...REELS_NATIVE_PLATFORMS], ['android']);
  // NativeAdFeed يخدم التدفق والريلز، ولا موضع آخر.
  assert.deepEqual([...NATIVE_FEED_PLACEMENTS], ['home_feed', 'reels']);
  // الصيغ الأصلية تشمل native صراحةً.
  assert.ok(isNativeFormatSupported('native'));
});

test('الويب: Banner وNative وRewarded مدعومة عبر GPT ولا Interstitial ويب', () => {
  assert.equal(isWebFormatSupported('banner'), true);
  assert.equal(isWebFormatSupported('native'), true);
  // Rewarded للويب من Ad Manager عبر out-of-page slot + SSV خادمي.
  assert.equal(isWebFormatSupported('rewarded'), true);
  assert.equal(isWebFormatSupported('interstitial'), false);
  assert.deepEqual([...WEB_SDK_FORMATS], ['banner', 'native', 'rewarded']);
});

test('وحدة كل موضع من منصته: معرّف Android لا يُستخدم على iOS والعكس', () => {
  // أسماء المتغيرات: وحدة لكل منصة، ولا متغيّر لـReels على iOS.
  assert.equal(nativeUnitEnvName('home_feed', 'android'), 'VITE_ADS_ANDROID_UNIT_HOME_FEED');
  assert.equal(nativeUnitEnvName('home_feed', 'ios'), 'VITE_ADS_IOS_UNIT_HOME_FEED');
  assert.equal(nativeUnitEnvName('stories', 'android'), 'VITE_ADS_ANDROID_UNIT_STORIES');
  assert.equal(nativeUnitEnvName('stories', 'ios'), 'VITE_ADS_IOS_UNIT_STORIES');
  assert.equal(nativeUnitEnvName('reels', 'android'), 'VITE_ADS_ANDROID_UNIT_REELS');
  assert.equal(nativeUnitEnvName('reels', 'ios'), '');
  assert.equal(NATIVE_UNIT_ENV.ios.reels, undefined, 'متغيّر Reels لـiOS موجود');
  // المتغيرات القديمة تغطي المواضع الثلاثة كتوافق Android وحده.
  assert.deepEqual(Object.keys(LEGACY_NATIVE_UNIT_ENV).sort(), [...AD_PLACEMENTS].sort());

  // معرّف Android لا يُستخدم على iOS.
  const androidOnly = { VITE_ADS_ANDROID_UNIT_HOME_FEED: 'android-feed' };
  assert.equal(readNativeUnitFor('home_feed', 'android', androidOnly), 'android-feed');
  assert.equal(readNativeUnitFor('home_feed', 'ios', androidOnly), '', 'معرّف Android على iOS');
  assert.equal(readNativeUnitFor('reels', 'ios', androidOnly), '', 'معرّف Reels Android على iOS');
  assert.equal(readNativeUnitFor('stories', 'ios', androidOnly), '', 'معرّف قصص Android على iOS');

  // معرّف iOS لا يُستخدم على Android.
  const iosOnly = { VITE_ADS_IOS_UNIT_HOME_FEED: 'ios-feed' };
  assert.equal(readNativeUnitFor('home_feed', 'ios', iosOnly), 'ios-feed');
  assert.equal(readNativeUnitFor('home_feed', 'android', iosOnly), '', 'معرّف iOS على Android');
  assert.equal(readNativeUnitFor('stories', 'android', iosOnly), '', 'معرّف قصص iOS على Android');

  // المتغيّر القديم توافق Android وحده، ولا يُقرأ لـiOS أبداً.
  const legacyOnly = { VITE_ADS_NATIVE_UNIT_HOME_FEED: 'legacy-feed' };
  assert.equal(readNativeUnitFor('home_feed', 'ios', legacyOnly), '', 'التوافق القديم على iOS');
  assert.equal(readNativeUnitFor('home_feed', 'android', legacyOnly), 'legacy-feed');
  // ولا يسبق متغيّر Android الجديد.
  assert.equal(
    readNativeUnitFor('home_feed', 'android', {
      VITE_ADS_ANDROID_UNIT_HOME_FEED: 'android-feed',
      VITE_ADS_NATIVE_UNIT_HOME_FEED: 'legacy-feed',
    }),
    'android-feed',
    'التوافق القديم سبق متغيّر Android',
  );

  // مسافات = غياب وحدة، ولا سقوط إلى منصة أخرى.
  assert.equal(readNativeUnitFor('stories', 'ios', { VITE_ADS_IOS_UNIT_STORIES: '   ' }), '');
  assert.equal(readNativeUnitFor('stories', 'android', { VITE_ADS_IOS_UNIT_STORIES: 'ios-x' }), '');
  assert.equal(readNativeUnitFor('stories', 'ios', { VITE_ADS_ANDROID_UNIT_STORIES: 'android-x' }), '');
});
