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
import { activePlacementSettings, cancelAdImpression, confirmAdImpression, reserveAdImpression } from '@/lib/ads';
import { nativeFormatFor, nativePlacementSupported, nativePlatformOf } from '@/lib/ads/formats';
import { nativeFeedCreateOptions } from '@/lib/ads/nativeFeed';
import {
  acquireNativeFeedManager,
  AD_NATIVE_INVENTORY_VALIDITY_MS,
  createDocumentOverlayState,
  createNativeFeedImpressionTracker,
  nativeFeedReservationTimer,
  type NativeFeedApi,
  type NativeFeedLoadFailure,
  type NativeFeedLoadOutcome,
  type NativeFeedManager,
  type NativeFeedSessionHandle,
} from '@/lib/ads/nativeFeed';
import { createPlacementRun, type PlacementLease } from '@/lib/ads/placementRun';
import {
  adaptiveAdPreloadMargin,
  adPreloadQueue,
  adWithinPreloadRange,
} from '@/lib/ads/preload';
import { readNativeUnit } from '@/lib/ads/providerNative';
import type { AdPlacement, AdResult, AdsSettings } from '@/lib/ads/types';
import { adNoAdReason } from '@/lib/ads/types';
import AdFailureNote from '@/components/ads/AdFailureNote';
import { AD_RENDER_TIMEOUT_MS, adImpressionSettlement, adShownSettlement } from '@/lib/ads/renderGate';
import type { NativeAdRuntime } from '@/lib/ads/nativeAdRuntime';
import {
  createNativeAdTiming,
  nativeAdSnapshotState,
  type NativeAdTiming,
} from '@/lib/ads/nativeAdTiming';

type NativeAdFrameProps = {
  placement: AdPlacement;
  /** إعدادات الخادم؛ null يعني لا إعلان إطلاقاً. */
  settings: AdsSettings | null;
  /**
   * نتيجة البطاقة للمكوّن الأب، مرة واحدة لكل بطاقة: `ad` عند ظهورها، و`none`
   * عند تعذّرها. بلا هذا الإبلاغ تبقى شريحة الإعلان في التسلسل فارغة سوداء.
   */
  onResult?: (result: AdResult) => void;
  /** حقن للاختبار فقط (مدير Native Feed وهمي ودوال معدودة)؛ غيابه = الإنتاج. */
  runtime?: NativeAdRuntime;
  /**
   * أولوية التجهيز: أول موضع مؤهّل في التدفق (`immediate`) يُجهَّز فوراً بعد
   * الإعدادات والموافقة بلا انتظار قرب 600px، والمواضع التالية (`lookahead`)
   * تنتظر مدىً تكيّفياً من ارتفاع النافذة وسرعة التمرير.
   */
  preload?: 'immediate' | 'lookahead';
};

/** عدّاد مفاتيح الشرائح: مفتاح فريد ثابت لكل بطاقة (لا فهرس القائمة). */
let slotSequence = 0;

/**
 * إعلان Native داخل تدفق Feed على Android/iOS (NativeAdFeed).
 *
 * - التكامل عبر SDK جوجل داخل الإضافة (NativeAdView)، والعنصر أدناه هو
 *   الحاوية التي يرسم فوقها الإعلان بمقاس Medium (320px، يدعم الفيديو).
 * - بلا وحدة إعلان أو بموضع غير مدعوم → لا بطاقة (none) بلا إعلان وهمي.
 * - الموافقة والتهيئة قبل أي إنشاء: بلا `canRequestAds` صريحة لا إعلان ولا
 *   تجاوز لإعدادات الخصوصية.
 * - التجهيز الاستباقي (Feed): أول موضع يُجهَّز فوراً بعد الإعدادات والموافقة،
 *   والمواضع التالية تُجهَّز بمدىً تكيّفياً من ارتفاع النافذة وسرعة التمرير (لا
 *   600px ثابتة)، والطابور المشترك يحدّ التزامن بسقف 2 والإضافة بسقف 3 إعلانات
 *   للتدفق. ولا يُطلب طلب جديد مع كل إعادة رسم أو تمرير، ولا يُعاد تحميل
 *   إعلان جاهز، والإعلان المحمَّل يبقى لشريحته حتى يصلها المستخدم.
 * - السقف اليومي خادمي: حجز بعد قبول مقعد الطابور (لا لفتحة تنتظر)، وتأكيد
 *   واحد على حدث الظهور الموثّق (`nativeAdImpression`)، وتحرير عند الفشل أو
 *   الإزالة بلا ظهور. والحجز يُجدَّد قبل انتهاء صلاحيته (دقيقتان) بهامش آمن،
 *   ويُجدَّد عند الظهور إن انتهى (خلفية/تعليق المؤقّت) فلا تأكيد بحجز منتهٍ،
 *   ولا يُؤكَّد الظهور عند إنشاء الجلسة ولا عند إرفاق العنصر.
 * - مدير واحد مشترك لكل شاشة Feed: البطاقة تُرفق عنصرها بمفتاحها الثابت
 *   وتفصل عند إزالتها، ولا يُنشأ مدير لكل بطاقة.
 * - المديرون يمضون فوق نوافذ التطبيق: `pause` عند فتح نافذة/قائمة تغطي الإعلان
 *   و`resume` عند إغلاقها (في `nativeFeed`).
 * - البطاقة تلبس `post-card` نفسها التي تلبسها بطاقة المنشور (الحشو والزاوية
 *   والحدود والخلفية والهامش)، ورأس «إعلان/ممول» في موضع رأس بطاقة المنشور،
 *   ومساحة الأصول حيث وسائط المنشور. ومساحة الرأس محجوزة بارتفاعها في حالتي
 *   التحميل والظهور، فالقياس والموضع لا يتغيّران عند إضافة الرأس بعد التحميل
 *   ولا يقفز الإعلان الأصلي فوق البطاقة، وبلا حركة transform على البطاقة نفسها.
 * - هذا الإصدار لا يدعم virtual scroll: لذلك لا تُعاد شرائح مفكوكة ولا تُطلب
 *   إعلانات لعناصر مُعادة الاستخدام. الشريحة الواحدة في الريلز عنصر ثابت
 *   الارتفاع داخل جذر تمرير عمودي واحد.
 * - `androidScrollSnapshot` على Android (Feed وحده): يجعل الإضافة ترسم الإعلان
 *   الأصلي عبر إسقاط/لقطة تمرير متزامنة مع DOM، ويسلّم السحب إلى WebView،
 *   فيبقى الإعلان في موضعه ولا ينفصل أثناء التمرير. الريلز تبقى بسلوكها
 *   (قصّ شريحتها على نافذة العرض) ولا يُغيَّر.
 * - علامة «إعلان» و«ممول» ظاهرة دائماً ولا تُخفى الطبيعة الإعلانية، ولا تُرسم
 *   قبل `nativeAdImpression`: أثناء التحميل تبقى الحاوية بمساحتها الحقيقية
 *   وخلفيتها شفافة وبلا عنوان (الحشو والحدود من `post-card` نفسه فلا قفز)، ثم
 *   تظهر البطاقة كاملة بعد الظهور البصري الموثّق.
 * - دورة الطلب (موافقة ← مدير + حجز بالتوازي ← طابور ← إرفاق ← تحميل) في
 *   `createPlacementRun`: نهاية واحدة (`ad`/`none`) لكل المسارات، وحدّ شامل
 *   واحد يُلغي المهمة المنتظرة والحجز المعلّق، ولا يبدأ طلب بعد الإغلاق.
 */
export default function NativeAdFrame({
  placement,
  settings,
  onResult,
  runtime,
  preload = 'immediate',
}: NativeAdFrameProps) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const managerRef = useRef<NativeFeedManager | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ad' | 'none'>('idle');
  const [near, setNear] = useState(false);
  /** هل البطاقة مرئية في نافذة العرض فعلاً؟ (نافذة الرسم لا تبدأ إلا وهي مرئية) */
  const [visible, setVisible] = useState(false);
  // `nativeAdLoaded` وحده ليس ظهوراً بصرياً: `impressed` = هل وصل
  // `nativeAdImpression` (الظهور الموثّق)؟ و`renderPending` = نافذة رسم محدودة
  // بعد التحميل، و`runRef` = إغلاق الدورة وإنهاؤها بلا رسم (فلا ظهور متأخر
  // بعد انتهائها).
  const impressedRef = useRef(false);
  const runRef = useRef<{ close: () => void; end: () => void } | null>(null);
  const [renderPending, setRenderPending] = useState(false);
  // تشخيص مؤقت لأخطاء AdMob (Debug وحده): لا يمسّ الحجز ولا الظهور ولا التحرير.
  const [diagnostic, setDiagnostic] = useState<AdFailureDiagnostic | null>(null);
  // نتيجة واحدة لكل بطاقة: حرس ثانٍ فوق نهاية الدورة الواحدة في `placementRun`.
  const reportedRef = useRef(false);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  // تشخيص زمني Debug وحده (بلا أسرار أو معرّفات): يمرّن المراحل ولا يغيّر دورة الإعلان.
  const timingRef = useRef<NativeAdTiming | null>(null);
  if (!timingRef.current) timingRef.current = createNativeAdTiming({ placement });
  const timing = timingRef.current;
  // وقت نجاح التحميل: صلاحية مخزون Google Native (ساعة) للإعلان غير المستهلك.
  const loadedAtRef = useRef<number | null>(null);
  const [loadedVersion, setLoadedVersion] = useState(0);
  const [inventoryCycle, setInventoryCycle] = useState(0);
  const impressionMarkedRef = useRef(false);
  const report = (result: AdResult) => {
    if (reportedRef.current) return;
    reportedRef.current = true;
    onResultRef.current?.(result);
  };
  // مفتاح الشريحة ومفتاح المدير: ثابتان لهذه البطاقة عبر إعادة الرسم.
  const slotKeyRef = useRef<string | null>(null);
  if (!slotKeyRef.current) {
    slotSequence += 1;
    slotKeyRef.current = `aani-${placement}-slot-${slotSequence}`;
  }

  // منصة التشغيل الفعلية: NativeAdFeed على Android وiOS، ودعم الموضع يُحكم
  // بمنصته هو لا بقيمة «native» واحدة.
  const nativePlatform = runtime?.platform
    ? runtime.platform()
    : Capacitor.isNativePlatform()
      ? nativePlatformOf(Capacitor.getPlatform())
      : null;
  // بطاقة Feed بلا visibleArea: لقطة تمرير Android وحدها (الإضافة 8.5.1 تُبطل
  // اللقطة إن مُرِّر visibleArea معها، وNativeAdFrame لا يمرّره).
  const createOptions = nativeFeedCreateOptions(nativePlatform, false);
  // وحدة منصة هذه البطاقة وحدها: لا معرّف Android على iOS ولا العكس.
  const unitId = nativePlatform
    ? (runtime?.unitId ? runtime.unitId(placement, nativePlatform) : readNativeUnit(placement, nativePlatform))
    : '';
  const canShow = nativePlatform !== null
    && nativeFormatFor(placement) === 'native'
    && nativePlacementSupported(placement, nativePlatform)
    && Boolean(activePlacementSettings(settings, placement))
    && Boolean(unitId);
  // لقطة التمرير على Android وحده (Feed): بلا منطقة قصّ (الإضافة تعطّلها لو
  // جُمعت مع androidScrollSnapshot: `options.androidScrollSnapshot && !options.visibleArea`).
  const nativeScrollSnapshot = nativePlatform === 'android'
    && nativeFormatFor(placement) === 'native';

  // تجهيز استباقي متكيّف (Feed): أول موضع مؤهّل يُجهَّز فوراً بعد الإعدادات
  // (والموافقة داخل الدورة) بلا انتظار قرب 600px. والمواضع التالية تنتظر مدىً
  // من ارتفاع النافذة وسرعة التمرير — لا مسافة ثابتة — والطابور المشترك بسقف 2
  // يمنع تجاوز التزامن ولا يُطلب طلب ثانٍ مع إعادة الرسم أو التمرير (near
  // يتحوّل مرة واحدة فقط ثم يتوقف المراقب والاستماع).
  useEffect(() => {
    if (!canShow) return undefined;
    if (preload === 'immediate') {
      setNear(true);
      return undefined;
    }
    const element = elementRef.current;
    if (!element) return undefined;
    let observer: IntersectionObserver | null = null;
    let stopped = false;
    let lastY = window.scrollY || 0;
    let lastAt = 0;
    let speed = 0;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      observer?.disconnect();
      observer = null;
      window.removeEventListener('scroll', checkRange, true);
      window.removeEventListener('resize', checkRange);
    };
    const marginNow = (): number => {
      const now = typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
      const y = window.scrollY || 0;
      if (lastAt > 0 && now > lastAt) {
        const sample = Math.abs(y - lastY) / (now - lastAt);
        speed = speed * 0.6 + sample * 0.4;
      }
      lastY = y;
      lastAt = now;
      return adaptiveAdPreloadMargin({
        viewportHeight: window.innerHeight,
        scrollSpeedPxPerMs: speed,
      });
    };
    const checkRange = () => {
      if (stopped) return;
      const rect = element.getBoundingClientRect();
      if (!adWithinPreloadRange(rect, { height: window.innerHeight }, marginNow())) return;
      setNear(true);
      stop();
    };
    checkRange();
    if (!stopped) {
      window.addEventListener('scroll', checkRange, true);
      window.addEventListener('resize', checkRange);
      if (typeof IntersectionObserver !== 'undefined') {
        const initialMargin = adaptiveAdPreloadMargin({ viewportHeight: window.innerHeight });
        observer = new IntersectionObserver((entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          setNear(true);
          stop();
        }, { rootMargin: `${initialMargin}px 0px` });
        observer.observe(element);
      }
    }
    return stop;
  }, [canShow, preload]);

  // رؤية البطاقة في نافذة العرض: نافذة الرسم لا تبدأ والإعلان خارجها، فلا
  // يُسقط إعلان محمّل بسبب تأخر حدث SDK وهو لم يكن مرئياً أصلاً.
  useEffect(() => {
    if (!canShow) {
      setVisible(false);
      return undefined;
    }
    const element = elementRef.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      setVisible(Boolean(entry?.isIntersecting));
    }, { threshold: 0.1 });
    observer.observe(element);
    return () => observer.disconnect();
  }, [canShow]);

  useEffect(() => {
    if (!canShow) {
      // لا إعلان لهذا الموضع: إبلاغ واحد يُسقط شريحة الإعلان وحدها.
      report({ kind: 'none', reason: 'unsupported' });
      setState('none');
      return undefined;
    }
    if (!near) return undefined;
    // بدأت المحاولة: الحاوية بمقاسها الحقيقي (خفية بلا رأس) ليرسم فوقها SDK
    // جوجل بمقاس صحيح، فلا يبقى الإعلان المحمّل بلا محتوى لأن الحاوية كانت
    // بمقاس صفري أثناء التحميل.
    setState((current) => (current === 'idle' ? 'loading' : current));
    setRenderPending(false);
    loadedAtRef.current = null;
    setDiagnostic(null);
    const element = elementRef.current;
    const slotKey = slotKeyRef.current;
    if (!element || !slotKey) return undefined;

    // متتبع واحد لكل تركيب: حجز ← ظهور موثّق ← تأكيد، أو تحرير.
    // الحجز يبدأ بعد قبول مقعد الطابور (لا لفتحة تنتظر)، ويُجدَّد قبل انتهاء
    // صلاحيته (دقيقتان) بعيداً عن صلاحية مخزون Google (ساعة)، ويُجدَّد عند
    // الظهور إن انتهى (تطبيق في الخلفية) فلا تأكيد بحجز منتهٍ.
    const tracker = createNativeFeedImpressionTracker({
      reserve: () => (runtime?.reserve
        ? runtime.reserve(placement)
        : reserveAdImpression(placement, 'admob')),
      confirm: runtime?.confirm ?? confirmAdImpression,
      cancel: runtime?.cancel ?? cancelAdImpression,
      timer: nativeFeedReservationTimer,
      renewOnImpression: true,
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
        // للعرض فعلاً، فتُعرض البطاقة بعنوانها الآن مرة واحدة.
        impressedRef.current = true;
        setState('ad');
        setRenderPending(false);
      }
      void tracker.impression();
    };

    /**
     * عقد المدير لهذا الموضع: إرفاق ← بدء التحميل ← انتظار نهايته، وتفريغ واحد
     * (فصل العنصر + تحرير مرجع المدير + تحرير الحجز). لا يُفرَّغ قبل نهاية
     * التحميل، فمقعد الطابور لا يُحرَّر قبل نهاية طلب SDK الفعلي.
     */
    const lease: PlacementLease = {
      async attach() {
        if (!manager) return false;
        const attachedOk = await manager.attach(slotKey, element, {
          // الحدث الموثّق الوحيد للظهور: يؤكد الحجز مرة واحدة في الخادم،
          // ولا احتساب ظهور قبل نجاح التحميل فعلاً — وإن سبق الظهور نهاية
          // التحميل (سباق ترتيب الأحداث) يُحفظ ولا يُهمل ثم يُطبَّق عند `loaded`.
          onImpression: () => {
            if (closed) return;
            const decision = adImpressionSettlement({
              status: loadOutcome === null ? 'loading' : loadOutcome,
              impressed: impressedRef.current,
            });
            impressionPending = decision.pending;
            applyImpression();
          },
          // فشل تحميل هذه الشريحة: تُخفى البطاقة ويُحرَّر الحجز وتُسقط الشريحة،
          // وظهور محفوظ وصل قبل الفشل لا يُطبَّق بعد الفشل.
          onFailed: (event?: unknown) => {
            // نهاية العملية الأصلية تُحسم دائماً حتى لو وصلت بعد الإغلاق:
            // بها تُفرَّغ المهمة ومقعدها ويُحرَّر المدير والحجز المعلّق، ولا
            // واجهة ولا تأكيد ولا إبلاغ بعد الإغلاق (كلها محروسة بـ`closed`).
            const failure: NativeFeedLoadFailure = { state: 'sdk', error: event };
            impressionPending = false;
            settleLoad('failed', failure);
          },
          // نهاية التحميل (Loaded/FailedToLoad أو مهلة آمنة): تحسم انتظار الطلب،
          // وتُطبَّق ظهوراً محفوظاً وصل قبل `loaded` مرة واحدة.
          onLoadSettled: (outcome, failure) => {
            // تُحسم نهاية العملية الأصلية ولو وصلت متأخرة بعد الإغلاق، فلا
            // يبقى مقعد التحميل أو المدير أو الحجز معلّقاً إلى الأبد.
            settleLoad(outcome, failure);
            if (closed) return;
            if (outcome === 'loaded') {
              loadedAtRef.current = Date.now();
              setLoadedVersion((version) => version + 1);
              timing.mark('native_ad_loaded');
              timing.markSnapshot(nativeAdSnapshotState({
                platform: nativePlatform,
                requested: nativeScrollSnapshot,
                loaded: true,
              }));
            }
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
        // يبدأ SDK التحميل الآن، ولا بطاقة قبل `nativeAdLoaded`.
        return manager.reload(slotKey);
      },
      loaded: () => loadPromise,
      cancel() {
        // نهاية الدورة: أحداث ظهور/إيراد SDK المتأخرة لهذه الشريحة لا تُحتسب،
        // ولا يُفصل العنصر ولا يُحرَّر مقعد الطابور هنا (العملية قد تكون جارية).
        manager?.cancel(slotKey);
      },
      async dispose() {
        if (attached && manager) {
          attached = false;
          try {
            await manager.detach(slotKey);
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
        return manager ? manager.failure(slotKey) : lastFailure;
      },
    };

    /** استيراد الإضافة عند الحاجة فقط، ثم مدير واحد مشترك لكل شاشة Feed. */
    const acquire = async (): Promise<PlacementLease | null> => {
      if (runtime?.acquireManager) {
        // اختبار التكامل: مدير Native Feed وهمي يُسلّم callbacks المكوّن الحقيقية.
        const injected = await runtime.acquireManager({ placement, unitId, createOptions });
        if (!injected) return null;
        manager = injected.manager;
        releaseManager = injected.release;
        timing.mark('manager_ready');
        timing.markSnapshot(nativeAdSnapshotState({
          platform: nativePlatform,
          requested: nativeScrollSnapshot,
          loaded: false,
        }));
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
        if (importFailed) throw importError;
        return null;
      }
      const acquired = await acquireNativeFeedManager({
        api,
        unitId,
        feedId: `aani-${placement}`,
        // Feed على Android وحده: خيارات `nativeFeedCreateOptions` تحمل
        // `androidScrollSnapshot` بلا قصّ لمنطقة العرض، وReels تبقى بسلوكها.
        createOptions,
      });
      if (!acquired.ok) {
        // خطأ إنشاء/تهيئة المدير الأصلي يُمرَّر للتشخيص كما هو.
        if (acquired.error !== undefined) throw acquired.error;
        return null;
      }
      manager = acquired.manager;
      releaseManager = acquired.release;
      timing.mark('manager_ready');
      timing.markSnapshot(nativeAdSnapshotState({
        platform: nativePlatform,
        requested: nativeScrollSnapshot,
        loaded: false,
      }));
      return lease;
    };

    // دورة الطلب المشتركة: نهاية واحدة (`ad` أو `none`)، وحدّ شامل واحد
    // يُلغي المهمة المنتظرة والحجز المعلّق ولا يبدأ طلباً بعد الإغلاق.
    const run = createPlacementRun({
      queue: adPreloadQueue,
      key: `native:${placement}:${slotKey}`,
      wanted: () => Boolean(elementRef.current),
      consent: runtime?.consent ?? ensureAdConsent,
      onStage: (stage, result) => {
        if (stage === 'prepare' && result === 'start') {
          timing.mark('prepare_start');
        } else if (stage === 'consent') {
          timing.mark('consent_complete', result);
        } else if (stage === 'reserve') {
          timing.mark('reservation_complete', result);
        } else if (stage === 'load' && result === 'start') {
          timing.mark('sdk_load_start');
        }
      },
      acquire,
      reserve: () => tracker.start(),
      cancelReservation: () => tracker.cancel(),
      settle: (outcome, reason, failure) => {
        if (closed) return;
        if (outcome === 'shown') {
          // `nativeAdLoaded` وحده ليس ظهوراً بصرياً: الإعلان صالح للعرض لكنه قد
          // لا يكون رُسم؛ فلا بطاقة ولا «إعلان/ممول» حتى `nativeAdImpression`.
          // بانتهاء نافذة الرسم بلا ظهور بصري: «حُمّل ولم يُرسم» وتُسحب البطاقة.
          // وإن سبق الظهور الموثّق نهاية التحميل (سباق ترتيب الأحداث) فالإعلان
          // ظاهر فعلاً: يبقى `ad` ولا تُفتح نافذة رسم فلا يعود `loading`.
          const settled = adShownSettlement(impressedRef.current);
          setState(settled.state);
          setRenderPending(settled.renderPending);
          return;
        }
        // مهلة/إلغاء = لا مخزون لهذه الفتحة، فلا مساحة ولا حجز معلّق.
        const stage: AdFailureStage = failure?.stage
          ?? (reason === 'consent' ? 'consent' : 'load');
        const nextDiagnostic = createAdFailureDiagnostic({
          placement,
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
      loadedAtRef.current = null;
      run.close();
    };
  }, [canShow, near, placement, unitId, runtime, inventoryCycle, nativePlatform, nativeScrollSnapshot, timing]);

  // إظهار البطاقة يغيّر التخطيط: قياس مرة واحدة بعد الظهور، فالإعلان رُسم وهو
  // مقصوص (بلا مساحة) أثناء التحميل ولا يبقى على موضع صفري.
  useEffect(() => {
    if (state !== 'ad') return;
    void managerRef.current?.invalidateLayout();
  }, [state]);

  // نافذة رسم محدودة بعد `nativeAdLoaded`، ولا تبدأ إلا والبطاقة مرئية (`visible`):
  // الإعلان المحمّل خارج نافذة العرض لا يُسقط بسبب تأخر حدث SDK، بل تبدأ نافذته
  // حين تصير البطاقة مرئية فعلاً. وإن لم يصل `nativeAdImpression` (الظهور البصري
  // الموثّق) خلال النافذة فالإعلان «حُمّل ولم يُرسم»: تُسحب البطاقة بالكامل
  // وتُسجَّل الحالة وحدها بلا سرّ ولا معرّف. فلا تبقى مساحة فارغة في التدفق.
  // وإن كان التطبيق في الخلفية أو فوق الإعلان نافذة/قائمة مفتوحة (الإضافة
  // تُخفي موضعها مؤقتاً) فقد يتأخر الحدث الموثّق: لا يُسحب إعلان صالح، ويُعاد
  // العدّ عند العودة بدل احتساب ظهور وهمي.
  useEffect(() => {
    if (!renderPending || !visible) return undefined;
    const overlay = createDocumentOverlayState();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      timer = setTimeout(() => {
        if (impressedRef.current) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          schedule();
          return;
        }
        if (overlay.open()) {
          schedule();
          return;
        }
        console.warn('[ads] diagnosis', { placement, reason: 'loaded_but_not_rendered' });
        // انتهاء الدورة بلا رسم: يُعلَّم الإغلاق فلا ظهور متأخر يُعيد البطاقة.
        runRef.current?.end();
        const nextDiagnostic = createAdFailureDiagnostic({
          placement,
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
    };
    schedule();
    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [renderPending, visible, placement, timing]);

  // أول ظهور بصري موثّق: يُسجَّل مرة واحدة (تشخيص Debug وحده).
  useEffect(() => {
    if (state !== 'ad' || impressionMarkedRef.current) return;
    impressionMarkedRef.current = true;
    timing.mark('first_visual_impression');
  }, [state, timing]);

  // صلاحية مخزون Google Native: الإعلان المحمَّل غير المستخدم ينتهي بعد ساعة.
  // يُنظَّف (إغلاق الدورة وتفريغ حجزها) ثم يُعاد تجهيزه لدورة جديدة قبل أن
  // يصل المستخدم، فلا يبقى مخزون منتهٍ ولا طلب عند كل تمريرة.
  useEffect(() => {
    if (state !== 'loading' || impressedRef.current) return undefined;
    const loadedAt = loadedAtRef.current;
    if (loadedAt === null) return undefined;
    const remaining = AD_NATIVE_INVENTORY_VALIDITY_MS - (Date.now() - loadedAt);
    const restart = () => {
      if (impressedRef.current) return;
      runRef.current?.end();
      setInventoryCycle((cycle) => cycle + 1);
    };
    if (remaining <= 0) {
      restart();
      return undefined;
    }
    const timer = setTimeout(restart, remaining);
    return () => clearTimeout(timer);
  }, [state, loadedVersion, inventoryCycle, placement]);

  if (!canShow) return null;
  if (state === 'none') return <AdFailureNote diagnostic={diagnostic} />;

  // أثناء التحميل الحاوية بمساحتها الحقيقية لكنها خفية بلا رأس «إعلان/ممول» ولا
  // خلفية ولا حدود ظاهرة (فلا بطاقة فارغة ولا سوداء)، ولا رأس قبل
  // `nativeAdImpression`. والبطاقة كاملة لا تظهر إلا بعد الظهور البصري الموثّق.
  // رأس التحميل يحمل ارتفاع الرأس نفسه (بلا نص) فلا يقفز موضع الحاوية ولا
  // الإعلان الأصلي فوقها عند إضافة الرأس بعد التحميل.
  const showing = state === 'ad';
  const loading = state === 'loading';

  // بطاقة بنفس بنية بطاقة المنشور: `post-card` (الحشو 16px، الزوايا 16px،
  // الحدود والخلفية نفسها، وهوامش `posts-list`) مع رأس الإعلان في موضع رأس
  // بطاقة المنشور، ثم مساحة الأصول التي يرسمها SDK جوجل. لا اسم حساب ولا صورة
  // ولا إعجابات ولا تعليقات مُختلقة، ولا زر تفاعل وهمي: ما يعرضه الإعلان وحده.
  return (
    <article
      className={
        showing || loading
          ? `post-card fade-up relative ad-post-card${loading ? ' ad-post-card-loading' : ''}`
          : 'h-0 w-full overflow-hidden'
      }
      data-ad-placement={placement}
      data-ad-state={showing ? 'shown' : loading ? 'loading' : 'idle'}
      aria-label={showing ? 'إعلان' : undefined}
      aria-hidden={showing ? undefined : true}
    >
      {showing ? (
        <header className="flex w-full items-start gap-4 h-[38px] shrink-0">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white">إعلان</p>
              <p className="mt-0.5 text-xs text-zinc-500">ممول</p>
            </div>
          </div>
        </header>
      ) : loading ? (
        <header
          className="flex w-full items-start gap-4 h-[38px] shrink-0"
          aria-hidden="true"
        />
      ) : null}
      <div
        ref={elementRef}
        className="mt-3 min-h-[320px] w-full overflow-hidden rounded-xl"
        data-ad-container={placement}
      />
    </article>
  );
}
