/**
 * اختبار تكامل مسارات الإعلانات — يثبت أن الأجزاء موصولة فعلاً، لا الدوال وحدها.
 *
 * يثبت:
 *  1. Feed: بطاقة NativeAdFeed (Medium) تبقى للتدفق على الأجهزة.
 *  2. Reels: Interstitial بين المقاطع على Android — لا شريحة إعلان في الـpager،
 *     والإيقاف قبل العرض والاستئناف بعده، وطلب واحد لكل موضع/ريل.
 *  3. Stories: الإعلان بين مجموعات القصص، والانتقال يُؤجَّل حتى إغلاقه.
 *  4. بانر الشعبية: موصول بنافذة الوسم ويحجز مساحة بدل تغطية الأزرار،
 *     ويُزال مع مستمعاته عند الإغلاق.
 *  5. مسار المكافأة على الأجهزة كما هو: زر ← متحكّم ← earnAdReward الخادمي،
 *     ولا منح من العميل.
 *
 * الاختبار يقرأ المصدر (لا DOM ولا SDK) لأن هذه الملفات مكوّنات React،
 * فقراراتها النقية مغطاة في formats/diagnostics/reelsInterstitial/popularityBanner.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const srcRoot = new URL('../..', import.meta.url);
const read = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, srcRoot)), 'utf8');

const reelsPage = read('./pages/ReelsPage.tsx');
const reelsInterstitial = read('./components/ads/ReelsInterstitial.tsx');
const adFrame = read('./components/ads/AdFrame.tsx');
const nativeAdFrame = read('./components/ads/NativeAdFrame.tsx');
const storiesBar = read('./components/StoriesBar.tsx');
const popularitySheet = read('./components/PopularityGiftsSheet.tsx');
const popularityHook = read('./hooks/usePopularityBanner.ts');
const earnButton = read('./components/EarnFreeAdButton.tsx');
const rewardUi = read('./lib/adRewardUi.ts');
const adRewards = read('./lib/adRewards.ts');

test('Feed: NativeAdFeed (قالب Medium) يبقى بطاقة التدفق على الأجهزة', () => {
  // AdFrame يوجّه التدفق إلى NativeAdFrame، وNativeAdFrame يستخدم NativeAdFeed.
  assert.equal(adFrame.includes("nativeFormatFor(placement) === 'native'"), true);
  assert.equal(adFrame.includes('<NativeAdFrame'), true);
  assert.equal(nativeAdFrame.includes('NativeAdFeed'), true);
  assert.equal(nativeAdFrame.includes('NativeAdTemplate'), true);
  assert.equal(nativeAdFrame.includes('Medium'), true);
});

test('Reels: Interstitial بين المقاطع على Android وحده، بلا شريحة في الـpager', () => {
  // Android: شرائح الإعلان داخل التسلسل تُلغى، والإعلان ملء الشاشة بين المقاطع.
  assert.equal(reelsPage.includes('reelsInterstitialAllowed()'), true);
  assert.equal(
    reelsPage.includes('const sequenceAdSlots = reelsInterstitial ? [] : adSlots;'),
    true,
  );
  assert.equal(reelsPage.includes('<ReelsInterstitial'), true);
  assert.equal(reelsPage.includes('settings={adsSettings}'), true);
  assert.equal(reelsPage.includes('slot={interstitialSlot}'), true);
  assert.equal(reelsPage.includes('reelId={currentPost?.id ?? null}'), true);
  assert.equal(reelsPage.includes('onDone={() => setInterstitialSlot(null)}'), true);

  // المكوّن لا يرسم شريحة (لا div): الإعلان ملء الشاشة من المزوّد وحده.
  assert.equal(reelsInterstitial.includes('<div'), false);
  // الإيقاف قبل الطلب، والاستئناف بعده — والفيديو لا يبقى موقوفاً.
  const suspendIndex = reelsInterstitial.indexOf(
    'suspendBackgroundMedia(REELS_INTERSTITIAL_SUSPENSION)',
  );
  const requestIndex = reelsInterstitial.indexOf('await requestAd(');
  assert.ok(suspendIndex > -1 && suspendIndex < requestIndex, 'الطلب قبل الإيقاف');
  assert.equal(
    reelsInterstitial.includes('resumeBackgroundMedia(REELS_INTERSTITIAL_SUSPENSION)'),
    true,
  );
  // إلغاء عند مغادرة الشاشة، وإعلان واحد لكل موضع/ريل في الجلسة.
  assert.equal(reelsInterstitial.includes('controller.abort()'), true);
  assert.equal(reelsInterstitial.includes('gateRef.current?.claim(key)'), true);
});

test('Stories: الإعلان بين المجموعات والانتقال مؤجَّل حتى إغلاقه', () => {
  assert.equal(storiesBar.includes('storyAdDue('), true);
  assert.equal(storiesBar.includes('<StoryAdOverlay'), true);
  // الاستحقاق يُسجَّل مؤجَّلاً، والانتقال لا يقع قبل إغلاق الإعلان.
  assert.equal(storiesBar.includes('pendingStoryAdAdvanceRef.current = true;'), true);
  assert.equal(
    storiesBar.includes('if (!pendingStoryAdAdvanceRef.current) return;'),
    true,
  );
});

test('بانر الشعبية: موصول بالنافذة ويُزيل مستمعاته عند الإغلاق', () => {
  assert.equal(popularitySheet.includes('usePopularityBanner(open)'), true);
  assert.equal(popularitySheet.includes('paddingBottom: bannerReserve'), true);
  // الخطّاف: متحكّم واحد، إغلاق يُزيل البانر، وإزالة المستمعين والمساحة.
  assert.equal(popularityHook.includes('createPopularityBannerController'), true);
  assert.equal(popularityHook.includes('void controller.dismiss();'), true);
  assert.equal(popularityHook.includes('void listener.remove();'), true);
  assert.equal(popularityHook.includes('setReserve(0)'), true);
});

test('مكافأة الأجهزة كما هي: الزر ← المتحكّم ← earnAdReward الخادمي فقط', () => {
  assert.equal(earnButton.includes('earnAdReward'), true);
  assert.equal(earnButton.includes('createAdRewardPressController'), true);
  // لا نجاح محلي في العميل: كل مسار غير النجاح يعيد reward: null.
  assert.equal(rewardUi.includes('reward: null'), true);
  // النداء الخادمي وحده (جلسة المكافأة عبر Edge Function) لم يتغيّر.
  assert.equal(adRewards.includes('supabase.functions.invoke('), true);
});
