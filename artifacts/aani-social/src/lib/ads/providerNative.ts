/**
 * مزوّد الإعلانات الأصلية (Android / iOS) — AdMob عبر جسر Capacitor.
 *
 * - لا يُحمَّل هنا أي شيء على الويب، ولا تُحمَّل أي مكتبة ويب على الأجهزة.
 * - إعلان التدفق (home_feed) Native عبر `NativeAdFeed` في `NativeAdFrame`،
 *   لا في هذا المزوّد: `AdFrame` يوجّهه قبل الطلب.
 * - إعلان Reels هو Interstitial **بين المقاطع** (Android وحده الآن)، لا
 *   `NativeAdFeed`: العارض pager لا تدفق تمرير. الإيقاف والاستئناف يديرهما
 *   `ReelsInterstitial` + `activeVideo`، فلا شريحة إعلان داخل الـpager.
 * - إعلان القصص (ملء الشاشة 9:16) مبني على Interstitial أيضاً، ويحتاج وحدة
 *   إعلان خاصة به في بيئة البناء؛ غيابها = `no_provider` بلا طلب.
 * - وحدة كل موضع على **منصته** (`NATIVE_UNIT_ENV` في formats.ts):
 *   `VITE_ADS_ANDROID_UNIT_*` و`VITE_ADS_IOS_UNIT_*`. معرّف Android لا
 *   يُستخدم على iOS والعكس، والمتغيّر القديم `VITE_ADS_NATIVE_UNIT_*` توافق
 *   Android وحده ولا يُقرأ لـiOS أبداً.
 * - الطلب القابل للإلغاء: يُفحص `signal` بعد الموافقة وبعد الاستيراد وبعد
 *   تحضير الإعلان (أي قبل بدء العرض)، فلا يبدأ عرض لطلب أُلغي، ويُحرَّر
 *   الحجز في المسار. بعد بدء العرض فعلياً يبقى ظهوره محسوباً.
 * - المسار مستقل تماماً عن «اكسب مجاناً» (Rewarded + SSV) ولا يُنشئ جلسة مكافأة
 *   ولا يمنح أي عملة.
 */

import { Capacitor } from '@capacitor/core';

import { ensureAdConsent } from '@/lib/adRewards';
import {
  REELS_INTERSTITIAL_PLATFORMS,
  nativePlatformOf,
  nativePlacementSupported,
  readNativeUnitFor,
  type NativePlatform,
} from './formats';
import type { AdPlacement, AdProvider, AdResult } from './types';

/** نتيجة إلغاء الطلب قبل بدء العرض: لا إعلان، ولا تثبيت ظهور، ويُحرَّر الحجز. */
const CANCELLED: AdResult = { kind: 'none', reason: 'cancelled' };

/**
 * منصة التشغيل الأصلية الفعلية (`android` أو `ios`)، أو null على الويب.
 *
 * تُقرأ من Capacitor.getPlatform() لا من isNativePlatform(): الأخيرة تعطي
 * «native» واحدة تجمع Android وiOS، فيُحكم لـAndroid بحكم iOS.
 */
export function nativePlatform(): NativePlatform | null {
  if (!Capacitor.isNativePlatform()) return null;
  return nativePlatformOf(Capacitor.getPlatform());
}

/** هل يُسمح بإعلان Reels على هذه المنصة الآن؟ (Android أصلي وحده) */
export function reelsInterstitialAllowed(): boolean {
  const platform = nativePlatform();
  return platform !== null && REELS_INTERSTITIAL_PLATFORMS.includes(platform);
}

/** هل أُلغي الطلب؟ (بلا إشارة = لا إلغاء). */
function isCancelled(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/** وحدة الإعلان الأصلية لهذا الموضع على هذه المنصة وحدها (فارغة = لا طلب). */
export function readNativeUnit(
  placement: AdPlacement,
  platform: NativePlatform,
): string {
  return readNativeUnitFor(
    placement,
    platform,
    import.meta.env as unknown as Record<string, unknown>,
  );
}

/**
 * هل يمكن لهذا المزوّد عرض الموضع (بلا حجز بعد)؟
 *
 * Feed → `NativeAdFeed` في `NativeAdFrame` (لا هنا)، Stories/Reels → Interstitial
 * هنا. دعم الموضع يُقاس بمنصة التشغيل الفعلية: Reels على Android وحده، وiOS
 * يُعلن `unsupported` صراحةً فلا يُحسب «مفعّلاً» بلا وحدة أو بلا دعم.
 */
export function isNativeAdBound(placement: AdPlacement): boolean {
  const platform = nativePlatform();
  if (!platform) return false;
  if (!nativePlacementSupported(placement, platform)) return false;
  return Boolean(readNativeUnit(placement, platform));
}

export function createNativeAdProvider(): AdProvider {
  return {
    name: 'admob',
    hasUnitFor: (placement) => isNativeAdBound(placement),
    async show(placement, _container, signal): Promise<AdResult> {
      const platform = nativePlatform();
      if (!platform) return { kind: 'none', reason: 'unsupported' };
      if (!nativePlacementSupported(placement, platform)) {
        // Feed بلا NativeAdFeed (يوجّهه AdFrame)، أو Reels على iOS في هذا
        // الإصدار: لا إعلان، ولا ادعاء دعم.
        return { kind: 'none', reason: 'unsupported' };
      }
      // وحدة منصة هذا العرض وحدها: لا معرّف Android على iOS ولا العكس.
      const adId = readNativeUnit(placement, platform);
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
