import { useEffect, useRef } from 'react';

import { resumeBackgroundMedia, suspendBackgroundMedia } from '@/lib/activeVideo';
import { requestAd } from '@/lib/ads';
import {
  REELS_INTERSTITIAL_SUSPENSION,
  beginReelsInterstitialAttempt,
  createReelsInterstitialGate,
  reelsInterstitialKey,
  reelsInterstitialMoved,
  type ReelsInterstitialAttempt,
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

/** المحاولة الجارية: هويتها المثبَّتة عند بدء الطلب ووحدة إلغاء طلبها. */
type InterstitialAttempt = {
  identity: ReelsInterstitialAttempt;
  controller: AbortController;
};

/**
 * إعلان Reels بين المقاطع: Interstitial ملء الشاشة — بلا شريحة في الـpager.
 *
 * - يُوقف الفيديو الحالي قبل العرض (`suspendBackgroundMedia`)، ويحفظ ReelSlide
 *   بنفسه حالته (كان يعمل/موقوفاً يدوياً) فيستأنف بعد الإغلاق إن كان يعمل.
 *   معرّف الريل وموضع التمرير لا يُلمسان: لا يُعاد بناء التسلسل ولا يُحرَّك الـpager.
 * - إعلان واحد لكل موضع/ريل في الجلسة: إعادة الرسم والرجوع لا تكرران الإعلان.
 * - هوية الريل تُثبَّت عند بدء الطلب: تغيير `activeIndex` أثناء طلب معلّق لا
 *   يبدأ طلباً ثانياً ولا يُعيد ربط الطلب بمقطع جديد، بل يُلغي الطلب ويُصفَّر
 *   الموضع، فلا إعلان لمقطع لم يبدأ الطلب من أجله ولا موضع عالق.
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
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const reelIdRef = useRef(reelId);
  reelIdRef.current = reelId;
  /** محاولة واحدة في المرة: الطلب المعلّق لا يُعاد ربطه بمقطع آخر. */
  const attemptRef = useRef<InterstitialAttempt | null>(null);

  useEffect(() => {
    if (slot === null) return undefined;
    // هوية الريل تُقرأ عند بدء الطلب وحده: تغيير `activeIndex` لا يبدأ طلباً
    // ثانياً ولا يُعيد ربط الطلب المعلّق بمقطع جديد.
    const identity = beginReelsInterstitialAttempt({
      slot,
      reelId: reelIdRef.current,
      active: attemptRef.current?.identity ?? null,
    });
    if (!identity) return undefined;
    const key = reelsInterstitialKey(identity.slot, identity.reelId);
    if (!gateRef.current?.claim(key)) {
      // هذا الموضع سبق طلبه في هذه الجلسة: لا إعلان ثانٍ، ويُصفَّر الموضع
      // فلا يبقى مفتوحاً عند إعادة الرسم أو الرجوع.
      onDoneRef.current();
      return undefined;
    }

    const controller = new AbortController();
    const attempt: InterstitialAttempt = { identity, controller };
    attemptRef.current = attempt;
    suspendBackgroundMedia(REELS_INTERSTITIAL_SUSPENSION);
    void (async () => {
      try {
        await requestAd({
          settings: settingsRef.current,
          placement: 'reels',
          signal: controller.signal,
        });
      } catch {
        // فشل الطلب أو إلغاؤه: لا رمي من دورة حياة الشاشة.
      }
      // الإعلان ظهر وانتهى، أو تعذّر: يُستأنف الفيديو ويُصفَّر الموضع مرة
      // واحدة. المحاولة الملغاة نظّفت نفسها، فلا شيء هنا.
      if (controller.signal.aborted) return;
      if (attemptRef.current !== attempt) return;
      attemptRef.current = null;
      resumeBackgroundMedia(REELS_INTERSTITIAL_SUSPENSION);
      onDoneRef.current();
    })();

    return () => {
      controller.abort();
      // تغيّر الموضع/الإعدادات أو مغادرة الشاشة: لا محاولة معلّقة ولا فيديو
      // موقوف، والموضع يُصفَّر عند الإغلاق.
      if (attemptRef.current === attempt) attemptRef.current = null;
      resumeBackgroundMedia(REELS_INTERSTITIAL_SUSPENSION);
    };
  }, [slot, settings]);

  useEffect(() => {
    // تغيّر المقطع أثناء انتظار الطلب: لا إعلان لمقطع لم يبدأ الطلب من أجله،
    // ويُصفَّر الموضع فلا يبقى `interstitialSlot` عالقاً.
    if (!reelsInterstitialMoved(attemptRef.current?.identity ?? null, reelId)) return;
    const attempt = attemptRef.current;
    attemptRef.current = null;
    attempt?.controller.abort();
    resumeBackgroundMedia(REELS_INTERSTITIAL_SUSPENSION);
    onDoneRef.current();
  }, [reelId]);

  return null;
}
