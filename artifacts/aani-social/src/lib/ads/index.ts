/**
 * واجهة الإعلانات العادية الموحّدة (Feed / Reels / Stories).
 *
 * المسار: إعدادات الخادم ← حساب مواضع الإدراج (rules) ← اختيار المزوّد
 * (ويب GAM أو أصلي AdMob) ← حجز مكان في السقف ← عرض الإعلان ← تثبيت الظهور
 * عند وقوعه فعلاً، أو تحرير الحجز عند عدم وقوعه.
 *
 * - لا إعلان إذا: المفتاح العام مغلق، أو الموضع مغلق، أو بلغ السقف اليومي،
 *   أو لا مزوّد/وحدة، أو رفض الخادم الحجز.
 * - لا نجاح وهمي: النتيجة `no_ad` تُعرض كلا شيء، ولا توقف تحميل المحتوى.
 * - مستقل تماماً عن «اكسب مجاناً» (Rewarded + SSV) وعن وسم الشعبية.
 */

import { Capacitor } from '@capacitor/core';

import { activePlacementSettings, runReservedAdFlow } from './rules';
import { createNativeAdProvider } from './providerNative';
import { createWebAdProvider } from './providerWeb';
import { cancelAdImpression, confirmAdImpression, reserveAdImpression } from './settings';
import type { AdPlacement, AdProvider, AdResult, AdsSettings } from './types';

export * from './types';
export {
  activePlacementSettings,
  adSlotDecision,
  adSlotKey,
  buildReelsSequence,
  createAdSlotController,
  createStoryAdRequestGate,
  parseAdsSettings,
  planAdSlots,
  reelActiveIndex,
  reelsAnchorIndex,
  reelsIndexForPost,
  nextReelIdAfter,
  remainingToday,
  runReservedAdFlow,
  storyAdDue,
} from './rules';
export {
  NATIVE_FEED_PLACEMENTS,
  NATIVE_SDK_FORMATS,
  PLACEMENT_FORMATS,
  REELS_NATIVE_PLATFORMS,
  VERTICAL_STORY_ASPECT,
  WEB_SDK_FORMATS,
  WEB_SLOT_SIZES,
  isNativeFormatSupported,
  isVerticalSlotSize,
  isWebFormatSupported,
  nativeFormatFor,
  nativePlacementIssue,
  nativePlacementSupported,
  nativePlatformOf,
  slotAspect,
  slotSizesMatchPlacement,
  webSlotSizes,
} from './formats';
export type {
  NativePlatform,
  NativeSupportIssue,
  SlotAspect,
  WebSlotSize,
} from './formats';
export {
  AD_PLACEMENT_ORDER,
  adPlacementFormatLabel,
  adsDiagnostics,
  describeAdPlacementState,
  describePopularityBannerState,
} from './diagnostics';
export type {
  AdPlacementDiagnostic,
  AdPlacementState,
  AdsDiagnosticPlatform,
  AdsDiagnostics,
  PopularityBannerDiagnostic,
  PopularityBannerState,
} from './diagnostics';
export {
  acquireNativeFeedManager,
  createNativeFeedManager,
  destroyNativeFeedManagers,
} from './nativeFeed';
export type {
  NativeFeedApi,
  NativeFeedHandle,
  NativeFeedImpressionEvent,
  NativeFeedLoadOutcome,
  NativeFeedManager,
  NativeFeedPaidEvent,
  NativeFeedReason,
  NativeFeedSessionHandle,
  NativeFeedSlotHandlers,
  OpenNativeFeedManagerResult,
} from './nativeFeed';
export {
  cancelAdImpression,
  confirmAdImpression,
  fetchAdsSettings,
  recordAdImpression,
  reserveAdImpression,
} from './settings';
export {
  isWebAdConfigured,
  isWebRewardedConfigured,
  requestRewardedSlot,
  showWebRewarded,
} from './providerWeb';
export type { RewardedOutcome, RewardedSlotRequest, WebRewardedShowInput } from './providerWeb';
export {
  WEB_REWARD_ENABLED,
  createWebRewardSession,
  earnWebAdReward,
  earnWebReward,
  readWebRewardClaim,
} from './webRewarded';
export type {
  WebRewardDeps,
  WebRewardedShowInput as WebRewardShowInput,
  WebRewardedShowResult,
} from './webRewarded';
export {
  clearStoryInterstitialPreload,
  isNativeAdBound,
  nativePlatform,
  prepareStoryInterstitialPreload,
  readNativeUnit,
  reelsNativeAdSupported,
} from './providerNative';
export {
  REELS_AD_FEED_ID,
  REELS_AD_SUSPENSION,
  clipToViewport,
  reelsAdNear,
  reelsAdSlotKey,
  usesScrollSnapshot,
} from './reelsNativeAd';
export {
  POPULARITY_BANNER_PLATFORMS,
  POPULARITY_BANNER_UNIT_ENV,
  createPopularityBannerController,
  popularityBannerDecision,
  readPopularityBannerUnit,
} from './popularityBanner';
export type {
  PopularityBannerApi,
  PopularityBannerController,
  PopularityBannerDecision,
  PopularityBannerOutcome,
  PopularityBannerSkipReason,
} from './popularityBanner';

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
  /** إلغاء الطلب عند إلغاء تركيب المكوّن أو تغيّر الموضع/الإعدادات. */
  signal?: AbortSignal;
}

/**
 * يطلب إعلاناً واحداً للموضع ويعيد نتيجته.
 *
 * «حجز ثم عرض ثم تثبيت»: الحجز يمنع تجاوز السقف تحت التزامن، ولا يُحتسب
 * ظهورٌ لم يقع — فشل التحميل أو غياب المخزون أو الحجب يحرّر الحجز.
 *
 * `signal` يلغي الطلب في أي مرحلة: قبل الحجز، أو بين الحجز والعرض (فيُحرَّر
 * الحجز بلا عرض)، أو أثناء العرض (فلا يُثبَّت ظهور أُزيلت حاويته، ويُثبَّت
 * ظهور ملء الشاشة الذي عرض نفسه فعلاً.
 */
export async function requestAd({
  settings,
  placement,
  container,
  signal,
}: RequestAdInput): Promise<AdResult> {
  if (!settings) return { kind: 'none', reason: 'error' };
  if (!settings.globalEnabled) return { kind: 'none', reason: 'global_disabled' };
  if (!activePlacementSettings(settings, placement)) {
    return { kind: 'none', reason: 'placement_disabled' };
  }

  const provider = selectAdProvider();
  if (!provider.hasUnitFor(placement)) return { kind: 'none', reason: 'no_provider' };

  return runReservedAdFlow(
    {
      reserve: () => reserveAdImpression(placement, provider.name),
      show: () => provider.show(placement, container ?? null, signal),
      confirm: (impressionId) => confirmAdImpression(impressionId),
      cancel: (impressionId) => cancelAdImpression(impressionId),
    },
    { signal },
  );
}
