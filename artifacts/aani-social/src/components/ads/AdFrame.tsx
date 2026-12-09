import { useEffect, useRef, useState } from 'react';

import { activePlacementSettings, createAdSlotController, requestAd, selectAdProvider } from '@/lib/ads';
import type { AdPlacement, AdResult, AdsSettings } from '@/lib/ads/types';

type AdFrameProps = {
  placement: AdPlacement;
  /** إعدادات الخادم؛ null يعني لا إعلان إطلاقاً. */
  settings: AdsSettings | null;
  /**
   * نتيجة الطلب للمكوّن الأب: Reels يُسقط شريحة الإعلان إذا لم يظهر إعلان.
   * لا تُستدعى عند إلغاء التركيب قبل انتهاء الطلب.
   */
  onResult?: (result: AdResult) => void;
};

/** هامش بدء الطلب قبل دخول البطاقة منطقة العرض فعلياً (بكسل). */
const START_MARGIN_PX = 200;

/**
 * بطاقة إعلان واحدة داخل التدفق (الصفحة الرئيسية أو Reels).
 *
 * - لا تُطلب ولا تُعرض إذا كان المفتاح العام أو الموضع مغلقاً، أو لا مزوّد/وحدة.
 * - الطلب كسول: لا يبدأ إلا عند اقتراب البطاقة من منطقة العرض، فتحميل صفحة
 *   فيها أربعة مواضع إعلانية لا يُطلق أربعة طلبات فوراً.
 * - طلب واحد لكل بطاقة: إعادة الرسم والتمرير لا تكرران الطلب، والموضع الذي
 *   فشل أو أُلغي لا يُعاد طلبه.
 * - عند فشل التحميل تُطوى البطاقة تماماً: لا بطاقة فارغة ولا تأثير على
 *   تحميل المنشورات أو التمرير.
 * - الابتعاد عن النطاق لا يُلغي طلباً بدأ (لا يُقطع إعلان ظهر)؛ الإلغاء عند
 *   إزالة البطاقة وحدها، فلا يُثبَّت ظهور لم يقع.
 */
export default function AdFrame({ placement, settings, onResult }: AdFrameProps) {
  const frameRef = useRef<HTMLElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<'idle' | 'ad' | 'none'>('idle');

  const canRequest = Boolean(activePlacementSettings(settings, placement))
    && selectAdProvider().hasUnitFor(placement);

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

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (!canRequest) {
      // لا بطاقة ولا مراقب: الإعدادات لم تصل بعد أو المفتاح/الموضع/المزوّد مغلق.
      // لا تُثبَّت الحالة نهائياً هنا، فوصول الإعدادات لاحقاً يجب أن يبدأ الطلب.
      setState('idle');
      return undefined;
    }
    const slotKey = placement;
    const start = () => {
      const controller = controllerRef.current;
      const abort = abortRef.current;
      if (!controller || !abort || abort.signal.aborted) return;
      // موضع سبق طلبه أو حُسم لا يُطلب ثانية (لا طلب مكرر عند التمرير).
      if (!controller.claim(slotKey)) return;
      void (async () => {
        const result = await requestAd({
          settings: settingsRef.current,
          placement,
          container: containerRef.current,
          signal: abort.signal,
        });
        controller.settle(slotKey, result.kind === 'ad' ? 'ad' : 'none');
        // أُزيلت البطاقة: لا حالة للعرض ولا نتيجة لأبٍ لم يعد موجوداً.
        if (abort.signal.aborted) return;
        onResultRef.current?.(result);
        setState(result.kind === 'ad' ? 'ad' : 'none');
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
  }, [canRequest, placement]);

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
