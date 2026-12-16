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
  // الرصيد وزر الشحن عنصر واحد: إطار وخلفية واحدة ونفس الحدود.
  assert.equal(popularitySheet.includes('aria-label="العملات والشحن"'), true);
  assert.equal(popularitySheet.includes('data-wallet-balance'), true);
  // زر الشحن يبقى معطّلاً حتى يكتمل تكامل Qi.
  assert.equal(popularitySheet.includes('خدمة الشحن غير متاحة'), true);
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
    popularityBanner.includes('pointer-events-none h-0 w-full overflow-hidden'),
    true,
    'حاوية بلا مساحة أثناء التحميل',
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

  // أثناء التحميل أو الفشل: لا مساحة محجوزة ولا صندوق أسود، ولا إعلان مخفيّ.
  assert.equal(popularityBanner.includes('pointer-events-none h-0 w-full overflow-hidden'), true);
  assert.equal(popularityBanner.includes("if (!canShow || state === 'none') return null;"), true);
  assert.equal(popularityBanner.includes("data-ad-state={showing ? 'shown' : 'loading'}"), true);
  assert.equal(popularityBanner.includes("setState(outcome === 'shown' ? 'ad' : 'none')"), true);

  // نوع الوحدة والقالب والطابور والمدير والموافقة كما هي (لا تغيير وظيفي).
  assert.equal(popularityBanner.includes('smallTemplate'), true);
  assert.equal(popularityBanner.includes('NativeAdTemplate?.Small'), true);
  assert.equal(popularityBanner.includes('adPreloadQueue'), true);
  assert.equal(popularityBanner.includes('acquireNativeFeedManager('), true);
  assert.equal(popularityBanner.includes('consent: () => ensureAdConsent()'), true);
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
  const header = at('>وسم الشعبية</h2>');
  const ad = at('<PopularityAdBanner open={open} />');
  const card = at('إجمالي وسم الشعبية');
  const total = at('{totalReceived} هدية مستلمة');
  const balance = at('aria-label="العملات والشحن"');
  const earn = at('<EarnFreeAdButton currentUserId={currentUserId} />');
  const grid = at('grid grid-cols-3');
  const summary = at('{selectedGift && !sending && (');
  const send = at('اختر هدية للإرسال');
  assert.ok(header < ad && ad < card && card < total && total < balance && balance < earn, 'ترتيب العنوان والإعلان والبطاقة والرصيد');
  assert.ok(earn < grid && grid < summary && summary < send, 'ترتيب الشبكة والملخص والإرسال');
  assert.equal(popularitySheet.includes('Array.from({ length: 6 }'), true, 'ست خانات هدايا');

  // زر الإرسال ثابت خارج منطقة التمرير ومحترم للحافة الآمنة السفلية.
  const sendBlock = popularitySheet.slice(popularitySheet.indexOf('زر إرسال الهدية: ثابت داخل النافذة'));
  assert.equal(sendBlock.includes('shrink-0 border-t border-white/10'), true, 'الإرسال خارج منطقة التمرير');
  assert.equal(sendBlock.includes('pb-[max(10px,env(safe-area-inset-bottom))]'), true, 'الحافة الآمنة السفلية');
  assert.equal(sendBlock.includes('disabled={!selectedGift || sending || selectedGift.price > balance}'), true, 'شرط الإرسال تغيّر');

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
  assert.equal(popularitySheet.includes("toast.error(result.error || 'فشل إرسال الهدية.')"), true, 'رفض الخادم تغيّر');
  // البيانات: نفس القراءات ونفس المصادر عند الفتح وعند الإرسال وعند «تحميل المزيد».
  assert.equal(popularitySheet.includes('fetchPopularity(userId)'), true, 'قراءة الشعبية تغيّرت');
  assert.equal(popularitySheet.includes('fetchReceivedGifts({ userId, page: 0 })'), true, 'قراءة السجل تغيّرت');
  assert.equal(popularitySheet.includes('fetchReceivedGifts({ userId, page: page + 1 })'), true, 'تحميل المزيد تغيّر');
  assert.equal(popularitySheet.includes('await fetchGiftCatalog()'), true, 'كتالوج الهدايا تغيّر');
  assert.equal(popularitySheet.includes('void Promise.all([refresh(), fetchCatalog()])'), true, 'تحديث الفتح تغيّر');
  // نافذة السجل الثانية كما هي: قائمة الهدايا المستلمة و«تحميل المزيد».
  const logBlock = popularitySheet.slice(popularitySheet.indexOf('const logRoot'));
  assert.equal(logBlock.includes('سجل وسم الشعبية'), true, 'عنوان السجل تغيّر');
  assert.equal(logBlock.includes('<ListSkeleton count={5} compact'), true, 'هيكل تحميل السجل تغيّر');
  assert.equal(logBlock.includes('تحميل المزيد'), true, 'زر تحميل المزيد تغيّر');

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
  assert.equal(goldCoin.includes('aria-label="عملة ذهبية"'), true, 'نص بديل للعملة مفقود');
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
    /aria-label="رصيد العملات"[\s\S]{0,400}<GoldCoin size=\{14\} \/>/,
    'عملة ذهبية في الرصيد',
  );
  assert.match(
    popularitySheet,
    /text-\[#FBBF24\]"[\s\S]{0,120}<GoldCoin size=\{12\} \/>/,
    'عملة ذهبية بجوار سعر كل هدية',
  );
  assert.match(
    popularitySheet,
    /السعر \{selectedGift\.price\}[\s\S]{0,80}<GoldCoin size=\{13\} \/>/,
    'عملة ذهبية في ملخص الهدية',
  );
  assert.match(
    popularitySheet,
    /إرسال هدية \(السعر \{selectedGift\.price\}[\s\S]{0,80}<GoldCoin size=\{14\} \/>\)/,
    'عملة ذهبية في زر الإرسال',
  );
  assert.equal(
    popularitySheet.includes('{selectedGift.popularity_points} نقطة شعبية للمستلم'),
    true,
    'نقاط الشعبية في ملخص الهدية مفقودة',
  );

  // الملخص خارج منطقة التمرير: أسفل محتوى التمرير وداخل تذييل الإرسال، فوق زر الإرسال.
  const mainSheet = popularitySheet.slice(0, popularitySheet.indexOf('const logRoot'));
  const scroll = mainSheet.indexOf('overflow-y-auto');
  const footer = mainSheet.indexOf('زر إرسال الهدية: ثابت داخل النافذة');
  const summary = mainSheet.indexOf('{selectedGift && !sending && (');
  const sendButton = mainSheet.indexOf('disabled={!selectedGift || sending || selectedGift.price > balance}');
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
