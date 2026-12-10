/**
 * بانر الشعبية داخل نافذة وسم الشعبية — Banner حقيقي على Android وحده.
 *
 * - الوحدة وحدة مستقلة بمتغير بناء عام جديد: `VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER`.
 *   بلا قيمة = لا بانر وبلا مكان محجوز (لا إعلان وهمي ولا مساحة فارغة).
 * - الموافقة (UMP/ATT) شرط قبل أي طلب، كما في بقية المواضع.
 * - بانر واحد لكل فتح للنافذة: إعادة الرسم لا تُظهر بانراً ثانياً، والإغلاق
 *   يزيله (`removeBanner`) فلا يبقى فوق شاشة أخرى.
 * - هذا الملف نقي: البانر نفسه يُرسم بواجهة الإضافة في الخطّاف
 *   (`usePopularityBanner`)، فلا SDK ولا React هنا.
 */

/** متغير البناء العام لوحدة بانر الشعبية (قيمة عامة لا سرّ). */
export const POPULARITY_BANNER_UNIT_ENV = 'VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER';

/** المنصات التي يُعرض عليها البانر: Android وحده (iOS لا يتغيّر هنا). */
export const POPULARITY_BANNER_PLATFORMS: readonly string[] = ['android'];

/** سبب عدم عرض البانر — لا يعني خطأً في التطبيق ولا يوقف النافذة. */
export type PopularityBannerSkipReason =
  | 'unsupported'
  | 'no_provider'
  | 'consent'
  | 'duplicate'
  | 'error';

export type PopularityBannerDecision =
  | { show: true; unit: string }
  | { show: false; reason: PopularityBannerSkipReason };

/** نتيجة عرض محاولة واحدة، أو `shown` عند نجاح العرض. */
export type PopularityBannerOutcome = 'shown' | PopularityBannerSkipReason | 'already_presented';

export function readPopularityBannerUnit(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export interface PopularityBannerDecisionInput {
  /** منصة Capacitor الحالية (`android`/`ios`/`web`). */
  platform: string;
  /** قيمة متغير الوحدة في بيئة البناء. */
  unit: unknown;
  /** هل مُنحت الموافقة المطلوبة قبل أي طلب؟ */
  consentGranted: boolean;
}

/**
 * يقرّر البانر قبل أي اتصال بالمزوّد: المنصة ثم الوحدة ثم الموافقة.
 * الترتيب مقصود: غياب الوحدة يُحسم قبل سؤال الموافقة، فلا نافذة موافقة بلا إعلان.
 */
export function popularityBannerDecision(
  input: PopularityBannerDecisionInput,
): PopularityBannerDecision {
  if (!POPULARITY_BANNER_PLATFORMS.includes(input.platform)) {
    return { show: false, reason: 'unsupported' };
  }
  const unit = readPopularityBannerUnit(input.unit);
  if (!unit) return { show: false, reason: 'no_provider' };
  if (!input.consentGranted) return { show: false, reason: 'consent' };
  return { show: true, unit };
}

/** الواجهة التي ينفّذها الخطّاف فعلياً (قابلة للحقن في الاختبار). */
export interface PopularityBannerApi {
  /** يوافق على الإعلانات (UMP/ATT) ويعيد صلاحية الطلب. */
  ensureConsent: () => Promise<boolean>;
  /** يعرض البانر بالوحدة المعطاة؛ false تعني فشلاً بلا رمي إلزامي. */
  show: (unit: string) => Promise<boolean>;
  /** يزيل البانر من الشاشة ويحرّر موارده. */
  remove: () => Promise<void>;
}

export interface PopularityBannerController {
  /**
   * يعرض البانر مرة واحدة لكل فتح. الاستدعاء الثاني لا يطلب بانراً ثانياً
   * (`already_presented`)، وفشل العرض يزيل أي بقايا ويعيد `error`.
   */
  present: (unit: string) => Promise<PopularityBannerOutcome>;
  /** يزيل البانر: إغلاق النافذة أو إزالة المكوّن. يعيد true إن كان معروضاً. */
  dismiss: () => Promise<boolean>;
  /** هل البانر معروض الآن؟ (يمنع الطلب المكرر عند إعادة الرسم) */
  isPresented: () => boolean;
}

/**
 * متحكّم واحد لكل تركيب: لا بانر ثانٍ عند إعادة الرسم، ولا بانر معلّق بعد
 * الإغلاق. كل استثناء من المزوّد يُحوَّل إلى نتيجة لا إلى رمي.
 */
export function createPopularityBannerController(
  api: PopularityBannerApi,
): PopularityBannerController {
  let presented = false;

  return {
    async present(unit: string): Promise<PopularityBannerOutcome> {
      if (presented) return 'already_presented';
      let consented = false;
      try {
        consented = await api.ensureConsent();
      } catch {
        consented = false;
      }
      if (!consented) return 'consent';

      let shown = false;
      try {
        shown = await api.show(unit);
      } catch {
        shown = false;
      }
      if (!shown) {
        // فشل العرض: لا يبقى أثر بانر (حتى لو أنشأ المزوّد شيئاً ثم فشل).
        await this.dismiss();
        return 'error';
      }
      presented = true;
      return 'shown';
    },

    async dismiss(): Promise<boolean> {
      const wasPresented = presented;
      presented = false;
      try {
        await api.remove();
      } catch {
        // فشل الإزالة لا يُبقي الحالة «معروضاً»: البانر لن يُعاد طلبه بعد الإغلاق.
        return wasPresented;
      }
      return wasPresented;
    },

    isPresented(): boolean {
      return presented;
    },
  };
}
