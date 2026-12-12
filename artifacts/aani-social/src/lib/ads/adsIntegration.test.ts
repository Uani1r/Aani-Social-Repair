/**
 * اختبار تكامل مسارات الإعلانات — يثبت أن الأجزاء موصولة فعلاً، لا الدوال وحدها.
 *
 * يثبت:
 *  1. Feed: بطاقة NativeAdFeed (Medium) تلبس تخطيط بطاقة المنشور مع علامة
 *     «إعلان/ممول»، وبلا اسم أو صورة أو إعجابات مُختلقة، وبحجز ظهور.
 *  2. Reels: إعلان أصلي كامل الارتفاع داخل التسلسل العمودي على Android —
 *     بلا Interstitial ملء الشاشة، وبإيقاف فيديو الريل السابق واستئنافه.
 *  3. Stories: الإعلان بين مجموعات القصص، والانتقال يُؤجَّل حتى إغلاقه،
 *     والإغلاق/التخطي عند الفشل بلا شاشة سوداء.
 *  4. بانر الشعبية: موصول بنافذة الوسم ويحجز مساحة بدل تغطية الأزرار،
 *     ويُزال مع مستمعاته عند الإغلاق، ويعرض الرصيد الحقيقي.
 *  5. مسار المكافأة على الأجهزة: زر ← متحكّم ← earnAdReward الخادمي،
 *     ولا منح من العميل، والرصيد يُقرأ من جديد بعد التأكيد.
 *
 * الاختبار يقرأ المصدر (لا DOM ولا SDK) لأن هذه الملفات مكوّنات React،
 * فقراراتها النقية مغطاة في formats/reelsNativeAd/diagnostics/rules.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const srcRoot = new URL('../..', import.meta.url);
const read = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, srcRoot)), 'utf8');

const reelsPage = read('./pages/ReelsPage.tsx');
const reelAdSlide = read('./components/ads/ReelAdSlide.tsx');
const reelsNativeAd = read('./lib/ads/reelsNativeAd.ts');
const adFrame = read('./components/ads/AdFrame.tsx');
const nativeAdFrame = read('./components/ads/NativeAdFrame.tsx');
const storyAdOverlay = read('./components/ads/StoryAdOverlay.tsx');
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

test('Feed: بطاقة الإعلان تلبس تخطيط بطاقة المنشور مع علامة إعلان ظاهرة', () => {
  // نفس صنف بطاقة المنشور (الحشو والزاوية والحدود والخلفية والهامش).
  assert.equal(nativeAdFrame.includes('post-card fade-up relative ad-post-card'), true);
  // الرأس في موضع رأس بطاقة المنشور، ثم مساحة الأصول حيث وسائط المنشور.
  assert.equal(nativeAdFrame.includes('flex w-full items-start gap-4'), true);
  assert.equal(nativeAdFrame.includes('mt-3 min-h-[320px] w-full overflow-hidden rounded-xl'), true);
  // العلامتان ظاهرتان، ولا إطار إعلاني منفصل ولا خلفية سوداء غير متناسقة.
  assert.equal(nativeAdFrame.includes('>إعلان<'), true);
  assert.equal(nativeAdFrame.includes('>ممول<'), true);
  assert.equal(nativeAdFrame.includes('bg-zinc-900/60'), false, 'إطار إعلاني منفصل');
  // ولا اسم مستخدم أو صورة حساب أو إعجابات أو تعليقات مُختلقة.
  for (const fabricated of ['Avatar', 'displayName', 'likes', 'comments', 'Heart']) {
    assert.equal(
      nativeAdFrame.includes(fabricated),
      false,
      `عنصر مُختلق في بطاقة الإعلان: ${fabricated}`,
    );
  }
  // الحجز والظهور والسقف اليومي لم تتغيّر: حجز قبل الإنشاء وتأكيد عند الظهور.
  assert.equal(nativeAdFrame.includes('reserveAdImpression'), true);
  assert.equal(nativeAdFrame.includes('confirmAdImpression'), true);
  assert.equal(nativeAdFrame.includes('cancelAdImpression'), true);
});

test('Reels: إعلان أصلي داخل التسلسل، ولا Interstitial بديلاً عنه', () => {
  // Android: شريحة إعلان داخل التسلسل نفسه، والموضع غير المدعوم يُسقط.
  assert.equal(reelsPage.includes('reelsNativeAdSupported()'), true);
  assert.equal(reelsPage.includes('<ReelAdSlide'), true);
  assert.equal(reelsPage.includes('active={index === activeIndex}'), true);
  assert.equal(reelsPage.includes('near={reelsAdNear(activeIndex, index)}'), true);
  // لا Interstitial ولا استدعاء requestAd لموضع Reels.
  assert.equal(reelsPage.includes('ReelsInterstitial'), false, 'Interstitial ما زال مستخدماً');
  assert.equal(reelsPage.includes('reelsInterstitialAllowed'), false, 'بوّابة Interstitial ما زالت');
  assert.equal(reelAdSlide.includes('requestAd('), false, 'طلب التدفق العام في شريحة الريلز');
  // الشريحة كاملة الارتفاع: نفس صنف شريحة الريل.
  assert.equal(reelAdSlide.includes('reel-slide'), true);
  assert.equal(reelsNativeAd.includes("export const REELS_AD_SUSPENSION"), true);
  // الإيقاف والاستئناف كما في ReelSlide: ظهور الشريحة يوقف فيديو الريل السابق.
  assert.equal(reelAdSlide.includes('suspendBackgroundMedia(REELS_AD_SUSPENSION)'), true);
  assert.equal(reelAdSlide.includes('resumeBackgroundMedia(REELS_AD_SUSPENSION)'), true);
  // لا قفز في التمرير: لقطة تمرير Android تُسلّم السحب إلى WebView.
  assert.equal(reelAdSlide.includes('androidScrollSnapshot: usesScrollSnapshot('), true);
  assert.equal(reelAdSlide.includes('clipToViewport('), true);
  // ولا إعلان مكرر: طلب واحد بعد بدء الطلب، وإعادة قياس عند تبديل الشريحة.
  assert.equal(reelAdSlide.includes('if (!near || startedRef.current) return undefined;'), true);
  assert.equal(reelAdSlide.includes('managerRef.current?.invalidateLayout()'), true);
  // علامة «إعلان» ظاهرة دائماً: نص العلامة نفسه في الشريحة (الفراغات
  // والأسطر لا تغيّر النص المعروض)، والعنصر يحمل التسمية لقارئ الشاشة.
  const rendered = reelAdSlide.replace(/\s+/g, '');
  assert.equal(rendered.includes('>إعلان<'), true, 'علامة إعلان غير معروضة');
  assert.equal(rendered.includes('>ممول<'), true, 'علامة ممول غير معروضة');
  assert.equal(reelAdSlide.includes('aria-label="إعلان"'), true);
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
  // مشاهدة القصة الحالية تُوقف أثناء الإعلان وتُستأنف بعده، ولا يفقد المستخدم موضعه.
  assert.equal(storiesBar.includes('isPaused={isPaused || storyAdOpen}'), true);
  // الإغلاق والتخطي عند الفشل أو غياب المخزون: لا شاشة سوداء ولا تعليق انتقال.
  assert.equal(storyAdOverlay.includes('if (result.kind === \'ad\' && result.fullscreen)'), true);
  assert.equal(storyAdOverlay.includes('if (!seen) finish();'), true);
  assert.equal(storyAdOverlay.includes('onClick={close}'), true);
  // طلب واحد لكل فتح، وإلغاء عند إزالة الغلاف.
  assert.equal(storyAdOverlay.includes('requestGateRef.current?.shouldRequest()'), true);
  assert.equal(storyAdOverlay.includes('controller.abort()'), true);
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
  // واجهة المستخدم تميّز مراحل الانتظار الحقيقية (موافقة ← جلسة ← تحميل ←
  // عرض ← تحقق) بدل «جارٍ تجهيز» من النقر حتى نهاية التحقق.
  for (const phase of ["'consent'", "'session'", "'loading'", "'showing'", "'verifying'"]) {
    assert.equal(adRewards.includes(`reportPhase(${phase})`), true, `مرحلة مفقودة: ${phase}`);
  }
  assert.equal(earnButton.includes('adRewardPhaseLabel(phase)'), true);
  assert.equal(rewardUi.includes('AD_REWARD_PHASE_LABELS'), true);
  // ولا تجهيز مسبق لجلسة المكافأة (تحتل الجلسة المفتوحة الواحدة للخادم).
  assert.equal(adRewards.includes('prefetch'), false, 'تجهيز مسبق للجلسة');
});

test('وسم الشعبية: الرصيد الحقيقي بجانب الشحن ويُحدَّث بعد المكافأة المؤكَّدة', () => {
  // قراءة الرصيد من `user_wallets` عبر وحدة تفصل الفشل عن الصفر.
  assert.equal(popularitySheet.includes('fetchMyWalletBalancesForDisplay'), true);
  assert.equal(popularitySheet.includes('applyWallet'), true);
  // الرصيد معروض برمز العملة، ولا رقم عند تعذّر القراءة.
  assert.equal(popularitySheet.includes('data-wallet-balance'), true);
  assert.equal(popularitySheet.includes("aria-hidden=\"true\">🪙<"), true);
  assert.equal(popularitySheet.includes(': \'—\'}'), true);
  // زر الشحن يبقى معطّلاً حتى يكتمل تكامل Qi.
  assert.equal(popularitySheet.includes('خدمة الشحن غير متاحة'), true);
  assert.equal(popularitySheet.includes('onRewardGranted={() => void refreshWallet()}'), true);
});
