/**
 * مزوّد الإعلانات الأصلية (Android / iOS) — AdMob عبر جسر Capacitor.
 *
 * - لا يُحمَّل هنا أي شيء على الويب، ولا تُحمَّل أي مكتبة ويب على الأجهزة.
 * - الإعلان العادي داخل التدفق (Native Ad view) لم يُربط بعد: يحتاج وحدات
 *   إعلان عادية في AdMob وواجهة العرض الأصلية للإضافة، ولذلك يعيد
 *   `unsupported` صراحةً بلا طلب ولا نجاح وهمي.
 * - إعلان القصص (ملء الشاشة 9:16) مبني على Interstitial، ويحتاج وحدة
 *   إعلان خاصة به في بيئة البناء؛ غيابها = `no_provider` بلا طلب.
 * - الطلب القابل للإلغاء: يُفحص `signal` بعد الموافقة وبعد الاستيراد وبعد
 *   تحضير الإعلان (أي قبل بدء العرض)، فلا يبدأ عرض لطلب أُلغي، ويُحرَّر
 *   الحجز في المسار. بعد بدء العرض فعلياً يبقى ظهوره محسوباً.
 * - المسار مستقل تماماً عن «اكسب مجاناً» (Rewarded + SSV) ولا يُنشئ جلسة مكافأة
 *   ولا يمنح أي عملة.
 */

import { Capacitor } from '@capacitor/core';

import { ensureAdConsent } from '@/lib/adRewards';
import { nativePlacementSupported } from './formats';
import type { AdPlacement, AdProvider, AdResult } from './types';

/** نتيجة إلغاء الطلب قبل بدء العرض: لا إعلان، ولا تثبيت ظهور، ويُحرَّر الحجز. */
const CANCELLED: AdResult = { kind: 'none', reason: 'cancelled' };

/** هل أُلغي الطلب؟ (بلا إشارة = لا إلغاء). */
function isCancelled(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/** معرّف وحدة الإعلان الأصلية لكل موضع (قيمة عامة في بيئة البناء). */
export const NATIVE_UNIT_ENV: Record<AdPlacement, string> = {
  home_feed: 'VITE_ADS_NATIVE_UNIT_HOME_FEED',
  reels: 'VITE_ADS_NATIVE_UNIT_REELS',
  stories: 'VITE_ADS_NATIVE_UNIT_STORIES',
};

function envText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** وحدة الإعلان الأصلية لهذا الموضع (فارغة = لا طلب إطلاقاً). */
export function readNativeUnit(placement: AdPlacement): string {
  return envText(import.meta.env[NATIVE_UNIT_ENV[placement]]);
}

/**
 * الإعلانات المدعومة في SDK الأصلي المثبَّت:
 * القصص فقط (Interstitial ملء الشاشة). Feed وReels يحتاجان «Native Advanced»
 * وهو غير موجود في @capacitor-community/admob: يتطلب واجهة عرض أصلية
 * (Android NativeAdView / iOS GADNativeAdView) ووحدات Native Ad.
 * لذلك يعيدان `unsupported` صراحةً، ولا يُدّعى إعلان أصلي داخل التدفق.
 */
export function isNativeAdBound(placement: AdPlacement): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  if (!nativePlacementSupported(placement)) return false;
  return Boolean(readNativeUnit(placement));
}

export function createNativeAdProvider(): AdProvider {
  return {
    name: 'admob',
    hasUnitFor: (placement) => isNativeAdBound(placement),
    async show(placement, _container, signal): Promise<AdResult> {
      if (!Capacitor.isNativePlatform()) return { kind: 'none', reason: 'unsupported' };
      if (!nativePlacementSupported(placement)) {
        // Feed/Reels: صيغة Native Advanced غير مدعومة في SDK المثبَّت.
        return { kind: 'none', reason: 'unsupported' };
      }
      const adId = readNativeUnit(placement);
      if (!adId) return { kind: 'none', reason: 'no_provider' };
      // أُلغي الطلب قبل أي عمل: لا موافقة ولا تحضير ولا عرض.
      if (isCancelled(signal)) return CANCELLED;

      // الموافقة (UMP/ATT) شرط قبل أي طلب إعلان؛ غيابها لا يُعدّ فشلاً للشاشة.
      // استثناء إدارة الموافقة يُعامل كرفض: لا طلب ولا وعد مرفوض بلا معالجة.
      let consented = false;
      try {
        consented = await ensureAdConsent();
      } catch {
        consented = false;
      }
      if (!consented) return { kind: 'none', reason: 'consent' };
      // أُلغي أثناء الموافقة: لا تحضير ولا عرض، والحجز يُحرَّر في المسار.
      if (isCancelled(signal)) return CANCELLED;

      try {
        const { AdMob } = await import('@capacitor-community/admob');
        // أُلغي أثناء استيراد الجسر: لا نحمّل إعلاناً لطلب لم يعد مطلوباً.
        if (isCancelled(signal)) return CANCELLED;
        await AdMob.prepareInterstitial({ adId });
        // أُلغي بعد التحضير: لا عرض إطلاقاً، والإعلان المحضَّر يُهمل بلا حساب
        // ظهور (هذا الفحص هو الأخير قبل showInterstitial مباشرة).
        if (isCancelled(signal)) return CANCELLED;
        await AdMob.showInterstitial();
        // Interstitial يعرض ملء الشاشة بنفسه وينتهي: الغلاف لا يُبقى ظاهراً بعده.
        return { kind: 'ad', provider: 'admob', adUnit: adId, fullscreen: true };
      } catch {
        // حجب/شبكة/لا مخزون/إغلاق قبل الظهور: لا إعلان ولا نجاح.
        return { kind: 'none', reason: 'no_inventory' };
      }
    },
  };
}
