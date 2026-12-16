/**
 * إعلان نافذة وسم الشعبية — Native حقيقي على Android وحده.
 *
 * - الوحدة وحدة Native، لا Banner: وحدة Banner القديمة لهذا الموضع لا تُطلب فيه
 *   أبداً (ولا معرّفها في المصدر).
 * - متغير البناء العام نفسه: `VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER`، وقيمته
 *   من السكربت وحده: معرّف Google الاختباري في بناء APK Debug، ووحدة Native
 *   الإنتاجية (وحدة Feed الأصلية) في إصدار الإنتاج. لا معرّف إنتاج ولا اختباري
 *   في هذا الملف، وكل سكربت يرفض وحدة الآخر قبل البناء.
 * - بلا قيمة = لا إعلان وبلا مكان محجوز (لا إعلان وهمي ولا مساحة فارغة).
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

/** متغير البناء العام لوحدة بانر الشعبية (توافق Android القديم — لا يُقرأ لـiOS). */
export const POPULARITY_BANNER_UNIT_ENV = 'VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER';

/** وحدة Android لهذا الموضع (Native — Small). */
export const POPULARITY_BANNER_ANDROID_UNIT_ENV = 'VITE_ADS_ANDROID_UNIT_POPULARITY_BANNER';

/** وحدة iOS المستقلة لهذا الموضع (Native — Small): لا تُستخدم وحدة Android عليها. */
export const POPULARITY_BANNER_IOS_UNIT_ENV = 'VITE_ADS_IOS_UNIT_POPULARITY_BANNER';

/**
 * وحدة ويب (GAM) لهذا الموضع: تُعرض بـGPT في المتصفح داخل الحاوية، لا
 * NativeAdFeed (الإضافة لا تدعم المتصفح). تحتاج أيضاً VITE_ADS_WEB_NETWORK_CODE،
 * وغياب أي منهما = no_provider بلا طلب ولا مساحة وهمية.
 */
export const POPULARITY_BANNER_WEB_UNIT_ENV = 'VITE_ADS_WEB_UNIT_POPULARITY_BANNER';

/** المنصات التي يعرض عليها إعلان AdMob الأصلية: Android وiOS (الويب له مسار GAM). */
export const POPULARITY_BANNER_PLATFORMS: readonly string[] = ['android', 'ios'];

/**
 * وحدة الإنتاج لهذا الموضع: وحدة Feed الأصلية نفسها (Native) وليست Banner.
 * القيمة نفسها تُمرّرها بيئة بناء الإصدار (`android-release.yml`)، ولا تُكتب
 * هنا: لا معرّف إنتاج ولا اختباري في الكود، فتبقى كل حزمة نظيفة من وحدة الآخر.
 */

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
 * وحدة هذا الموضع لمنصتها وحدها: Android تقرأ `VITE_ADS_ANDROID_UNIT_*` ثم
 * التوافق القديم (Android وحده)، وiOS تقرأ `VITE_ADS_IOS_UNIT_*` وحدها ولا
 * تقرأ وحدة Android أو القديم أبداً، والويب يقرأ وحدة GAM الخاصة به وحدها.
 * معرّف منصة لا يُستخدم على منصة أخرى، وغيابها = no_provider عليها وحدها.
 */
export function readPopularityBannerUnitFor(
  platform: string,
  env: Record<string, unknown> = (import.meta as unknown as { env?: Record<string, unknown> }).env ?? {},
): string {
  if (platform === 'android') {
    return readPopularityBannerUnit(env[POPULARITY_BANNER_ANDROID_UNIT_ENV])
      || readPopularityBannerUnit(env[POPULARITY_BANNER_UNIT_ENV]);
  }
  if (platform === 'ios') {
    return readPopularityBannerUnit(env[POPULARITY_BANNER_IOS_UNIT_ENV]);
  }
  if (platform === 'web') {
    return readPopularityBannerUnit(env[POPULARITY_BANNER_WEB_UNIT_ENV]);
  }
  return '';
}

/**
 * وحدة إعلان النافذة: قيمة بناء واحدة، يمرّرها السكربت المناسب وحده —
 * معرّف Google الاختباري في بناء APK Debug، ووحدة Native الإنتاجية في إصدار
 * الإنتاج. كل سكربت يتحقق من وحدته قبل البناء ويرفض غيرها، فلا وحدة إنتاج في
 * Debug ولا معرّف اختباري في Release، ولا معرّف Banner في أي منهما.
 */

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
