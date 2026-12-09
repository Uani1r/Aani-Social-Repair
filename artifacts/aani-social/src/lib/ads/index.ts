/**
 * واجهة الإعلانات العادية الموحّدة (Feed / Reels / Stories).
 *
 * المسار: إعدادات الخادم ← حساب مواضع الإدراج (rules) ← اختيار المزوّد
 * (ويب GAM أو أصلي AdMob) ← تسجيل الظهور خادمياً ← عرض الإعلان.
 *
 * - لا إعلان إذا: المفتاح العام مغلق، أو الموضع مغلق، أو بلغ السقف اليومي،
 *   أو لا مزوّد/وحدة، أو رفض الخادم تسجيل الظهور.
 * - لا نجاح وهمي: النتيجة `no_ad` تُعرض كلا شيء، ولا توقف تحميل المحتوى.
 * - مستقل تماماً عن «اكسب مجاناً» (Rewarded + SSV) وعن وسم الشعبية.
 */

import { Capacitor } from '@capacitor/core';

import { activePlacementSettings } from './rules';
import { createNativeAdProvider } from './providerNative';
import { createWebAdProvider } from './providerWeb';
import { recordAdImpression } from './settings';
import type { AdPlacement, AdProvider, AdResult, AdsSettings } from './types';

export * from './types';
export {
  activePlacementSettings,
  adSlotKey,
  createStoryAdRequestGate,
  parseAdsSettings,
  planAdSlots,
  reelActiveIndex,
  remainingToday,
} from './rules';
export { fetchAdsSettings, recordAdImpression } from './settings';
export { isWebAdConfigured } from './providerWeb';
export { isNativeAdBound } from './providerNative';

let selectedProvider: AdProvider | null = null;

/** المزوّد بحسب المنصة: أصلي على Capacitor، وGAM في المتصفح. */
export function selectAdProvider(): AdProvider {
  if (!selectedProvider) {
    selectedProvider = Capacitor.isNativePlatform()
      ? createNativeAdProvider()
      : createWebAdProvider();
  }
  return selectedProvider;
}

export interface RequestAdInput {
  settings: AdsSettings | null | undefined;
  placement: AdPlacement;
  /** حاوية العرض للويب (وفي الأصلية تُترك null للإعلان ملء الشاشة). */
  container?: HTMLElement | null;
}

/**
 * يطلب إعلاناً واحداً للموضع ويعيد نتيجته.
 *
 * التسجيل الخادمي يسبق العرض (fail-closed): لا يمكن للعميل تجاوز السقف اليومي،
 * وإن رفض الخادم فلا عرض. وإن فشل العرض بعد التسجيل يبقى الظهور محسوباً
 * (لا يتجاوز السقف) ولا تُعرض بطاقة فارغة.
 */
export async function requestAd({
  settings,
  placement,
  container,
}: RequestAdInput): Promise<AdResult> {
  if (!settings) return { kind: 'none', reason: 'error' };
  if (!settings.globalEnabled) return { kind: 'none', reason: 'global_disabled' };
  if (!activePlacementSettings(settings, placement)) {
    return { kind: 'none', reason: 'placement_disabled' };
  }

  const provider = selectAdProvider();
  if (!provider.hasUnitFor(placement)) return { kind: 'none', reason: 'no_provider' };

  const allowed = await recordAdImpression(placement, provider.name);
  if (!allowed) return { kind: 'none', reason: 'daily_cap' };

  return provider.show(placement, container ?? null);
}
