/**
 * إعلان Native Banner داخل نافذة وسم الشعبية — أسفل العنوان مباشرة.
 *
 * - الصيغة: `NativeAdFeed` بقالب Small مرسوم داخل عنصر عادي في النافذة، لا بانر
 *   AdMob على حافة الشاشة — في شريط أفقي صغير: علامتا «إعلان/ممول» في عمود
 *   جانبي داخل ارتفاع الشريحة نفسه، فلا حشو رأسي زائد ولا مساحة محجوزة أثناء
 *   التحميل ولا صندوق أسود، والحاوية مقصوصة فحسب ليرسم فوقها SDK.
 * - القياس: أصغر مقاس يقبله قالب Small في الإضافة المثبتة (8.5.1) هو 120×120
 *   منطقياً على Android وiOS معاً. `NativeAdExecutor.applyPlacement` في
 *   الإضافة يرفض أي موضع أصغر (Android: `minimumHeight = 120 * density`،
 *   وiOS: `placement.rect.height >= 120`) فلا يُعرض الإعلان إطلاقاً، و
 *   `docs/native-ads.md` ينص: «Small slots must be at least 120×120px ...
 *   Smaller slots are not loaded». لذلك يبقى ارتفاع الشريحة 120 (أصغر مقاس
 *   صالح) ولا يُضبط 56–64 بالقوة لأنه يُسقط الإعلان أو يقصّه. ولا يتغيّر نوع
 *   الوحدة (Native) ولا مسار التحميل. ولا يستقبل Small إعلان فيديو: الإضافة
 *   تفشل تحميله برمز ‎-1، والوحدة الافتراضية هنا صورية.
 * - التحميل عبر **الطابور المشترك** (`adPreloadQueue`) نفسه: مفتاح واحد لهذا
 *   الموضع، فإعادة الرسم لا تبدأ طلباً ثانياً، وفشل التحميل يُخفي المساحة.
 * - مدير واحد لهذه النافذة عبر `acquireNativeFeedManager`، ولا نظام تحميل
 *   موازٍ. المدير يستثني نافذة الشعبية وحدها من الإيقاف العام، فلا يُوقف
 *   إعلانها عند فتحها، ويُوقفه عند فتح أي نافذة أخرى فوقها (السجل).
 * - دورة الحياة في `popularitySlot`: فتح ← تحميل واحد ← عرض، وإغلاق ← فصل
 *   وتحرير، وخلفية ← إخفاء، وعودة ← استئناف. لا ظهور محسوب في الخلفية.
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
  type NativeFeedApi,
  type NativeFeedLoadFailure,
  type NativeFeedLoadOutcome,
  type NativeFeedManager,
  type NativeFeedSessionHandle,
} from '@/lib/ads/nativeFeed';
import { createPopularitySlotLifecycle } from '@/lib/ads/popularitySlot';
import { createPlacementRun, type PlacementLease, type PlacementRun } from '@/lib/ads/placementRun';
import { adPreloadQueue } from '@/lib/ads/preload';
import AdFailureNote from '@/components/ads/AdFailureNote';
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
  const [state, setState] = useState<'idle' | 'ad' | 'none'>('idle');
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
      setDiagnostic(null);
      return undefined;
    }
    const element = elementRef.current;
    if (!element) return undefined;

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
        setState('idle');
      };
    }

    /** صيغة الطابور المشترك: مفتاح واحد لهذا الموضع، فيُسقط عند الإغلاق. */
    const preloadKey = `popularity:${unit}`;
    const slotKey = `${POPULARITY_SHEET_FEED_ID}-slot-${(slotSequence += 1)}`;

    let active = true;
    let manager: NativeFeedManager | null = null;
    let releaseManager: (() => void) | null = null;
    let attached = false;
    let settled = false;
    let lastFailure: NativeFeedLoadFailure | null = null;
    let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
    const loadSettled = new Promise<NativeFeedLoadOutcome>((resolve) => {
      resolveLoad = resolve;
    });
    // نهاية طلب SDK مرة واحدة: حدث Loaded أو FailedToLoad أو خطأ إرفاق.
    const settle = (
      outcome: NativeFeedLoadOutcome,
      failure?: NativeFeedLoadFailure,
    ) => {
      if (failure) lastFailure = failure;
      if (settled) return;
      settled = true;
      resolveLoad(outcome);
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
    };

    /** استيراد الإضافة عند الحاجة فقط، ثم المدير الواحد لهذه النافذة. */
    setDiagnostic(null);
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
        importError = error;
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
        if (acquired.error !== undefined) throw acquired.error;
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
            // فشل تحميل الشريحة: لا إعلان في هذه الفتحة ولا مساحة محجوزة.
            onFailed: (event?: unknown) => {
              const failure: NativeFeedLoadFailure = { state: 'sdk', error: event };
              settle('failed', failure);
            },
            onLoadSettled: (outcome, failure) => settle(outcome, failure),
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
        // الطابور ← الإرفاق ← التحميل، ونهاية واحدة، وحدّ شامل واحد يُبطل كل
        // مرحلة متأخرة — بما فيها الموافقة والاستيراد، وقبل إدخال مهمة الطابور.
        const run = createPlacementRun({
          queue: adPreloadQueue,
          key: preloadKey,
          wanted: () => active && Boolean(elementRef.current),
          consent: () => ensureAdConsent(),
          acquire,
          settle: (outcome, reason, failure) => {
            // التشخيص يُبنى من الفشل الأصلي قبل أي إخفاء/إفراغ؛ لا يغيّر الحالة.
            const stage: AdFailureStage = failure?.stage
              ?? (reason === 'consent' ? 'consent' : 'load');
            const nextDiagnostic = outcome === 'shown'
              ? null
              : createAdFailureDiagnostic({
                placement: 'popularity_sheet',
                stage,
                error: failure?.error,
              });
            if (nextDiagnostic) {
              logAdFailureDiagnostic(nextDiagnostic);
              setDiagnostic(nextDiagnostic);
            }
            setState(outcome === 'shown' ? 'ad' : 'none');
          },
        });
        currentRun = run;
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
      removeAppState?.();
      removeAppState = null;
      // الإغلاق: يُبطل الحدّ الشامل والمهمة المنتظرة ثم يُفرّغ الموارد مرة.
      void lifecycle.close();
      setState('idle');
    };
  }, [open, canShow, unit, isWeb]);

  // إظهار المساحة (120px) يغيّر التخطيط: قياس مرة واحدة بعد الظهور، فالإعلان
  // رُسم وهو مقصوص (بلا مساحة) ولا يبقى على موضع قديم.
  useEffect(() => {
    if (state !== 'ad') return;
    void managerRef.current?.invalidateLayout();
  }, [state]);

  if (!canShow) return null;
  if (state === 'none') return <AdFailureNote diagnostic={diagnostic} />;

  // المساحة والعلامتان تظهران بعد `nativeAdLoaded` وحده: أثناء التحميل لا مساحة
  // محجوزة ولا صندوق أسود، والحاوية موجودة مقصوصة فحسب ليرسم فوقها SDK جوجل.
  const showing = state === 'ad';

  // شريط أفقي صغير: علامتا «إعلان/ممول» في عمود جانبي داخل ارتفاع الشريحة
  // نفسه (بلا حشو رأسي فوق الشريحة)، والشريحة بجانبهما ممتدة على عرض النافذة.
  // أثناء التحميل أو الفشل (`'none'`) لا مساحة ولا صندوق أسود.
  return (
    <div
      className={
        showing
          ? 'flex shrink-0 items-stretch gap-2 border-b border-white/10 px-3 py-1'
          : 'pointer-events-none h-0 w-full overflow-hidden'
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
