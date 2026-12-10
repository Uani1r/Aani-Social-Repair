import { useEffect, useRef } from 'react';

import { resumeBackgroundMedia, suspendBackgroundMedia } from '@/lib/activeVideo';
import { requestAd } from '@/lib/ads';
import {
  REELS_INTERSTITIAL_SUSPENSION,
  createReelsInterstitialGate,
  reelsInterstitialKey,
} from '@/lib/ads/reelsInterstitial';
import type { AdsSettings } from '@/lib/ads/types';

type ReelsInterstitialProps = {
  /** إعدادات الخادم؛ null يعني لا إعلان. */
  settings: AdsSettings | null;
  /** الموضع المستحق (من `reelsInterstitialSlot`)، أو null. */
  slot: number | null;
  /** معرّف الريل الظاهر الآن: مفتاح منع التكرار. */
  reelId: string | null | undefined;
  /** يُستدعى بعد انتهاء المحاولة (ظهر إعلان أو تعذّر) لتصفير الموضع. */
  onDone: () => void;
};

/**
 * إعلان Reels بين المقاطع: Interstitial ملء الشاشة — بلا شريحة في الـpager.
 *
 * - يُوقف الفيديو الحالي قبل العرض (`suspendBackgroundMedia`)، ويحفظ ReelSlide
 *   بنفسه حالته (كان يعمل/موقوفاً يدوياً) فيستأنف بعد الإغلاق إن كان يعمل.
 *   معرّف الريل وموضع التمرير لا يُلمسان: لا يُعاد بناء التسلسل ولا يُحرَّك الـpager.
 * - إعلان واحد لكل موضع/ريل في الجلسة: إعادة الرسم والرجوع لا تكرران الإعلان.
 * - عند فشل الإعلان يُستأنف الفيديو فوراً، فلا شريحة سوداء ولا توقف للمحتوى.
 * - الحجز والتثبيت والتحرير والسقف اليومي كلها في `requestAd` كما هي.
 */
export default function ReelsInterstitial({
  settings,
  slot,
  reelId,
  onDone,
}: ReelsInterstitialProps) {
  const gateRef = useRef<ReturnType<typeof createReelsInterstitialGate> | null>(null);
  if (!gateRef.current) gateRef.current = createReelsInterstitialGate();
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (slot === null) return undefined;
    const id = typeof reelId === 'string' ? reelId.trim() : '';
    if (!id) return undefined;
    const key = reelsInterstitialKey(slot, id);
    if (!gateRef.current?.claim(key)) {
      // هذا الموضع سبق طلبه في هذه الجلسة: لا إعلان ثانٍ، ويُصفَّر الموضع
      // فلا يبقى مفتوحاً عند إعادة الرسم أو الرجوع.
      onDoneRef.current();
      return undefined;
    }

    const controller = new AbortController();
    suspendBackgroundMedia(REELS_INTERSTITIAL_SUSPENSION);
    void (async () => {
      await requestAd({
        settings,
        placement: 'reels',
        signal: controller.signal,
      });
      // الإعلان ظهر وانتهى، أو تعذّر: يُستأنف الفيديو إن كان يعمل قبل
      // العرض، ويُصفَّر الموضع مرة واحدة. لا حجز معلّق: `requestAd` يحرّره.
      if (controller.signal.aborted) return;
      resumeBackgroundMedia(REELS_INTERSTITIAL_SUSPENSION);
      onDoneRef.current();
    })();

    return () => {
      controller.abort();
      // مغادرة الشاشة أثناء العرض: لا يبقى الفيديو معلّقاً في وضع الإيقاف.
      resumeBackgroundMedia(REELS_INTERSTITIAL_SUSPENSION);
    };
  }, [reelId, settings, slot]);

  return null;
}
