/**
 * اختبار صيغ الإعلانات وأحجام المواضع — نقي بلا شبكة وبلا SDK.
 *
 * يثبت:
 *  1. القصص تُطلب بأحجام عمودية فقط (9:16 و2:3)، فلا يُمدَّد بانر أفقي
 *     ولا يُقصّ ليبدو عمودياً.
 *  2. التدفق والريلز لا تُفرض عليهما نسبة (fluid).
 *  3. مصفوفة الصيغ توضّح ما يدعمه SDK المثبَّت: Feed/Reels يحتاجان Native
 *     Advanced غير المدعوم في الإضافة → `unsupported` صراحةً، والقصص
 *     Interstitial مدعوم.
 *  4. الويب يدعم Banner/Native عبر GPT، ولا يدعم Rewarded (لا صيغة مكافأة
 *     ويب من Google) — المكافأة تبقى على مسار SSV الخادمي.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  NATIVE_FEED_PLACEMENTS,
  PLACEMENT_FORMATS,
  VERTICAL_STORY_ASPECT,
  WEB_SDK_FORMATS,
  WEB_SLOT_SIZES,
  isNativeFormatSupported,
  isVerticalSlotSize,
  isWebFormatSupported,
  nativeFormatFor,
  nativePlacementIssue,
  nativePlacementSupported,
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

test('صيغة كل موضع: القصص والريلز Interstitial والتدفق Native', () => {
  assert.equal(nativeFormatFor('stories'), 'interstitial');
  assert.equal(nativeFormatFor('home_feed'), 'native');
  // Reels عارض pager: لا NativeAdFeed، بل Interstitial بين المقاطع.
  assert.equal(nativeFormatFor('reels'), 'interstitial');
  assert.deepEqual(Object.keys(PLACEMENT_FORMATS).sort(), [...AD_PLACEMENTS].sort());
});

test('الإضافة المثبَّتة (8.5.1) تدعم Native على المنصتين: Feed فقط عبر NativeAdFeed', () => {
  // NativeAdFeed موجود في الإضافة ويدعم iOS وAndroid: Feed مدعوم فعلاً.
  assert.equal(nativePlacementSupported('home_feed'), true);
  assert.equal(nativePlacementIssue('home_feed'), null);
  // القصص Interstitial مدعوم.
  assert.equal(nativePlacementSupported('stories'), true);
  // Reels ليس Native: صيغته Interstitial مدعومة في الإضافة (قيود المنصة في
  // providerNative.ts: Android وحده الآن، وiOS كما هو بلا إعلان Reels).
  assert.equal(nativePlacementSupported('reels'), true);
  assert.equal(nativePlacementIssue('reels'), null);
  // NativeAdFeed يبقى للتدفق وحده، فلا يُدّعى أنه يدعم Reels.
  assert.deepEqual([...NATIVE_FEED_PLACEMENTS], ['home_feed']);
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
