import { useEffect, useRef, useState } from 'react';

import { activePlacementSettings, requestAd, selectAdProvider } from '@/lib/ads';
import type { AdPlacement, AdsSettings } from '@/lib/ads/types';

type AdFrameProps = {
  placement: AdPlacement;
  /** إعدادات الخادم؛ null يعني لا إعلان إطلاقاً. */
  settings: AdsSettings | null;
};

/**
 * بطاقة إعلان واحدة داخل التدفق (الصفحة الرئيسية أو Reels).
 *
 * - لا تُطلب ولا تُعرض إذا كان المفتاح العام أو الموضع مغلقاً، أو لا مزوّد/وحدة.
 * - العلامة «إعلان» ظاهرة دائماً، والإعلان منفصل عن محتوى المستخدمين.
 * - عند فشل التحميل تُطوى البطاقة تماماً: لا بطاقة فارغة ولا تأثير على
 *   تحميل المنشورات أو التمرير.
 * - عند إلغاء تركيب البطاقة أو تغيّر الموضع/الإعدادات يُلغى الطلب: لا حجز
 *   يبقى معلقاً، ولا تثبيت لإعلان لم يعد معروضاً.
 */
export default function AdFrame({ placement, settings }: AdFrameProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<'idle' | 'ad' | 'none'>('idle');

  const canRequest = Boolean(activePlacementSettings(settings, placement))
    && selectAdProvider().hasUnitFor(placement);

  useEffect(() => {
    if (!canRequest) {
      setState('none');
      return undefined;
    }
    // مُمتلك واحد لكل تركيب: إعادة الرسم أو التمرير لا تكرر الطلب،
    // وإلغاء التركيب يُلغي الطلب الجاري (ويعيد النتيجة بلا عرض إعلان).
    const controller = new AbortController();
    void (async () => {
      const result = await requestAd({
        settings,
        placement,
        container: containerRef.current,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setState(result.kind === 'ad' ? 'ad' : 'none');
    })();
    return () => {
      controller.abort();
    };
  }, [canRequest, placement, settings]);

  if (!canRequest || state === 'none') return null;

  return (
    <article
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
