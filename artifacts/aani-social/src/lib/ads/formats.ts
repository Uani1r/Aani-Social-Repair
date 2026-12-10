/**
 * صيغ الإعلانات وأحجام المواضع — مصدر واحد للويب والأصلي.
 *
 * - القصص عمودية 9:16: تُطلب من GAM بأحجام عمودية فقط، فلا يُمدَّد إعلان
 *   أفقي ولا يُقصّ ليبدو عمودياً. إن لم يوفر المزوّد مقاساً عمودياً فلا مخزون
 *   (ولا ادعاء أن الإعلان صار 9:16).
 * - التدفق والريلز لا تُفرض عليهما نسبة: يُعرض الإعلان داخل التدفق.
 * - مصفوفة الصيغ توضّح ما يدعمه SDK المثبَّت فعلاً؛ ما لا يدعمه لا يُنفَّذ
 *   ولا يُوصف بأنه مكتمل.
 */

import type { AdFormat, AdPlacement } from './types';

/** مقاس وحدة ويب لـ GPT: [عرض, ارتفاع] أو 'fluid'. */
export type WebSlotSize = number[] | string;

export interface SlotAspect {
  width: number;
  height: number;
}

/** نسبة القصص العمودية: 9:16. */
export const VERTICAL_STORY_ASPECT: SlotAspect = { width: 9, height: 16 };

/**
 * أحجام وحدة الويب لكل موضع.
 * - home_feed/reels: 'fluid' (إعلان داخل التدفق كما هو مزوّد الصفحة).
 * - stories: 9:16 (360×640) و2:3 (320×480)، وكلاهما عمودي.
 */
export const WEB_SLOT_SIZES: Record<AdPlacement, readonly WebSlotSize[]> = {
  home_feed: ['fluid'],
  reels: ['fluid'],
  stories: [[360, 640], [320, 480]],
};

/** نسخة قابلة للتعديل يمرّرها GPT (لا يعدّل الإعداد المشترك). */
export function webSlotSizes(placement: AdPlacement): WebSlotSize[] {
  return [...WEB_SLOT_SIZES[placement]];
}

/** النسبة المفروضة على الموضع، أو null إن كان بلا نسبة (تدفق/ريلز). */
export function slotAspect(placement: AdPlacement): SlotAspect | null {
  return placement === 'stories' ? VERTICAL_STORY_ASPECT : null;
}

/** هل المقاس عمودي (ارتفاعه أكبر من عرضه)؟ */
export function isVerticalSlotSize(size: WebSlotSize): boolean {
  if (!Array.isArray(size) || size.length !== 2) return false;
  const [width, height] = size;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return false;
  return width > 0 && height > width;
}

/**
 * هل أحجام الموضع مطابقة لطبيعته؟
 * - القصص: كل الأحجام عمودية، فلا بانر أفقي يُمدَّد أو يُقصّ.
 * - التدفق/الريلز: لا حجم عمودي مفروض (fluid وحده).
 */
export function slotSizesMatchPlacement(placement: AdPlacement): boolean {
  const sizes = WEB_SLOT_SIZES[placement];
  if (placement === 'stories') return sizes.length > 0 && sizes.every(isVerticalSlotSize);
  return sizes.every((size) => size === 'fluid');
}

/** صيغة كل موضع على الأجهزة (القصص = Interstitial ملء الشاشة). */
export const PLACEMENT_FORMATS: Record<AdPlacement, AdFormat> = {
  home_feed: 'native',
  reels: 'native',
  stories: 'interstitial',
};

export function nativeFormatFor(placement: AdPlacement): AdFormat {
  return PLACEMENT_FORMATS[placement];
}

/**
 * الصيغ التي يدعمها SDK الأصلي المثبَّت فعلاً (@capacitor-community/admob):
 * Banner/Interstitial/Rewarded. «Native Advanced» غير موجود في الإضافة ويحتاج
 * واجهة عرض أصلية (Android NativeAdView / iOS GADNativeAdView) — غير منفَّذ.
 */
export const NATIVE_SDK_FORMATS: readonly AdFormat[] = ['banner', 'interstitial', 'rewarded'];

/**
 * الصيغ التي يدعمها الويب عبر GPT: Banner وNative داخل التدفق.
 * «Rewarded على الويب» غير متوفر من Google للويب إطلاقاً ولا SDK مكافأة ويب؛
 * المكافأة تبقى على مسار SSV الخادمي للتطبيقات وحدها.
 */
export const WEB_SDK_FORMATS: readonly AdFormat[] = ['banner', 'native'];

export function isNativeFormatSupported(format: AdFormat): boolean {
  return NATIVE_SDK_FORMATS.includes(format);
}

export function isWebFormatSupported(format: AdFormat): boolean {
  return WEB_SDK_FORMATS.includes(format);
}

/**
 * هل يستطيع SDK الأصلي عرض صيغة هذا الموضع؟
 *
 * Feed/Reels يحتاجان Native Advanced (غير مدعوم في الإضافة) → false صراحةً،
 * فالمزوّد يعيد `unsupported` ولا يدّعي إعلاناً. القصص Interstitial مدعوم.
 */
export function nativePlacementSupported(placement: AdPlacement): boolean {
  return isNativeFormatSupported(nativeFormatFor(placement));
}
