/**
 * تشخيص جاهزية الإعلانات لكل موضع على حدة — نقي بلا شبكة وبلا Capacitor.
 *
 * - كل موضع يُقاس بمزوّده ووحدته هو: فحص موضع آخر لا يجعل هذا «سليماً»، ولا
 *   تُعرض حالة «مفعّل» إذا كانت وحدة ذلك الموضع غير مضبوطة.
 * - الحالة كلمة واحدة، بلا أي سر أو معرّف وحدة أو رمز جلسة.
 * - «غير مدعوم» تعني أن صيغة الموضع غير مدعومة في هذا الإصدار (Reels أصلي)،
 *   لا أن الإعداد ناقص.
 */

import {
  nativeFormatFor,
  nativePlacementIssue,
} from './formats';
import type { AdPlacement } from './types';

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
  /** صيغة الموضع غير مدعومة في هذا الإصدار (لا إعلان مهما كانت الوحدة). */
  | 'unsupported'
  /** شبكة/وحدة الموضع غير مضبوطة في بيئة البناء. */
  | 'unit_missing'
  /** إعدادات الخادم لم تُقرأ، فلا حكم على أي موضع. */
  | 'settings_missing';

export interface AdPlacementDiagnostic {
  placement: AdPlacement;
  /** المزوّد الذي يعرض هذا الموضع على المنصة الحالية. */
  provider: 'gam' | 'admob';
  state: AdPlacementState;
}

export interface AdsDiagnostics {
  globalEnabled: boolean;
  placements: AdPlacementDiagnostic[];
  /** مكافأة الويب منفصلة تماماً عن إعلانات المواضع العادية. */
  rewardedWeb: 'configured' | 'unit_missing';
}

/**
 * حالة كل موضع من إعداداته ووحدته هو.
 *
 * `webUnitFor` و`nativeUnitFor` تُحقنان من بيئة البناء، فلا يقرأ هذا الملف أي
 * سر ولا يتصل بشيء (يُختبر بحالات ثابتة).
 */
export function adsDiagnostics(input: {
  platform: 'web' | 'native';
  settings: AdsDiagnosticSettings | null;
  webUnitFor: (placement: AdPlacement) => boolean;
  nativeUnitFor: (placement: AdPlacement) => string;
  rewardedWebConfigured: boolean;
}): AdsDiagnostics {
  const settings = input.settings;
  const globalEnabled = settings?.globalEnabled === true;

  const placements = AD_PLACEMENT_ORDER.map((placement): AdPlacementDiagnostic => {
    const provider = input.platform === 'web' ? 'gam' : 'admob';
    if (!settings) return { placement, provider, state: 'settings_missing' };
    if (!globalEnabled || !settings.placementEnabled(placement)) {
      return { placement, provider, state: 'disabled' };
    }
    if (input.platform === 'web') {
      return {
        placement,
        provider,
        state: input.webUnitFor(placement) ? 'enabled' : 'unit_missing',
      };
    }
    // الصيغة غير المدعومة تُعلن صراحةً قبل فحص الوحدة (Reels أصلي).
    if (nativePlacementIssue(placement) !== null) {
      return { placement, provider, state: 'unsupported' };
    }
    return {
      placement,
      provider,
      state: input.nativeUnitFor(placement).trim() ? 'enabled' : 'unit_missing',
    };
  });

  return {
    globalEnabled,
    placements,
    rewardedWeb: input.rewardedWebConfigured ? 'configured' : 'unit_missing',
  };
}

/** نص عربي قصير للحالة (لا معرّفات ولا أسرار). */
export function describeAdPlacementState(
  diagnostic: AdPlacementDiagnostic,
): string {
  switch (diagnostic.state) {
    case 'enabled':
      return 'مفعّل — الوحدة مضبوطة';
    case 'disabled':
      return 'موقوف — المفتاح العام أو مفتاح الموضع مغلق';
    case 'unsupported':
      return diagnostic.placement === 'reels'
        ? 'غير مدعوم — Reels أصلي يحتاج إعلاناً بين المقاطع لا يوفره الإصدار المثبّت'
        : 'غير مدعوم في هذا الإصدار';
    case 'unit_missing':
      return diagnostic.provider === 'gam'
        ? 'وحدة غير مضبوطة — بلا معرّف شبكة/وحدة ويب'
        : 'وحدة غير مضبوطة — بلا معرّف وحدة AdMob';
    default:
      return 'إعداد ناقص — إعدادات الخادم لم تُقرأ';
  }
}

/** صيغة الموضع على الأجهزة، للعرض في التشخيص فقط. */
export function adPlacementFormatLabel(placement: AdPlacement): string {
  const format = nativeFormatFor(placement);
  return format === 'interstitial'
    ? 'Interstitial (ملء الشاشة)'
    : format === 'native'
    ? 'Native'
    : format;
}
