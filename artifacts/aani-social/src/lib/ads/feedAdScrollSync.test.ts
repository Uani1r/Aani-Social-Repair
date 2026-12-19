/**
 * تكامل تزامن إعلان Feed وحركته — اختبارات ثابتة على المصدر والتنسيقات
 * (لا SDK ولا جهاز: اختبار الجهاز الحقيقي مطلوب منفصلاً).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const read = (path: string): string => readFileSync(
  fileURLToPath(new URL(`../../../${path}`, import.meta.url)),
  'utf8',
);

const nativeAdFrame = read('src/components/ads/NativeAdFrame.tsx');
const adFrame = read('src/components/ads/AdFrame.tsx');
const feedPage = read('src/pages/FeedPage.tsx');
const reelAdSlide = read('src/components/ads/ReelAdSlide.tsx');
const placementRun = read('src/lib/ads/placementRun.ts');
const nativeFeed = read('src/lib/ads/nativeFeed.ts');
const indexCss = read('src/index.css');
const viteConfig = read('vite.config.ts');
const nativeAdTiming = read('src/lib/ads/nativeAdTiming.ts');
const nativeAdTimingRelease = read('src/lib/ads/nativeAdTimingRelease.ts');

test('Feed: أول موضع يُجهَّز فوراً واللاحق بمدىً تكيّفي لا 600px ثابتة', () => {
  assert.equal(nativeAdFrame.includes("preload = 'immediate'"), true, 'أولوية التجهيز الافتراضية');
  assert.equal(nativeAdFrame.includes("if (preload === 'immediate') {"), true, 'فورية أول إعلان');
  assert.equal(nativeAdFrame.includes('adaptiveAdPreloadMargin('), true, 'الهامش التكيّفي مفقود');
  assert.equal(
    nativeAdFrame.includes('adWithinPreloadRange(rect, { height: window.innerHeight }, marginNow())'),
    true,
    'المدى التكيّفي غير مستعمل في القرب',
  );
  assert.equal(nativeAdFrame.includes('scrollSpeedPxPerMs: speed'), true, 'سرعة التمرير غير مقروءة');
  assert.equal(nativeAdFrame.includes('AD_PRELOAD_MARGIN_PX'), false, 'مسافة 600px ثابتة في مكوّن التدفق');
  assert.equal(
    feedPage.includes("preload={index === adSlots[0] ? 'immediate' : 'lookahead'}"),
    true,
    'أول موضع في التدفق ليس فورياً',
  );
  assert.equal(adFrame.includes('preload={preload}'), true, 'AdFrame لا يمرّر الأولوية');
});

test('Feed: الموافقة ثم المدير ثم مقعد الطابور ثم الحجز، والحجز يُجدَّد قبل انتهائه', () => {
  assert.equal(nativeAdFrame.includes('consent: runtime?.consent ?? ensureAdConsent'), true);
  assert.equal(nativeAdFrame.includes('nativeFeedReservationTimer,'), true, 'مؤقّت التجديد غير مربوط');
  assert.equal(nativeAdFrame.includes('renewOnImpression: true'), true, 'تجديد الحجز المنتهي عند الظهور مفقود');
  assert.equal(
    nativeAdFrame.includes('parallelAcquireReservation'),
    false,
    'الحجز ما زال يبدأ بالتوازي قبل مقعد الطابور',
  );
  assert.equal(placementRun.includes('parallelAcquireReservation'), false, 'مسار الحجز المبكر ما زال قائماً');
  assert.equal(placementRun.includes('earlyReservation'), false, 'الحجز المبكر ما زال قائماً');
  assert.equal(placementRun.includes('Promise.race([input.reserve(), closedSignal])'), true);
  assert.equal(
    placementRun.includes('await input.queue.prepare(input.key, runTask);'),
    true,
    'مهمة الطابور مفقودة',
  );
  assert.equal(
    nativeFeed.includes('AD_RESERVATION_RENEW_BEFORE_MS'),
    true,
    'هامش تجديد الحجز مفقود',
  );
  assert.equal(nativeFeed.includes('renewOnImpression?: boolean'), true);
  assert.equal(nativeFeed.includes('nativeFeedReservationTimer'), true);
  // اللقطة: Feed على Android وحده بلا visibleArea (كلاهما عبر nativeFeedCreateOptions).
  assert.equal(
    nativeAdFrame.includes('const createOptions = nativeFeedCreateOptions(nativePlatform, false)'),
    true,
    'خيارات اللقطة مفقودة',
  );
  assert.equal(nativeAdFrame.includes('createOptions,'), true, 'الخيارات لا تُمرَّر إلى المدير');
  assert.equal(nativeAdFrame.includes('visibleArea: () =>'), false, 'visibleArea يُمرَّر للـFeed');
  // Reels بقي كما هو: androidScrollSnapshot مع visibleArea وقصّ النافذة.
  assert.equal(reelAdSlide.includes('androidScrollSnapshot: usesScrollSnapshot('), true, 'تغيّر سلوك Reels');
  assert.equal(reelAdSlide.includes('visibleArea: () => {'), true, 'حُذف visibleArea من Reels');
  assert.equal(reelAdSlide.includes('clipToViewport('), true, 'حُذف قصّ Reels');
});

test('Feed: هندسة خانة الإعلان ثابتة قبل التحميل وبعد الظهور بلا قفز', () => {
  assert.equal(
    nativeAdFrame.includes("`post-card fade-up relative ad-post-card${loading ? ' ad-post-card-loading' : ''}`"),
    true,
    'صنف التحميل لا يحفظ هندسة post-card',
  );
  assert.equal(
    nativeAdFrame.includes('className="flex w-full items-start gap-4 h-[38px] shrink-0"'),
    true,
    'رأس التحميل بلا ارتفاع ثابت',
  );
  assert.equal(nativeAdFrame.includes('aria-hidden="true"'), true);
  assert.equal(nativeAdFrame.includes('min-h-[320px]'), true, 'لا مساحة حقيقية');
  const loadingStart = nativeAdFrame.indexOf(') : loading ? (');
  const loadingEnd = nativeAdFrame.indexOf(') : null}', loadingStart);
  assert.ok(loadingStart > 0 && loadingEnd > loadingStart, 'رأس التحميل مفقود');
  const loadingHeader = nativeAdFrame.slice(loadingStart, loadingEnd);
  assert.equal(loadingHeader.includes('إعلان'), false, 'علامة إعلان قبل الظهور الموثّق');
  assert.equal(loadingHeader.includes('ممول'), false, 'علامة ممول قبل الظهور الموثّق');
  // تنسيق التحميل لا يغيّر الحشو/الحدود (من post-card) ولا يحرّك البطاقة.
  assert.match(indexCss, /\.ad-post-card\.fade-up\s*\{[^}]*animation:\s*none;/);
  const loadingCssStart = indexCss.indexOf('.ad-post-card-loading {');
  const loadingCssEnd = indexCss.indexOf('}', loadingCssStart);
  assert.ok(loadingCssStart > 0 && loadingCssEnd > loadingCssStart);
  const loadingCss = indexCss.slice(loadingCssStart, loadingCssEnd);
  assert.equal(loadingCss.includes('padding:'), false, 'حشو مختلف أثناء التحميل');
  assert.equal(loadingCss.includes('border: 0'), false, 'حدود صفرية أثناء التحميل');
  assert.ok(loadingCss.includes('border-color: transparent'));
  assert.ok(loadingCss.includes('opacity: 0'));
  // لا فصل/إغلاق لدورة إعلان محمَّل عند فقد الرؤية قبل وصول المستخدم.
  assert.equal(nativeAdFrame.includes('if (!renderPending || !visible) return undefined;'), true);
  assert.equal(nativeAdFrame.includes('if (!visible) {'), false, 'إغلاق الدورة عند فقد الرؤية');
});

test('Feed: مهلة الرسم 3s لا تسحب إعلاناً صالحاً أثناء تغطية/خلفية', () => {
  assert.equal(nativeAdFrame.includes('createDocumentOverlayState()'), true, 'مراقب التغطية مفقود');
  assert.equal(nativeAdFrame.includes("document.visibilityState === 'hidden'"), true, 'حالة الخلفية غير مقروءة');
  assert.equal(nativeAdFrame.includes('overlay.open()'), true, 'تغطية النافذة غير مقروءة');
  assert.equal(nativeAdFrame.includes('AD_RENDER_TIMEOUT_MS'), true);
  assert.equal(nativeAdFrame.includes('loaded_but_not_rendered'), true);
  assert.equal(nativeAdFrame.includes('if (impressedRef.current) return;'), true);
});

test('Feed: صلاحية مخزون Google (ساعة) وتنظيف غير المستخدم وإعادة التجهيز', () => {
  assert.equal(
    nativeFeed.includes('export const AD_NATIVE_INVENTORY_VALIDITY_MS = 60 * 60 * 1000;'),
    true,
    'صلاحية المخزون مفقودة',
  );
  assert.equal(
    nativeAdFrame.includes('AD_NATIVE_INVENTORY_VALIDITY_MS - (Date.now() - loadedAt)'),
    true,
    'مؤقّت صلاحية المخزون مفقود',
  );
  assert.equal(nativeAdFrame.includes('setInventoryCycle((cycle) => cycle + 1)'), true);
  assert.equal(
    nativeAdFrame.includes("if (state !== 'loading' || impressedRef.current) return undefined;"),
    true,
  );
});

test('تشخيص زمني آمن في Debug وحده وبلا أسرار أو معرّفات', () => {
  assert.equal(nativeAdFrame.includes('createNativeAdTiming({ placement })'), true);
  for (const stage of [
    'prepare_start',
    'consent_complete',
    'manager_ready',
    'reservation_complete',
    'sdk_load_start',
    'native_ad_loaded',
    'first_visual_impression',
  ] as const) {
    assert.equal(nativeAdTiming.includes(stage), true, `المرحلة مفقودة: ${stage}`);
  }
  assert.equal(nativeAdTiming.includes('markSnapshot'), true, 'حالة اللقطة مفقودة');
  assert.equal(nativeAdTiming.includes("'enabled_loaded'"), true, 'حالة enabled_loaded مفقودة');
  assert.equal(/'ready'/.test(nativeAdTiming), false, 'ادعاء جاهزية اللقطة في Debug');
  assert.equal(/'ready'/.test(nativeAdTimingRelease), false, 'ادعاء جاهزية اللقطة في Release');
  assert.equal(nativeAdFrame.includes('nativeAdSnapshotState({'), true);
  assert.equal(viteConfig.includes('nativeAdTimingRelease.ts'), true, 'بديل Release غير مربوط');
  assert.equal(nativeAdTimingRelease.includes('console'), false, 'تسجيل في Release');
  assert.equal(nativeAdTimingRelease.includes('تشخيص'), false, 'نص تشخيص في Release');
  for (const sensitive of ['sessionId', 'impressionId', 'unitId', 'feedId']) {
    assert.equal(nativeAdTiming.includes(sensitive), false, `حقل حساس في التشخيص: ${sensitive}`);
  }
});

test('Feed: لا طلب مكرر مع إعادة الرسم ولا ظهور إلا بحدث SDK الموثّق', () => {
  assert.equal(nativeAdFrame.includes('void tracker.impression();'), true);
  assert.equal(nativeAdFrame.includes('onImpression: () => {'), true);
  assert.equal(nativeAdFrame.includes('return manager.reload(slotKey);'), true);
  assert.equal(nativeAdFrame.includes('[canShow, preload]'), true, 'مراقب القرب يعتمد أكثر من أولوية');
  assert.equal(
    nativeAdFrame.includes('[canShow, near, placement, unitId, runtime, inventoryCycle, nativePlatform, nativeScrollSnapshot, timing]'),
    true,
    'دورة الطلب تعتمد على الرؤية/التمرير فتتكرر',
  );
  assert.equal(nativeAdFrame.includes('if (!near) return undefined;'), true);
});
