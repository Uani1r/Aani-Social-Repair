import type { NativePlatform } from './formats';
import type { NativeFeedManager, NativeFeedReservation } from './nativeFeed';
import type { AdPlacement } from './types';

/** حصول مدير Native Feed (واقعي أو وهمي في الاختبار) مع دالة تحرير مرجعه. */
export interface NativeAdManagerAcquisition {
  manager: NativeFeedManager;
  release: () => void;
}

/**
 * حقن للاختبار فقط: توفّر المكوّنان (`NativeAdFrame` و`ReelAdSlide`) هذه
 * القدرة ليختبرا فعلياً مع مدير Native Feed وهمي ودوال حجز/تأكيد معدودة،
 * بلا Capacitor ولا إضافة AdMob ولا شبكة. غيابها = السلوك الإنتاجي كما هو
 * تماماً (Capacitor + @capacitor-community/admob + دوال الحجز الخادمية).
 */
export interface NativeAdRuntime {
  platform?: () => NativePlatform | null;
  unitId?: (placement: AdPlacement, platform: NativePlatform) => string;
  consent?: () => Promise<boolean>;
  reserve?: (placement: AdPlacement) => Promise<NativeFeedReservation>;
  confirm?: () => Promise<boolean>;
  cancel?: () => Promise<boolean>;
  acquireManager?: (input: {
    placement: AdPlacement;
    unitId: string;
    /** خيارات إنشاء تُمرَّر إلى `NativeAdFeed.create` (لقطة Android وغيرها). */
    createOptions?: { androidScrollSnapshot?: boolean };
  }) => Promise<NativeAdManagerAcquisition | null>;
}
