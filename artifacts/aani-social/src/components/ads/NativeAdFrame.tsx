import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { activePlacementSettings, cancelAdImpression, confirmAdImpression, reserveAdImpression } from '@/lib/ads';
import { nativeFormatFor, nativePlacementSupported } from '@/lib/ads/formats';
import {
  createNativeFeedImpressionTracker,
  openNativeFeed,
  type NativeFeedPaidEvent,
  type NativeFeedSession,
  type NativeFeedSessionHandle,
} from '@/lib/ads/nativeFeed';
import { readNativeUnit } from '@/lib/ads/providerNative';
import type { AdPlacement, AdsSettings } from '@/lib/ads/types';

type NativeAdFrameProps = {
  placement: AdPlacement;
  /** إعدادات الخادم؛ null يعني لا إعلان إطلاقاً. */
  settings: AdsSettings | null;
};

/**
 * إعلان Native داخل تدفق Feed على Android/iOS (NativeAdFeed).
 *
 * - التكامل عبر SDK جوجل داخل الإضافة (NativeAdView)، والعنصر أدناه هو
 *   الحاوية التي يرسم فوقها الإعلان بمقاس Medium (320px، يدعم الفيديو).
 * - بلا وحدة إعلان أو بموضع غير مدعوم → لا بطاقة (`none`) بلا إعلان وهمي.
 * - السقف اليومي خادمي: حجز قبل الإنشاء، وتأكيد واحد على حدث الظهور
 *   الموثّق (`nativeAdImpression`)، وتحرير عند الفشل أو الإزالة بلا ظهور.
 *   لا يُؤكَّد الظهور عند إنشاء الجلسة ولا عند إرفاق العنصر، و`nativeAdPaid`
 *   حدث إيراد لا يُعدّ ظهوراً.
 * - مدير واحد لكل بطاقة، يُدمَّر عند إزالة البطاقة (detach + remove + destroy):
 *   لا تسرّب موارد ولا طلب مكرر عند إعادة الرسم.
 * - لا يمنع تحميل المنشورات: حالة الإعلان منفصلة، وفشله لا يرمي.
 * - علامة «إعلان» ظاهرة دائماً وتمييزه عن محتوى المستخدمين.
 */
export default function NativeAdFrame({ placement, settings }: NativeAdFrameProps) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<NativeFeedSession | null>(null);
  const [state, setState] = useState<'idle' | 'ad' | 'none'>('idle');

  const canShow = Capacitor.isNativePlatform()
    && nativeFormatFor(placement) === 'native'
    && nativePlacementSupported(placement)
    && Boolean(activePlacementSettings(settings, placement))
    && Boolean(readNativeUnit(placement));

  useEffect(() => {
    if (!canShow) {
      setState('none');
      return undefined;
    }
    const element = elementRef.current;
    if (!element) return undefined;

    // متتبع واحد لكل تركيب: حجز ← ظهور موثّق ← تأكيد، أو تحرير.
    const tracker = createNativeFeedImpressionTracker({
      reserve: () => reserveAdImpression(placement, 'admob'),
      confirm: confirmAdImpression,
      cancel: cancelAdImpression,
    });

    let active = true;
    void (async () => {
      // الحجز قبل أي إنشاء: بلا حجز (السقف اليومي/الموضع/الشبكة) لا إعلان.
      const reservation = await tracker.start();
      if (!reservation.allowed) {
        if (active) setState('none');
        return;
      }
      // أُزيلت البطاقة أثناء الحجز: يُحرَّر الحجز، ولا استيراد ولا إنشاء إعلان.
      if (!active) {
        void tracker.cancel();
        return;
      }

      // استيراد الإضافة عند الحاجة فقط: لا تُحمَّل مكتبة أصلية على الويب.
      let api: Parameters<typeof openNativeFeed>[0]['api'] = null;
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
      } catch {
        api = null;
      }

      // أُزيلت البطاقة أثناء الاستيراد: لا إنشاء بعد الإلغاء ولا إزالة.
      if (!active) {
        void tracker.cancel();
        return;
      }

      const result = await openNativeFeed({
        api,
        unitId: readNativeUnit(placement),
        feedId: `aani-${placement}`,
        slotKey: `aani-${placement}-slot`,
        element,
        onPaid: (_event: NativeFeedPaidEvent) => {
          // حدث دفع SDK جوجل يُسجَّل فقط؛ لا يُترجم إلى منح أو عدّ في العميل.
        },
        onImpression: () => {
          // الحدث الموثّق الوحيد للظهور: يؤكد الحجز مرة واحدة في الخادم.
          void tracker.impression();
        },
      });

      if (!active) {
        // أُزيلت البطاقة قبل الجهوزية: لا ظهور، والحجز يُحرَّر.
        if (result.ok) void result.session.destroy();
        void tracker.cancel();
        return;
      }
      if (!result.ok) {
        // فشل الإنشاء أو الإرفاق: لا ظهور ولا احتساب، والحجز يُحرَّر.
        void tracker.cancel();
        setState('none');
        return;
      }
      sessionRef.current = result.session;
      setState('ad');
    })();

    return () => {
      active = false;
      const session = sessionRef.current;
      sessionRef.current = null;
      void session?.destroy();
      // بلا ظهور وقع: يُحرَّر الحجز؛ وبعد التأكيد لا يُرسل شيء.
      void tracker.cancel();
    };
  }, [canShow, placement]);

  if (!canShow || state === 'none') return null;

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
      <div
        ref={elementRef}
        className="min-h-[320px] w-full"
        data-ad-container={placement}
      />
    </article>
  );
}
