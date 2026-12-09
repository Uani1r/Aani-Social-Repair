import { useEffect, useRef, useState } from 'react';

import { activePlacementSettings, createStoryAdRequestGate, requestAd } from '@/lib/ads';
import type { AdsSettings } from '@/lib/ads/types';

type StoryAdOverlayProps = {
  /** إعدادات الخادم؛ null يعني لا إعلان إطلاقاً. */
  settings: AdsSettings | null;
  /** يُستدعى عند انتهاء الإعلان أو تعذّره أو التخطي: يكمل المشاهد القصص. */
  onDone: () => void;
};

/**
 * إعلان قصص عمودي بملء الشاشة (9:16) يندمج مع تجربة القصص.
 *
 * - علامة «إعلان» وزر «تخطّي» ظاهران دائماً.
 * - لا يلمس مؤقّت القصص ولا الانتقال: يظهر فوق العارض، وعند الإغلاق يكمل
 *   العارض من حيث توقف.
 * - عند غياب المزوّد/المخزون ينتهي فوراً بلا إعلان وهمي وبلا بطاقة فارغة.
 */
export default function StoryAdOverlay({ settings, onDone }: StoryAdOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const canRequest = Boolean(activePlacementSettings(settings, 'stories'));

  // الإغلاق في مرجع: إعادة الرسم تُنتج دالة جديدة، فلو كان في تبعيات الأثر
  // لأُعيد تنفيذ الطلب وتكرر الإعلان. المرجع يبقي الطلب مرة واحدة لكل فتح.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const requestGateRef = useRef<ReturnType<typeof createStoryAdRequestGate> | null>(null);
  if (!requestGateRef.current) requestGateRef.current = createStoryAdRequestGate();
  const close = () => onDoneRef.current();

  useEffect(() => {
    if (!canRequest) {
      onDoneRef.current();
      return undefined;
    }
    // طلب واحد لكل فتح للعارض: إعادة الرسم بعد بدء الطلب لا تطلب إعلاناً ثانياً.
    if (!requestGateRef.current?.shouldRequest()) return undefined;

    let active = true;
    void (async () => {
      const result = await requestAd({
        settings,
        placement: 'stories',
        container: containerRef.current,
      });
      if (!active) return;
      if (result.kind === 'ad') setVisible(true);
      // تعذّر التحميل أو غياب المخزون: يُغلق الإعلان وتُستأنف القصة.
      else onDoneRef.current();
    })();
    return () => {
      active = false;
    };
  }, [canRequest, settings]);

  if (!canRequest) return null;

  return (
    <div
      className="fixed inset-0 z-[130] flex flex-col bg-black text-white"
      role="dialog"
      aria-modal="true"
      aria-label="إعلان القصص"
      data-ad-placement="stories"
    >
      <div className="flex items-center justify-between px-4 pb-2 pt-3">
        <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold">إعلان</span>
        <button
          type="button"
          onClick={close}
          className="rounded-full bg-white/15 px-3 py-1.5 text-sm font-semibold text-white"
        >
          تخطّي
        </button>
      </div>
      <div
        ref={containerRef}
        className="relative h-full w-full flex-1 overflow-hidden"
        data-ad-container="stories"
      >
        {!visible ? (
          <div className="flex h-full items-center justify-center text-sm text-zinc-400">
            جارٍ تحميل الإعلان…
          </div>
        ) : null}
      </div>
    </div>
  );
}
