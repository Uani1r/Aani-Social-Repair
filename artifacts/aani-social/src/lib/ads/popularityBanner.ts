/**
 * إعلان نافذة وسم الشعبية — Native حقيقي على Android وحده.
 *
 * - الوحدة وحدة Native، لا Banner: وحدة Banner القديمة لهذا الموضع لا تُطلب فيه
 *   أبداً (ولا معرّفها في المصدر: القيم المسموحة وحدها أدناه).
 * - متغير البناء العام نفسه: `VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER`، وقيمته
 *   **الإنتاجية** وحدة Feed الأصلية (`ca-app-pub-9250862386959827/8670094712`).
 *   وقيمة بناء الاختبار هي معرّف Google الرسمي للـNative الاختباري، يأتي من
 *   بيئة بنائه (`VITE_AD_TEST_UNITS=true`) ولا ثابتاً هنا — انظر
 *   `popularityBannerUnit`.
 * - بلا قيمة معروفة = لا إعلان وبلا مكان محجوز (لا إعلان وهمي ولا مساحة فارغة).
 * - الموافقة (UMP/ATT) شرط قبل أي طلب، كما في بقية المواضع.
 * - بانر واحد لكل فتح للنافذة: إعادة الرسم لا تُظهر بانراً ثانياً، والإغلاق
 *   يزيله (`removeBanner`) فلا يبقى فوق شاشة أخرى.
 * - هذا الملف نقي بلا SDK وبلا React: قرار الوحدة/المنصة والتحكّم بالعرض هنا،
 *   ورسم الإعلان داخل النافذة في `PopularityAdBanner` (NativeAdFeed — Small).
 *
 * دورة الحياة في المتحكّم (لا في الخطّاف):
 *   idle ──present──► presenting ──show──► presented ──dismiss──► idle
 *                          └──dismiss (أثناء الموافقة أو العرض)──► idle
 *
 * ترتيب عمليات الـSDK: `showBanner` و`removeBanner` لا يتداخلان. كلتاهما
 * تمرّ في **تسلسل واحد**، فالإزالة تُنفَّذ بعد `showBanner` المعلّق نفسه. هذا
 * يمنع السباق الفعلي: `removeBanner` وحدها لا تُلغي طلب `showBanner` معلّقاً،
 * فيمكن أن يكتمل العرض بعد الإزالة ويُبقي البانر ظاهراً بعد إغلاق النافذة.
 * بفضل التسلسل يصير البانر ظاهراً عند اكتمال `show` ثم تُزال فوراً بعده،
 * فالحالة النهائية بعد الإغلاق: لا بانر ظاهر ولا مساحة محجوزة.
 *
 * حالات الإزالة منفصلة عمداً: «قد يوجد بانر» و«إزالة جارية» و«إزالة
 * مؤكَّدة». لا تُمسح حالة «قد يوجد» قبل نجاح `removeBanner` نفسه: فشل الإزالة
 * يُبقي الإعادة ممكنة ولا يُعلن نجاح تنظيف، والعرض التالي يجرّب التنظيف أولاً
 * — فلا عرض جديد فوق بانر قديم.
 */

/** متغير البناء العام لوحدة بانر الشعبية (قيمة عامة لا سرّ). */
export const POPULARITY_BANNER_UNIT_ENV = 'VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER';

/** المنصات التي يُعرض عليها البانر: Android وحده (iOS لا يتغيّر هنا). */
export const POPULARITY_BANNER_PLATFORMS: readonly string[] = ['android'];

/**
 * وحدة الإنتاج لهذا الموضع: وحدة Feed الأصلية نفسها (Native،
 * `ca-app-pub-9250862386959827/8670094712`) — لا معرّف Banner على هذه النافذة.
 */
export const POPULARITY_BANNER_PRODUCTION_UNIT =
  'ca-app-pub-9250862386959827/8670094712';

/**
 * راية بناء الاختبار: `true` في بناء APK Debug وحده، ولا تُضبط في إصدار
 * إنتاجي أبداً (سكربت الإصدار يرفضها، والاختيار هنا لا يقبل غير وحدة الإنتاج
 * في بنائه).
 */
export const POPULARITY_BANNER_TEST_FLAG = 'VITE_AD_TEST_UNITS';

/** هل هذا بناء اختبار صريح (`VITE_AD_TEST_UNITS=true`)؟ */
export function readPopularityBannerTestMode(
  env: Record<string, unknown>,
): boolean {
  const value = env[POPULARITY_BANNER_TEST_FLAG];
  return typeof value === 'string' && value.trim() === 'true';
}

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

/**
 * وحدة إعلان النافذة بحسب **نوع البناء**، لا بحسب القيمة وحدها.
 *
 * - بناء اختبار (`test: true`، من `VITE_AD_TEST_UNITS=true` أو
 *   `import.meta.env.DEV`): تُستخدم القيمة التي يمرّرها بناؤه (معرّف Google
 *   الاختباري)، وسكربت APK Debug يتحقق أنها المعرّف المحدد بالحرف.
 * - بناء إنتاجي: **وحدة الإنتاج وحدها** (`POPULARITY_BANNER_PRODUCTION_UNIT`).
 *   أي قيمة أخرى — معرّف اختبار أو وحدة Banner أو غيرها — تُرفض ولا تُمرَّر إلى
 *   `NativeAdFeed`، فحتى لو غيّرت متغيّرات المستودع القيمة لا يُطلب إلا وحدة
 *   الإنتاج، وبلا قيمة معروفة: لا إعلان ولا مساحة.
 * - معرّف الاختبار ليس ثابتاً في هذه الوحدة: يأتي من بيئة بناء الاختبار وحدها،
 *   فلا يدخل حزمة إصدار إنتاجي إطلاقاً.
 */
export function popularityBannerUnit(input: {
  /** قيمة `VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER` في بيئة البناء. */
  value: unknown;
  /** هل هذا بناء تطوير/اختبار؟ */
  test: boolean;
}): string {
  const unit = readPopularityBannerUnit(input.value);
  if (!unit) return '';
  if (input.test) return unit;
  return unit === POPULARITY_BANNER_PRODUCTION_UNIT ? unit : '';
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

/**
 * تقرير فشل الإزالة — يمرّره الخطّاف من مسار أخطاء المشروع
 * (`pushGlobalError`)، فلا استيراد React ولا سجل الأخطاء في هذا الملف النقي.
 * بلا تقرير يُسجَّل الخطأ في `console.error`: فشل الإزالة لا يُهمَل بصمت.
 */
export type PopularityBannerFailureReport = (input: {
  /** العملية التي فشلت (`AdMob.removeBanner`). */
  target: string;
  error: unknown;
}) => void;

export interface PopularityBannerController {
  /**
   * يعرض البانر مرة واحدة لكل فتح. الاستدعاء المتزامن أو الثاني أثناء العرض
   * لا يطلب بانراً ثانياً (`already_presented`)، وفشل العرض يزيل أي بقايا
   * ويعيد `error`، والإغلاق أثناء المحاولة يعيد `dismissed` بلا عرض.
   */
  present: (unit: string) => Promise<PopularityBannerOutcome>;
  /**
   * يزيل البانر: إغلاق النافذة أو إزالة المكوّن. إغلاق ثانٍ لا ينفّذ إزالة
   * أخرى. ينتهي بعد اكتمال `show` المعلّق وإزالته معاً، فالحالة النهائية:
   * لا بانر ظاهر ولا مساحة محجوزة. فشل الإزالة لا يلغيها: الإزالة تبقى ممكنة
   * في إغلاق لاحق أو قبل العرض التالي.
   */
  dismiss: () => Promise<boolean>;
  /** هل البانر معروض الآن؟ (يمنع الطلب المكرر عند إعادة الرسم) */
  isPresented: () => boolean;
}

/**
 * متحكّم واحد لكل تركيب: لا بانر ثانٍ عند إعادة الرسم، ولا بانر معلّق بعد
 * الإغلاق. كل استثناء من المزوّد يُحوَّل إلى نتيجة لا إلى رمي.
 *
 * الإزالة: «قد يوجد بانر» (`providerBanner`) لا يُمسح قبل نجاح `api.remove`
 * وحده، وفشلها يُبقي الإعادة ممكنة (`removalConfirmed` تبقى false) بلا ادّعاء
 * نجاح تنظيف.
 */
export function createPopularityBannerController(
  api: PopularityBannerApi,
  report?: PopularityBannerFailureReport,
): PopularityBannerController {
  /** المحاولة الجارية أو البانر المعروض أو لا شيء. */
  let state: 'idle' | 'presenting' | 'presented' = 'idle';
  /** كل إغلاق يزيد الرقم فيُبطل محاولة جارية (لا عرض بعد الإغلاق). */
  let generation = 0;
  /**
   * هل قد يكون لدى المزوّد بانر الآن؟ يُعلَّم قبل `show` (قد ينشئه ثم يفشل أو
   * يتأخر) ويُمسح **بعد** نجاح `remove` وحده — فلا إزالة بلا بانر محتمل، ولا
   * إزالة معلنة قبل نجاحها.
   */
  let providerBanner = false;
  /** آخر إزالة اكتملت بنجاح: لا يُعلَن نجاح تنظيف قبل اكتمال `remove`. */
  let removalConfirmed = true;
  /** الإزالة الجارية: كل نداء يشاركها، فلا إزالتان متوازيتان. */
  let removalInFlight: Promise<boolean> | null = null;
  /**
   * تسلسل عمليات الـSDK: `removeBanner` لا يسبق `showBanner` المعلّق أبداً.
   * هذا هو الإصلاح الجوهري: الإزالة تُنفَّذ بعد اكتمال العرض المتأخر، فلا
   * يبقى بانر ظاهراً بعد إغلاق النافذة.
   */
  let sdkQueue: Promise<void> = Promise.resolve();

  /** يضمّ العملية إلى التسلسل: تُنفَّذ بالترتيب وتُكمل حتى بعد فشل سابق. */
  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = sdkQueue.then(task, task);
    sdkQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  /** فشل الإزالة يُبلَّغ في مسار أخطاء المشروع — لا يُهمَل بصمت. */
  function reportRemovalFailure(error: unknown): void {
    try {
      if (report) {
        report({ target: 'AdMob.removeBanner', error });
        return;
      }
      console.error(
        'بانر الشعبية: تعذّرت إزالة البانر — ستُعاد المحاولة في الإغلاق أو الفتح التالي.',
        error,
      );
    } catch {
      // التقرير نفسه لا يُفشل الإزالة ولا التطبيق.
    }
  }

  /**
   * إزالة واحدة لبانر قد يكون موجوداً — في التسلسل بعد أي `show` جارٍ.
   * - بلا بانر محتمل: لا استدعاء إطلاقاً (لا إزالة عبثية) وتُعدّ ناجحة.
   * - إزالة جارية: النداء يشاركها بلا بدء ثانية (لا إزالتان متوازيتان).
   * - الفشل: «قد يوجد بانر» يبقى صحيحاً و«إزالة مؤكَّدة» تبقى false، فيُعاد
   *   في نداء لاحق (إغلاق تالٍ أو قبل العرض التالي) — بلا حلقة إعادة تلقائية.
   */
  function removeProviderBanner(): Promise<boolean> {
    if (removalInFlight) return removalInFlight;
    if (!providerBanner) return Promise.resolve(true);

    const removal = (async (): Promise<boolean> => {
      try {
        await enqueue(() => api.remove());
      } catch (error) {
        // البانر قد يكون ما زال ظاهراً: لا مسح للحالة ولا ادّعاء نجاح.
        removalConfirmed = false;
        reportRemovalFailure(error);
        return false;
      }
      providerBanner = false;
      removalConfirmed = true;
      return true;
    })();
    removalInFlight = removal;
    // بعد الانتهاء تُحرَّر خانة «إزالة جارية» فلا تُشارَك إزالة انتهت.
    const done = (): void => {
      if (removalInFlight === removal) removalInFlight = null;
    };
    void removal.then(done, done);
    return removal;
  }

  return {
    async present(unit: string): Promise<PopularityBannerOutcome> {
      // محاولة جارية أو بانر معروض: لا طلب ثانٍ (إعادة الرسم أو النداء المتزامن).
      if (state !== 'idle') return 'already_presented';
      if (!readPopularityBannerUnit(unit)) return 'no_provider';
      const attempt = generation;
      state = 'presenting';

      // بانر سابق لم تُؤكَّد إزالته (فشلت إزالتها أو الإغلاق لم يكتمل):
      // يُنظَّف أولاً — لا عرض جديد فوق بانر قديم، والإزالة الجارية تُشارَك.
      if (!removalConfirmed) {
        const cleaned = await removeProviderBanner();
        if (attempt !== generation) return 'dismissed';
        if (!cleaned) {
          // لا ادّعاء نجاح تنظيف: الحالة تعود idle والإزالة تبقى قابلة للإعادة.
          state = 'idle';
          return 'error';
        }
      }

      let consented = false;
      try {
        consented = await api.ensureConsent();
      } catch {
        consented = false;
      }
      // أُغلقت النافذة أثناء انتظار الموافقة: لا عرض إطلاقاً (لم يُنشأ شيء بعد).
      if (attempt !== generation) return 'dismissed';
      if (!consented) {
        state = 'idle';
        return 'consent';
      }

      // المزوّد قد ينشئ البانر ثم يفشل أو يتأخر: العلامة قبل show.
      providerBanner = true;
      removalConfirmed = false;
      let shown = false;
      try {
        shown = await enqueue(() => api.show(unit));
      } catch {
        shown = false;
      }
      // أُغلق أثناء العرض: الإغلاق جدول الإزالة بعد show في التسلسل نفسه، فلا
      // نكرّرها هنا ولا نلمس حالة محاولة أحدث بدأت بعد الإغلاق.
      if (attempt !== generation) return 'dismissed';
      if (!shown) {
        state = 'idle';
        // فشل العرض/بقايا المزوّد: إزالة واحدة بعد show في التسلسل.
        await removeProviderBanner();
        return 'error';
      }
      state = 'presented';
      return 'shown';
    },

    async dismiss(): Promise<boolean> {
      const wasPresented = state === 'presented';
      const attemptRunning = state === 'presenting';
      // لا بانر ولا محاولة ولا بانر محتمل: إغلاق زائد لا ينفّذ إزالة عبثية.
      if (!wasPresented && !attemptRunning && !providerBanner) return false;
      state = 'idle';
      // يُبطل المحاولة الجارية: لا show بعد إغلاق نافذة الشعبية.
      generation += 1;
      // الإزالة تُنفَّذ بعد أي show معلّق، فينتهي الإغلاق وحده بحالة نهائية:
      // لا بانر ظاهر ولا مساحة محجوزة له. إن فشلت الإزالة بقيت الحالة
      // «قد يوجد بانر» فهي قابلة للإعادة، ولا يُعلن هنا نجاح تنظيف.
      await removeProviderBanner();
      return wasPresented;
    },

    isPresented(): boolean {
      return state === 'presented';
    },
  };
}

/** مستمع من الإضافة (المقاس/فشل التحميل) — يُزال عند إغلاق النافذة. */
export interface PopularityBannerListener {
  remove: () => Promise<void> | void;
}

export interface PopularityBannerStartInput {
  /** هل النافذة ما زالت مفتوحة؟ يُفحص بعد كل `await` وقبل العرض. */
  isActive: () => boolean;
  /** مستمعو البانر بالترتيب؛ تسجيل كل واحد قد يتأخر. */
  listeners: ReadonlyArray<() => Promise<PopularityBannerListener>>;
  /** يضمّ المستمع المسجَّل إلى قائمة إزالة الإغلاق. */
  keep: (listener: PopularityBannerListener) => void;
  /** عرض البانر — لا يُستدعى بعد إغلاق النافذة. */
  present: () => Promise<PopularityBannerOutcome>;
}

/** إزالة مستمع متأخر بلا رمي: التنظيف لا يفشل الإغلاق ولا التطبيق. */
async function removePopularityBannerListener(
  listener: PopularityBannerListener,
): Promise<void> {
  try {
    await listener.remove();
  } catch {
    // الإزالة لا تفشل التطبيق.
  }
}

/**
 * تسلسل فتح بانر الشعبية: تسجيل المستمعين ثم العرض.
 *
 * - إغلاق النافذة أثناء تسجيل مستمع: المستمع المتأخر يُزال **فوراً** ولا
 *   يُحفظ، ولا يُستدعى `present` بعد الإغلاق (`dismissed`) — فلا بانر يظهر
 *   بعد إغلاق الواجهة ولا مستمع يتسرّب.
 * - إغلاق بين اكتمال التسجيل وقبل العرض: `dismissed` أيضاً بلا عرض.
 * - فشل تسجيل مستمع: يُرمى كما هو، فيُخلّي الخطّاف المساحة المحجوزة.
 */
export async function startPopularityBanner(
  input: PopularityBannerStartInput,
): Promise<PopularityBannerOutcome> {
  for (const register of input.listeners) {
    const listener = await register();
    if (!input.isActive()) {
      // النافذة أُغلقت أثناء التسجيل: لا يُحفظ المتأخر، ويُزال الآن.
      await removePopularityBannerListener(listener);
      return 'dismissed';
    }
    input.keep(listener);
  }
  // أُغلقت النافذة بعد التسجيل وقبل العرض: لا بانر بعد الإغلاق.
  if (!input.isActive()) return 'dismissed';
  return input.present();
}
