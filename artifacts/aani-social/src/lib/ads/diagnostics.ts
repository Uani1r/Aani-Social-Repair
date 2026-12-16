/**
 * تشخيص جاهزية الإعلانات لكل موضع على حدة — نقي بلا شبكة وبلا Capacitor.
 *
 * - المنصة الفعلية ثلاث: `web` و`android` و`ios`. لا تُجمع Android وiOS في
 *   قيمة «native» واحدة، فحكم كل موضع يُبنى على منصته: Reels Native داخل
 *   التسلسل على Android وحده، وiOS «غير مدعوم» في هذا الإصدار، والويب GAM.
 * - صيغة الموضع تُعرض من منصته لا من صيغة منصة أخرى: الأجهزة (Android/iOS)
 *   بصيغة AdMob المعتمدة (`nativeFormatFor`: Native للتدفق، Interstitial بين
 *   المقاطع/القصص — مع حالة «غير مدعوم» على iOS حيث لا إعلان Reels بعد)،
 *   والويب بوحدة GAM الفعلية (`WEB_SLOT_SIZES`: Native داخل التدفق، Banner
 *   عمودي في القصص). فلا تُعرض صيغة الويب (GAM) على الأجهزة، ولا Interstitial
 *   ملء الشاشة (غير متوفر في GAM هنا) على الويب.
 * - وحدة كل موضع تُقرأ **لمنصته** وحدها: وحدة Android لا تُحسب لإعلان iOS ولا
 *   العكس، وغياب وحدة منصة = `unit_missing` لذلك الموضع عليها لا `enabled`.
 * - كل موضع يُقاس بمزوّده ووحدته هو: فحص موضع آخر لا يجعل هذا «سليماً»، ولا
 *   تُعرض حالة «مفعّل» إذا كانت وحدة ذلك الموضع غير مضبوطة.
 * - مكافأة الويب منفصلة تماماً عن مكافأة الأجهزة: وجود إعداد مكافأة الويب لا
 *   يجعل Rewarded على Android جاهزاً. جهوزية مكافأة الأجهزة خادمية (SSV وجلسة
 *   `ad-reward-session`)، والعميل لا يستطيع إثباتها، فتُعلن
 *   `server_verification_required` ولا تُخترع نتيجة.
 * - بانر نافذة وسم الشعبية موضع مستقل عن إعدادات المواضع العادية: على
 *   Android وiOS إعلان AdMob أصلي (NativeAdFeed — Small) بوحدة كل منصة وحدها
 *   (Android ثم التوافق القديم لـAndroid وحده، وiOS وحدته، ولا تُستعار وحدة
 *   منصة لمنصة أخرى)، وعلى الويب GAM عبر GPT (بانر أفقي 320×50) يحتاج شبكة
 *   GAM ووحدة الشعبية معاً. غياب وحدة منصة = «وحدة غير مضبوطة» عليها وحدها،
 *   ونجاح البناء لا يُعدّ إثباتاً لظهور الإعلان.
 * - الحالة كلمة واحدة، بلا أي سر أو معرّف وحدة أو رمز جلسة.
 */

import {
  WEB_SLOT_SIZES,
  isNativeFormatSupported,
  isWebFormatSupported,
  nativeFormatFor,
  nativePlacementIssue,
  type NativePlatform,
} from './formats';
import {
  POPULARITY_BANNER_PLATFORMS,
  readPopularityBannerUnit,
} from './popularityBanner';
import type { AdFormat, AdPlacement } from './types';

/** المنصة الفعلية للتشخيص (من Capacitor.getPlatform، لا isNativePlatform). */
export type AdsDiagnosticPlatform = 'web' | 'android' | 'ios';

/**
 * ما يحتاجه التشخيص من إعدادات الخادم، بصيغة مستقلة عن شكل قراءة العميل أو
 * الإدارة: المفتاح العام، وتشغيل كل موضع.
 */
export interface AdsDiagnosticSettings {
  globalEnabled: boolean;
  /** هل مفتاح هذا الموضع مفعّل؟ (من صف الموضع أو كائن المواضع). */
  placementEnabled: (placement: AdPlacement) => boolean;
}

/** ترتيب المواضع في التشخيص (نفس ترتيب الواجهة). */
export const AD_PLACEMENT_ORDER: readonly AdPlacement[] = [
  'home_feed',
  'reels',
  'stories',
];

export type AdPlacementState =
  /** المفتاح العام ومفتاح الموضع مفعّلان والوحدة مضبوطة. */
  | 'enabled'
  /** المفتاح العام أو مفتاح الموضع مغلق. */
  | 'disabled'
  /** الصيغة غير مدعومة على هذه المنصة في هذا الإصدار (لا إعلان مهما كانت الوحدة). */
  | 'unsupported'
  /** شبكة/وحدة الموضع غير مضبوطة في بيئة البناء. */
  | 'unit_missing'
  /** إعدادات الخادم لم تُقرأ، فلا حكم على أي موضع. */
  | 'settings_missing';

/** حالة بانر نافذة وسم الشعبية (موضع مستقل بلا إعداد خادمي). */
export type PopularityBannerState = 'enabled' | 'unsupported' | 'unit_missing';

export interface PopularityBannerDiagnostic {
  platform: AdsDiagnosticPlatform;
  state: PopularityBannerState;
  /** صيغة الإعلان على منصته (بلا معرّف وحدة): Native للأجهزة، وGAM Banner 320×50 للويب. */
  format: string;
}

export interface AdPlacementDiagnostic {
  placement: AdPlacement;
  /** المنصة التي حُكم على الموضع بها. */
  platform: AdsDiagnosticPlatform;
  /** المزوّد الذي يعرض هذا الموضع على المنصة الحالية. */
  provider: 'gam' | 'admob';
  /** صيغة الموضع على المنصة الحالية (Native/Interstitial/Banner). */
  format: string;
  state: AdPlacementState;
}

export interface AdsDiagnostics {
  platform: AdsDiagnosticPlatform;
  globalEnabled: boolean;
  placements: AdPlacementDiagnostic[];
  popularityBanner: PopularityBannerDiagnostic;
  /** مكافأة الويب منفصلة تماماً عن مكافأة الأجهزة. */
  rewardedWeb: 'configured' | 'unit_missing';
  /**
   * مكافأة الأجهزة: تُتحقق خادمياً (جلسة `ad-reward-session` وSSV) ولا يمكن
   * للعميل إثبات جهوزيتها؛ ولا تُعدّ جاهزة لأن إعداد مكافأة الويب موجود.
   */
  rewardedNative: 'server_verification_required' | 'unsupported';
}

function platformLabel(platform: AdsDiagnosticPlatform): string {
  if (platform === 'android') return 'Android';
  if (platform === 'ios') return 'iOS';
  return 'الويب';
}

/**
 * صيغة وحدة GAM للموضع من أحجام وحدة الويب نفسها (`WEB_SLOT_SIZES`): وحدة
 * تدفق `fluid` (Feed وReels) إعلان داخل التدفق (Native)، ووحدة بمقاسات ثابتة
 * (Stories) Banner. لا Interstitial ملء الشاشة على الويب في هذا الإصدار.
 */
function webFormatFor(placement: AdPlacement): AdFormat {
  const sizes = WEB_SLOT_SIZES[placement];
  return sizes.length > 0 && sizes.every((size) => size !== 'fluid')
    ? 'banner'
    : 'native';
}

/**
 * صيغة الموضع على منصته المعطاة، للعرض في التشخيص فقط.
 *
 * - Android/iOS: صيغة AdMob الفعلية للموضع (`nativeFormatFor`): Native للتدفق
 *   وللريلز (شريحة داخل التسلسل)، وInterstitial للقصص. Reels على iOS غير
 *   مدعومة في هذا الإصدار، فتُعرض الصيغة المعتمدة للموضع مع حالة «غير مدعوم»
 *   (لا صيغة ويب مكانها).
 * - الويب: صيغة وحدة GAM الفعلية: Native داخل التدفق، وBanner عمودي في القصص.
 *   فلا تُعرض صيغة الأجهزة (Interstitial) على الويب، ولا صيغة الويب (GAM) على
 *   الأجهزة — كل منصة بصيغتها وحدها.
 */
export function adPlacementFormatLabel(
  placement: AdPlacement,
  platform: AdsDiagnosticPlatform,
): string {
  if (platform === 'web') {
    const webFormat = webFormatFor(placement);
    if (!isWebFormatSupported(webFormat)) return 'غير مدعومة على الويب';
    return webFormat === 'banner' ? 'Banner عمودي (GAM)' : 'Native (GAM في التدفق)';
  }
  const format = nativeFormatFor(placement);
  if (!isNativeFormatSupported(format)) return 'غير مدعومة على الأجهزة';
  if (format === 'interstitial') return 'Interstitial (ملء الشاشة)';
  if (format === 'native') return 'Native';
  if (format === 'banner') return 'Banner متكيّف';
  return format;
}

/**
 * حالة كل موضع من إعداداته ووحدته هو وعلى منصته هو.
 *
 * `webUnitFor` و`nativeUnitFor` تُحقنان من بيئة البناء، فلا يقرأ هذا الملف أي
 * سر ولا يتصل بشيء (يُختبر بحالات ثابتة).
 */
export function adsDiagnostics(input: {
  platform: AdsDiagnosticPlatform;
  settings: AdsDiagnosticSettings | null;
  webUnitFor: (placement: AdPlacement) => boolean;
  /** وحدة الموضع على **منصته** (`android`/`ios`) — لا وحدة منصة أخرى. */
  nativeUnitFor: (placement: AdPlacement, platform: NativePlatform) => string;
  /**
   * وحدة بانر وسم الشعبية **لمنصتها** وحدها (`readPopularityBannerUnitFor`):
   * Android وحدة Android ثم التوافق القديم لـAndroid وحده، وiOS وحدتها وحدها،
   * والويب وحدة GAM الخاصة به — لا وحدة منصة لمنصة أخرى.
   */
  popularityBannerUnitFor?: (platform: AdsDiagnosticPlatform) => string;
  /** الويب: هل شبكة GAM ووحدة شعبية الويب مضبوطتان معاً؟ (`isWebPopularityAdConfigured`) */
  popularityBannerWebConfigured?: boolean;
  rewardedWebConfigured: boolean;
}): AdsDiagnostics {
  const settings = input.settings;
  const globalEnabled = settings?.globalEnabled === true;
  const nativePlatform: NativePlatform | null = input.platform === 'web'
    ? null
    : input.platform;

  const placements = AD_PLACEMENT_ORDER.map((placement): AdPlacementDiagnostic => {
    const provider = input.platform === 'web' ? 'gam' : 'admob';
    // الصيغة من منصة الموضع نفسه: لا صيغة أجهزة على الويب ولا العكس.
    const format = adPlacementFormatLabel(placement, input.platform);
    // نوع صريح: الكائن الحرفي العادي يوسّع `provider` إلى string بلا هذا النوع.
    const base: Omit<AdPlacementDiagnostic, 'state'> = {
      placement,
      platform: input.platform,
      provider,
      format,
    };
    // إعدادات الخادم لم تُقرأ: لا حكم على أي موضع.
    if (!settings) return { ...base, state: 'settings_missing' };
    if (!globalEnabled || !settings.placementEnabled(placement)) {
      return { ...base, state: 'disabled' };
    }
    if (!nativePlatform) {
      // الويب: GAM بوحدة الموضع نفسه؛ غيابها «وحدة غير مضبوطة» لا «مفعّل».
      return {
        ...base,
        state: input.webUnitFor(placement) ? 'enabled' : 'unit_missing',
      };
    }
    // الصيغة غير المدعومة على هذه المنصة تُعلن صراحةً قبل فحص الوحدة
    // (Reels على iOS): لا «مفعّل»، ولا «وحدة مفقودة» مضلّلة.
    if (nativePlacementIssue(placement, nativePlatform) !== null) {
      return { ...base, state: 'unsupported' };
    }
    return {
      ...base,
      // وحدة منصة الموضع وحدها: غياب وحدة منصّة أخرى لا يجعل هذا «مفعّلاً».
      state: input.nativeUnitFor(placement, nativePlatform).trim() ? 'enabled' : 'unit_missing',
    };
  });

  return {
    platform: input.platform,
    globalEnabled,
    placements,
    popularityBanner: popularityBannerDiagnostic(
      input.platform,
      input.popularityBannerUnitFor?.(input.platform) ?? '',
      input.popularityBannerWebConfigured === true,
    ),
    rewardedWeb: input.rewardedWebConfigured ? 'configured' : 'unit_missing',
    rewardedNative: input.platform === 'web'
      ? 'unsupported'
      : 'server_verification_required',
  };
}

/**
 * حالة بانر وسم الشعبية على منصته هو:
 * - Android وiOS: AdMob أصلي (`NativeAdFeed` — Small 120px) بوحدة منصته وحدها؛
 *   وحدة iOS لا تفعّله على Android والعكس، والتوافق القديم لـAndroid وحده.
 * - الويب: GAM عبر GPT (بانر أفقي 320×50) يحتاج شبكة GAM ووحدة الشعبية معاً؛
 *   غياب أحدهما = `unit_missing` لا `enabled` ولا `unsupported`.
 */
export function popularityBannerDiagnostic(
  platform: AdsDiagnosticPlatform,
  unit: unknown,
  webConfigured = false,
): PopularityBannerDiagnostic {
  if (platform === 'web') {
    return {
      platform,
      state: webConfigured && readPopularityBannerUnit(unit) ? 'enabled' : 'unit_missing',
      format: 'GAM Banner 320×50',
    };
  }
  if (!POPULARITY_BANNER_PLATFORMS.includes(platform)) {
    return { platform, state: 'unsupported', format: 'غير مدعومة' };
  }
  return {
    platform,
    state: readPopularityBannerUnit(unit) ? 'enabled' : 'unit_missing',
    format: 'Native (AdMob — Small)',
  };
}

/** نص عربي قصير للحالة (لا معرّفات ولا أسرار). */
export function describeAdPlacementState(
  diagnostic: AdPlacementDiagnostic,
): string {
  switch (diagnostic.state) {
    case 'enabled':
      return `مفعّل على ${platformLabel(diagnostic.platform)} — وحدة هذا الموضع مضبوطة`;
    case 'disabled':
      return 'موقوف — المفتاح العام أو مفتاح الموضع مغلق';
    case 'unsupported':
      if (diagnostic.placement === 'reels' && diagnostic.platform === 'ios') {
        return 'غير مدعوم على iOS في هذا الإصدار — Reels Native داخل التسلسل على Android وحده';
      }
      if (diagnostic.placement === 'reels') {
        return 'غير مدعوم على هذه المنصة — Reels Native داخل التسلسل';
      }
      return 'غير مدعوم في هذا الإصدار';
    case 'unit_missing':
      return diagnostic.provider === 'gam'
        ? 'وحدة غير مضبوطة — بلا معرّف شبكة/وحدة ويب'
        : 'وحدة غير مضبوطة — بلا معرّف وحدة AdMob';
    default:
      return 'إعداد ناقص — إعدادات الخادم لم تُقرأ';
  }
}

/** نص عربي قصير لحالة بانر وسم الشعبية. */
export function describePopularityBannerState(
  diagnostic: PopularityBannerDiagnostic,
): string {
  switch (diagnostic.state) {
    case 'enabled':
      if (diagnostic.platform === 'web') {
        return 'مفعّل على الويب — شبكة GAM ووحدة البانر الأفقي 320×50 مضبوطتان';
      }
      return `مفعّل على ${platformLabel(diagnostic.platform)} — وحدة البانر الأصلية (Small 120) مضبوطة`;
    case 'unit_missing':
      if (diagnostic.platform === 'web') {
        return 'وحدة غير مضبوطة على الويب — بلا شبكة GAM أو بلا وحدة بانر ويب، ولا مساحة محجوزة';
      }
      return `وحدة غير مضبوطة على ${platformLabel(diagnostic.platform)} — بلا معرّف وحدة بانر، ولا مساحة محجوزة`;
    default:
      return 'غير مدعوم — بانر وسم الشعبية على Android وiOS (AdMob) والويب (GAM)';
  }
}
