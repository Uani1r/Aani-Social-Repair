/**
 * أنواع الإعلانات العادية (Feed / Reels / Stories).
 *
 * - المفتاح العام `globalEnabled` يتحكم في الإعلانات العادية فقط، ولا علاقة له
 *   بـ«اكسب مجاناً» ولا بإعلانات المكافأة ولا بمنح العملات.
 * - كل موضع له إعداد مستقل: تشغيل، سقف يومي، عدد العناصر قبل الإعلان، والفاصل
 *   الأدنى بين إعلانين.
 * - أي غياب بيانات أو فشل قراءة = لا إعلان (fail-closed)، ولا بطاقة فارغة.
 */

import type { AdFailureDiagnostic } from './adFailureDiagnostics';

export const AD_PLACEMENTS = ['home_feed', 'reels', 'stories'] as const;

export type AdPlacement = (typeof AD_PLACEMENTS)[number];

export interface AdPlacementSettings {
  placement: AdPlacement;
  /** تشغيل الموضع (يُدمج مع المفتاح العام من الخادم). */
  enabled: boolean;
  /** أقصى عدد إعلانات للمستخدم في اليوم (يوم العراق) — قيمة خادمية. */
  maxPerDay: number;
  /** عدد العناصر العادية قبل إدراج الإعلان الأول. */
  insertAfterItems: number;
  /** أقل فاصل بالعناصر العادية بين إعلانين. */
  minIntervalItems: number;
  /** عدد ما عُرض للمستخدم اليوم في هذا الموضع (من الخادم). */
  usedToday: number;
}

export interface AdsSettings {
  globalEnabled: boolean;
  placements: Record<AdPlacement, AdPlacementSettings>;
}

/** سبب عدم عرض إعلان. لا يعني خطأً في التطبيق ولا يوقف المحتوى العادي. */export type AdNoAdReason =
  | 'global_disabled'
  | 'placement_disabled'
  | 'daily_cap'
  | 'no_provider'
  | 'no_inventory'
  | 'consent'
  | 'cancelled'
  | 'deadline'
  | 'unsupported'
  | 'error';

export type AdResult =
  | {
    kind: 'ad';
    provider: AdProviderName;
    adUnit: string;
    /** إعلان ملء الشاشة (أصلي) انتهى بنفسه: لا تُبقى حاوية ظاهرة بعده. */
    fullscreen?: boolean;
    /** هل بدأ استدعاء عرض SDK الأصلي فعلاً؟ (يميّزه عن الإلغاء قبل بدء العرض). */
    showStarted?: boolean;
    /** هل اكتمل عرض SDK الأصلي فعلاً؟ (ظهور حقيقي بغض النظر عن الإلغاء بعده). */
    showCompleted?: boolean;
    /**
     * وعد الظهور الفعلي (`impressionViewable` في GAM): العرض وحده ليس ظهوراً،
     * ولا يُثبَّت الظهور الخادمي قبله. غيابه يعني أن العرض ظهور (ملء الشاشة).
     *
     * يُحل دائماً بـ`true` عند ظهور فعلي مثبَّت خادمياً، وبـ`false` عند عدم
     * تحققه: انتهاء مهلة `AD_VIEWABLE_TIMEOUT_MS`، أو الإلغاء، أو انتهاء صلاحية
     * الحجز، أو فشل التثبيت. الواجهة تُسقط البطاقة عند `false` فلا تبقى بطاقة
     * إعلان بلا ظهور محتسب، ولا يبقى الحجز معلّقاً.
     */
    viewable?: Promise<boolean>;
  }
  | { kind: 'none'; reason: AdNoAdReason; diagnostic?: AdFailureDiagnostic };

export type AdProviderName = 'gam' | 'admob';

/**
 * صيغة الإعلان المطلوبة للموضع: التدفق والريلز Native عبر NativeAdFeed (شريحة
 * الريلز داخل التسلسل العمودي، لا ملء الشاشة فوقه)، والقصص Interstitial ملء
 * الشاشة (أو صيغة عمودية رسمية للويب).
 */
export type AdFormat = 'banner' | 'native' | 'interstitial' | 'rewarded';

/**
 * واجهة مزوّد الإعلانات الموحدة: تنفيذ الويب وAdMob الأصلي منفصلان تماماً،
 * ولا يُحمَّل أي منهما على المنصة الأخرى.
 */
export interface AdProvider {
  readonly name: AdProviderName;
  /** هل يملك المزوّد وحدة إعلان صالحة لهذا الموضع؟ (بلا وحدة لا طلب إطلاقاً) */
  hasUnitFor(placement: AdPlacement): boolean;
  /**
   * يعرض إعلاناً للموضع: في الحاوية (ويب/عنصر داخل التدفق)، أو ملء الشاشة
   * (أصلي). يعيد `none` عند أي فشل، ولا يعرض نجاحاً وهمياً.
   *
   * `signal` إلغاء الطلب: مزوّد الأجهزة يفحصه بعد الموافقة وبعد تحضير
   * الإعلان وقبل بدء العرض، فلا يبدأ عرض لطلب أُلغي (ويعيد `cancelled`).
   */
  show(
    placement: AdPlacement,
    container: HTMLElement | null,
    signal?: AbortSignal,
  ): Promise<AdResult>;
}


/**
 * مهلة الحجز في الخادم: دقيقتان (`aani_ads_reserve_impression`). بعدها لا
 * يُثبَّت ظهور، ويُحرَّر الحجز أو ينتهي في الخادم.
 */
export const AD_RESERVATION_TTL_MS = 2 * 60 * 1000;

/**
 * مهلة انتظار الظهور الفعلي (`impressionViewable`): مستقلة تماماً عن مهلة
 * تحميل الإعلان (`RENDER_TIMEOUT_MS`). بعدها لا تثبيت ويُحرَّر الحجز.
 */
export const AD_VIEWABLE_TIMEOUT_MS = 10 * 1000;


/** أسباب «لا إعلان» المعروفة (مصدر تحقق واحد لأي سبب قادم من طبقة أخرى). */
const AD_NO_AD_REASONS: ReadonlySet<string> = new Set<string>([
  'global_disabled',
  'placement_disabled',
  'daily_cap',
  'no_provider',
  'no_inventory',
  'consent',
  'cancelled',
  'deadline',
  'unsupported',
  'error',
]);

/**
 * يضيّق سبب «لا إعلان» القادم من طبقة أخرى (مزود/مدير) إلى نوعه المعروف.
 *
 * السبب: `NativeFeedReservation.reason` نص حر من الإضافة، ونقله كما هو إلى
 * `AdResult` يكسر النوع ويُدخل سبباً غير معروف إلى التشخيص. أي سبب غير معروف
 * يصبح `error` (fail-closed) بلا `any` ولا تحويل أعمى.
 */
export function adNoAdReason(value: unknown): AdNoAdReason {
  if (typeof value === 'string' && AD_NO_AD_REASONS.has(value)) {
    return value as AdNoAdReason;
  }
  return 'error';
}
