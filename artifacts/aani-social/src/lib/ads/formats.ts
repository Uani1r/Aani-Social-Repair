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

/**
 * صيغة كل موضع على الأجهزة.
 *
 * - التدفق والريلز: Native عبر `NativeAdFeed` — إعلان الريلز شريحة داخل التسلسل
 *   العمودي نفسه، لا Interstitial ملء الشاشة فوق المستخدم.
 * - القصص: Interstitial ملء الشاشة بين مجموعات المستخدمين (خارج الشريحة).
 */
export const PLACEMENT_FORMATS: Record<AdPlacement, AdFormat> = {
  home_feed: 'native',
  reels: 'native',
  stories: 'interstitial',
};

export function nativeFormatFor(placement: AdPlacement): AdFormat {
  return PLACEMENT_FORMATS[placement];
}

/**
 * الصيغ التي يدعمها @capacitor-community/admob 8.5.1 فعلياً على Android/iOS:
 * Banner وNative (NativeAdFeed) وInterstitial وRewarded. الإضافة هي المسؤولة عن
 * عرض أصول الإعلان الأصلي (NativeAdView) وقياس الظهور داخل SDK جوجل.
 */
export const NATIVE_SDK_FORMATS: readonly AdFormat[] = [
  'banner',
  'native',
  'interstitial',
  'rewarded',
];

/**
 * الصيغ التي يدعمها الويب عبر GPT: Banner وNative داخل الصفحة، وRewarded عبر
 * out-of-page slot (`defineOutOfPageSlot` + `OutOfPageFormat.REWARDED`) مع تحقق
 * SSV على الخادم. Interstitial ملء الشاشة غير متوفر على الويب.
 */
export const WEB_SDK_FORMATS: readonly AdFormat[] = ['banner', 'native', 'rewarded'];

/**
 * مواضع NativeAdFeed في الإصدار المثبَّت (8.5.1): التدفق والريلز.
 *
 * توثيق الإضافة (docs/native-ads.md) يقول إن التمرير الافتراضي (virtual scroll)
 * غير مدعوم بعد، لكنه يحدّد شرطين آخرين لما يدعمه فعلاً، وكلاهما ينطبق على
 * عارض الريلز: جذر تمرير عمودي واحد (`overflow: auto` بلا تعشيش) وشريحة
 * بارتفاع ثابت. عارض الريلز عندنا جذر تمرير عمودي واحد (`.reels-container`)
 * وشرائحه بارتفاع ثابت (`.reel-slide`)، فالإعلان شريحة كاملة الارتفاع داخل
 * التسلسل نفسه.
 *
 * `androidScrollSnapshot` (Android) يجعل السحب الذي يبدأ فوق الإعلان يُسلَّم إلى
 * WebView، فينتقل المستخدم بالتمرير العمودي إلى الإعلان ومنه بلا قفز ولا توقف
 * للتمرير، ولا يوجد Interstitial ملء الشاشة بديلاً عن الشريحة.
 *
 * iOS يبقى بلا إعلان ريلز في هذا الإصدار: `REELS_NATIVE_PLATFORMS` أدناه.
 */
export const NATIVE_FEED_PLACEMENTS: readonly AdPlacement[] = ['home_feed', 'reels'];

/** منصات التطبيق الأصلي — لا قيمة «native» واحدة تجمع Android وiOS. */
export type NativePlatform = 'android' | 'ios';

/**
 * منصات إعلان Reels الأصلي (NativeAdFeed داخل التسلسل).
 *
 * Android وحده الآن: iOS بلا إعلان Reels في هذا الإصدار حتى يُختبر على جهاز،
 * فترفضه `nativePlacementIssue` صراحةً (`unsupported_platform`) ولا تُعلنه
 * «مفعّلاً» بلا اختبار جهاز.
 */
export const REELS_NATIVE_PLATFORMS: readonly NativePlatform[] = ['android'];

/** منصة التشغيل الأصلية من قيمة Capacitor.getPlatform()، أو null على الويب. */
export function nativePlatformOf(platform: string): NativePlatform | null {
  if (platform === 'android' || platform === 'ios') return platform;
  return null;
}

/**
 * متغيّر وحدة كل موضع على **منصته** — معرّف Android لا يُستخدم على iOS والعكس.
 *
 * Reels على iOS غير مدعومة في هذا الإصدار (`REELS_NATIVE_PLATFORMS`)،
 * فلا متغيّر لها، ولا يُقرأ متغيّر Android مكانها.
 */
export const NATIVE_UNIT_ENV: Record<
  NativePlatform,
  Partial<Record<AdPlacement, string>>
> = {
  android: {
    home_feed: 'VITE_ADS_ANDROID_UNIT_HOME_FEED',
    reels: 'VITE_ADS_ANDROID_UNIT_REELS',
    stories: 'VITE_ADS_ANDROID_UNIT_STORIES',
  },
  ios: {
    home_feed: 'VITE_ADS_IOS_UNIT_HOME_FEED',
    stories: 'VITE_ADS_IOS_UNIT_STORIES',
  },
};

/**
 * متغيّرات الوحدات القديمة (بلا منصة): توافق **Android وحده**.
 * لا تُقرأ لـiOS أبداً، فلا يصير معرّف Android بديلاً لمعرّف iOS.
 */
export const LEGACY_NATIVE_UNIT_ENV: Record<AdPlacement, string> = {
  home_feed: 'VITE_ADS_NATIVE_UNIT_HOME_FEED',
  reels: 'VITE_ADS_NATIVE_UNIT_REELS',
  stories: 'VITE_ADS_NATIVE_UNIT_STORIES',
};

function envText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** اسم متغيّر وحدة الموضع على منصته، أو '' إذا لم يكن للموضع وحدة عليها. */
export function nativeUnitEnvName(
  placement: AdPlacement,
  platform: NativePlatform,
): string {
  return NATIVE_UNIT_ENV[platform][placement] ?? '';
}

/**
 * وحدة الإعلان الأصلية لهذا الموضع على هذه المنصة وحدها (فارغة = لا طلب).
 *
 * - iOS لا يقرأ متغيّر Android ولا المتغيّر القديم.
 * - Android لا يقرأ متغيّر iOS، ويقرأ المتغيّر القديم كتوافق خلفي وحده إذا
 *   كان متغيّره الجديد فارغاً.
 */
export function readNativeUnitFor(
  placement: AdPlacement,
  platform: NativePlatform,
  env: Record<string, unknown>,
): string {
  const name = nativeUnitEnvName(placement, platform);
  const unit = name ? envText(env[name]) : '';
  if (unit) return unit;
  if (platform !== 'android') return '';
  return envText(env[LEGACY_NATIVE_UNIT_ENV[placement]]);
}

export function isNativeFormatSupported(format: AdFormat): boolean {
  return NATIVE_SDK_FORMATS.includes(format);
}

export function isWebFormatSupported(format: AdFormat): boolean {
  return WEB_SDK_FORMATS.includes(format);
}

/**
 * سبب تعذّر إعلان الموضع على الأجهزة، أو null إذا كان مدعوماً.
 *
 * - `unsupported_placement`: صيغة الموضع نفسها ليست في SDK الأصلي أو تحتاج
 *   NativeAdFeed وهي ليست لموضع منها (Feed/Reels).
 * - `unsupported_platform`: الصيغة مدعومة لكن المنصة ليست من منصاتها المعلنة
 *   (إعلان Reels داخل التسلسل على Android وحده في هذا الإصدار).
 */
export type NativeSupportIssue = 'unsupported_placement' | 'unsupported_platform';

export function nativePlacementIssue(
  placement: AdPlacement,
  platform: NativePlatform,
): NativeSupportIssue | null {
  const format = nativeFormatFor(placement);
  if (!isNativeFormatSupported(format)) return 'unsupported_placement';
  // Native يحتاج NativeAdFeed، وهو لمواضع NATIVE_FEED_PLACEMENTS (Feed وReels).
  if (format === 'native' && !NATIVE_FEED_PLACEMENTS.includes(placement)) {
    return 'unsupported_placement';
  }
  // إعلان Reels داخل التسلسل على المنصات المعلنة وحدها (Android الآن).
  if (format === 'native' && placement === 'reels'
    && !REELS_NATIVE_PLATFORMS.includes(platform)) {
    return 'unsupported_platform';
  }
  return null;
}

/**
 * هل يستطيع SDK الأصلي عرض صيغة هذا الموضع على هذه المنصة؟
 *
 * Feed وReels → NativeAdFeed (Medium، يدعم الفيديو؛ الريلز شريحة داخل التسلسل
 * العمودي). Stories → Interstitial بين المجموعات.
 * المنصة تُمرَّر صراحةً فلا يُحكم لـAndroid بحكم iOS: التشغيل نفسه في
 * `providerNative.ts` يفحص منصة Capacitor الفعلية.
 */
export function nativePlacementSupported(
  placement: AdPlacement,
  platform: NativePlatform,
): boolean {
  return nativePlacementIssue(placement, platform) === null;
}
