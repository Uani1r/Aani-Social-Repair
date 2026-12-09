/**
 * مزوّد الإعلانات الأصلية (Android / iOS) — AdMob عبر جسر Capacitor.
 *
 * - لا يُحمَّل هنا أي شيء على الويب، ولا تُحمَّل أي مكتبة ويب على الأجهزة.
 * - الإعلان العادي داخل التدفق (Native Ad view) لم يُربط بعد: يحتاج وحدات
 *   إعلان عادية في AdMob وواجهة العرض الأصلية للإضافة، ولذلك يعيد
 *   `unsupported` صراحةً بلا طلب ولا نجاح وهمي.
 * - إعلان القصص (ملء الشاشة 9:16) مبني على Interstitial، ويحتاج وحدة
 *   إعلان خاصة به في بيئة البناء؛ غيابها = `no_provider` بلا طلب.
 * - المسار مستقل تماماً عن «اكسب مجاناً» (Rewarded + SSV) ولا يُنشئ جلسة مكافأة
 *   ولا يمنح أي عملة.
 */

import { Capacitor } from '@capacitor/core';

import { ensureAdConsent } from '@/lib/adRewards';
import type { AdPlacement, AdProvider, AdResult } from './types';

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
 * الإعلانات العادية المربوطة في هذه النسخة: القصص فقط (Interstitial ملء الشاشة).
 * الصفحة الرئيسية وReels تحتاجان إعلاناً داخل التدفق عبر واجهة العرض الأصلية
 * للإضافة، وهي غير مربوطة حتى الآن — فلا تُدّعى.
 */
const NATIVE_BOUND_PLACEMENTS: ReadonlySet<AdPlacement> = new Set<AdPlacement>(['stories']);

export function isNativeAdBound(placement: AdPlacement): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  if (!NATIVE_BOUND_PLACEMENTS.has(placement)) return false;
  return Boolean(readNativeUnit(placement));
}

export function createNativeAdProvider(): AdProvider {
  return {
    name: 'admob',
    hasUnitFor: (placement) => isNativeAdBound(placement),
    async show(placement): Promise<AdResult> {
      if (!Capacitor.isNativePlatform()) return { kind: 'none', reason: 'unsupported' };
      if (!NATIVE_BOUND_PLACEMENTS.has(placement)) {
        return { kind: 'none', reason: 'unsupported' };
      }
      const adId = readNativeUnit(placement);
      if (!adId) return { kind: 'none', reason: 'no_provider' };

      // الموافقة (UMP/ATT) شرط قبل أي طلب إعلان؛ غيابها لا يُعدّ فشلاً للشاشة.
      // استثناء إدارة الموافقة يُعامل كرفض: لا طلب ولا وعد مرفوض بلا معالجة.
      let consented = false;
      try {
        consented = await ensureAdConsent();
      } catch {
        consented = false;
      }
      if (!consented) return { kind: 'none', reason: 'consent' };

      try {
        const { AdMob } = await import('@capacitor-community/admob');
        await AdMob.prepareInterstitial({ adId });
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
