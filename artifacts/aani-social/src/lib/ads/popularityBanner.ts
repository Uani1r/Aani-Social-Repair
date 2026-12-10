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
 *
 * دورة الحياة في المتحكّم (لا في الخطّاف):
 *   idle ──present──► presenting ──show──► presented ──dismiss──► idle
 *                          └──dismiss (أثناء الموافقة أو العرض)──► idle
 * الإغلاق يُبطل المحاولة الجارية (لا عرض بعد إغلاق النافذة)، ولا يقع
 * `remove` إلا لبانر قد يكون موجوداً فعلاً: إغلاق ثانٍ بلا بانر لا يفعل شيئاً.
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

/**
 * نتيجة محاولة واحدة، أو `shown` عند نجاح العرض.
 *
 * `dismissed` تعني أن النافذة أُغلقت (أو أُزيل المكوّن) أثناء المحاولة:
 * الموافقة أو العرض لم يُكمل، فلا بانر بعد الإغلاق ولا مساحة محجوزة.
 */
export type PopularityBannerOutcome =
  | 'shown'
  | 'dismissed'
  | PopularityBannerSkipReason
  | 'already_presented';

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
   * يعرض البانر مرة واحدة لكل فتح. الاستدعاء المتزامن أو الثاني أثناء العرض
   * لا يطلب بانراً ثانياً (`already_presented`)، وفشل العرض يزيل أي بقايا
   * ويعيد `error`، والإغلاق أثناء المحاولة يعيد `dismissed` بلا عرض.
   */
  present: (unit: string) => Promise<PopularityBannerOutcome>;
  /**
   * يزيل البانر: إغلاق النافذة أو إزالة المكوّن. إغلاق ثانٍ لا ينفّذ إزالة
   * أخرى، والمحاولة الجارية تُبطل فلا يظهر بانر بعد الإغلاق.
   */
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
  /** المحاولة الجارية أو البانر المعروض أو لا شيء. */
  let state: 'idle' | 'presenting' | 'presented' = 'idle';
  /** كل إغلاق يزيد الرقم فيُبطل محاولة جارية (لا عرض بعد الإغلاق). */
  let generation = 0;
  /** هل قد يكون لدى المزوّد بانر يجب إزالته؟ (يُعلَّم قبل show وحده) */
  let providerBanner = false;

  /** إزالة واحدة فقط لكل بانر قد يكون موجوداً — لا استدعاء بلا بانر. */
  async function removeProviderBanner(): Promise<void> {
    if (!providerBanner) return;
    providerBanner = false;
    try {
      await api.remove();
    } catch {
      // فشل الإزالة لا يُبقي الحالة «معروضاً»: البانر لن يُعاد طلبه بعد الإغلاق.
    }
  }

  return {
    async present(unit: string): Promise<PopularityBannerOutcome> {
      // محاولة جارية أو بانر معروض: لا طلب ثانٍ (إعادة الرسم أو النداء المتزامن).
      if (state !== 'idle') return 'already_presented';
      if (!readPopularityBannerUnit(unit)) return 'no_provider';
      state = 'presenting';
      const attempt = generation;

      let consented = false;
      try {
        consented = await api.ensureConsent();
      } catch {
        consented = false;
      }
      // أُغلقت النافذة أثناء انتظار الموافقة: لا عرض إطلاقاً.
      if (attempt !== generation) {
        state = 'idle';
        return 'dismissed';
      }
      if (!consented) {
        state = 'idle';
        return 'consent';
      }

      // المزوّد قد ينشئ البانر ثم يفشل: العلامة قبل show لتُزال بقاياه مرة واحدة.
      providerBanner = true;
      let shown = false;
      try {
        shown = await api.show(unit);
      } catch {
        shown = false;
      }
      // أُغلق أثناء العرض: الإغلاق أزال ما أُنشئ، فلا إزالة ثانية ولا عرض بعده.
      if (attempt !== generation) {
        state = 'idle';
        await removeProviderBanner();
        return 'dismissed';
      }
      if (!shown) {
        state = 'idle';
        await removeProviderBanner();
        return 'error';
      }
      state = 'presented';
      return 'shown';
    },

    async dismiss(): Promise<boolean> {
      const wasPresented = state === 'presented';
      // لا بانر ولا محاولة: إغلاق زائد لا ينفّذ إزالة عبثية.
      if (!wasPresented && state !== 'presenting' && !providerBanner) return false;
      state = 'idle';
      // يُبطل أي محاولة جارية: لا يظهر بانر بعد إغلاق نافذة الشعبية.
      generation += 1;
      await removeProviderBanner();
      return wasPresented;
    },

    isPresented(): boolean {
      return state === 'presented';
    },
  };
}
