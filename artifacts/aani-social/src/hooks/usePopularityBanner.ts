import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { ensureAdConsent } from '@/lib/adRewards';
import { pushGlobalError } from '@/lib/globalErrorStore';
import {
  POPULARITY_BANNER_UNIT_ENV,
  createPopularityBannerController,
  popularityBannerDecision,
  readPopularityBannerUnit,
  startPopularityBanner,
  type PopularityBannerController,
  type PopularityBannerListener,
} from '@/lib/ads/popularityBanner';

/**
 * الارتفاع المحجوز قبل معرفة مقاس البانر (بكسل منطقي).
 * القيمة تُصحّح عند `SizeChanged` من الإضافة، وتُصفَّر عند الفشل أو الإغلاق.
 */
const BANNER_FALLBACK_HEIGHT = 50;

/**
 * بانر الشعبية: يعيد ارتفاع المساحة التي يجب حجزها أسفل النافذة (0 = لا بانر).
 *
 * - Android وحده، وبعد الموافقة، وبوحدة `VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER`.
 *   بلا وحدة: لا طلب ولا مساحة محجوزة (لا إعلان وهمي).
 * - البانر apple-native يُرسم فوق WebView أسفل الشاشة، فتُدفع النافذة بمقداره
 *   فلا يغطي الأزرار أو المحتوى، مع احترام المساحة الآمنة أسفل الشاشة.
 * - بانر واحد لكل فتح: المتحكّم يمنع الطلب المكرر عند إعادة الرسم، والإغلاق
 *   يزيل البانر ويحرّر مستمعاته.
 */
export function usePopularityBanner(open: boolean): number {
  const [reserve, setReserve] = useState(0);
  /**
   * متحكّم واحد لكل مكوّن، يبقى بين الإغلاق وإعادة الفتح: تسلسل عمليات SDK
   * (`show` ثم `remove`) لا يُقطع، فلا يبقى بانر من محاولة سابقة بعد إعادة الفتح.
   * كل استثناء داخله يُحوَّل إلى نتيجة، فلا رمي من تنظيف التركيب.
   */
  const controllerRef = useRef<PopularityBannerController | null>(null);

  useEffect(() => {
    if (!open) {
      setReserve(0);
      return undefined;
    }
    const env = import.meta.env as unknown as Record<string, unknown>;
    const decision = popularityBannerDecision({
      platform: Capacitor.getPlatform(),
      unit: readPopularityBannerUnit(env[POPULARITY_BANNER_UNIT_ENV]),
      // الموافقة تُسأل داخل المتحكّم بعد التأكد من المنصة والوحدة.
      consentGranted: true,
    });
    if (!decision.show) {
      setReserve(0);
      return undefined;
    }

    let active = true;
    const listeners: PopularityBannerListener[] = [];
    if (!controllerRef.current) {
      controllerRef.current = createPopularityBannerController(
        {
          ensureConsent: () => ensureAdConsent(),
          show: async (unit: string) => {
            const { AdMob, BannerAdPosition, BannerAdSize } = await import(
              '@capacitor-community/admob'
            );
            await AdMob.showBanner({
              adId: unit,
              adSize: BannerAdSize.ADAPTIVE_BANNER,
              position: BannerAdPosition.BOTTOM_CENTER,
              margin: 0,
              npa: true,
            });
            return true;
          },
          remove: async () => {
            const { AdMob } = await import('@capacitor-community/admob');
            await AdMob.removeBanner();
          },
        },
        ({ target, error }) => {
          // فشل الإزالة تشخيص لا يوقف النافذة: يُسجَّل في سجل الأخطاء الشامل،
          // والمتحكّم يُبقي الإزالة قابلة للإعادة ولا يُعلن نجاح تنظيف.
          pushGlobalError({ screen: 'بانر الشعبية', target, error });
        },
      );
    }
    const controller = controllerRef.current;

    void (async () => {
      try {
        const { AdMob, BannerAdPluginEvents } = await import(
          '@capacitor-community/admob'
        );
        // أُغلقت النافذة أثناء استيراد الإضافة: لا تسجيل ولا عرض.
        if (!active) return;
        const outcome = await startPopularityBanner({
          isActive: () => active,
          // مستمعان فقط: المقاس (لحجز المساحة) وفشل التحميل (لإخلاء المساحة).
          listeners: [
            () => AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size) => {
              if (!active) return;
              setReserve(size.height > 0 ? size.height : BANNER_FALLBACK_HEIGHT);
            }),
            () => AdMob.addListener(BannerAdPluginEvents.FailedToLoad, () => {
              if (active) setReserve(0);
            }),
          ],
          // المستمع المتأخر بعد الإغلاق يُزال داخل `startPopularityBanner`
          // فوراً ولا يُحفظ هنا، فلا تسرّب.
          keep: (listener) => {
            listeners.push(listener);
          },
          present: () => controller.present(decision.unit),
        });
        if (!active) return;
        setReserve(outcome === 'shown' ? BANNER_FALLBACK_HEIGHT : 0);
      } catch {
        // فشل الاستيراد/التسجيل: لا بانر ولا مساحة محجوزة.
        if (active) setReserve(0);
      }
    })();

    return () => {
      active = false;
      // الإغلاق: يُبطل المحاولة الجارية ويُزيل البانر بعد اكتمال أي `show`
      // معلّق. المساحة تُصفَّر الآن فلا تبقى فارغة أثناء انتظار الإزالة، وإن
      // فشلت الإزالة بقي البانر محتملاً داخل المتحكّم فيُعاد تنظيفه في الفتح
      // التالي (`present` ينظّف قبل أي عرض) — بلا مساحة محجوزة هنا.
      void controller.dismiss();
      for (const listener of listeners) void listener.remove();
      listeners.length = 0;
      setReserve(0);
    };
  }, [open]);

  return reserve;
}
