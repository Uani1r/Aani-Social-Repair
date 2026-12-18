/**
 * إعلان Native Banner داخل نافذة وسم الشعبية — أسفل العنوان مباشرة.
 *
 * - الصيغة: `NativeAdFeed` بقالب Small مرسوم داخل عنصر عادي في النافذة، لا بانر
 *   AdMob على حافة الشاشة — في شريط أفقي صغير: علامتا «إعلان/ممول» في عمود
 *   جانبي داخل ارتفاع الشريحة نفسه، والحاوية مقصوصة فحسب ليرسم فوقها SDK.
 * - **قياس الحاوية أثناء التحميل**: الحاوية الخارجية تبقى بمساحتها الحقيقية
 *   (دون `h-0` ولا `overflow: hidden`) و`opacity: 0` وحدها قبل الظهور البصري،
 *   فلا يرى SDK مساحة صفرية مقصوصة ولا يرسم الإعلان صفراً، ولا يظهر صندوق
 *   أسود أو عنوان قبل `nativeAdImpression`.
 * - القياس: أصغر مقاس يقبله قالب Small في الإضافة المثبتة (8.5.1) هو 120×120
 *   منطقياً على Android وiOS معاً. `NativeAdExecutor.applyPlacement` في
 *   الإضافة يرفض أي موضع أصغر، و`docs/native-ads.md` ينص: «Small slots must be
 *   at least 120×120px ... Smaller slots are not loaded». لذلك يبقى ارتفاع
 *   الشريحة 120 (أصغر مقاس صالح) ولا يُضبط 56–64 بالقوة لأنه يُسقط الإعلان أو
 *   يقصّه. ولا يتغيّر نوع الوحدة (Native) ولا مسار التحميل. ولا يستقبل Small
 *   إعلان فيديو: الإضافة تفشل تحميله برمز ‎-1، والوحدة الافتراضية هنا صورية.
 * - التحميل عبر **الطابور المشترك** (`adPreloadQueue`) نفسه: مفتاح واحد لهذا
 *   الموضع، فإعادة الرسم لا تبدأ طلباً ثانياً، وفشل التحميل يُخفي المساحة.
 * - مدير واحد لهذه النافذة عبر `acquireNativeFeedManager`، ولا نظام تحميل
 *   موازٍ. المدير يستثني نافذة الشعبية وحدها من الإيقاف العام، فلا يُوقف
 *   إعلانها عند فتحها، ويُوقفه عند فتح أي نافذة أخرى فوقها (السجل).
 * - **`onImpression` وتتبع الظهور**: `nativeAdLoaded` وحده ليس ظهوراً بصرياً؛
 *   الشريط والعلامتان تظهران فقط بعد `nativeAdImpression` (مثل Feed وReels)،
 *   وإن حُمّل الإعلان ولم يصل الظهور خلال نافذة رسم محدودة
 *   (`AD_RENDER_TIMEOUT_MS`) فيُسجَّل «نجاح التحميل دون ظهور فعلي» وتُخفى
 *   المساحة. ونافذة الشعبية ليست موضعاً في `aani_ads_placements`، فلا حجز
 *   خادمياً ولا كتابة Supabase؛ المتتبع هنا محلي نقي لا يُثبّت ظهوراً قبل
 *   نجاح التحميل وحدث `nativeAdImpression` معاً.
 * - دورة الحياة في `popularitySlot`: فتح ← تحميل واحد ← عرض، وإغلاق ← فصل
 *   وتحرير، وخلفية ← إخفاء، وعودة ← استئناف. لا ظهور محسوب في الخلفية.
 * - التشخيص (Debug وحده): المرحلة الحقيقية وسبب الفشل (مهلة SDK أو فشل SDK أو
 *   تحميل بلا ظهور أو رفض موافقة) وقيم UMP والخطأ الأصلي تصل إلى
 *   `AdFailureNote` بدل حقول «غير متوفرة».
 * - بلا وحدة للمنصة: لا طلب ولا مساحة. الوحدة تأتي من بيئة البناء وحدها لكل
 *   منصة: `VITE_ADS_ANDROID_UNIT_POPULARITY_BANNER` على Android (أو التوافق
 *   القديم `VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER` لـAndroid وحده)،
 *   `VITE_ADS_IOS_UNIT_POPULARITY_BANNER` على iOS، و
 *   `VITE_ADS_WEB_UNIT_POPULARITY_BANNER` مع `VITE_ADS_WEB_NETWORK_CODE`
 *   على الويب. معرّف منصة لا يُستخدم على منصة أخرى، ومعرّف Banner مرفوض.
 * - Android وiOS: مسار Native AdMob الأصلي (`NativeAdFeed` — Small) كما هو.
 *   الويب: لا تدعم إضافة AdMob المتصفح، فله مسار GAM عبر GPT في
 *   `providerWeb` (`showWebPopularityAd` — بانر أفقي 320×50 داخل الحاوية).
 * - مستقل عن «اكسب مجاناً»: لا جلسة مكافأة ولا SSV ولا منح أي عملة.
 */

import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { ensureAdConsent } from '@/lib/adRewards';
import {
  adFailureReasonFor,
  createAdFailureDiagnostic,
  logAdFailureDiagnostic,
  type AdFailureDiagnostic,
  type AdFailureStage,
} from '@/lib/ads/adFailureDiagnostics';
import {
  POPULARITY_BANNER_PLATFORMS,
  readPopularityBannerUnitFor,
} from '@/lib/ads/popularityBanner';
import { isWebPopularityAdConfigured, showWebPopularityAd } from '@/lib/ads/providerWeb';
import {
  acquireNativeFeedManager,
  createDocumentOverlayState,
  createNativeFeedImpressionTracker,
  type NativeFeedApi,
  type NativeFeedLoadFailure,
  type NativeFeedLoadOutcome,
  type NativeFeedManager,
  type NativeFeedSessionHandle,
} from '@/lib/ads/nativeFeed';
import { createPopularitySlotLifecycle } from '@/lib/ads/popularitySlot';
import { createPlacementRun, type PlacementLease, type PlacementRun } from '@/lib/ads/placementRun';
import { adPreloadQueue } from '@/lib/ads/preload';
import { AD_RENDER_TIMEOUT_MS, adImpressionSettlement, adShownSettlement } from '@/lib/ads/renderGate';
import AdFailureNote from '@/components/ads/AdFailureNote';

/**
 * يوسم خطأ العملية الحقيقية (استيراد/إنشاء/تحميل) للتشخيص الآمن من دون تغيير
 * نتيجته الأصلية: العملية تُعرض في التشخيص بدل رسالة عامة.
 */
function tagAdOperation(error: unknown, operation: string): Error {
  const message = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : `${operation} failed`;
  const wrapped = new Error(message) as Error & {
    operation?: string;
    result?: string;
    nativePending?: boolean;
    cause?: unknown;
  };
  wrapped.operation = operation;
  wrapped.result = 'rejected';
  wrapped.nativePending = false;
  wrapped.cause = error;
  return wrapped;
}
/** تدفق الإعلان لهذه النافذة: معرّف واحد، فلا مدير ثانٍ عند إعادة الرسم. */
const POPULARITY_SHEET_FEED_ID = 'aani-popularity-sheet';

/** النافذة التي تحمل هذا الإعلان: تُستثنى من إيقاف مديرها هي وحده. */
const POPULARITY_SHEET_OWNER = '[data-ad-owner="popularity-sheet"]';

/** مدير هذه النافذة: يرى كل النوافذ المغطية إلا نافذة الشعبية نفسها. */
const popularitySheetOverlay = createDocumentOverlayState(
  POPULARITY_SHEET_OWNER,
);

/** تسلسل مفاتيح الشرائح: مفتاح فريد لكل تركيب، فلا إعادة استخدام مفتاح. */
let slotSequence = 0;

/**
 * ارتفاع الشريحة: 120 هو أصغر مقاس صالح لقالب Small في الإضافة 8.5.1
 * (`NativeAdExecutor`: 120dp على Android و120pt على iOS، و`docs/native-ads.md`:
 * «Small slots must be at least 120×120px ... Smaller slots are not loaded»).
 * أي أصغر يُرفض موضعه فلا يُعرض الإعلان — لا يُخفَّض إلى 56–64 ولا يُقصّ.
 */
const AD_SLOT_HEIGHT = 120;

/** ارتفاع وحدة الشريط على الويب: بانر أفقي 320×50 (أقل من ارتفاع الـNative). */
const WEB_AD_SLOT_HEIGHT = 50;

type PopularityAdBannerProps = {
  /** هل النافذة مفتوحة؟ الإعلان يُطلب عند الفتح ويُزال عند الإغلاق. */
  open: boolean;
};

export default function PopularityAdBanner({ open }: PopularityAdBannerProps) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const managerRef = useRef<NativeFeedManager | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ad' | 'none'>('idle');
  // الظهور البصري الموثّق (`nativeAdImpression`) ونافذة الرسم المحدودة بعده:
  // التحميل وحده لا يُظهر الشريط ولا العلامات.
  const impressedRef = useRef(false);
  const runRef = useRef<{ close: () => void; end: () => void } | null>(null);
  const [renderPending, setRenderPending] = useState(false);
  // تشخيص مؤقت لأخطاء AdMob (Debug وحده): لا يمسّ الحجز ولا الظهور ولا التحرير.
  const [diagnostic, setDiagnostic] = useState<AdFailureDiagnostic | null>(null);

  // منصة التشغيل الفعلية ووحدة المنصة نفسها: بطاقة واحدة تحكم الطلب كله،
  // فبلا وحدة لمنصتها لا إعلان ولا مساحة محجوزة (لا إعلان وهمي). الوحدة من
  // بيئة البناء وحدها لكل منصة (Android وiOS أصلي، والويب GAM).
  const platform = Capacitor.isNativePlatform()
    ? Capacitor.getPlatform()
    : 'web';
  const isWeb = platform === 'web';
  const unit = readPopularityBannerUnitFor(platform);
  const canShow = isWeb
    ? isWebPopularityAdConfigured()
    : POPULARITY_BANNER_PLATFORMS.includes(platform) && unit !== '';

  useEffect(() => {
    if (!open || !canShow) {
      setState('idle');
      setRenderPending(false);
      setDiagnostic(null);
      impressedRef.current = false;
      return undefined;
    }
    const element = elementRef.current;
    if (!element) return undefined;

    // بدأت المحاولة: الحاوية بمساحتها الحقيقية (خفية بلا عنوان ولا خلفية) ليرسم
    // فوقها SDK جوجل بمقاس صحيح، فلا يبقى الإعلان المحمّل بلا محتوى لأن
    // الحاوية كانت بمقاس صفري أثناء التحميل.
    setDiagnostic(null);
    setRenderPending(false);
    impressedRef.current = false;
    setState('loading');

    // الويب: GAM عبر GPT داخل الحاوية (لا NativeAdFeed في المتصفح — الإضافة
    // لا تدعمه). فشل أو إلغاء أو بلا مخزون → none بلا مساحة ولا صندوق أسود.
    if (isWeb) {
      let activeWeb = true;
      const controller = new AbortController();
      void showWebPopularityAd(element, controller.signal)
        .then((result) => {
          if (!activeWeb) return;
          setState(result.kind === 'ad' ? 'ad' : 'none');
        })
        .catch(() => {
          if (activeWeb) setState('none');
        });
      return () => {
        activeWeb = false;
        controller.abort();
        setRenderPending(false);
        setState('idle');
      };
    }

    /** صيغة الطابور المشترك: مفتاح واحد لهذا الموضع، فيُسقط عند الإغلاق. */
    const preloadKey = `popularity:${unit}`;
    const slotKey = `${POPULARITY_SHEET_FEED_ID}-slot-${(slotSequence += 1)}`;

    let active = true;
    let closed = false;
    let manager: NativeFeedManager | null = null;
    let releaseManager: (() => void) | null = null;
    let attached = false;
    let settled = false;
    let lastFailure: NativeFeedLoadFailure | null = null;
    // الظهور الموثّق وصل قبل نهاية التحميل: يُحفظ ثم يُطبَّق مرة واحدة عند `loaded`.
    let impressionPending = false;
    let loadOutcome: NativeFeedLoadOutcome | null = null;
    let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
    const loadSettled = new Promise<NativeFeedLoadOutcome>((resolve) => {
      resolveLoad = resolve;
    });
    // نهاية طلب SDK مرة واحدة: حدث Loaded أو FailedToLoad أو خطأ إرفاق.
    const settleLoad = (
      outcome: NativeFeedLoadOutcome,
      failure?: NativeFeedLoadFailure,
    ) => {
      if (failure) lastFailure = failure;
      if (settled) return;
      settled = true;
      loadOutcome = outcome;
      resolveLoad(outcome);
    };
    // نافذة الشعبية ليست موضعاً في `aani_ads_placements`، فلا حجز خادمياً؛
    // متتبع محلي نقي يحفظ ظهور `nativeAdImpression` مرة واحدة ولا يرسل شيئاً.
    let localImpressionId = '';
    const tracker = createNativeFeedImpressionTracker({
      reserve: async () => {
        localImpressionId = `${POPULARITY_SHEET_FEED_ID}:${slotKey}`;
        return { allowed: true, impressionId: localImpressionId };
      },
      confirm: async (impressionId) => impressionId === localImpressionId,
      cancel: async (impressionId) => impressionId === localImpressionId,
    });
    /** تطبيق ظهور موثّق بعد التحميل: إظهار مرة واحدة وتأكيد حجز محلي مرة واحدة. */
    const applyImpression = () => {
      if (closed) return;
      const decision = adImpressionSettlement({
        status: loadOutcome === null ? 'loading' : loadOutcome,
        impressed: impressedRef.current,
      });
      if (!decision.confirm) return;
      if (decision.show) {
        // الظهور البصري الموثّق (`nativeAdImpression`): الشريط والعلامتان
        // يظهران الآن مرة واحدة، ولا قبل نجاح التحميل.
        impressedRef.current = true;
        setState('ad');
        setRenderPending(false);
      }
      void tracker.impression();
    };

    /**
     * تفريغ واحد لموارد هذه النافذة: العنصر يُفصل، والمدير يُحرَّر.
     * كل خطوة محمية: تنظيف لا يرمي ولا ينقص مرجعاً أكثر من مرة.
     *
     * لا يُسقط هذا التفريغ مهمة الطابور: إسقاط المنتظرة والجارية في
     * `createPlacementRun` وحده (`dropWaitingTask`)، فإسقاط مهمة بدأت هنا
     * يسوّي وعدها قبل أن تنتهي ويحرر مقعدها فعلاً.
     */
    const releaseSlot = async (): Promise<void> => {
      const current = manager;
      if (attached && current) {
        attached = false;
        try {
          await current.detach(slotKey);
        } catch {
          // فصل فاشل لا يُبقي مرجعاً محرَّراً مرتين.
        }
      }
      const release = releaseManager;
      releaseManager = null;
      manager = null;
      managerRef.current = null;
      release?.();
      await tracker.cancel();
    };

    /** استيراد الإضافة عند الحاجة فقط، ثم المدير الواحد لهذه النافذة. */
    const acquire = async (): Promise<PlacementLease | null> => {
      // واجهة الإضافة وحدها عند الحاجة: لا مكتبة أصلية على الويب.
      let api: NativeFeedApi | null = null;
      let importFailed = false;
      let importError: unknown;
      try {
        const mod = (await import('@capacitor-community/admob')) as unknown as {
          NativeAdFeed?: {
            create(options: unknown): Promise<NativeFeedSessionHandle>;
          };
          NativeAdTemplate?: { Small?: unknown };
        };
        const small = mod.NativeAdTemplate?.Small;
        if (mod.NativeAdFeed?.create && small) {
          api = {
            create: (options) => mod.NativeAdFeed!.create(options),
            mediumTemplate: small,
            smallTemplate: small,
          };
        }
      } catch (error) {
        importFailed = true;
        importError = tagAdOperation(error, 'import');
        api = null;
      }
      if (!api) {
        // فشل استيراد الإضافة خطأ أصلي يُمرَّر للتشخيص، لا يُسقط إلى no_provider.
        if (importFailed) throw importError;
        return null;
      }

      // مدير واحد لهذه النافذة (لا مدير لكل إعادة رسم)، بقالب Small
      // (120px) وباستثناء نافذة الشعبية من الإيقاف العام.
      const acquired = await acquireNativeFeedManager({
        api,
        unitId: unit,
        feedId: POPULARITY_SHEET_FEED_ID,
        overlay: popularitySheetOverlay,
        createOptions: { template: api.smallTemplate },
      });
      if (!acquired.ok) {
        // خطأ إنشاء/تهيئة المدير الأصلي يُمرَّر للتشخيص كما هو.
        if (acquired.error !== undefined) {
          acquired.error = tagAdOperation(acquired.error, 'create');
        }
        if (acquired.error !== undefined) throw acquired.error;
        if (acquired.reason === 'error') {
          throw tagAdOperation(new Error('native feed manager create failed'), 'create');
        }
        return null;
      }
      manager = acquired.manager;
      managerRef.current = acquired.manager;
      releaseManager = acquired.release;
      return {
        async attach() {
          const current = manager;
          if (!current) return false;
          const attachedOk = await current.attach(slotKey, element, {
            // الظهور الموثّق الوحيد للظهور: لا احتساب قبل نجاح التحميل فعلاً،
            // وإن سبق الظهور نهاية التحميل يُحفظ ثم يُطبَّق عند `loaded`.
            onImpression: () => {
              if (closed) return;
              const decision = adImpressionSettlement({
                status: loadOutcome === null ? 'loading' : loadOutcome,
                impressed: impressedRef.current,
              });
              impressionPending = decision.pending;
              applyImpression();
            },
            // فشل تحميل الشريحة: لا إعلان في هذه الفتحة ولا مساحة محجوزة،
            // وظهور محفوظ قبل الفشل لا يُطبَّق بعد الفشل.
            onFailed: (event?: unknown) => {
              const failure: NativeFeedLoadFailure = { state: 'sdk', error: event };
              impressionPending = false;
              settleLoad('failed', failure);
            },
            // نهاية التحميل (Loaded/FailedToLoad أو مهلة آمنة): تحسم الانتظار،
            // وتُطبَّق ظهوراً محفوظاً وصل قبل `loaded` مرة واحدة.
            onLoadSettled: (outcome, failure) => {
              settleLoad(outcome, failure);
              if (closed) return;
              if (outcome === 'loaded' && impressionPending) {
                impressionPending = false;
                applyImpression();
              }
            },
          });
          if (attachedOk) attached = true;
          return attachedOk;
        },
        async reload() {
          const current = manager;
          if (!current) return false;
          // بدء طلب SDK صراحةً لهذا الموضع، ثم انتظار نهايته الفعلية.
          return current.reload(slotKey);
        },
        loaded: () => loadSettled,
        cancel() {
          // نهاية الدورة: أحداث ظهور/إيراد SDK المتأخرة لهذه الشريحة لا
          // تُحتسب، ولا يُفصل العنصر ولا يُحرَّر مقعد الطابور هنا.
          manager?.cancel(slotKey);
        },
        dispose: () => releaseSlot(),
        failure() {
          const current = manager;
          return current ? current.failure(slotKey) : lastFailure;
        },
      };
    };

    let currentRun: PlacementRun | null = null;
    const lifecycle = createPopularitySlotLifecycle({
      load: async () => {
        // دورة الطلب نفسها في `placementRun`: الموافقة ← الاستيراد ← المدير ←
        // الطابور ← الحجز المحلي ← الإرفاق ← التحميل، ونهاية واحدة، وحدّ شامل
        // واحد يُبطل كل مرحلة متأخرة — بما فيها الموافقة والاستيراد، وقبل إدخال
        // مهمة الطابور.
        const run = createPlacementRun({
          queue: adPreloadQueue,
          key: preloadKey,
          wanted: () => active && Boolean(elementRef.current),
          consent: () => ensureAdConsent(),
          acquire,
          reserve: () => tracker.start(),
          cancelReservation: () => tracker.cancel(),
          settle: (outcome, reason, failure) => {
            if (closed || !active) return;
            if (outcome === 'shown') {
              // `nativeAdLoaded` وحده ليس ظهوراً بصرياً: الشريط والعلامتان بعد
              // `nativeAdImpression`، وانتهاء نافذة الرسم بلا ظهور يُسحب.
              const settledShown = adShownSettlement(impressedRef.current);
              setState(settledShown.state);
              setRenderPending(settledShown.renderPending);
              return;
            }
            // التشخيص يُبنى من الفشل الأصلي قبل أي إخفاء/إفراغ؛ لا يغيّر الحالة.
            const stage: AdFailureStage = failure?.stage
              ?? (reason === 'consent' ? 'consent' : 'load');
            const nextDiagnostic = createAdFailureDiagnostic({
              placement: 'popularity_sheet',
              stage,
              reason: adFailureReasonFor({ reason, stage }),
              error: failure,
            });
            if (nextDiagnostic) {
              logAdFailureDiagnostic(nextDiagnostic);
              setDiagnostic(nextDiagnostic);
            }
            setState('none');
          },
        });
        currentRun = run;
        runRef.current = {
          close: () => run.close(),
          end: () => {
            closed = true;
            run.close();
          },
        };
        const outcome = await run.start();
        // نهاية الدورة: لا مساحة ولا مدير ولا حجز معلّق بعدها.
        if (outcome !== 'shown') await releaseSlot();
        return outcome === 'shown';
      },
      pause: async () => (manager ? manager.pause() : false),
      resume: () => (manager ? manager.resume() : false),
      dispose: async () => {
        // الإغلاق: يُبطل الحدّ الشامل وكل مرحلة متأخرة، ثم يُفرّغ مرة واحدة.
        currentRun?.close();
        currentRun = null;
        await releaseSlot();
      },
    });

    void lifecycle.start();

    // الخلفية والعودة: يُخفى الإعلان في الخلفية ويُستأنف مرة واحدة عند
    // العودة. سقوط مستمع الحالة لا يوقف النافذة ولا يُلغي الإعلان.
    let removeAppState: (() => void) | null = null;
    void (async () => {
      try {
        const { App } = await import('@capacitor/app');
        if (!active) return;
        const handle = await App.addListener('appStateChange', ({ isActive }) => {
          if (!active) return;
          if (isActive) lifecycle.foreground();
          else lifecycle.background();
        });
        if (!active) {
          void handle.remove();
          return;
        }
        removeAppState = () => {
          void handle.remove();
        };
      } catch {
        // بلا مستمع حالة: يبقى الإعلان كما هو، والحالة الآمنة محفوظة.
      }
    })();

    return () => {
      active = false;
      closed = true;
      removeAppState?.();
      removeAppState = null;
      runRef.current = null;
      // الإغلاق: يُبطل الحدّ الشامل والمهمة المنتظرة ثم يُفرّغ الموارد مرة.
      void lifecycle.close();
      setRenderPending(false);
      setState('idle');
    };
  }, [open, canShow, unit, isWeb]);

  // إظهار المساحة (120px) يغيّر التخطيط: قياس مرة واحدة بعد الظهور، فالإعلان
  // رُسم وهو مقصوص (بلا مساحة) ولا يبقى على موضع قديم.
  useEffect(() => {
    if (state !== 'ad') return;
    void managerRef.current?.invalidateLayout();
  }, [state]);

  // نافذة رسم محدودة بعد `nativeAdLoaded`، ولا تبدأ إلا والنافذة مفتوحة:
  // إن لم يصل `nativeAdImpression` خلالها فالإعلان «حُمّل ولم يُرسم»: تُخفى
  // المساحة وتُسجَّل الحالة وحدها بلا سرّ ولا معرّف ولا تُحتسب نافذة خادمية.
  useEffect(() => {
    if (!renderPending || !open) return undefined;
    const timer = setTimeout(() => {
      if (impressedRef.current) return;
      console.warn('[ads] diagnosis', {
        placement: 'popularity_sheet',
        reason: 'loaded_but_not_rendered',
      });
      // انتهاء الدورة بلا رسم: يُعلَّم الإغلاق فلا ظهور متأخر يُعيد الشريط.
      runRef.current?.end();
      const nextDiagnostic = createAdFailureDiagnostic({
        placement: 'popularity_sheet',
        stage: 'load',
        reason: 'loaded_but_not_rendered',
      });
      if (nextDiagnostic) {
        logAdFailureDiagnostic(nextDiagnostic);
        setDiagnostic(nextDiagnostic);
      }
      setRenderPending(false);
      setState('none');
    }, AD_RENDER_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [renderPending, open]);

  if (!canShow) return null;
  if (!open) return null;
  if (state === 'none') return <AdFailureNote diagnostic={diagnostic} />;

  // أثناء التحميل: الحاوية بمساحتها الحقيقية (120px) وبلا عنوان ولا خلفية ولا
  // حدود، و`opacity: 0` وحدها؛ فلا مساحة صفرية مقصوصة ليرسم فوقها SDK جوجل،
  // ولا شريط فارغ يظهر للمستخدم قبل `nativeAdImpression`.
  const showing = state === 'ad';

  // شريط أفقي صغير: علامتا «إعلان/ممول» في عمود جانبي داخل ارتفاع الشريحة
  // نفسه (بلا حشو رأسي فوق الشريحة)، والشريحة بجانبهما ممتدة على عرض النافذة.
  return (
    <div
      className={
        showing
          ? 'flex shrink-0 items-stretch gap-2 border-b border-white/10 px-3 py-1'
          : 'ad-popularity-loading flex shrink-0 items-stretch gap-2 px-3 py-1'
      }
      data-ad-placement="popularity_sheet"
      data-ad-state={showing ? 'shown' : 'loading'}
      aria-label={showing ? 'إعلان' : undefined}
      aria-hidden={showing ? undefined : true}
    >
      {showing ? (
        <div
          className="flex w-[34px] shrink-0 flex-col items-center justify-center gap-1"
          dir="rtl"
        >
          <span className="rounded bg-white/10 px-1 py-0.5 text-[10px] font-bold leading-none text-white">
            إعلان
          </span>
          <span className="text-[10px] leading-none text-zinc-500">ممول</span>
        </div>
      ) : null}
      {/* المساحة التي يرسم فوقها SDK جوجل الإعلان داخل النافذة. */}
      <div
        ref={elementRef}
        className="min-w-0 flex-1 overflow-hidden rounded-xl"
        style={{ height: isWeb ? WEB_AD_SLOT_HEIGHT : AD_SLOT_HEIGHT }}
        data-ad-container="popularity_sheet"
      />
    </div>
  );
}
