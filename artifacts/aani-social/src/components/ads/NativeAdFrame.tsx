import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { activePlacementSettings } from '@/lib/ads';
import { nativeFormatFor, nativePlacementSupported } from '@/lib/ads/formats';
import {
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

    let active = true;
    void (async () => {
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

      const result = await openNativeFeed({
        api,
        unitId: readNativeUnit(placement),
        feedId: `aani-${placement}`,
        slotKey: `aani-${placement}-slot`,
        element,
        onPaid: (_event: NativeFeedPaidEvent) => {
          // حدث دفع SDK جوجل يُسجَّل فقط؛ لا يُترجم إلى منح أو عدّ في العميل.
        },
      });

      if (!active) {
        if (result.ok) void result.session.destroy();
        return;
      }
      if (!result.ok) {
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
