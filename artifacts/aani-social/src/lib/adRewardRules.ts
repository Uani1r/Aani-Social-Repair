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
 * ترتيب تهيئة AdMob والموافقة قبل أي إعلان (وفق وثائق الإضافة المثبَّتة
 * `@capacitor-community/admob@8.5.1`: التهيئة أولاً، ثم معلومات الموافقة، ثم
 * النموذج عند توفره، ثم `canRequestAds`، ثم ATT على iOS وحده).
 *
 * - التهيئة أولاً: واجهات الموافقة في الإضافة تتطلب SDK مهيأً، وهي نفسها
 *   التهيئة المطلوبة قبل إنشاء Native Feed أو تحميل أي إعلان.
 * - النموذج يُعرض فقط عند `isConsentFormAvailable`، ثم تُعاد قراءة المعلومات.
 * - `canRequestAds !== true` = لا إعلان (fail-closed)، ولا يُطلب ATT بعده.
 * - ATT يُطلب على iOS فقط، وبحالة `notDetermined` وحدها: لا تكرار ولا تجاوز
 *   للخصوصية. فشل ATT لا يمنع الإعلان غير المخصص إذا سمحت UMP.
 * - أي فشل في التهيئة/الموافقة يعيد `canRequestAds: false`.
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

export interface AdConsentFlowResult {
  canRequestAds: boolean;
  consentFormShown: boolean;
  trackingRequested: boolean;
}

export async function runAdConsentFlow(
  steps: AdConsentFlowSteps,
): Promise<AdConsentFlowResult> {
  const stopped: AdConsentFlowResult = {
    canRequestAds: false,
    consentFormShown: false,
    trackingRequested: false,
  };

  // 1) التهيئة: شرط وثائق الإضافة قبل واجهات الموافقة وقبل أي إعلان.
  try {
    await steps.initialize();
  } catch {
    return stopped;
  }

  // 2) معلومات الموافقة.
  let info: AdConsentSnapshot | null | undefined;
  try {
    info = await steps.requestConsentInfo();
  } catch {
    return stopped;
  }

  // 3) نموذج الموافقة عند توفره، ثم قراءة الحالة بعد النموذج.
  let consentFormShown = false;
  if (shouldShowConsentForm(info)) {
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

  // 4) لا إعلان بلا `canRequestAds === true`، ولا ATT قبلها.
  if (!canRequestAdsAfterConsent(info)) {
    return { canRequestAds: false, consentFormShown, trackingRequested: false };
  }

  // 5) ATT على iOS وحده، وبحالة notDetermined وحدها؛ فشله لا يمنع الإعلان.
  let trackingRequested = false;
  if (steps.platform === 'ios') {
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

  return { canRequestAds: true, consentFormShown, trackingRequested };
}
