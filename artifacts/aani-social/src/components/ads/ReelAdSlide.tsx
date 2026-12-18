import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { resumeBackgroundMedia, suspendBackgroundMedia } from '@/lib/activeVideo';
import { ensureAdConsent } from '@/lib/adRewards';
import {
  adFailureReasonFor,
  createAdFailureDiagnostic,
  logAdFailureDiagnostic,
  type AdFailureDiagnostic,
  type AdFailureStage,
} from '@/lib/ads/adFailureDiagnostics';
import { activePlacementSettings, cancelAdImpression, confirmAdImpression, reserveAdImpression } from '@/lib/ads';
import { nativeFormatFor, nativePlacementSupported, nativePlatformOf } from '@/lib/ads/formats';
import { createPlacementRun, type PlacementLease } from '@/lib/ads/placementRun';
import {
  acquireNativeFeedManager,
  createNativeFeedImpressionTracker,
  type NativeFeedApi,
  type NativeFeedLoadFailure,
  type NativeFeedLoadOutcome,
  type NativeFeedManager,
  type NativeFeedSessionHandle,
} from '@/lib/ads/nativeFeed';
import { adPreloadQueue } from '@/lib/ads/preload';
import { readNativeUnit } from '@/lib/ads/providerNative';
import {
  REELS_AD_FEED_ID,
  REELS_AD_SUSPENSION,
  clipToViewport,
  reelsAdSlotKey,
  usesScrollSnapshot,
} from '@/lib/ads/reelsNativeAd';
import type { AdResult, AdsSettings } from '@/lib/ads/types';
import { adNoAdReason } from '@/lib/ads/types';
import { AD_RENDER_TIMEOUT_MS, adImpressionSettlement, adShownSettlement } from '@/lib/ads/renderGate';
import type { NativeAdRuntime } from '@/lib/ads/nativeAdRuntime';
import AdFailureNote from '@/components/ads/AdFailureNote';

type ReelAdSlideProps = {
  /** إعدادات الخادم؛ null يعني لا إعلان إطلاقاً. */
  settings: AdsSettings | null;
  /** مفتاح الموضع المنطقي (لا فهرس القائمة): مفتاح الشريحة ثابت له. */
  slotKey: string;
  /** هل الشريحة هي الظاهرة الآن؟ (إيقاف فيديو الريل السابق واستئنافه). */
  active: boolean;
  /** هل الشريحة قريبة (الظاهرة أو التالية) فيُبدأ تجهيزها؟ */
  near: boolean;
  /** نتيجة الموضع للأب مرة واحدة: تُسقط الشريحة وحدها إن لم يظهر إعلان. */
  onResult: (result: AdResult) => void;
  /** حقن للاختبار فقط (مدير Native Feed وهمي ودوال معدودة)؛ غيابه = الإنتاج. */
  runtime?: NativeAdRuntime;
};

let reelPreloadSequence = 0;

/**
 * إعلان Reels أصلي داخل تسلسل الريلز — شريحة كاملة الارتفاع (9:16) بين
 * مقاطع المستخدمين، لا Interstitial ملء الشاشة فوقهم.
 *
 * - المستخدم ينتقل إليه بالتمرير العمودي كأي ريل: `.reel-slide` نفسه (100vw ×
 *   100dvh مع `scroll-snap-align: start`)، وعنصر الإعلان يملأ الشريحة.
 * - الظهور والإخفاء كـ`ReelSlide`: ظهور الشريحة يُعلّق فيديو الريل السابق
 *   (`suspendBackgroundMedia`) ومغادرتها تستأنفه (`resumeBackgroundMedia`)،
 *   فلا يبقى فيديو يعمل تحت الإعلان ولا يتوقف فيديو الريل الحالي.
 * - الأصول من SDK جوجل وحده (`NativeAdFeed` + قالب Medium: فيديو/صورة/عنوان/
 *   دعوة إلى إجراء). لا حساب ولا إعجابات ولا تعليقات مُختلقة، وعلامة «إعلان»
 *   ظاهرة دائماً.
 * - مدير واحد لتدفق الريلز (مفتاح `aani-reels`)، ومفتاح شريحة ثابت للموضع،
 *   وطلب واحد فقط بعد بدء الطلب: الرجوع إلى الشريحة لا يكرر الإعلان.
 * - `androidScrollSnapshot` على Android: السحب الذي يبدأ فوق الإعلان يُسلَّم إلى
 *   WebView، فلا يتوقف التمرير ولا يقفز ولا يتغير ترتيب الشرائح. و`visibleArea`
 *   يقصّ الإعلان على نافذة العرض الفعلية.
 * - `invalidateLayout` بعد تبديل الشريحة الظاهرة، فلا يبقى الإعلان مرسوماً على
 *   موضع قديم.
 * - الحجز والتثبيت والتحرير والسقف اليومي كما هي في `NativeAdFrame`: لا
 *   يُثبَّت ظهور قبل `nativeAdImpression`، ولا يُعرض نجاح محلي.
 * - لا شريحة إعلان قبل `nativeAdLoaded`: أثناء التحميل تبقى الحاوية مركّبة بلا
 *   ارتفاع وبلا علامة، فلا شريحة سوداء فارغة بين الريلز، ثم تظهر الشريحة
 *   بارتفاعها الكامل وتُعاد القياس.
 */
export default function ReelAdSlide({
  settings,
  slotKey,
  active,
  near,
  onResult,
  runtime,
}: ReelAdSlideProps) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ad' | 'none'>('idle');
  // نتيجة واحدة لكل شريحة: حرس ثانٍ فوق نهاية الدورة الواحدة في `placementRun`،
  // فلا إبلاغ مكرر بين نجاح وفشل وإلغاء ومهلة.
  const reportedRef = useRef(false);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const report = (result: AdResult) => {
    if (reportedRef.current) return;
    reportedRef.current = true;
    onResultRef.current(result);
  };

  const nativePlatform = runtime?.platform
    ? runtime.platform()
    : Capacitor.isNativePlatform()
      ? nativePlatformOf(Capacitor.getPlatform())
      : null;
  const unitId = nativePlatform
    ? (runtime?.unitId ? runtime.unitId('reels', nativePlatform) : readNativeUnit('reels', nativePlatform))
    : '';
  const canShow = nativePlatform !== null
    && nativeFormatFor('reels') === 'native'
    && nativePlacementSupported('reels', nativePlatform)
    && Boolean(activePlacementSettings(settings, 'reels'))
    && Boolean(unitId);
  const adSlotKey = reelsAdSlotKey(slotKey);
  const preloadKeyRef = useRef('');
  if (!preloadKeyRef.current) {
    reelPreloadSequence += 1;
    preloadKeyRef.current = `native:${REELS_AD_FEED_ID}:${adSlotKey}:${reelPreloadSequence}`;
  }
  const preloadKey = preloadKeyRef.current;

  const managerRef = useRef<NativeFeedManager | null>(null);
  const startedRef = useRef(false);
  // `nativeAdLoaded` وحده ليس ظهوراً بصرياً: `impressed` = هل وصل
  // `nativeAdImpression` (الظهور الموثّق)؟ و`renderPending` = نافذة رسم محدودة
  // بعد التحميل، و`runRef` = إغلاق الدورة وإنهاؤها بلا رسم (فلا ظهور متأخر
  // بعد انتهائها).
  const impressedRef = useRef(false);
  const runRef = useRef<{ close: () => void; end: () => void } | null>(null);
  const [renderPending, setRenderPending] = useState(false);
  // تشخيص مؤقت لأخطاء AdMob (Debug وحده): لا يمسّ الحجز ولا الظهور ولا التحرير.
  const [diagnostic, setDiagnostic] = useState<AdFailureDiagnostic | null>(null);

  // ظهور الشريحة يعلّق فيديو الريل السابق، والمغادرة تستأنفه. الإعلان نفسه
  // (فيديوه/صورته) يعرضه SDK جوجل، ولا يوقف الشريحة الظاهرة.
  useEffect(() => {
    if (!active) return undefined;
    suspendBackgroundMedia(REELS_AD_SUSPENSION);
    return () => {
      resumeBackgroundMedia(REELS_AD_SUSPENSION);
    };
  }, [active]);

  // تبديل الشريحة الظاهرة: إعادة قياس بلا إعلان جديد ولا حجز جديد.
  useEffect(() => {
    if (!active) return;
    void managerRef.current?.invalidateLayout();
  }, [active]);

  useEffect(() => {
    if (!canShow || !adSlotKey) {
      report({ kind: 'none', reason: 'unsupported' });
      setState('none');
      return undefined;
    }
    // لا إعلان لشريحة بعيدة، ولا طلب ثانٍ بعد بدء الطلب (الرجوع لا يكرره).
    if (!near || startedRef.current) return undefined;
    startedRef.current = true;
    // بدأت المحاولة: الحاوية بمقاسها الحقيقي (خفية بلا رأس) ليرسم فوقها SDK
    // جوجل بمقاس صحيح، فلا يبقى الإعلان المحمّل بلا محتوى.
    setDiagnostic(null);
    setState((current) => (current === 'idle' ? 'loading' : current));

    const element = elementRef.current;
    if (!element) {
      report({ kind: 'none', reason: 'error' });
      setState('none');
      return undefined;
    }

    // متتبع واحد لكل شريحة: حجز ← ظهور موثّق ← تأكيد، أو تحرير.
    const tracker = createNativeFeedImpressionTracker({
      reserve: () => (runtime?.reserve
        ? runtime.reserve('reels')
        : reserveAdImpression('reels', 'admob')),
      confirm: runtime?.confirm ?? confirmAdImpression,
      cancel: runtime?.cancel ?? cancelAdImpression,
    });
    // حماية الإغلاق: callbacks المتأخرة بعد إلغاء الدورة (إغلاق/إزالة) لا تغيّر
    // واجهة الإعلان ولا تؤكد حجزاً ولا تبلّغ نتيجة بعد الإغلاق.
    let closed = false;
    let manager: NativeFeedManager | null = null;
    let releaseManager: (() => void) | null = null;
    let attached = false;
    let loadOutcome: NativeFeedLoadOutcome | null = null;
    let lastFailure: NativeFeedLoadFailure | null = null;
    // ظهور موثّق وصل قبل نهاية التحميل: يُحفظ ثم يُطبَّق مرة واحدة عند `loaded`.
    let impressionPending = false;
    let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
    const loadPromise = new Promise<NativeFeedLoadOutcome>((resolve) => {
      resolveLoad = resolve;
    });
    const settleLoad = (
      outcome: NativeFeedLoadOutcome,
      failure?: NativeFeedLoadFailure,
    ) => {
      if (failure) lastFailure = failure;
      if (loadOutcome !== null) return;
      loadOutcome = outcome;
      resolveLoad(outcome);
    };
    /** تطبيق ظهور موثّق بعد التحميل: إظهار مرة واحدة وتأكيد حجز مرة واحدة. */
    const applyImpression = () => {
      if (closed) return;
      const decision = adImpressionSettlement({
        status: loadOutcome === null ? 'loading' : loadOutcome,
        impressed: impressedRef.current,
      });
      if (!decision.confirm) return;
      if (decision.show) {
        // الظهور البصري الموثّق (`nativeAdImpression`): الإعلان صار صالحاً
        // للعرض فعلاً، فتُعرض الشريحة كاملة الآن مرة واحدة.
        impressedRef.current = true;
        setState('ad');
        setRenderPending(false);
      }
      void tracker.impression();
    };

    /**
     * عقد المدير لهذه الشريحة: إرفاق ← بدء التحميل ← انتظار نهايته، وتفريغ
     * واحد (فصل العنصر + تحرير مرجع المدير + تحرير الحجز). لا يُفرَّغ قبل نهاية
     * التحميل، فمقعد الطابور لا يُحرَّر قبل نهاية طلب SDK الفعلي.
     */
    const lease: PlacementLease = {
      async attach() {
        if (!manager) return false;
        const attachedOk = await manager.attach(adSlotKey, element, {
          onImpression: () => {
            if (closed) return;
            // لا احتساب ظهور قبل نجاح التحميل فعلاً — وإن سبق الظهور نهاية
            // التحميل (سباق ترتيب الأحداث) يُحفظ ولا يُهمل ثم يُطبَّق عند `loaded`.
            const decision = adImpressionSettlement({
              status: loadOutcome === null ? 'loading' : loadOutcome,
              impressed: impressedRef.current,
            });
            impressionPending = decision.pending;
            applyImpression();
          },
          // فشل التحميل: تُخفى الشريحة ويُحرَّر الحجز، وظهور محفوظ قبل الفشل
          // لا يُطبَّق بعد الفشل.
          onFailed: (event?: unknown) => {
            // نهاية العملية الأصلية تُحسم دائماً حتى لو وصلت بعد الإغلاق:
            // بها تُفرَّغ المهمة ومقعدها ويُحرَّر المدير والحجز المعلّق، ولا
            // واجهة ولا تأكيد ولا إبلاغ بعد الإغلاق (كلها محروسة بـ`closed`).
            const failure: NativeFeedLoadFailure = { state: 'sdk', error: event };
            impressionPending = false;
            settleLoad('failed', failure);
          },
          // مهلة أو فشل بعد الإرفاق: تُخفى الشريحة ويُحرَّر الحجز، والظهور
          // المحفوظ الذي وصل قبل `loaded` يُطبَّق مرة واحدة عند نجاح التحميل.
          onLoadSettled: (outcome, failure) => {
            // تُحسم نهاية العملية الأصلية ولو وصلت متأخرة بعد الإغلاق، فلا
            // يبقى مقعد التحميل أو المدير أو الحجز معلّقاً إلى الأبد.
            settleLoad(outcome, failure);
            if (closed) return;
            if (outcome === 'loaded' && impressionPending) {
              impressionPending = false;
              applyImpression();
            }
          },
          // حدث إيراد SDK جوجل يُسجَّل فقط؛ لا يُترجم إلى منح أو عدّ في العميل.
          onPaid: () => undefined,
        });
        if (attachedOk) {
          attached = true;
          managerRef.current = manager;
        }
        return attachedOk;
      },
      async reload() {
        if (!manager) return false;
        return manager.reload(adSlotKey);
      },
      loaded: () => loadPromise,
      cancel() {
        // نهاية الدورة: أحداث ظهور/إيراد SDK المتأخرة لهذه الشريحة لا تُحتسب،
        // ولا يُفصل العنصر ولا يُحرَّر مقعد الطابور هنا (العملية قد تكون جارية).
        manager?.cancel(adSlotKey);
      },
      async dispose() {
        if (attached && manager) {
          attached = false;
          try {
            await manager.detach(adSlotKey);
          } catch {
            // فصل فاشل لا يمنع تحرير المدير والحجز.
          }
        }
        managerRef.current = null;
        const release = releaseManager;
        releaseManager = null;
        manager = null;
        release?.();
        await tracker.cancel();
      },
      failure() {
        return manager ? manager.failure(adSlotKey) : lastFailure;
      },
    };

    /** استيراد الإضافة عند الحاجة فقط، ثم المدير الواحد لتدفق الريلز. */
    const acquire = async (): Promise<PlacementLease | null> => {
      if (runtime?.acquireManager) {
        // اختبار التكامل: مدير Native Feed وهمي يُسلّم callbacks المكوّن الحقيقية.
        const injected = await runtime.acquireManager({ placement: 'reels', unitId });
        if (!injected) return null;
        manager = injected.manager;
        releaseManager = injected.release;
        return lease;
      }
      let api: NativeFeedApi | null = null;
      let importFailed = false;
      let importError: unknown;
      try {
        const mod = await import('@capacitor-community/admob') as unknown as {
          NativeAdFeed?: { create(options: unknown): Promise<NativeFeedSessionHandle> };
          NativeAdTemplate?: { Medium?: unknown };
        };
        if (mod.NativeAdFeed?.create) {
          api = {
            create: (options) => mod.NativeAdFeed!.create(options),
            mediumTemplate: mod.NativeAdTemplate?.Medium,
          };
        }
      } catch (error) {
        importFailed = true;
        importError = error;
        api = null;
      }
      if (!api) {
        // فشل استيراد الإضافة خطأ أصلي يُمرَّر للتشخيص، لا يُسقط إلى no_provider.
        if (importFailed) {
          const error = new Error(importError instanceof Error ? importError.message : 'import failed') as Error & {
            operation?: string;
            result?: string;
            nativePending?: boolean;
            cause?: unknown;
          };
          error.operation = 'import';
          error.result = 'rejected';
          error.nativePending = false;
          error.cause = importError;
          throw error;
        }
        return null;
      }
      const acquired = await acquireNativeFeedManager({
        api,
        unitId,
        feedId: REELS_AD_FEED_ID,
        createOptions: {
          androidScrollSnapshot: usesScrollSnapshot(nativePlatform),
          // منطقة العرض: مستطيل الشريحة مقصوصاً على نافذة العرض الفعلية.
          visibleArea: () => {
            const node = elementRef.current;
            const rect = node?.getBoundingClientRect();
            if (!rect) {
              return { x: 0, y: 0, width: 0, height: 0 };
            }
            return clipToViewport(rect, {
              width: window.innerWidth,
              height: window.innerHeight,
            });
          },
        },
      });
      if (!acquired.ok) {
        // خطأ إنشاء/تهيئة المدير الأصلي يُمرَّر للتشخيص كما هو.
        if (acquired.error !== undefined) throw acquired.error;
        return null;
      }
      manager = acquired.manager;
      releaseManager = acquired.release;
      return lease;
    };

    // دورة الطلب المشتركة: نهاية واحدة (`ad` أو `none`)، وحدّ شامل واحد يُلغي
    // المهمة المنتظرة والحجز المعلّق ولا يبدأ طلباً بعد الإغلاق.
    const run = createPlacementRun({
      queue: adPreloadQueue,
      key: preloadKey,
      wanted: () => Boolean(elementRef.current),
      consent: runtime?.consent ?? ensureAdConsent,
      acquire,
      reserve: () => tracker.start(),
      cancelReservation: () => tracker.cancel(),
      settle: (outcome, reason, failure) => {
        if (closed) return;
        if (outcome === 'shown') {
          // `nativeAdLoaded` وحده ليس ظهوراً بصرياً: الإعلان صالح للعرض لكنه قد
          // لا يكون رُسم؛ فلا شريحة ولا «إعلان/ممول» حتى `nativeAdImpression`.
          // بانتهاء نافذة الرسم بلا ظهور بصري: «حُمّل ولم يُرسم» وتُسحب الشريحة.
          // وإن سبق الظهور الموثّق نهاية التحميل (سباق ترتيب الأحداث) فالإعلان
          // ظاهر فعلاً: يبقى `ad` ولا تُفتح نافذة رسم فلا يعود `loading`.
          const settled = adShownSettlement(impressedRef.current);
          setState(settled.state);
          setRenderPending(settled.renderPending);
          return;
        }
        const stage: AdFailureStage = failure?.stage
          ?? (reason === 'consent' ? 'consent' : 'load');
        const nextDiagnostic = createAdFailureDiagnostic({
          placement: 'reels',
          stage,
          reason: adFailureReasonFor({ reason, stage }),
          error: failure,
        });
        if (nextDiagnostic) {
          logAdFailureDiagnostic(nextDiagnostic);
          setDiagnostic(nextDiagnostic);
        }
        report({
          kind: 'none',
          reason: adNoAdReason(reason),
          ...(nextDiagnostic ? { diagnostic: nextDiagnostic } : {}),
        });
        setState('none');
      },
    });
    void run.start();
    // `end`: انتهاء الدورة بلا رسم — يُغلق الدورة ويُعلّم `closed` فلا ظهور
    // متأخر بعد انتهائها (الواجهة والتأكيد والإبلاغ تبقى محروسة).
    runRef.current = {
      close: () => run.close(),
      end: () => {
        closed = true;
        run.close();
      },
    };

    return () => {
      // الإغلاق: لا مهمة منتظرة تبدأ، ولا حجز أو طلب SDK بعد الإلغاء،
      // والتحميل الجاري تحسمه مهمته وتُفرَّغ موارده بعد نهايته.
      closed = true;
      runRef.current = null;
      run.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canShow, near, adSlotKey, unitId, runtime]);

  // ظهور الشريحة يغيّر التخطيط: قياس مرة واحدة بعد الظهور، فالإعلان رُسم وهو
  // بلا ارتفاع أثناء التحميل ولا يبقى على موضع صفري.
  useEffect(() => {
    if (state !== 'ad') return;
    void managerRef.current?.invalidateLayout();
  }, [state]);

  // نافذة رسم محدودة بعد `nativeAdLoaded`، ولا تبدأ إلا والشريحة ظاهرة (`active`):
  // الإعلان المحمّل وهو خارج الشريحة الظاهرة لا يُسقط بسبب تأخر حدث SDK، بل
  // تبدأ نافذته حين تصير الشريحة الظاهرة فعلاً. وإن لم يصل `nativeAdImpression`
  // (الظهور البصري الموثّق) خلال النافذة فالإعلان «حُمّل ولم يُرسم»: تُسحب الشريحة
  // بالكامل وتُسجَّل الحالة وحدها بلا سرّ ولا معرّف.
  useEffect(() => {
    if (!renderPending || !active) return undefined;
    const timer = setTimeout(() => {
      if (impressedRef.current) return;
      console.warn('[ads] diagnosis', { placement: 'reels', reason: 'loaded_but_not_rendered' });
      // انتهاء الدورة بلا رسم: يُعلَّم الإغلاق فلا ظهور متأخر يُعيد الشريحة.
      runRef.current?.end();
      const nextDiagnostic = createAdFailureDiagnostic({
        placement: 'reels',
        stage: 'load',
        reason: 'loaded_but_not_rendered',
      });
      if (nextDiagnostic) {
        logAdFailureDiagnostic(nextDiagnostic);
        setDiagnostic(nextDiagnostic);
      }
      report({
        kind: 'none',
        reason: adNoAdReason('no_inventory'),
        ...(nextDiagnostic ? { diagnostic: nextDiagnostic } : {}),
      });
      setState('none');
      setRenderPending(false);
    }, AD_RENDER_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [renderPending, active]);

  if (!canShow) return null;
  if (state === 'none') return <AdFailureNote diagnostic={diagnostic} />;

  // أثناء التحميل الشريحة بمساحتها الحقيقية (ليرسم فوقها SDK جوجل بمقاس صحيح)
  // لكنها خفية بلا علامة «إعلان» ولا خلفية ولا حدود، ولا علامة قبل
  // `nativeAdImpression`؛ والكاملة لا تظهر إلا بعد الظهور البصري الموثّق.
  const showing = state === 'ad';
  const loading = state === 'loading';

  return (
    <div
      className={showing ? 'reel-slide bg-black' : loading ? 'reel-slide ad-reel-loading' : 'reel-slide overflow-hidden'}
      style={showing ? undefined : loading ? { opacity: 0, background: 'transparent' } : { height: 0 }}
      data-ad-placement="reels"
      data-ad-state={showing ? 'shown' : loading ? 'loading' : 'idle'}
      role="group"
      aria-label="إعلان"
      aria-hidden={showing ? undefined : true}
    >
      <div className="flex h-full w-full flex-col">
        {showing ? (
          <div className="flex shrink-0 items-center justify-between px-4 pb-2 pt-[calc(env(safe-area-inset-top)+14px)]">
            <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold text-white">
              إعلان
            </span>
            <span className="text-[11px] font-semibold text-white/60">ممول</span>
          </div>
        ) : null}
        <div
          ref={elementRef}
          className="min-h-[320px] w-full flex-1 overflow-hidden"
          data-ad-container="reels"
        />
      </div>
    </div>
  );
}
