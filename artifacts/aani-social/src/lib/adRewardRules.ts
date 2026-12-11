/**
 * قواعد مكافأة الإعلان — وحدة نقية بلا شبكة وبلا قاعدة (قابلة للاختبار).
 *
 * المبدأ: لا نجاح من callback العميل. النجاح يُعرض فقط بعد أن يقرأ العميل
 * صف مطالبة مؤكَّداً من الخادم (RLS لصاحبه) بقيمة 5 بالضبط. أي شيء آخر
 * (غياب الصف، قيمة مختلفة، خطأ قراءة) ليس نجاحاً ولا يُضاف رصيد محلياً.
 */

/** المكافأة الثابتة: 5 عملات مجانية إلى free_balance فقط. */
export const AD_REWARD_AMOUNT = 5;

/**
 * اسم دالة Edge التي تُنشئ جلسة المكافأة (لا وحدة إعلان ولا مفتاح هنا).
 * ثابت نقي في هذا الملف ليُستخدم من مساري التطبيق والويب بلا استيراد عميل.
 */
export const AD_REWARD_SESSION_FUNCTION = 'ad-reward-session';

export const AD_REWARD_MESSAGES = {
  disabled: "خدمة الربح المجاني غير متاحة حالياً.",
  unavailable: "خدمة الإعلان غير متوفرة الآن. حاول لاحقاً.",
  consent: "لم تُمنح موافقة الإعلانات بعد. اضبط خيارات الخصوصية ثم حاول.",
  failed: "تعذّر تحميل الإعلان. لم تُضف أي عملات.",
  dismissed: "لم يكتمل الإعلان. لم تُضف أي عملات.",
  pending: "لم يصل تأكيد الخادم بعد. لا تُضاف عملات قبل التأكيد.",
  unauthenticated: "يجب تسجيل الدخول للمشاركة.",
} as const;

export type AdRewardOutcome =
  | { kind: "success"; reward: number }
  | { kind: "pending" }
  | { kind: "unavailable" }
  | { kind: "disabled" }
  | { kind: "consent" }
  | { kind: "failed" }
  | { kind: "dismissed" }
  | { kind: "unauthenticated" };

export type AdRewardMessage = {
  message: string;
  tone: "success" | "info" | "error";
};

/** نص الرسالة ونبرتها من نتيجة المسار — لا نص نجاح بلا تأكيد خادم. */
export function describeAdRewardOutcome(outcome: AdRewardOutcome): AdRewardMessage {
  switch (outcome.kind) {
    case "success":
      return {
        message: `حصلت على ${outcome.reward} عملات مجانية بعد تأكيد الخادم.`,
        tone: "success",
      };
    case "pending":
      return { message: AD_REWARD_MESSAGES.pending, tone: "info" };
    case "unavailable":
      return { message: AD_REWARD_MESSAGES.unavailable, tone: "info" };
    case "disabled":
      return { message: AD_REWARD_MESSAGES.disabled, tone: "info" };
    case "consent":
      return { message: AD_REWARD_MESSAGES.consent, tone: "info" };
    case "unauthenticated":
      return { message: AD_REWARD_MESSAGES.unauthenticated, tone: "error" };
    case "dismissed":
      return { message: AD_REWARD_MESSAGES.dismissed, tone: "info" };
    default:
      return { message: AD_REWARD_MESSAGES.failed, tone: "error" };
  }
}

/** جلسة إعلان كما يعيدها الخادم: تُقبل فقط بحقولها الكاملة. */
export type AdRewardSession = {
  sessionId: string;
  adUnitId: string;
  customData: string;
  rewardAmount: number;
};

/**
 * يقرأ ردّ دالة الجلسة. أي حقل ناقص أو قيمة مكافأة غير 5 → null
 * (لا يُعاد استخدام جسم ناقص لتشغيل إعلان).
 */
export function parseAdRewardSession(payload: unknown): AdRewardSession | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  if (record.ok !== true) return null;
  const sessionId = typeof record.session_id === "string" ? record.session_id : "";
  const adUnitId = typeof record.ad_unit_id === "string" ? record.ad_unit_id : "";
  const customData = typeof record.custom_data === "string" ? record.custom_data : "";
  const rewardAmount = record.reward_amount;
  if (!sessionId || !adUnitId || !customData) return null;
  if (rewardAmount !== AD_REWARD_AMOUNT) return null;
  return { sessionId, adUnitId, customData, rewardAmount };
}

/** قراءة صف المطالبة: ناجحة فقط بحالة granted وبقيمة 5 بالضبط. */
export function interpretAdRewardClaim(row: unknown): AdRewardOutcome {
  if (!row || typeof row !== "object") return { kind: "pending" };
  const record = row as Record<string, unknown>;
  if (record.status !== "granted") return { kind: "pending" };
  if (record.reward_amount !== AD_REWARD_AMOUNT) return { kind: "pending" };
  return { kind: "success", reward: AD_REWARD_AMOUNT };
}

export type AdRewardClaimReader = () => Promise<AdRewardOutcome>;

/** صورة معلومات الموافقة كما تعيدها UMP (الحقول اختيارية دفاعياً). */
export type AdConsentSnapshot = {
  canRequestAds?: boolean;
  isConsentFormAvailable?: boolean;
  privacyOptionsRequirementStatus?: string;
  /** `ConsentStatus` كما تعيده UMP: UNKNOWN أو REQUIRED أو NOT_REQUIRED أو OBTAINED. */
  status?: string;
};

/** هل يُعرض نموذج الموافقة؟ فقط عندما تعلن UMP توفّره. */
export function shouldShowConsentForm(info: AdConsentSnapshot | null | undefined): boolean {
  return info?.isConsentFormAvailable === true;
}

/**
 * هل يُسمح بطلب إعلان؟ فقط بـ`canRequestAds === true` صريحة من UMP.
 * غياب الحقل أو فشل القراءة = لا إعلان (fail-closed).
 */
export function canRequestAdsAfterConsent(
  info: AdConsentSnapshot | null | undefined,
): boolean {
  return info?.canRequestAds === true;
}

/** حالة الموافقة كما تعيدها UMP (ConsentStatus)، أو `unknown` بلا قراءة صالحة. */
export type AdConsentStatus = 'unknown' | 'required' | 'not_required' | 'obtained';

export function readAdConsentStatus(
  info: AdConsentSnapshot | null | undefined,
): AdConsentStatus {
  const raw = typeof info?.status === 'string' ? info.status.trim().toUpperCase() : '';
  if (raw === 'OBTAINED') return 'obtained';
  if (raw === 'NOT_REQUIRED') return 'not_required';
  if (raw === 'REQUIRED') return 'required';
  return 'unknown';
}

/**
 * قرار الموافقة قبل أي طلب إعلان: `granted` يسمح بالطلب، و`required` يمنعه
 * حتى يكتمل مسار الموافقة، و`denied` رفض صريح بعد نموذج عُرض، و`failed` فشل
 * مؤقت يُعاد ولا يُحفظ رفضاً.
 */
export type AdConsentDecision = 'granted' | 'required' | 'denied' | 'failed';

/**
 * قرار الموافقة على Android: حالة UMP هي الحاكم لا `canRequestAds` وحدها.
 *
 * - `OBTAINED` أو `NOT_REQUIRED` أو `canRequestAds === true` → `granted`:
 *   المستخدم غير مطالب بنموذج في منطقته، فغياب النموذج ليس رفضاً ولا يمنع
 *   الإعلان (كان `canRequestAds` وحدها تُمنع في منطقة لا تتطلب موافقة).
 * - `REQUIRED` بعد نموذج عُرض → `denied` (رفض صريح يُحفظ).
 * - `REQUIRED` بلا نموذج عُرض: `required` إن كان النموذج متاحاً (يُعرض أولاً)،
 *   و`failed` إن لم يكن متاحاً (فشل مؤقت يُعاد).
 * - `UNKNOWN` أو بلا حالة → `failed`.
 */
export function adConsentDecision(
  info: AdConsentSnapshot | null | undefined,
  consentFormShown: boolean,
): AdConsentDecision {
  if (canRequestAdsAfterConsent(info)) return 'granted';
  const status = readAdConsentStatus(info);
  if (status === 'obtained' || status === 'not_required') return 'granted';
  if (status === 'required') {
    if (consentFormShown) return 'denied';
    return info?.isConsentFormAvailable === true ? 'required' : 'failed';
  }
  return 'failed';
}

/**
 * قرار الموافقة بحسب المنصة.
 *
 * - Android: `adConsentDecision` (حالة UMP تحكم، وNOT_REQUIRED تسمح).
 * - iOS والويب: سلوكهما السابق تماماً — `canRequestAds === true` وحدها، والرفض
 *   لا يُعلَن إلا بعد نموذج عُرض، وما عداه فشل مؤقت.
 */
export function consentDecision(
  platform: string,
  info: AdConsentSnapshot | null | undefined,
  consentFormShown: boolean,
): AdConsentDecision {
  if (platform === 'android') return adConsentDecision(info, consentFormShown);
  if (canRequestAdsAfterConsent(info)) return 'granted';
  return consentFormShown ? 'denied' : 'failed';
}

/** هل يجب إظهار مدخل خيارات الخصوصية؟ (UMP: required) */
export function isPrivacyOptionsRequired(
  info: AdConsentSnapshot | null | undefined,
): boolean {
  return info?.privacyOptionsRequirementStatus === "required";
}

/**
 * ATT على iOS: يُطلب فقط في حالة `notDetermined`.
 * رفض التتبع لا يمنع الإعلان غير المخصص، ولذلك لا يُعدّ شرطاً هنا.
 */
export function shouldRequestTracking(status: string | null | undefined): boolean {
  return status === "notDetermined";
}

/**
 * انتظار تأكيد الخادم بعد إغلاق الإعلان: قراءة متكررة بمهلة محدودة.
 * الإعلان المغلق ليس دليلاً؛ إن لم يصل صف مؤكَّد فالنتيجة pending بلا منح.
 */
export async function waitForConfirmedReward(input: {
  read: AdRewardClaimReader;
  wait: (ms: number) => Promise<void>;
  attempts: number;
  intervalMs: number;
}): Promise<AdRewardOutcome> {
  for (let attempt = 0; attempt < input.attempts; attempt += 1) {
    const outcome = await input.read();
    if (outcome.kind === "success") return outcome;
    if (attempt < input.attempts - 1) {
      await input.wait(input.intervalMs);
    }
  }
  return { kind: "pending" };
}


/**
 * ترويسة المنصة الصريحة.
 *
 * السبب: الـUser-Agent وحده لا يميّز Safari على iPhone عن تطبيق iOS الأصلي، ولا
 * Chrome على Android عن تطبيق Android الأصلي. لذلك يُرسل العميل منصته صريحة
 * (من `Capacitor.getPlatform()`)، والخادم يتحقق من توافقها مع الـUser-Agent
 * ويرفض أي تعارض. لا يختار العميل وحدة الإعلان ولا قيمتها ولا هوية المستخدم.
 */
export const AD_REWARD_PLATFORM_HEADER = 'x-aani-ad-platform';

/**
 * ترويسة المنصة لقيمة `Capacitor.getPlatform()`؛ غير المعروفة تعيد null فلا
 * يُرسل طلب جلسة بلا منصة موثوقة.
 */
export function adRewardPlatformHeaders(
  platform: string,
): Record<string, string> | null {
  const value = typeof platform === 'string' ? platform.trim().toLowerCase() : '';
  if (value !== 'ios' && value !== 'android' && value !== 'web') return null;
  return { [AD_REWARD_PLATFORM_HEADER]: value };
}


/**
 * ترتيب الموافقة والتهيئة قبل أي إعلان — وفق `docs/consent.md` في
 * `@capacitor-community/admob@8.5.1` (v8.5.1): المعلومات ثم النموذج ثم
 * `canRequestAds` ثم التهيئة مرة واحدة، ثم ATT على iOS وحده.
 *
 * 1. `requestConsentInfo()` عند بدء دورة الموافقة (قبل أي تهيئة).
 * 2. `showConsentForm()` فقط عند `isConsentFormAvailable`.
 * 3. إعادة قراءة معلومات الموافقة بعد النموذج.
 * 4. `canRequestAds === true` صريحة، وإلا لا تهيئة ولا إعلان (fail-closed).
 * 5. `initialize()` مرة واحدة بعد الموافقة وقبل تحميل أي إعلان.
 * 6. ATT على iOS فقط، وبحالة `notDetermined`، وفقط إن لم يُعرض نموذج UMP
 *    (رسائل IDFA في UMP تتولى المطالبة، فلا مطالبتان). فشل ATT لا يمنح
 *    موافقة ولا يمنع الإعلان غير المخصص إذا سمحت UMP.
 * - أي فشل في المعلومات/النموذج/إعادة القراءة/التهيئة = `canRequestAds: false`.
 */
export interface AdConsentFlowSteps {
  /** منصة Capacitor: `ios` | `android` | `web`. */
  platform: string;
  initialize: () => Promise<void>;
  requestConsentInfo: () => Promise<AdConsentSnapshot | null | undefined>;
  showConsentForm: () => Promise<void>;
  getConsentInfo: () => Promise<AdConsentSnapshot | null | undefined>;
  /** حالة ATT الحالية (iOS فقط تُقرأ). */
  trackingStatus: () => Promise<string>;
  requestTracking: () => Promise<void>;
}

/**
 * نتيجة الموافقة: `granted` منح صريح، و`denied` رفض صريح أعلنته UMP،
 * و`failed` فشل مؤقت (طلب المعلومات أو النموذج أو إعادة القراءة أو التهيئة).
 * التمييز ضروري: الفشل المؤقت لا يُحفظ رفضاً دائماً فتُعاد المحاولة.
 */
export type AdConsentOutcome = 'granted' | 'denied' | 'failed';

export interface AdConsentFlowResult {
  canRequestAds: boolean;
  consentFormShown: boolean;
  trackingRequested: boolean;
  outcome: AdConsentOutcome;
}

export async function runAdConsentFlow(
  steps: AdConsentFlowSteps,
): Promise<AdConsentFlowResult> {
  const stopped: AdConsentFlowResult = {
    canRequestAds: false,
    consentFormShown: false,
    trackingRequested: false,
    outcome: 'failed',
  };

  // 1) معلومات الموافقة أولاً: قبل التهيئة وقبل أي إعلان.
  let info: AdConsentSnapshot | null | undefined;
  try {
    info = await steps.requestConsentInfo();
  } catch {
    return stopped;
  }

  // 2) النموذج عند توفره، ثم 3) إعادة القراءة بعده — كلها قبل التهيئة.
  // على Android لا يُعرض النموذج إذا كانت UMP تسمح بلا موافقة (`NOT_REQUIRED`)،
  // فلا نموذج بلا سبب ولا رفض من غيابه. iOS والويب كما كانا.
  let consentFormShown = false;
  const formNeeded = shouldShowConsentForm(info)
    && consentDecision(steps.platform, info, false) !== 'granted';
  if (formNeeded) {
    try {
      await steps.showConsentForm();
      consentFormShown = true;
    } catch {
      return stopped;
    }
    try {
      info = await steps.getConsentInfo();
    } catch {
      return stopped;
    }
  }

  // 4) قرار الموافقة: على Android حالة UMP هي الحاكم، فـ`NOT_REQUIRED` تسمح
  // بطلب الإعلان بلا نموذج، و`REQUIRED` لا تسمح قبل اكتمال مسار الموافقة.
  // وعلى iOS والويب `canRequestAds` وحدها كما كانت. والرفض لا يُحفظ إلا بعد
  // نموذج عُرض، وما سواه فشل مؤقت يُعاد ولا يُحفظ.
  const decision = consentDecision(steps.platform, info, consentFormShown);
  if (decision !== 'granted') {
    return {
      canRequestAds: false,
      consentFormShown,
      trackingRequested: false,
      outcome: decision === 'denied' ? 'denied' : 'failed',
    };
  }

  // 5) التهيئة مرة واحدة بعد الموافقة: فشلها يمنع تحميل أي إعلان، وهو فشل
  // مؤقت لا رفض، فتُعاد المحاولة في الطلب التالي.
  try {
    await steps.initialize();
  } catch {
    return {
      canRequestAds: false,
      consentFormShown,
      trackingRequested: false,
      outcome: 'failed',
    };
  }

  // 6) ATT على iOS وحده، وبحالة notDetermined، وبلا مطالبة ثانية بعد UMP.
  let trackingRequested = false;
  if (steps.platform === 'ios' && !consentFormShown) {
    let status = '';
    try {
      status = await steps.trackingStatus();
    } catch {
      status = '';
    }
    if (shouldRequestTracking(status)) {
      try {
        await steps.requestTracking();
        trackingRequested = true;
      } catch {
        trackingRequested = false;
      }
    }
  }

  return {
    canRequestAds: true,
    consentFormShown,
    trackingRequested,
    outcome: 'granted',
  };
}

/**
 * تهيئة مشتركة واحدة: أول نداء ينشئ الوعد، والنداءات المتزامنة تنتظره،
 * وفشل التهيئة يُزيل الوعد فتُعاد المحاولة. فبلا تهيئة متكررة أو متزامنة.
 */
export function createSharedInitializer(
  initialize: () => Promise<void>,
): () => Promise<void> {
  let pending: Promise<void> | null = null;
  return () => {
    if (!pending) {
      pending = initialize().catch((error) => {
        pending = null;
        throw error;
      });
    }
    return pending;
  };
}


/**
 * هل تُقرأ موافقة هذا المسار ببوّابة Android؟
 *
 * `true` لـAndroid وحده: حفظ القرار الصريح، وإعادة المحاولة بعد الفشل المؤقت،
 * وإعادة الضبط بعد خيارات الخصوصية. وiOS والويب `false`: يبقى سلوكهما السابق
 * (وعد واحد مشترك يُحفظ حتى الفشل، وبلا إعادة ضبط) كما هو بلا تغيير.
 */
export function usesAndroidConsentGate(platform: string): boolean {
  return platform === 'android';
}

/** قراءة موافقة واحدة: منح صريح، أو رفض صريح، أو فشل مؤقت (لا قرار). */
export type ConsentRead = 'granted' | 'denied' | 'failed';

export interface SharedConsentGate {
  /** الموافقة الحالية؛ قراءة واحدة مشتركة لكل المحاولات المتزامنة. */
  ensure: () => Promise<boolean>;
  /** مسح القرار المحفوظ (بعد نموذج خيارات الخصوصية وحده). */
  reset: () => void;
}

export interface SharedConsentGateOptions {
  /**
   * حفظ الفشل المؤقت كرفض محفوظ — سلوك iOS والويب السابق. الافتراضي `false`
   * (Android): الفشل لا يُحفظ فتُعاد المحاولة في الطلب التالي.
   */
  keepFailureAsDenial?: boolean;
}

/**
 * بوّابة موافقة مشتركة بين كل مسارات الإعلان في الجلسة (Feed وReels وStories
 * وبانر الشعبية و«اكسب مجاناً»): تُقرأ الموافقة مرة واحدة لا مرة لكل إعلان.
 *
 * - نداء جارٍ: النداءات المتزامنة تنتظره، فلا نموذجان أو قراءتان متوازيتان.
 * - منح صريح يُحفظ فلا سؤال UMP قبل كل إعلان، ورفض صريح يُحفظ أيضاً فلا
 *   يُعاد عرض النموذج على كل طلب.
 * - فشل مؤقت (معلومات/نموذج/إعادة قراءة/تهيئة) لا يُحفظ رفضاً دائماً:
 *   الطلب التالي يعيد المحاولة (`keepFailureAsDenial` يحفظه لسلوك iOS السابق).
 * - `reset` بعد خيارات الخصوصية يُبطل القرار **وأي قراءة معلّقة**: قراءة بدأت
 *   قبله لا تُخزَّن نتيجتها بعده، فقراءة جديدة وحدها تقرر.
 */
export function createSharedConsentGate(
  run: () => Promise<ConsentRead>,
  options: SharedConsentGateOptions = {},
): SharedConsentGate {
  /** القرار المحفوظ: `null` تعني لا قرار صريح بعد. */
  let decision: boolean | null = null;
  /** القراءة الجارية: كل نداء متزامن يشاركها. */
  let pending: Promise<boolean> | null = null;
  /** رمز القراءة الجارية: قراءة بدأت قبل `reset` لا تُنهي قراءة أحدث. */
  let pendingToken: object | null = null;
  /** رقم إعادة الضبط: قراءة من جيل سابق لا تُخزَّن نتيجتها. */
  let generation = 0;

  return {
    ensure(): Promise<boolean> {
      if (decision !== null) return Promise.resolve(decision);
      if (pending) return pending;
      const token = {};
      const startedAt = generation;
      pendingToken = token;
      const attempt = (async (): Promise<boolean> => {
        let read: ConsentRead = 'failed';
        try {
          read = await run();
        } catch {
          // فشل القراءة نفسها ليس قراراً.
          read = 'failed';
        }
        // قراءة انتهت بعد `reset`: لا تُنهي قراءة أحدث ولا تُخزِّن قراراً.
        if (pendingToken === token) {
          pending = null;
          pendingToken = null;
        }
        const settled = read !== 'failed' || options.keepFailureAsDenial === true;
        if (settled && startedAt === generation) decision = read === 'granted';
        return read === 'granted';
      })();
      pending = attempt;
      return attempt;
    },
    reset(): void {
      generation += 1;
      decision = null;
      // القراءة المعلّقة تُترك بلا أثر: لا تحجب قراءة جديدة ولا تُخزَّن نتيجتها.
      pending = null;
      pendingToken = null;
    },
  };
}
