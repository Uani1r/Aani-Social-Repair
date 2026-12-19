import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import NativeAdFrame from './NativeAdFrame';
import { adSlotDecision, createAdSlotController, requestAd, selectAdProvider } from '@/lib/ads';
import { nativeFormatFor, nativePlacementSupported, nativePlatformOf } from '@/lib/ads/formats';
import type { AdPlacement, AdResult, AdsSettings } from '@/lib/ads/types';

type AdFrameProps = {
  placement: AdPlacement;
  /** إعدادات الخادم؛ null يعني أن الإعدادات لم تصل بعد. */
  settings: AdsSettings | null;
  /**
   * نتيجة الموضع للمكوّن الأب، مرة واحدة لكل بطاقة: Reels يُسقط شريحة الإعلان
   * إذا لم يظهر إعلان (لا مزوّد/لا وحدة/فشل/مهلة/إلغاء/لا مخزون).
   * لا تُستدعى لإعلان أُزيلت بطاقته قبل انتهاء طلبه، ولا لإعلان ظهر فعلاً.
   */
  onResult?: (result: AdResult) => void;
  /** أولوية تجهيز الإعلان الأصلي للتدفق (أول موضع فوراً والباقي تكيّفياً). */
  preload?: 'immediate' | 'lookahead';
};

/** هامش بدء الطلب قبل دخول البطاقة منطقة العرض فعلياً (بكسل). */
const START_MARGIN_PX = 200;

/**
 * بطاقة إعلان واحدة داخل التدفق (الصفحة الرئيسية أو Reels).
 *
 * - كل قرار يُبلَّغ للمكوّن الأب مرة واحدة: البطاقة التي لا يمكن أن تُعرض
 *   (لا مزوّد/لا وحدة/مفتاح أو موضع مغلق) تُبلَّغ كـ«لا إعلان» فتُسقط Reels
 *   شريحتها وحدها، ولا تبقى شريحة سوداء فارغة.
 * - الطلب كسول: لا يبدأ إلا عند اقتراب البطاقة من منطقة العرض.
 * - طلب واحد لكل بطاقة: إعادة الرسم والتمرير لا تكرران الطلب، والموضع الذي
 *   فشل أو أُلغي لا يُعاد طلبه.
 * - عند فشل التحميل تُطوى البطاقة تماماً: لا بطاقة فارغة ولا تأثير على
 *   تحميل المنشورات أو التمرير.
 * - الابتعاد عن النطاق لا يُلغي طلباً بدأ (لا يُقطع إعلان ظهر)؛ الإلغاء عند
 *   إزالة البطاقة وحدها، وإزالتها ليست ظهوراً إعلانياً.
 */
export default function AdFrame({ placement, settings, onResult, preload }: AdFrameProps) {
  const frameRef = useRef<HTMLElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<'idle' | 'ad' | 'none'>('idle');

  const decision = adSlotDecision({
    settings,
    placement,
    hasUnit: selectAdProvider().hasUnitFor(placement),
  });
  const canRequest = decision.canRequest;
  // سبب الإغلاق المبكر، أو null إذا لم تصل الإعدادات بعد (لا حسم ولا إبلاغ).
  const blockedReason = decision.canRequest ? null : decision.reason;
  // Native على الأجهزة: البطاقة يديرها NativeAdFrame (NativeAdFeed)، لا الويب.
  // الشرط يشمل دعم الموضع فعلاً: إعلان الريلز على الأجهزة يُعرض في
  // `ReelAdSlide` داخل التسلسل (لا هنا)، وعلى iOS يُحسم كـ«لا إعلان» فيُبلغ
  // الأب مرة واحدة ويُسقط شريحته.
  // منصة التشغيل الفعلية (Android أو iOS)، لا قيمة «native» واحدة.
  const nativePlatform = Capacitor.isNativePlatform()
    ? nativePlatformOf(Capacitor.getPlatform())
    : null;
  const nativeFeed = nativePlatform !== null
    && nativeFormatFor(placement) === 'native'
    && nativePlacementSupported(placement, nativePlatform);

  // مُمتلك واحد لكل تركيب: طلب واحد لكل موضع، وقرار واحد لا يُعاد.
  const controllerRef = useRef<ReturnType<typeof createAdSlotController> | null>(null);
  if (!controllerRef.current) controllerRef.current = createAdSlotController();
  // مُلغٍ واحد لكل تركيب: إعادة الرسم لا تُلغي طلباً جارياً، والتركيب وحده يُلغيه.
  const abortRef = useRef<AbortController | null>(null);
  if (!abortRef.current) abortRef.current = new AbortController();

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  // نتيجة واحدة لكل بطاقة: لا إبلاغ مكرر للطلب نفسه.
  const reportedRef = useRef(false);
  // إسقاط البطاقة بعد عرض بلا ظهور محتسب: مرة واحدة فقط.
  const droppedRef = useRef(false);

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  useEffect(() => {
    // على الأجهزة: NativeAdFrame يتولى الطلب والتنظيف، فلا طلب ويب هنا.
    if (nativeFeed) return undefined;
    if (!canRequest) {
      // الإعدادات لم تصل بعد: لا حسم ولا إبلاغ، فوصولها لاحقاً يبدأ الطلب.
      if (!blockedReason) {
        setState('idle');
        return undefined;
      }
      // بطاقة لا يمكن أن تُعرض: تُحسم بلا طلب وتُبلَّغ للأب كي يُسقطها وحدها.
      if (!reportedRef.current) {
        reportedRef.current = true;
        controllerRef.current?.settle(placement, 'none');
        onResultRef.current?.({ kind: 'none', reason: blockedReason });
      }
      setState('none');
      return undefined;
    }

    const start = () => {
      const controller = controllerRef.current;
      const abort = abortRef.current;
      if (!controller || !abort || abort.signal.aborted) return;
      // موضع سبق طلبه أو حُسم لا يُطلب ثانية (لا طلب مكرر عند التمرير).
      if (!controller.claim(placement)) return;
      void (async () => {
        const result = await requestAd({
          settings: settingsRef.current,
          placement,
          container: containerRef.current,
          signal: abort.signal,
        });
        controller.settle(placement, result.kind === 'ad' ? 'ad' : 'none');
        // أُزيلت البطاقة: لا حالة للعرض ولا نتيجة لأبٍ لم يعد موجوداً.
        if (abort.signal.aborted || reportedRef.current) return;
        reportedRef.current = true;
        onResultRef.current?.(result);
        setState(result.kind === 'ad' ? 'ad' : 'none');
        // مهلة الظهور أو إلغاؤه بعد العرض: تُسقط البطاقة وتُبلَّغ مرة واحدة،
        // فلا تبقى بطاقة إعلان معروضة بلا ظهور محتسب ولا حجز معلّق.
        const viewable = result.kind === 'ad' ? result.viewable : undefined;
        if (!viewable) return;
        void viewable.then((seen) => {
          if (seen || abort.signal.aborted || droppedRef.current) return;
          droppedRef.current = true;
          onResultRef.current?.({ kind: 'none', reason: 'no_inventory' });
          setState('none');
        });
      })();
    };

    // بلا IntersectionObserver (بيئة قديمة) يبدأ الطلب مباشرة بدل تعليق البطاقة.
    if (typeof IntersectionObserver === 'undefined') {
      start();
      return undefined;
    }
    const element = frameRef.current;
    if (!element) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      start();
    }, { rootMargin: `${START_MARGIN_PX}px 0px` });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [blockedReason, canRequest, nativeFeed, placement]);

  if (nativeFeed) {
    return (
      <NativeAdFrame
        placement={placement}
        settings={settings}
        onResult={onResult}
        preload={preload}
      />
    );
  }
  if (!canRequest || state === 'none') return null;

  return (
    <article
      ref={frameRef}
      className="card overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60"
      data-ad-placement={placement}
      aria-label="إعلان"
    >
      <div className="flex items-center justify-between px-3 py-2">
        <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-bold text-zinc-300">
          إعلان
        </span>
      </div>
      <div ref={containerRef} className="min-h-[250px] w-full" data-ad-container={placement} />
    </article>
  );
}
