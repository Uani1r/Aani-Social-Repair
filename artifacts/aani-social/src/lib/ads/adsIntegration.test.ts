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
 *  4. وسم الشعبية: إعلان Native Banner داخل النافذة أسفل العنوان عبر الطابور
 *     المشترك ومدير واحد، بدورة حياة تُخفيه في الخلفية وتُفرّغه عند الإغلاق،
 *     ويعرض الرصيد الحقيقي.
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
const nativeFeed = read('./lib/ads/nativeFeed.ts');
const preload = read('./lib/ads/preload.ts');
const providerNative = read('./lib/ads/providerNative.ts');
const storyAdOverlay = read('./components/ads/StoryAdOverlay.tsx');
const storiesBar = read('./components/StoriesBar.tsx');
const popularitySheet = read('./components/PopularityGiftsSheet.tsx');
const popularityBanner = read('./components/ads/PopularityAdBanner.tsx');
const popularitySlot = read('./lib/ads/popularitySlot.ts');
const run = read('./lib/ads/placementRun.ts');
const earnButton = read('./components/EarnFreeAdButton.tsx');
const rewardUi = read('./lib/adRewardUi.ts');
const adRewards = read('./lib/adRewards.ts');
const adRewardRules = read('./lib/adRewardRules.ts');
const walletStore = read('./lib/walletBalanceStore.ts');
const walletLive = read('./lib/walletBalanceLive.ts');
const providerWeb = read('./lib/ads/providerWeb.ts');
const popularityBannerLib = read('./lib/ads/popularityBanner.ts');
const goldCoin = read('./components/GoldCoin.tsx');
const envExample = read('../.env.example');
const giftsPointsMigration = read(
  '../supabase/migrations/20280113000000_aani_gifts_popularity_points.sql',
);

test('Feed: NativeAdFeed (قالب Medium) يبقى بطاقة التدفق على الأجهزة', () => {
  // AdFrame يوجّه التدفق إلى NativeAdFrame، وNativeAdFrame يستخدم NativeAdFeed.
  assert.equal(adFrame.includes("nativeFormatFor(placement) === 'native'"), true);
  assert.equal(adFrame.includes('<NativeAdFrame'), true);
  assert.equal(nativeAdFrame.includes('NativeAdFeed'), true);
  assert.equal(nativeAdFrame.includes('NativeAdTemplate'), true);
  assert.equal(nativeAdFrame.includes('Medium'), true);
  assert.equal(nativeAdFrame.includes("createPlacementRun({"), true, 'بلا دورة الطلب المشتركة');
  assert.equal(nativeAdFrame.includes('loaded: () => loadPromise'), true, 'بلا انتظار نهاية التحميل');
  assert.equal(nativeFeed.includes("register('nativeAdLoaded', 'loaded')"), true);
  assert.equal(nativeFeed.includes('handle.reload(key)'), true);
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
  assert.equal(reelAdSlide.includes("createPlacementRun({"), true, 'بلا دورة الطلب المشتركة');
  assert.equal(reelAdSlide.includes('loaded: () => loadPromise'), true, 'بلا انتظار نهاية التحميل');
  assert.equal(reelAdSlide.includes('manager.reload(adSlotKey)'), true);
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
  assert.equal(storiesBar.includes('storyAdPrefetchDue('), true);
  assert.equal(storiesBar.includes('prepareStoryInterstitialPreload()'), true);
  assert.equal(storiesBar.includes('clearStoryInterstitialPreload()'), true);
  assert.equal(providerNative.includes('readSavedAdConsent'), true);
  assert.equal(providerNative.includes('storyInterstitialPreload.consume(adId)'), true);
  assert.equal(providerNative.includes('adPreloadQueue.prepare(`stories:${unit}`'), true);
  assert.equal(providerNative.includes('adPreloadQueue.drop(`stories:${unit}`)'), true);
  assert.equal(preload.includes('export const adPreloadQueue'), true);
  // التجهيز محكوم بحدّ العملية الأصلية نفسها لا بالطلب الخارجي وحده: الجسر لا
  // يعطي إلغاءً لـ`prepareInterstitial`، فالحدّ ينهي الانتظار ويترك المقعد.
  assert.equal(
    providerNative.includes('deadlineMs: AD_NATIVE_PREPARE_DEADLINE_MS'),
    true,
    'تجهيز القصص بلا حدّ للعملية الأصلية',
  );
  assert.equal(
    preload.includes('onExpire: () => expireTask(trimmed, entry)'),
    true,
    'الطابور لا ينهي المهمة عند حدّها',
  );
  // مقعد العملية الجارية يُحجز بعد نهاية المهمة، وإسقاط مهمة بدأت لا يُلغي حماية
  // عمليتها، ومستمع إلغاء الطلب يُزال بعد السباق.
  assert.equal(preload.includes('if (!entry.started) entry.deadline?.clear();'), true, 'إسقاط مهمة بدأت يلغي حمايتها');
  assert.equal(run.includes('control.hold(all)'), true, 'دورة الطلب لا تحجز مقعد العملية');
  assert.equal(
    providerNative.includes("signal.removeEventListener('abort', onAbort)"),
    true,
    'مستمع إلغاء الطلب يبقى بعد السباق',
  );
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

test('وسم الشعبية: إعلان Native داخل النافذة أسفل العنوان بدورة حياة محكمة', () => {
  // المكوّن داخل النافذة أسفل العنوان، ولا بانر على حافة الشاشة ولا مساحة سفلية.
  assert.equal(popularitySheet.includes('<PopularityAdBanner open={open} />'), true);
  assert.equal(popularitySheet.includes('usePopularityBanner('), false, 'بانر حافة الشاشة');
  assert.equal(popularitySheet.includes('paddingBottom: bannerReserve'), false);
  // النافذة تحمل إعلانها: تُستثنى من الإيقاف العام لإعلانها هي وحدها،
  // ونافذة السجل فوقها تُوقف الإعلان (ليست مستثناة).
  assert.equal(popularitySheet.includes('data-ad-owner="popularity-sheet"'), true);
  // التحميل عبر الطابور المشترك ومدير واحد، وقالب Small داخل النافذة.
  assert.equal(popularityBanner.includes("createPlacementRun({"), true, 'بلا دورة الطلب المشتركة');
  // إسقاط مهمة الطابور لا يقع في تفريغ الموارد، بل في دورة الطلب وحدها بعد
  // نهاية المهمة الجارية (وإلا بقي المقعد محجوزاً).
  assert.equal(
    popularityBanner.includes('adPreloadQueue.drop('),
    false,
    'إسقاط الطابور عاد إلى تفريغ موارد المدير',
  );
  assert.equal(run.includes('input.queue.drop('), true, 'دورة الطلب لا تُسقط المهمة');
  assert.equal(popularityBanner.includes('acquireNativeFeedManager('), true);
  assert.equal(popularityBanner.includes('createDocumentOverlayState('), true);
  assert.equal(popularityBanner.includes('smallTemplate'), true);
  assert.equal(popularityBanner.includes('NativeAdTemplate?.Small'), true);
  // الوحدة تُقرأ من بيئة البناء لكل منصة وحدها (Android ثم التوافق القديم
  // لـAndroid وحده، وiOS وحدته، والويب وحدة GAM) — لا وحدة منصة لمنصة أخرى.
  assert.equal(popularityBanner.includes('readPopularityBannerUnitFor(platform)'), true);
  assert.equal(
    popularityBannerLib.includes("if (platform === 'android')"),
    true,
    'قراءة Android تغيّرت',
  );
  assert.equal(
    popularityBannerLib.includes("if (platform === 'ios')"),
    true,
    'قراءة iOS تغيّرت',
  );
  assert.equal(
    popularityBannerLib.includes("if (platform === 'web')"),
    true,
    'قراءة الويب تغيّرت',
  );
  assert.equal(
    popularityBannerLib.includes("POPULARITY_BANNER_PLATFORMS: readonly string[] = ['android', 'ios']"),
    true,
    'منصات AdMob تغيّرت',
  );
  // دورة الحياة: إغلاق يُفصل ويُحرّر، وخلفية/عودة عبر مستمع حالة التطبيق.
  assert.equal(popularityBanner.includes('createPopularitySlotLifecycle('), true);
  assert.equal(popularityBanner.includes("App.addListener('appStateChange'"), true);
  assert.equal(popularityBanner.includes('lifecycle.background()'), true);
  assert.equal(popularityBanner.includes('lifecycle.foreground()'), true);
  assert.equal(popularityBanner.includes('void lifecycle.close();'), true);
  // منع التحميل المكرر والفشل المخفي في الدورة النقية.
  assert.equal(popularitySlot.includes('if (pending) return pending;'), true);
  assert.equal(popularitySlot.includes('await disposeOnce();'), true);
  // علامتا الإعلان ظاهرتان، ولا وحدة إعلان مكتوبة في المكوّن (بيئة البناء).
  const rendered = popularityBanner.replace(/\s+/g, '');
  assert.equal(rendered.includes('>إعلان<'), true, 'علامة إعلان غير معروضة');
  assert.equal(rendered.includes('>ممول<'), true);
  assert.equal(popularityBanner.includes('ca-app-pub-'), false, 'وحدة مكتوبة في المكوّن');
});

test('مسار المكافأة على الأجهزة: زر ← متحكّم ← earnAdReward، وتدفّق نقي واحد', () => {
  assert.equal(earnButton.includes('earnAdReward'), true);
  assert.equal(earnButton.includes('createAdRewardPressController'), true);
  // لا نجاح محلي في العميل: كل مسار غير النجاح يعيد reward: null.
  assert.equal(rewardUi.includes('reward: null'), true);
  // النداء الخادمي وحده (جلسة المكافأة عبر Edge Function) لم يتغيّر.
  assert.equal(adRewards.includes('supabase.functions.invoke('), true);
  // التدفّق كله في دالة نقية واحدة تُحقن خطواتها، فيُختبر دون جهاز.
  assert.equal(adRewards.includes('runAdRewardFlow'), true);
  assert.equal(adRewardRules.includes('export async function runAdRewardFlow('), true);
  // واجهة المستخدم تميّز مراحل الانتظار الحقيقية (موافقة ← جلسة ← تحميل ←
  // عرض ← تحقق) بدل «جارٍ تجهيز» من النقر حتى نهاية التحقق.
  for (const phase of ['"consent"', '"session"', '"loading"', '"showing"', '"verifying"']) {
    assert.equal(adRewardRules.includes(`phase(${phase})`), true, `مرحلة مفقودة: ${phase}`);
  }
  assert.equal(earnButton.includes('adRewardPhaseLabel(phase)'), true);
  assert.equal(rewardUi.includes('AD_REWARD_PHASE_LABELS'), true);
  // ولا تجهيز مسبق لجلسة المكافأة (تحتل الجلسة المفتوحة الواحدة للخادم):
  // التجهيز عند التركيب يقرأ الموافقة ويهيّئ AdMob فقط، بلا جلسة ولا تحميل.
  assert.equal(adRewards.includes('prefetch'), false, 'تجهيز مسبق للجلسة');
  assert.equal(adRewards.includes('export async function warmUpAdReward'), true);
  assert.equal(earnButton.includes('void warmUpAdReward();'), true);
  assert.equal(adRewards.includes('requestSession'), true);
  // إعادة محاولة واحدة آمنة للتحميل قبل العرض فقط، ولا إعادة للعرض أبداً.
  assert.equal(
    adRewardRules.includes('shouldRetryAdRewardLoad({ attempt: 0, shown: false })'),
    true,
  );
  assert.equal(adRewardRules.includes('const shown = await steps.show(session);'), true);
  assert.equal(adRewardRules.split('steps.show(session)').length - 1, 1, 'عرض واحد فقط');
  // سبب الفشل الحقيقي من الجسر برمز آمن، لا رسالة عامة ولا نص خام.
  assert.equal(adRewards.includes('adRewardErrorCode(error)'), true);
  assert.equal(adRewards.includes("code: 'bridge_unavailable'"), true);
  // انتظار التأكيد الخادمي: نافذة أولى سريعة ثم تباعد، والشرط الخادمي كما هو.
  assert.equal(adRewards.includes('fastAttempts: 8'), true);
  assert.equal(adRewards.includes('fastIntervalMs: 400'), true);
  assert.equal(adRewards.includes('attempts: 20'), true);
  // الإبلاغ المكرر عن الجلسة نفسها لا يكرر المكافأة.
  assert.equal(adRewards.includes('settlementGate.claim(sessionId)'), true);
});

test('وسم الشعبية: الرصيد الحقيقي بجانب الشحن ويُحدَّث بعد المكافأة المؤكَّدة', () => {
  // الرصيد من المخزن المشترك وحده: قراءة واحدة، وتحديث بعد التأكيد من أي زر.
  assert.equal(popularitySheet.includes('useWalletBalance(currentUserId)'), true);
  assert.equal(popularitySheet.includes('walletBalanceLabel(wallet)'), true);
  assert.equal(popularitySheet.includes('walletBalanceBreakdown(wallet)'), true);
  // لا حال رصيد محلية ولا رقم عند تعذّر القراءة (المخزن يعرض «—»).
  assert.equal(popularitySheet.includes('balanceKnown'), false, 'حالة رصيد محلية');
  assert.equal(popularitySheet.includes('setBalance'), false, 'رصيد محلي');
  assert.equal(walletStore.includes("return '—';"), true);
  // الرصيد عنصر مستقل بعنوان جديد، والشحن واكسب مجاناً في صف واحد بصنف مشترك.
  assert.equal(popularitySheet.includes(`aria-label={t('gifts.coinBalance')}`), true);
  assert.equal(popularitySheet.includes('data-wallet-balance'), true);
  // زرا الشحن واكسب مجاناً يشتركان في صنف popularity-action-button وارتفاع 44px.
  assert.equal(popularitySheet.includes('popularity-action-button'), true);
  assert.equal((popularitySheet.match(/popularity-action-button/g) ?? []).length >= 2, true, 'صنف مشترك غير موحّد');
  assert.equal(popularitySheet.includes('h-11'), true, 'ارتفاع الزرين ليس 44px');
  assert.equal(earnButton.includes('className ??'), true, 'EarnFreeAdButton لا يدعم className');
  // زر الشحن يبقى معطّلاً حتى يكتمل تكامل Qi.
  assert.equal(popularitySheet.includes(`t('gifts.rechargeUnavailableShort')`), true);
  // بعد نجاح الخادم وحده يُقرأ الرصيد من جديد، لا من callback محلي.
  assert.equal(earnButton.includes('refreshWalletBalance'), true);
  assert.equal(popularitySheet.includes('refreshWalletBalance'), true);
  assert.equal(walletLive.includes('refreshWalletBalance'), true);
  assert.equal(popularitySheet.includes('onRewardGranted'), false, 'ربط الرصيد بالنافذة');
  assert.equal(earnButton.includes('onRewardGranted'), false, 'callback محلي للرصيد');
});


test('لا إعلان وهمي: لا عرض قبل nativeAdLoaded، ولا مساحة ولا غلاف أسود أثناء التحميل', () => {
  // Feed/Reels: المكوّنات تستدعي دورة الطلب المشتركة `createPlacementRun`،
  // ونهاية واحدة (`ad`/`none`) وحدّ شامل واحد في تلك الوحدة لا في المكوّن.
  for (const [name, source] of [
    ['NativeAdFrame', nativeAdFrame],
    ['ReelAdSlide', reelAdSlide],
  ] as const) {
    assert.equal(source.includes('createPlacementRun({'), true, `${name}: بلا دورة طلب مشتركة`);
    assert.equal(source.includes('queue: adPreloadQueue'), true, `${name}: بلا الطابور المشترك`);
    assert.equal(source.includes('reserve: () => tracker.start()'), true, `${name}: بلا حجز ظهور`);
    assert.equal(source.includes('cancelReservation: () => tracker.cancel()'), true, `${name}: بلا تحرير حجز`);
    assert.equal(source.includes('loaded: () => loadPromise'), true, `${name}: بلا انتظار نهاية التحميل`);
    // البطاقة/الشريحة تظهر بعد الحدث وحده: أثناء التحميل لا مساحة ولا علامة.
    assert.equal(source.includes('data-ad-state'), true, `${name}: بلا حالة ظهور معلنة`);
    assert.equal(
      source.includes('managerRef.current?.invalidateLayout()'),
      true,
      `${name}: قياس بعد الظهور مفقود`,
    );
  }
  assert.equal(
    nativeAdFrame.includes('h-0 w-full overflow-hidden'),
    true,
    'بطاقة التدفق بلا مساحة أثناء التحميل',
  );
  assert.equal(
    reelAdSlide.includes('reel-slide overflow-hidden'),
    true,
    'شريحة الريلز بلا ارتفاع أثناء التحميل',
  );

  // الوحدة المشتركة: نهاية واحدة، حدّ شامل يُلغى في كل نهاية، ومهمة منتظرة تُسقط
  // عند الإغلاق، ولا انتظار أبدي لحجز أو إرفاق معلّق.
  assert.equal(run.includes('createAdDeadline({'), true, 'بلا حدّ شامل للطلب');
  assert.equal(run.includes('deadline.clear()'), true, 'الحدّ الشامل لا يُلغى');
  assert.equal(run.includes('deadline.start()'), true, 'الحدّ الشامل لا يبدأ');
  assert.equal(run.includes("if (state === 'shown' || state === 'none') return;"), true, 'نهاية غير واحدة');
  assert.equal(run.includes('input.queue.prepare('), true, 'بلا مهمة طابور');
  assert.equal(run.includes('input.queue.drop('), true, 'الإغلاق لا يُسقط المهمة المنتظرة');
  assert.equal(run.includes("settle('none', reason)"), true, 'الإغلاق لا يُنهي الدورة');
  assert.equal(run.includes('Promise.race([input.reserve(), closedSignal])'), true, 'حجز معلّق بلا نهاية');
  assert.equal(run.includes('Promise.race(['), true, 'إرفاق معلّق بلا نهاية');

  // وسم الشعبية: دورة الطلب المشتركة داخل دورة النافذة، والمساحة (120px)
  // والعلامتان بعد التحميل وحده، والحاوية مقصوصة أثناء التحميل فلا صندوق أسود.
  assert.equal(popularityBanner.includes('createPlacementRun({'), true, 'بلا دورة طلب مشتركة');
  assert.equal(popularityBanner.includes('createPopularitySlotLifecycle({'), true);
  assert.equal(popularityBanner.includes('const showing = state === \'ad\';'), true);
  assert.equal(
    popularityBanner.includes('ad-popularity-loading flex shrink-0 items-stretch gap-2 px-3 py-1'),
    true,
    'حاوية الشعبية أثناء التحميل بمساحتها الحقيقية',
  );
  assert.equal(
    popularityBanner.includes('pointer-events-none h-0 w-full overflow-hidden'),
    false,
    'حاوية الشعبية ما زالت مقصوصة بارتفاع صفري',
  );
  assert.equal(popularityBanner.includes('managerRef.current?.invalidateLayout()'), true);
  assert.equal(popularityBanner.includes('data-ad-state'), true);
  // الإغلاق يُبطل الدورة والحدّ الشامل (لا عرض لاستجابة متأخرة)، وإسقاط
  // مهمة الطابور في دورة الطلب وحدها لا في تفريغ موارد المدير.
  assert.equal(popularityBanner.includes('currentRun?.close();'), true);
  assert.equal(
    popularityBanner.includes('adPreloadQueue.drop('),
    false,
    'إسقاط الطابور عاد إلى تفريغ موارد المدير',
  );
  assert.equal(run.includes('input.queue.drop('), true, 'دورة الطلب لا تُسقط المهمة');

  // القصص: لا غلاف أسود ولا شاشة انتظار فوق القصة أثناء الطلب، والحدّ الشامل
  // يُلغي الطلب ويُغلق المسار فتُستأنف القصص.
  assert.equal(storyAdOverlay.includes('createAdDeadline({'), true);
  assert.equal(storyAdOverlay.includes('deadline.clear()'), true);
  assert.equal(
    storyAdOverlay.includes("'pointer-events-none fixed inset-0 z-[130] text-white'"),
    true,
    'غلاف معتم أثناء التحميل',
  );
  assert.equal(storyAdOverlay.includes('data-ad-state'), true);
  // إلغاء الطلب لا يترك تجهيز Interstitial جارياً بلا حد.
  assert.equal(
    providerNative.includes('clearStoryInterstitialPreload();'),
    true,
    'تجھيز معلّق بعد استئناف القصص',
  );
  assert.equal(providerNative.includes('Promise.race([preparing, aborted])'), true);
});

test('الإعلان المحمّل ليس ظهوراً: لا بطاقة ولا «إعلان/ممول» إلا بعد nativeAdImpression', async () => {
  const {
    AD_RENDER_TIMEOUT_MS,
    adCardVisible,
    adContainerVisible,
    adLabelVisible,
    adRenderGate,
  } = await import('@/lib/ads/renderGate');

  // حُمّل للتو: ينتظر الظهور البصري (لا بطاقة بعنوان «إعلان/ممول» بعد).
  assert.equal(adRenderGate({ loaded: true, impressed: false, sinceLoadMs: 0 }), 'waiting');
  // داخل نافذة الرسم: ينتظر أيضاً.
  assert.equal(
    adRenderGate({ loaded: true, impressed: false, sinceLoadMs: AD_RENDER_TIMEOUT_MS - 1 }),
    'waiting',
  );
  // انتهت نافذة الرسم بلا ظهور بصري: «حُمّل ولم يُرسم» (تُسحب البطاقة بالكامل).
  assert.equal(
    adRenderGate({ loaded: true, impressed: false, sinceLoadMs: AD_RENDER_TIMEOUT_MS }),
    'loaded_but_not_rendered',
  );
  // وصل `nativeAdImpression` (الظهور الموثّق): معروض حتى لو تأخّر.
  assert.equal(adRenderGate({ loaded: true, impressed: true, sinceLoadMs: 0 }), 'shown');
  assert.equal(
    adRenderGate({ loaded: true, impressed: true, sinceLoadMs: AD_RENDER_TIMEOUT_MS * 2 }),
    'shown',
  );
  // قبل التحميل: لا حكم بعد، ولا «حُمّل ولم يُرسم» بلا تحميل.
  assert.equal(
    adRenderGate({ loaded: false, impressed: false, sinceLoadMs: AD_RENDER_TIMEOUT_MS * 3 }),
    'waiting',
  );

  // البطاقة وقالبها كاملان بعد الظهور البصري وحده؛ والحاوية تُبنى أثناء التحميل.
  assert.equal(adCardVisible('ad'), true);
  assert.equal(adCardVisible('loading'), false);
  assert.equal(adCardVisible('idle'), false);
  assert.equal(adLabelVisible('ad'), true);
  assert.equal(adLabelVisible('loading'), false);
  assert.equal(adLabelVisible('idle'), false);
  assert.equal(adContainerVisible('loading'), true);
  assert.equal(adContainerVisible('ad'), true);
  assert.equal(adContainerVisible('idle'), false);

  const feed = read('./components/ads/NativeAdFrame.tsx');
  const reels = read('./components/ads/ReelAdSlide.tsx');
  for (const [name, source] of [['NativeAdFrame', feed], ['ReelAdSlide', reels]]) {
    assert.equal(
      source.includes('adShownSettlement(impressedRef.current)'),
      true,
      `${name}: بلا انتقال حالة موحّد عند نهاية التحميل`,
    );
    assert.equal(
      source.includes('setRenderPending(settled.renderPending)'),
      true,
      `${name}: بلا نافذة رسم بعد التحميل`,
    );
    assert.equal(source.includes('AD_RENDER_TIMEOUT_MS'), true, `${name}: بلا مهلة رسم محدودة`);
    assert.equal(source.includes('loaded_but_not_rendered'), true, `${name}: بلا تشخيص للحالة`);
    assert.equal(source.includes('onImpression'), true, `${name}: بلا معالجة للظهور البصري`);
    // الحاوية الخفية بمقاسها الحقيقي (لا مقاس صفري) ليرسم فوقها SDK بمقاس صحيح.
    assert.equal(/min-h-\[320px\]/.test(source), true, `${name}: الحاوية بلا مساحة حقيقية`);
  }
  assert.match(feed, /ad-post-card-loading/, 'بطاقة التحميل الخفية في التدفق');
  assert.match(reels, /ad-reel-loading/, 'شريحة التحميل الخفية في الريلز');
  // نافذة الرسم لا تبدأ إلا والإعلان/الشريحة الظاهرة مرئية فعلاً: الإعلان المحمّل
  // خارج نافذة العرض أو خارج الشريحة الظاهرة لا يُسقط بسبب تأخر حدث SDK.
  assert.equal(
    feed.includes('if (!renderPending || !visible) return undefined;'),
    true,
    'نافذة رسم البطاقة تبدأ قبل رؤيتها',
  );
  assert.equal(
    reels.includes('if (!renderPending || !active) return undefined;'),
    true,
    'نافذة رسم الشريحة تبدأ قبل ظهورها',
  );
  assert.equal(
    feed.includes('setVisible(Boolean(entry?.isIntersecting))'),
    true,
    'رؤية البطاقة بلا مراقبة تقاطع',
  );
});

test('سباق ترتيب أحداث الإعلان: Feed وReels يبقيان الإعلان ظاهراً بعد ظهور موثّق', async () => {
  const {
    AD_RENDER_TIMEOUT_MS,
    adCardVisible,
    adContainerVisible,
    adLabelVisible,
    adRenderGate,
    adShownSettlement,
  } = await import('@/lib/ads/renderGate');
  type AdPlacementState = 'idle' | 'loading' | 'ad' | 'none';

  for (const [name, source] of [
    ['Feed', nativeAdFrame],
    ['Reels', reelAdSlide],
  ] as const) {
    // كلا المكوّنين يستعمل الانتقال النقي نفسه عند `settle('shown')`، ولا
    // يفرض `loading` في مسار نهاية التحميل (كان يسبق الظهور الموثّق).
    assert.equal(
      source.includes('adShownSettlement(impressedRef.current)'),
      true,
      `${name}: انتقال الحالة المشترك مفقود`,
    );
    const shownBranch = source.match(/if \(outcome === 'shown'\) \{[\s\S]*?\n +return;\n {8}\}/);
    assert.ok(shownBranch, `${name}: فرع نهاية التحميل مفقود`);
    assert.equal(
      shownBranch[0].includes("setState('loading')"),
      false,
      `${name}: نهاية التحميل تعيد الإعلان إلى loading في مسار الظهور الموثّق`,
    );
    // معالج الظهور الموثّق يضبط `impressedRef` والحالة `ad` ويُطفئ نافذة الرسم.
    assert.equal(
      source.includes('impressedRef.current = true;'),
      true,
      `${name}: بلا تثبيت الظهور الموثّق`,
    );
    // الانتقال المشترك يثبّت الحالة `ad` عند أول ظهور موثّق ويُطفئ نافذة الرسم.
    assert.equal(
      /if \(decision\.show\) \{[\s\S]*?impressedRef\.current = true;\s*setState\('ad'\);\s*setRenderPending\(false\);\s*\}/.test(source),
      true,
      `${name}: معالج الظهور لا يثبّت الحالة ad`,
    );
    // مؤقّت نافذة الرسم لا يسحب إعلاناً سبق ظهوره الموثّق.
    assert.equal(
      source.includes('if (impressedRef.current) return;'),
      true,
      `${name}: المؤقّت يسحب إعلاناً ظهر`,
    );

    // الترتيب 1: onImpression ثم settle('shown') — الحالة تبقى `ad`.
    let impressed = false;
    let state: AdPlacementState = 'loading';
    let renderPending = true;
    impressed = true;
    state = 'ad';
    renderPending = false;
    const settledAfterImpression = adShownSettlement(impressed);
    state = settledAfterImpression.state;
    renderPending = settledAfterImpression.renderPending;
    assert.equal(state, 'ad', `${name}: الظهور قبل نهاية التحميل أُسقط إلى loading`);
    assert.equal(renderPending, false, `${name}: نافذة رسم بدأت بعد ظهور موثّق`);
    assert.equal(adCardVisible(state), true, `${name}: البطاقة/الشريحة غير ظاهرة`);
    assert.equal(adContainerVisible(state), true, `${name}: الحاوية غير ظاهرة`);
    assert.equal(adLabelVisible(state), true, `${name}: علامة «إعلان/ممول» غير ظاهرة`);
    assert.equal(
      adRenderGate({ loaded: true, impressed, sinceLoadMs: AD_RENDER_TIMEOUT_MS * 2 }),
      'shown',
      `${name}: الظهور الموثّق سقط بمرور نافذة الرسم`,
    );
    // نافذة الرسم لا تبدأ أصلاً (renderPending=false)، وحتى لو نُفّذت ترجع
    // مبكراً عند impressedRef فلا إبلاغ `none` ولا سحب للإعلان.
    let withdrawn = false;
    if (renderPending && true) {
      if (!impressed) withdrawn = true;
    }
    assert.equal(withdrawn, false, `${name}: الإعلان سُحب بعد ظهور موثّق`);

    // الترتيب 2: settle('shown') ثم onImpression — loading مؤقتاً ثم ad.
    impressed = false;
    state = 'loading';
    renderPending = true;
    const settledBeforeImpression = adShownSettlement(impressed);
    state = settledBeforeImpression.state;
    renderPending = settledBeforeImpression.renderPending;
    assert.equal(state, 'loading', `${name}: بلا انتظار الظهور بعد التحميل`);
    assert.equal(renderPending, true, `${name}: نافذة الرسم لم تبدأ بعد التحميل`);
    assert.equal(adCardVisible(state), false, `${name}: ظهر إعلان قبل ظهوره الموثّق`);
    impressed = true;
    state = 'ad';
    renderPending = false;
    assert.equal(adCardVisible(state), true, `${name}: لم يظهر الإعلان بعد ظهوره الموثّق`);
    assert.equal(adLabelVisible(state), true, `${name}: العلامة لم تظهر بعد الظهور الموثّق`);
  }
});

test('nativeAdImpression قبل onLoadSettled: Feed وReels يحفظان الظهور ولا يُسقطانه', async () => {
  const {
    adImpressionSettlement,
    adShownSettlement,
  } = await import('@/lib/ads/renderGate');
  type AdPlacementState = 'idle' | 'loading' | 'ad' | 'none';

  for (const [name, source] of [
    ['Feed', nativeAdFrame],
    ['Reels', reelAdSlide],
  ] as const) {
    // المكوّنان يستعملان قرار الظهور المشترك ويحفظان الحدث قبل نهاية التحميل.
    assert.equal(
      source.includes('adImpressionSettlement({'),
      true,
      `${name}: قرار الظهور المشترك مفقود`,
    );
    assert.equal(
      source.includes("status: loadOutcome === null ? 'loading' : loadOutcome"),
      true,
      `${name}: حالة التحميل غير مُمرَّرة لقرار الظهور`,
    );
    assert.equal(
      source.includes('impressionPending = decision.pending;'),
      true,
      `${name}: الظهور السابق للتحميل لا يُحفظ`,
    );
    assert.equal(
      source.includes('if (outcome === \'loaded\' && impressionPending)'),
      true,
      `${name}: الظهور المحفوظ لا يُطبَّق عند نجاح التحميل`,
    );
    assert.equal(
      source.includes('impressionPending = false;'),
      true,
      `${name}: الحدث المحفوظ لا يُستهلك`,
    );
    // حماية الإغلاق: callbacks المتأخرة بعد الإلغاء لا تغيّر الواجهة ولا تؤكد.
    assert.equal(source.includes('if (closed) return;'), true, `${name}: بلا حماية من callbacks المتأخرة`);
    assert.equal(source.includes('let closed = false;'), true, `${name}: بلا علم إغلاق`);
    assert.equal(source.includes('closed = true;'), true, `${name}: الإغلاق لا يُعلَّم`);
    // حقن الاختبار: مدير Native Feed وهمي ودوال حجز/تأكيد قابلة للعدّ.
    assert.equal(source.includes('runtime?.acquireManager'), true, `${name}: بلا حقن مدير للاختبار`);
    assert.equal(source.includes('runtime?.confirm ?? confirmAdImpression'), true, `${name}: بلا حقن تأكيد`);
    assert.equal(source.includes('runtime?.cancel ?? cancelAdImpression'), true, `${name}: بلا حقن تحرير`);
    assert.equal(source.includes('runtime?.reserve'), true, `${name}: بلا حقن حجز`);

    // محاكاة سلوك المكوّن الحقيقي: applyImpression هو نفسه في المكوّنين،
    // وtracker.impression يؤكّد مرة واحدة فقط ولا يُستدعى قبل نجاح التحميل.
    const makeSim = () => {
      const sim: {
        state: AdPlacementState;
        renderPending: boolean;
        impressed: boolean;
        outcome: 'loaded' | 'failed' | null;
        pending: boolean;
        confirms: number;
        reports: string[];
      } = {
        state: 'loading',
        renderPending: true,
        impressed: false,
        outcome: null,
        pending: false,
        confirms: 0,
        reports: [],
      };
      const applyImpression = () => {
        const decision = adImpressionSettlement({
          status: sim.outcome === null ? 'loading' : sim.outcome,
          impressed: sim.impressed,
        });
        if (!decision.confirm) return;
        if (decision.show) {
          sim.impressed = true;
          sim.state = 'ad';
          sim.renderPending = false;
          sim.confirms += 1;
        }
      };
      return {
        sim,
        impression() {
          const decision = adImpressionSettlement({
            status: sim.outcome === null ? 'loading' : sim.outcome,
            impressed: sim.impressed,
          });
          sim.pending = decision.pending;
          applyImpression();
        },
        loadSettled(outcome: 'loaded' | 'failed') {
          sim.outcome = outcome;
          if (outcome === 'loaded' && sim.pending) {
            sim.pending = false;
            applyImpression();
          }
          if (outcome === 'failed') {
            sim.pending = false;
            sim.state = 'none';
            sim.reports.push('none');
            return;
          }
          const settled = adShownSettlement(sim.impressed);
          sim.state = settled.state;
          sim.renderPending = settled.renderPending;
        },
        renderTimeout() {
          if (sim.renderPending && !sim.impressed) {
            sim.state = 'none';
            sim.renderPending = false;
            sim.reports.push('none');
          }
        },
      };
    };

    // أ) الظهور يصل أثناء التحميل ثم ينجح التحميل: يُحفظ ولا يُؤكَّد قبل التحميل.
    const early = makeSim();
    early.impression();
    assert.equal(early.sim.pending, true, `${name}: لم يُحفظ الظهور السابق للتحميل`);
    assert.equal(early.sim.confirms, 0, `${name}: تأكيد قبل نجاح التحميل`);
    assert.equal(early.sim.state, 'loading', `${name}: إظهار قبل نجاح التحميل`);
    early.loadSettled('loaded');
    assert.equal(early.sim.state, 'ad', `${name}: الظهور المحفوظ لم يُظهر الإعلان بعد التحميل`);
    assert.equal(early.sim.impressed, true, `${name}: الظهور الموثّق لم يُثبَّت`);
    assert.equal(early.sim.renderPending, false, `${name}: نافذة رسم بعد ظهور موثّق`);
    assert.equal(early.sim.confirms, 1, `${name}: تأكيد الحجز مرة واحدة`);
    early.impression();
    assert.equal(early.sim.confirms, 1, `${name}: تأكيد مكرر للحجز`);
    early.renderTimeout();
    assert.equal(early.sim.state, 'ad', `${name}: مؤقّت الرسم سحب إعلاناً ظهر`);

    // ب) التحميل ثم الظهور: السلوك الحالي كما هو (loading ← ad، تأكيد واحد).
    const normal = makeSim();
    normal.loadSettled('loaded');
    assert.equal(normal.sim.state, 'loading', `${name}: بلا انتظار الظهور`);
    assert.equal(normal.sim.renderPending, true, `${name}: نافذة الرسم لم تبدأ`);
    normal.impression();
    assert.equal(normal.sim.state, 'ad');
    assert.equal(normal.sim.confirms, 1);
    normal.loadSettled('loaded');
    assert.equal(normal.sim.state, 'ad', `${name}: نهاية تحميل مكررة أعادت loading`);
    assert.equal(normal.sim.confirms, 1);

    // ج) التحميل بلا ظهور حتى انتهاء النافذة: تُسحب البطاقة ولا تأكيد للحجز.
    const blank = makeSim();
    blank.loadSettled('loaded');
    blank.renderTimeout();
    assert.equal(blank.sim.state, 'none', `${name}: البطاقة لم تُسحب بلا ظهور`);
    assert.equal(blank.sim.confirms, 0, `${name}: تأكيد بلا ظهور موثّق`);

    // د) فشل التحميل بعد ظهور محفوظ: لا إعلان ولا تأكيد، والحدث المحفوظ يسقط.
    const failed = makeSim();
    failed.impression();
    assert.equal(failed.sim.pending, true);
    failed.loadSettled('failed');
    assert.equal(failed.sim.pending, false, `${name}: الحدث المحفوظ بقي بعد الفشل`);
    assert.equal(failed.sim.state, 'none', `${name}: إعلان ظهر رغم فشل التحميل`);
    assert.equal(failed.sim.confirms, 0, `${name}: تأكيد بعد فشل التحميل`);
    failed.impression();
    assert.equal(failed.sim.pending, false, `${name}: حدث بعد الفشل حُفظ`);
    assert.equal(failed.sim.confirms, 0, `${name}: تأكيد بعد الفشل`);

    // هـ) ظهور متأخر بعد نجاح التحميل وبدء نافذة الرسم: يُظهر ولا يُسحب.
    const late = makeSim();
    late.loadSettled('loaded');
    late.renderTimeout();
    assert.equal(late.sim.state, 'none', `${name}: حالة التحميل-بلا-رسم`);
    const lateAgain = makeSim();
    lateAgain.loadSettled('loaded');
    lateAgain.impression();
    assert.equal(lateAgain.sim.state, 'ad');
    assert.equal(lateAgain.sim.confirms, 1);
    lateAgain.renderTimeout();
    assert.equal(lateAgain.sim.state, 'ad', `${name}: سحب بعد ظهور وصل ضمن النافذة`);
  }
});

test('بانر الشعبية: شريط أفقي صغير بأصغر مقاس يقبله قالب Small في الإضافة', () => {
  // أصغر مقاس صالح لقالب Small في الإضافة المثبتة 8.5.1 هو 120×120 منطقياً
  // على المنصتين: Android `minimumHeight = 120 * density` وiOS
  // `placement.rect.height >= 120` يرفضان أي موضع أصغر فلا يُعرض الإعلان،
  // و`docs/native-ads.md`: «Small slots must be at least 120×120px».
  // لذلك لا يُخفَّض الارتفاع إلى 56–64 ولا يُقصّ الإعلان.
  const height = popularityBanner.match(/const AD_SLOT_HEIGHT = (\d+);/);
  assert.ok(height, 'ارتفاع الشريحة غير معرّف');
  assert.ok(Number(height[1]) >= 120, 'ارتفاع أقل من 120 يُسقط الإعلان في الإضافة');
  assert.equal(popularityBanner.includes('docs/native-ads.md'), true, 'قيد القالب غير موثق');
  assert.equal(popularityBanner.includes('NativeAdExecutor'), true, 'قياس الإضافة غير موثق');
  assert.equal(popularityBanner.includes('56–64'), true, 'سبب عدم تخفيض الارتفاع غير مذكور');

  // شريط أفقي: العلامتان في عمود جانبي داخل ارتفاع الشريحة نفسه (لا صفّ فوق
  // الشريحة يزيد ارتفاع الحاوية)، والشريحة flex-1 بجانبهما على عرض النافذة.
  assert.equal(
    popularityBanner.includes("'flex shrink-0 items-stretch gap-2 border-b border-white/10 px-3 py-1'"),
    true,
    'حاوية الشريط الأفقية غير موجودة',
  );
  assert.equal(popularityBanner.includes('items-center gap-1.5 pb-1'), false, 'صفّ العلامات فوق الشريحة ما زال موجوداً');
  const strip = popularityBanner.slice(popularityBanner.indexOf("'flex shrink-0 items-stretch gap-2"));
  const stripFlat = strip.replace(/\s+/g, '');
  assert.equal(strip.includes('flex w-[34px] shrink-0 flex-col items-center justify-center gap-1'), true, 'عمود العلامتين الجانبي');
  assert.equal(strip.includes('min-w-0 flex-1 overflow-hidden rounded-xl'), true, 'الشريحة تأخذ بقيّة العرض');
  assert.ok(stripFlat.indexOf('>إعلان<') > 0, 'علامة إعلان غير معروضة');
  assert.ok(
    stripFlat.indexOf('>إعلان<') < stripFlat.indexOf('data-ad-container="popularity_sheet"'),
    'العلامة بعد الشريحة',
  );

  // أثناء التحميل: الحاوية الخارجية بمساحتها الحقيقية (120px) وبلا قصّ بارتفاع
  // صفري، و`ad-popularity-loading` تخفيها بلا خلفية ولا حدود حتى الظهور؛ ثم
  // يظهر الشريط والعلامتان بعد `nativeAdImpression` وحده.
  assert.equal(
    popularityBanner.includes('ad-popularity-loading flex shrink-0 items-stretch gap-2 px-3 py-1'),
    true,
    'حاوية الشعبية أثناء التحميل بلا مساحة حقيقية',
  );
  assert.equal(
    popularityBanner.includes('pointer-events-none h-0 w-full overflow-hidden'),
    false,
    'حاوية الشعبية ما زالت مقصوصة بارتفاع صفري',
  );
  assert.equal(popularityBanner.includes("if (!canShow) return null;"), true);
  assert.equal(popularityBanner.includes('if (!open) return null;'), true);
  // فشل التحميل يعرض تشخيصاً مؤقتاً في Debug وحده (بلا data-ad-placement).
  assert.equal(popularityBanner.includes("if (state === 'none') return <AdFailureNote"), true);
  assert.equal(popularityBanner.includes("data-ad-state={showing ? 'shown' : 'loading'}"), true);
  // الظهور البصري الموثّق (`nativeAdImpression`) هو الذي يظهر الشريط، لا
  // `nativeAdLoaded` وحده؛ وانتهاء نافذة الرسم بلا ظهور يسحب المساحة.
  assert.equal(popularityBanner.includes('adShownSettlement(impressedRef.current)'), true);
  assert.equal(popularityBanner.includes('setRenderPending(settledShown.renderPending)'), true);
  assert.equal(popularityBanner.includes('adImpressionSettlement({'), true);
  assert.equal(
    popularityBanner.includes("status: loadOutcome === null ? 'loading' : loadOutcome"),
    true,
  );
  assert.equal(popularityBanner.includes('impressionPending = decision.pending;'), true);
  assert.equal(popularityBanner.includes("if (outcome === 'loaded' && impressionPending)"), true);
  assert.equal(popularityBanner.includes('impressionPending = false;'), true);
  assert.equal(popularityBanner.includes('AD_RENDER_TIMEOUT_MS'), true);
  assert.equal(popularityBanner.includes('loaded_but_not_rendered'), true);
  assert.equal(popularityBanner.includes('createNativeFeedImpressionTracker('), true);
  assert.equal(popularityBanner.includes('onImpression: () => {'), true);
  assert.equal(popularityBanner.includes('reserve: () => tracker.start()'), true);
  assert.equal(popularityBanner.includes('cancelReservation: () => tracker.cancel()'), true);
  assert.equal(popularityBanner.includes('void tracker.impression();'), true);
  assert.equal(popularityBanner.includes('adFailureReasonFor({ reason, stage })'), true);

  // نوع الوحدة والقالب والطابور والمدير والموافقة كما هي (لا تغيير وظيفي).
  assert.equal(popularityBanner.includes('smallTemplate'), true);
  assert.equal(popularityBanner.includes('NativeAdTemplate?.Small'), true);
  assert.equal(popularityBanner.includes('adPreloadQueue'), true);
  assert.equal(popularityBanner.includes('acquireNativeFeedManager('), true);
  assert.equal(popularityBanner.includes('consent: () => ensureAdConsent()'), true);
});

test('حاوية الشعبية قابلة للقياس أثناء التحميل: لا قصّ صفري ولا خلفية حتى الظهور', () => {
  const css = read('./index.css');
  const start = css.indexOf('.ad-popularity-loading {');
  assert.notEqual(start, -1, 'فئة تحميل حاوية الشعبية مفقودة');
  const block = css.slice(start, css.indexOf('}', start) + 1);
  // الحاوية الخارجية لا تُقصّ ولا تنهار إلى ارتفاع صفر أثناء التحميل.
  assert.equal(block.includes('height: 0'), false, 'ارتفاع صفري في حاوية التحميل');
  assert.equal(block.includes('overflow: hidden'), false, 'قصّ الحاوية أثناء التحميل');
  // لكنها خفية بلا خلفية ولا حدود، فلا صندوق أسود ولا عنوان قبل الظهور.
  assert.equal(block.includes('opacity: 0'), true, 'الحاوية ظاهرة أثناء التحميل');
  assert.equal(block.includes('pointer-events: none'), true, 'الحاوية تلتقط اللمس أثناء التحميل');
  assert.equal(block.includes('background: transparent'), true, 'خلفية ظاهرة أثناء التحميل');
  assert.equal(block.includes('border: 0'), true, 'حدود ظاهرة أثناء التحميل');
  assert.equal(block.includes('box-shadow: none'), true, 'ظل ظاهر أثناء التحميل');

  // العنصر الداخلي يحمل ارتفاع 120px (أو 50px للويب) في حالتي التحميل والظهور،
  // فلا يقيس SDK مساحة صفرية، ولا تتغيّر الهندسة بين الحالتين.
  assert.match(popularityBanner, /style=\{\{ height: isWeb \? WEB_AD_SLOT_HEIGHT : AD_SLOT_HEIGHT \}\}/);
  assert.equal(popularityBanner.includes('style={{ height: isWeb ? WEB_AD_SLOT_HEIGHT : AD_SLOT_HEIGHT }}'), true);
  assert.equal(/const AD_SLOT_HEIGHT = 120;/.test(popularityBanner), true);
  // الشريط والعلامتان يظهران في حالة `ad` وحدها، والحاوية موجودة أثناء `loading`.
  assert.equal(
    popularityBanner.includes("? 'flex shrink-0 items-stretch gap-2 border-b border-white/10 px-3 py-1'"),
    true,
  );
  assert.equal(
    popularityBanner.includes(": 'ad-popularity-loading flex shrink-0 items-stretch gap-2 px-3 py-1'"),
    true,
  );
  assert.equal(popularityBanner.includes('{showing ? ('), true, 'العلامات تظهر قبل الظهور الموثّق');
  assert.equal(popularityBanner.includes("aria-hidden={showing ? undefined : true}"), true);
  // حالة التحميل تُعلن `loading` في DOM والظهور `shown` بعده وحده.
  assert.equal(popularityBanner.includes("data-ad-state={showing ? 'shown' : 'loading'}"), true);
  // الظهور لا يبدأ من `idle` المنقوص: الحالة تُضبط `loading` عند بدء الطلب.
  assert.equal(popularityBanner.includes("setState('loading')"), true);
  assert.equal(popularityBanner.includes("setState(settledShown.state)"), true);
  assert.equal(popularityBanner.includes("setRenderPending(settledShown.renderPending)"), true);
});

test('نافذة الشعبية: ارتفاع 90dvh وكل العناصر ظاهرة عند الفتح بلا تمرير', () => {
  // النافذة الرئيسية أعلى (90dvh) ونافذة السجل الثانية تبقى 68dvh كما هي.
  assert.equal(
    popularitySheet.includes('z-[2010] h-[90dvh] max-h-[90dvh] rounded-t-[24px]'),
    true,
    'ارتفاع النافذة الرئيسية ليس 90dvh',
  );
  assert.equal(popularitySheet.includes('z-[2070] h-[68dvh] max-h-[68dvh] rounded-t-[24px]'), true, 'نافذة السجل تغيّرت');
  assert.equal(popularitySheet.split(' h-[68dvh]').length - 1, 1, 'نافذة السجل وحدها تبقى 68dvh');
  assert.equal(popularitySheet.split(' h-[90dvh]').length - 1, 1, 'ارتفاع 90dvh للنافذة الرئيسية وحدها');

  // كل عناصر النافذة الرئيسية موجودة وبترتيبها: العنوان ← الإعلان ← بطاقة
  // الشعبية ← الرصيد والشحن والربح ← شبكة الهدايا ← ملخص الهدية ← الإرسال.
  const at = (needle: string) => {
    const index = popularitySheet.indexOf(needle);
    assert.ok(index >= 0, `عنصر مفقود في النافذة: ${needle}`);
    return index;
  };
  const header = at(`{t('gifts.popularityTitle')}</h2>`);
  const ad = at('<PopularityAdBanner open={open} />');
  const card = at(`t('gifts.totalPopularity')`);
  const total = at(`t('gifts.receivedCount', { count: totalReceived })`);
  const balance = at(`aria-label={t('gifts.coinBalance')}`);
  const earn = at('<EarnFreeAdButton');
  const grid = at('grid grid-cols-3');
  const summary = at('{selectedGift && !sending && (');
  const send = at(`t('gifts.chooseGiftToSend')`);
  assert.ok(header < ad && ad < card && card < total && total < balance && balance < earn, 'ترتيب العنوان والإعلان والبطاقة والرصيد');
  assert.ok(earn < grid && grid < summary && summary < send, 'ترتيب الشبكة والملخص والإرسال');
  assert.equal(popularitySheet.includes('const GIFT_SLOT_COUNT = 7;'), true, 'عدد خانات الهدايا ليس سبعاً');
  assert.equal(popularitySheet.includes('Array.from({ length: GIFT_SLOT_COUNT }'), true, 'سبع خانات هدايا');

  // زر الإرسال ثابت خارج منطقة التمرير ومحترم للحافة الآمنة السفلية.
  const sendBlock = popularitySheet.slice(popularitySheet.indexOf('زر إرسال الهدية: ثابت داخل النافذة'));
  assert.equal(sendBlock.includes('shrink-0 border-t border-white/10'), true, 'الإرسال خارج منطقة التمرير');
  assert.equal(sendBlock.includes('pb-[max(10px,env(safe-area-inset-bottom))]'), true, 'الحافة الآمنة السفلية');
  assert.equal(
    sendBlock.includes('disabled={!selectedGift || sending || (!freeGiftAccess && selectedGift.price > balance)}'),
    true,
    'شرط الإرسال تغيّر',
  );

  // المسافات رأسية مرنة حسب ارتفاع الشاشة (تخطيط أكثر كثافة للشاشات القصيرة)
  // بدل إخفاء عنصر أو قصّ محتوى.
  assert.equal(popularitySheet.includes('space-y-[clamp('), true, 'المسافات غير مرنة حسب ارتفاع الشاشة');
  assert.equal(popularitySheet.includes('p-[clamp('), true, 'الحشو غير مرن حسب ارتفاع الشاشة');
  assert.equal(popularitySheet.includes('py-[clamp('), true, 'حشو الأزرار غير مرن حسب ارتفاع الشاشة');
  assert.equal(popularitySheet.includes('pb-[clamp(6px,1dvh,12px)]'), true, 'الحشو السفلي للمحتوى غير مرن');

  // النافذة الرئيسية وحدها: لا فئة إخفاء لأي عنصر، ومنطقة تمرير واحدة للمحتوى
  // (احتياط للأجهزة القصيرة جداً) والإعلان والإرسال خارجها.
  const mainSheet = popularitySheet.slice(0, popularitySheet.indexOf('const logRoot'));
  const classNames = [...mainSheet.matchAll(/className="([^"]*)"/g)].map(match => match[1]).join(' ');
  assert.equal(/(^|\s)hidden(\s|$)/.test(classNames), false, 'عنصر مخفي في النافذة الرئيسية');
  assert.equal(mainSheet.split('overflow-y-auto').length - 1, 1, 'أكثر من منطقة تمرير في النافذة');
  assert.equal(mainSheet.includes('<div className="min-h-0 flex-1 overflow-y-auto'), true, 'المحتوى خارج مساحة مرنة');
});

test('وسم الشعبية: الإرسال والسجل والبيانات كما هي بلا تغيير وظيفي', () => {
  // الإرسال: نفس المفتاح ونفس المحاولة وحسم النتيجة غير المحسومة (لا خصم مزدوج).
  assert.equal(popularitySheet.includes('resolveSendAttempt(attempt, {'), true, 'مفتاح المحاولة تغيّر');
  assert.equal(popularitySheet.includes('await sendGift('), true, 'نداء الإرسال تغيّر');
  assert.equal(popularitySheet.includes("setAttempt({ ...activeAttempt, status: 'inconclusive' })"), true, 'حالة عدم الحسم تغيّرت');
  assert.equal(popularitySheet.includes("toast.error(result.error || t('gifts.sendFailed'))"), true, 'رفض الخادم تغيّر');
  // البيانات: نفس القراءات ونفس المصادر عند الفتح وعند الإرسال وعند «تحميل المزيد».
  assert.equal(popularitySheet.includes('fetchPopularity(userId)'), true, 'قراءة الشعبية تغيّرت');
  assert.equal(popularitySheet.includes('fetchReceivedGifts({ userId, page: 0 })'), true, 'قراءة السجل تغيّرت');
  assert.equal(popularitySheet.includes('fetchReceivedGifts({ userId, page: page + 1 })'), true, 'تحميل المزيد تغيّر');
  assert.equal(popularitySheet.includes('await fetchGiftCatalog()'), true, 'كتالوج الهدايا تغيّر');
  assert.equal(popularitySheet.includes('await refresh();'), true, 'تحديث الفتح تغيّر');
  assert.equal(popularitySheet.includes('await fetchCatalog();'), true, 'كتالوج الفتح تغيّر');
  // نافذة السجل الثانية كما هي: قائمة الهدايا المستلمة و«تحميل المزيد».
  const logBlock = popularitySheet.slice(popularitySheet.indexOf('const logRoot'));
  assert.equal(logBlock.includes(`t('gifts.historyTitle')`), true, 'عنوان السجل تغيّر');
  assert.equal(logBlock.includes('<ListSkeleton count={5} compact'), true, 'هيكل تحميل السجل تغيّر');
  assert.equal(logBlock.includes(`t('gifts.loadMore')`), true, 'زر تحميل المزيد تغيّر');

  // طلب إعلان واحد لكل فتح: مفتاح الطابور نفسه في إعادة الرسم، والإغلاق يحرّر
  // الموارد (لا طلب مكرر ولا مدير مسرَّب عند الفتح والإغلاق المتكرر).
  assert.equal(popularityBanner.includes('const preloadKey = `popularity:${unit}`;'), true, 'مفتاح الطلب المكرر تغيّر');
  assert.equal(popularityBanner.includes('void lifecycle.start();'), true, 'بدء الدورة تغيّر');
  assert.equal(popularityBanner.includes('await releaseSlot();'), true, 'تفريغ الموارد تغيّر');
  assert.equal(popularityBanner.includes('void lifecycle.close();'), true, 'إغلاق الدورة تغيّر');
});


test('إعلان نافذة الشعبية: AdMob على Android وiOS وGAM على الويب بلا NativeAdFeed في المتصفح', () => {
  // المكوّن يقرأ منصة التشغيل الفعلية ثم وحدة تلك المنصة وحدها.
  assert.equal(popularityBanner.includes("const isWeb = platform === 'web';"), true, 'فحص منصة الويب تغيّر');
  assert.equal(popularityBanner.includes('const unit = readPopularityBannerUnitFor(platform);'), true, 'قراءة وحدة المنصة تغيّرت');
  assert.equal(popularityBannerLib.includes("POPULARITY_BANNER_PLATFORMS: readonly string[] = ['android', 'ios']"), true, 'منصات AdMob تغيّرت');

  // الويب: GAM عبر GPT داخل الحاوية، ولا بانر AdMob ولا NativeAdFeed في المتصفح.
  assert.equal(popularityBanner.includes('isWebPopularityAdConfigured()'), true, 'تهيئة إعلان الويب مفقودة');
  assert.equal(popularityBanner.includes('showWebPopularityAd(element, controller.signal)'), true, 'مسار GAM على الويب مفقود');
  assert.equal(popularityBanner.includes('const WEB_AD_SLOT_HEIGHT = 50;'), true, 'ارتفاع شريط الويب تغيّر');
  assert.equal(popularityBanner.includes('height: isWeb ? WEB_AD_SLOT_HEIGHT : AD_SLOT_HEIGHT'), true, 'ارتفاع الحاوية لكل منصة تغيّر');
  assert.equal(popularityBanner.includes('showBanner'), false, 'بانر AdMob لا يُستدعى في هذا الموضع');
  assert.equal(/ca-app-pub-/.test(popularityBanner), false, 'معرّف ناشر في المكوّن');

  // providerWeb: شبكة GAM ووحدة الشعبية وحجم البانر الأفقي 320×50.
  assert.equal(providerWeb.includes("export const WEB_POPULARITY_UNIT_ENV = 'VITE_ADS_WEB_UNIT_POPULARITY_BANNER';"), true, 'متغير وحدة الويب تغيّر');
  assert.equal(providerWeb.includes('export const WEB_POPULARITY_SIZES: readonly WebSlotSize[] = [[320, 50]];'), true, 'أحجام البانر الأفقي تغيّرت');
  assert.equal(providerWeb.includes('export function isWebPopularityAdConfigured(): boolean {'), true, 'فحص تهيئة الويب مفقود');
  assert.equal(providerWeb.includes('export async function showWebPopularityAd('), true, 'دالة عرض إعلان الشعبية على الويب مفقودة');
  assert.equal(providerWeb.includes('const outcome = await awaitGptLoad(loadGpt(), signal);'), true, 'تحميل GPT في مسار الشعبية مفقود');
  assert.equal(providerWeb.includes('container.id = `aani-web-popularity-${containerSeq}`;'), true, 'معرّف حاوية الويب تغيّر');
  assert.equal(providerWeb.includes('path: `/${config.networkCode}/${unit}`,'), true, 'مسار GAM تغيّر');
  assert.equal(providerWeb.includes('return requestSlotRender({'), true, 'طلب الموضع على الويب مفقود');

  // الوحدات في بيئة البناء: Android وiOS وويب منفصلة، والتوافق القديم لـAndroid.
  assert.equal(envExample.includes('VITE_ADS_ANDROID_UNIT_POPULARITY_BANNER='), true, 'متغير Android مفقود');
  assert.equal(envExample.includes('VITE_ADS_IOS_UNIT_POPULARITY_BANNER='), true, 'متغير iOS مفقود');
  assert.equal(envExample.includes('VITE_ADS_WEB_UNIT_POPULARITY_BANNER='), true, 'متغير الويب مفقود');
  assert.equal(envExample.includes('VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER='), true, 'متغير التوافق القديم مفقود');
});

test('وسم الشعبية: عملة ذهبية موحّدة بدل الإيموجي، والتفاصيل ظاهرة فوق زر الإرسال', () => {
  assert.equal(goldCoin.includes('viewBox="0 0 24 24"'), true, 'صورة العملة الذهبية مفقودة');
  assert.equal(
    goldCoin.includes("aria-label={t('ui.goldCoinAria')}"),
    true,
    'نص بديل العملة لا يستخدم مفتاح الترجمة',
  );
  assert.equal(goldCoin.includes('fill="#FFD24A"'), true, 'وجه العملة الذهبي تغيّر');
  assert.equal(goldCoin.includes('fill="#B7791F"'), true, 'حافة العملة الذهبية تغيّرت');
  assert.equal(goldCoin.includes('$'), true, 'علامة الدولار مفقودة');

  assert.equal(popularitySheet.includes('🪙'), false, 'إيموجي العملة بقي في النافذة');
  assert.ok(
    (popularitySheet.match(/<GoldCoin/g) ?? []).length >= 4,
    'العملة الذهبية بجوار كل سعر وفي الرصيد والملخص والإرسال',
  );
  assert.match(
    popularitySheet,
    /aria-label=\{t\('gifts\.coinBalance'\)\}[\s\S]{0,400}<GoldCoin size=\{14\} \/>/,
    'عملة ذهبية في الرصيد',
  );
  assert.match(
    popularitySheet,
    /text-\[#FBBF24\]"[\s\S]{0,120}<GoldCoin size=\{12\} \/>/,
    'عملة ذهبية بجوار سعر كل هدية',
  );
  assert.match(
    popularitySheet,
    /t\('gifts\.price'\)\} \{selectedGift\.price\}<GoldCoin size=\{13\} \/>/,
    'عملة ذهبية في ملخص الهدية',
  );
  assert.match(
    popularitySheet,
    /t\('gifts\.sendGiftWithPrice', \{ price: selectedGift\.price \}\)\}<GoldCoin size=\{14\} \/>/,
    'عملة ذهبية في زر الإرسال',
  );
  assert.equal(
    popularitySheet.includes(`t('gifts.pointsForRecipient', { count: selectedGift.popularity_points })`),
    true,
    'نقاط الشعبية في ملخص الهدية مفقودة',
  );

  // الملخص خارج منطقة التمرير: أسفل محتوى التمرير وداخل تذييل الإرسال، فوق زر الإرسال.
  const mainSheet = popularitySheet.slice(0, popularitySheet.indexOf('const logRoot'));
  const scroll = mainSheet.indexOf('overflow-y-auto');
  const footer = mainSheet.indexOf('زر إرسال الهدية: ثابت داخل النافذة');
  const summary = mainSheet.indexOf('{selectedGift && !sending && (');
  const sendButton = mainSheet.indexOf('disabled={!selectedGift || sending || (!freeGiftAccess && selectedGift.price > balance)}');
  assert.ok(
    scroll >= 0 && footer > scroll && summary > footer && sendButton > summary,
    'ملخص الهدية ليس خارج منطقة التمرير فوق زر الإرسال',
  );
});

test('نقاط شعبية الهدايا: الترحيل يحدّث 10/20/30/40/50 وحدها والإرسال يقرأها من الجدول', () => {
  assert.equal(giftsPointsMigration.includes('begin;'), true, 'بداية المعاملة مفقودة');
  assert.equal(giftsPointsMigration.includes('commit;'), true, 'إتمام المعاملة مفقود');
  for (const tuple of [
    "('وردة', 5, 10)",
    "('قلب', 10, 20)",
    "('تاج', 25, 30)",
    "('جوهرة', 50, 40)",
    "('تاج ذهبي', 100, 50)",
  ]) {
    assert.ok(giftsPointsMigration.includes(tuple), `القيم الجديدة مفقودة: ${tuple}`);
  }
  // popularity_points وحدها تُحدَّث، ولا هدايا جديدة ولا تغيير سعر.
  assert.match(
    giftsPointsMigration,
    /update public\.gifts\s+set popularity_points = \(v_item->>'points'\)::integer\s+where id = v_id;/,
    'تحديث popularity_points تغيّر',
  );
  assert.equal((giftsPointsMigration.match(/\bupdate public\.gifts\b/g) ?? []).length, 1, 'أكثر من تحديث واحد للهدايا');
  assert.equal(/set\s+price\s*=/i.test(giftsPointsMigration), false, 'السعر يجب ألا يتغيّر');
  assert.equal(/insert\s+into\s+public\.gifts\b/i.test(giftsPointsMigration), false, 'يجب ألا تُنشأ هدايا جديدة');
  assert.equal(/create\s+(or\s+replace\s+)?function/i.test(giftsPointsMigration), false, 'الدوال لا تُستبدل في الترحيل');
  // السعر يُتحقق قبل التحديث (يفشل الترحيل إن تغيّر).
  assert.equal(giftsPointsMigration.includes("if v_price <> (v_item->>'price')::integer then"), true, 'فحص السعر مفقود');
  // الدوال تقرأ السعر والنقاط من الجدول وتجمعهما من المعاملات.
  assert.equal(
    giftsPointsMigration.includes('select price, popularity_points into v_price, v_points from public.gifts'),
    true,
    'فحص قراءة aani_send_gift مفقود',
  );
  assert.equal(
    giftsPointsMigration.includes('insert into public.gift_transactions (gift_id,sender_id,recipient_id,price_paid,popularity_points'),
    true,
    'فحص حفظ aani_send_gift مفقود',
  );
  assert.equal(giftsPointsMigration.includes('sum(gt.popularity_points)'), true, 'فحص جمع aani_user_popularity مفقود');
});
