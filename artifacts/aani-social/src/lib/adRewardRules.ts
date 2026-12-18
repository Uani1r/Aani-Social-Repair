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
  /**
   * فشل مؤقت في قراءة الموافقة (معلومات أو نموذج أو تهيئة): لا يُقال للمستخدم
   * إنه رفض، ولا يُوجَّه إلى خيارات الخصوصية — يُعاد الطلب وحده.
   */
  consentRetry: "تعذّر التحقق من موافقة الإعلانات الآن. أعد المحاولة.",
  failed: "تعذّر تحميل الإعلان. لم تُضف أي عملات.",
  dismissed: "لم يكتمل الإعلان. لم تُضف أي عملات.",
  pending: "لم يصل تأكيد الخادم بعد. لا تُضاف عملات قبل التأكيد.",
  /** إبلاغ مكرر عن جلسة سُوّيت مكافأتها: لا مكافأة ثانية ولا تحديث رصيد ثانٍ. */
  settled: "تم تأكيد مكافأة هذه الجلسة مسبقاً. لم تُضف عملات جديدة.",
  unauthenticated: "يجب تسجيل الدخول للمشاركة.",
} as const;

/**
 * مراحل مسار «اكسب مجاناً» — لكل مرحلة انتظار حقيقي سببها الظاهر للمستخدم.
 *
 * المراحل تصف الانتظار نفسه فقط، ولا تُعلن نجاحاً ولا منحاً.
 */
export type AdRewardPhase =
  /** قراءة موافقة UMP/ATT قبل أي طلب إعلان. */
  | 'consent'
  /** إنشاء جلسة المكافأة الموقّعة من الخادم. */
  | 'session'
  /** تحميل إعلان المكافأة الأصلي. */
  | 'loading'
  /** عرض الإعلان (حتى يُغلق). */
  | 'showing'
  /** التحقق من المكافأة: قراءة صف المطالبة المؤكَّد بعد المشاهدة. */
  | 'verifying';

export type AdRewardOutcome =
  /** `duplicate` تعني إبلاغاً مكرراً عن جلسة سُوّيت: لا مكافأة ثانية ولا رصيد. */
  | { kind: "success"; reward: number; duplicate?: true }
  | { kind: "pending"; code?: string }
  | { kind: "unavailable"; code?: string }
  | { kind: "disabled" }
  /** رفض صريح أعلنته UMP (نموذج عُرض ولم يُمنح): خيارات الخصوصية هي الحل. */
  | { kind: "consent"; diagnostic?: string }
  /** فشل مؤقت: يُعاد الطلب، ولا يُحفظ رفضاً، ولا ادّعاء أن المستخدم رفض. */
  | { kind: "consent_retry"; diagnostic?: string }
  /** فشل محدد برمز آمن من الجسر (تحميل/عرض): لا نجاح ولا منح. */
  | { kind: "failed"; code?: string }
  | { kind: "dismissed" }
  | { kind: "unauthenticated" };

/** يضيف التشخيص إلى نص الرسالة عند وجوده (تشخيص مؤقت بلا بيانات شخصية). */
function withAdConsentDiagnostic(message: string, diagnostic?: string): string {
  const detail = typeof diagnostic === "string" ? diagnostic.trim() : "";
  return detail ? `${message} (${detail})` : message;
}

export type AdRewardMessage = {
  message: string;
  tone: "success" | "info" | "error";
};

/**
 * يضيف رمز الفشل الآمن إلى نص الرسالة — ليعرف المستخدم سبباً حقيقياً بدل
 * رسالة عامة. الرمز يمرّ عبر `adRewardErrorCode`، فلا URL ولا معرّف ولا سر.
 */
function withAdRewardCode(message: string, code?: string): string {
  const clean = adRewardErrorCode(code);
  return clean ? `${message} (${clean})` : message;
}

/** نص الرسالة ونبرتها من نتيجة المسار — لا نص نجاح بلا تأكيد خادم. */
export function describeAdRewardOutcome(outcome: AdRewardOutcome): AdRewardMessage {
  switch (outcome.kind) {
    case "success":
      // إبلاغ مكرر عن جلسة سُوّيت: لا مكافأة ثانية ولا تحديث رصيد ثانٍ.
      if (outcome.duplicate === true) {
        return { message: AD_REWARD_MESSAGES.settled, tone: "info" };
      }
      return {
        message: `حصلت على ${outcome.reward} عملات مجانية بعد تأكيد الخادم.`,
        tone: "success",
      };
    case "pending":
      return { message: AD_REWARD_MESSAGES.pending, tone: "info" };
    case "unavailable":
      return {
        message: withAdRewardCode(AD_REWARD_MESSAGES.unavailable, outcome.code),
        tone: "info",
      };
    case "disabled":
      return { message: AD_REWARD_MESSAGES.disabled, tone: "info" };
    case "consent":
      return {
        message: withAdConsentDiagnostic(AD_REWARD_MESSAGES.consent, outcome.diagnostic),
        tone: "info",
      };
    case "consent_retry":
      // فشل مؤقت: لا رسالة رفض ولا «اضبط خيارات الخصوصية» — إعادة المحاولة وحدها.
      return {
        message: withAdConsentDiagnostic(AD_REWARD_MESSAGES.consentRetry, outcome.diagnostic),
        tone: "info",
      };
    case "unauthenticated":
      return { message: AD_REWARD_MESSAGES.unauthenticated, tone: "error" };
    case "dismissed":
      return { message: AD_REWARD_MESSAGES.dismissed, tone: "info" };
    default:
      return {
        message: withAdRewardCode(AD_REWARD_MESSAGES.failed, outcome.code),
        tone: "error",
      };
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
 * مرحلة مسار الموافقة التي توقّف عندها — اسم واحد من عقد الإضافة:
 * `requestConsentInfo` → `showConsentForm` (يعيد قيم UMP بعد النموذج) → `initialize`.
 */
export type AdConsentStage =
  /** جسر AdMob الأصلي غير متاح على هذا الجهاز. */
  | 'bridge'
  /** `requestConsentInfo()` رفض: فشل مؤقت بلا رفض. */
  | 'request_info'
  /** `showConsentForm()` رفض (تحميل النموذج). */
  | 'form'
  /** `showConsentForm()` نجح بلا قيم UMP بعده. */
  | 'read_after_form'
  /** `initialize()` رفض بعد منح الموافقة. */
  | 'initialize'
  /** القرار النهائي من قيم UMP (منح أو رفض أو فشل مؤقت). */
  | 'decision'
  /** اكتمل المسار ومنح UMP طلب الإعلان. */
  | 'granted';

/**
 * تشخيص مؤقت آمن لمسار الموافقة: المرحلة والقيم الحقيقية التي أعادها UMP.
 *
 * لا بيانات شخصية ولا أسرار ولا معرّفات: حالة UMP وقيمها المنطقية ورسالة الجسر
 * الرفض مقصوصةً. الغرض إثبات سبب التوقف على الجهاز، ثم يُقرأ من الرسالة نفسها.
 */
export interface AdConsentDiagnostic {
  stage: AdConsentStage;
  /** `status` كما وصلت من UMP، أو 'missing'. */
  status: string;
  /** `canRequestAds` كما وصلت، أو 'missing'. */
  canRequestAds: string;
  /** `isConsentFormAvailable` كما وصلت، أو 'missing'. */
  formAvailable: string;
  /** `privacyOptionsRequirementStatus` كما وصلت، أو 'missing'. */
  privacyOptions: string;
  /** رسالة رفض الجسر مقصوصة (80 حرفاً) بلا أسطر، أو ''. */
  error: string;
}

import { sanitizeAdDiagnosticText } from './ads/adDiagnosticSanitize';

/**
 * ينقّي نص تشخيص UMP قبل عرضه أو تسجيله عبر المنقّي الموحّد نفسه، فيحجب
 * JWT وBearer والبريد ومعرّفات الجلسات والرموز والمفاتيح والأسرار.
 */
function sanitizeUmpDiagnosticText(value: unknown, maxLength = 80): string {
  return (sanitizeAdDiagnosticText(value, maxLength) ?? '').replace(/\s+/g, ' ').trim();
}

/** يقرأ القيم الحقيقية في تشخيص آمن؛ الغائب أو غير المتوقع يظهر 'missing'. */
export function readAdConsentDiagnostic(
  stage: AdConsentStage,
  info: AdConsentSnapshot | null | undefined,
  error?: unknown,
): AdConsentDiagnostic {
  const text = (value: unknown): string =>
    sanitizeUmpDiagnosticText(value, 80) || 'missing';
  const flag = (value: unknown): string =>
    typeof value === 'boolean' ? String(value) : 'missing';
  const message = typeof error === 'string'
    ? error
    : error instanceof Error
      ? error.message
      : '';
  return {
    stage,
    status: text(info?.status),
    canRequestAds: flag(info?.canRequestAds),
    formAvailable: flag(info?.isConsentFormAvailable),
    privacyOptions: text(info?.privacyOptionsRequirementStatus),
    error: sanitizeUmpDiagnosticText(message, 80),
  };
}

/** سطر واحد آمن للتشخيص (يُعرض مع رسالة الفشل ويُسجَّل): لا بيانات شخصية. */
export function describeAdConsentDiagnostic(
  diagnostic: AdConsentDiagnostic | null | undefined,
): string {
  if (!diagnostic) return '';
  const clean = (value: unknown): string =>
    sanitizeUmpDiagnosticText(value, 80) || 'missing';
  const parts = [
    `stage=${clean(diagnostic.stage)}`,
    `status=${clean(diagnostic.status)}`,
    `canRequestAds=${clean(diagnostic.canRequestAds)}`,
    `form=${clean(diagnostic.formAvailable)}`,
    `privacy=${clean(diagnostic.privacyOptions)}`,
  ];
  const error = sanitizeUmpDiagnosticText(diagnostic.error, 80);
  if (error) parts.push(`error=${error}`);
  return `UMP ${parts.join(' ')}`;
}

/**
 * خطأ فشل الموافقة/التهيئة (UMP أو `AdMob.initialize()`): يحمل المرحلة الحقيقية
 * التي توقف عندها المسار وقيم `canRequestAds` والخطأ الأصلي للتشخيص.
 *
 * لا يُرمى عند رفض المستخدم الصريح (`denied`)، بل عند الفشل المؤقت وحده، فتُفرَّق
 * الموافقة المرفوضة من فشل SDK/التهيئة ولا تُحوَّل حالة UMP وحدها إلى سماح.
 */
export class AdConsentError extends Error {
  readonly consentStage: AdConsentStage;
  readonly umpStatus: string;
  readonly canRequestAds: string;
  readonly formAvailable: string;
  readonly privacyOptions: string;
  readonly domain = 'ump';
  constructor(diagnostic: AdConsentDiagnostic, cause?: unknown) {
    super(describeAdConsentDiagnostic(diagnostic));
    this.name = 'AdConsentError';
    this.consentStage = diagnostic.stage;
    this.umpStatus = diagnostic.status;
    this.canRequestAds = diagnostic.canRequestAds;
    this.formAvailable = diagnostic.formAvailable;
    this.privacyOptions = diagnostic.privacyOptions;
    if (cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = cause;
    }
  }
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
 * قرار الموافقة على Android — `canRequestAds === true` هي الإذن الوحيد.
 *
 * - `canRequestAds === true` → `granted`، وهي القيمة التي تعني عند UMP نفسها
 *   «يمكن طلب إعلان الآن».
 * - `canRequestAds === false` مع `REQUIRED` بعد نموذج عُرض → `denied` (رفض صريح).
 * - `canRequestAds === false` مع `REQUIRED` قبل النموذج: `required` إن كان
 *   النموذج متاحاً، و`failed` إن لم يكن.
 * - `canRequestAds === false` مع `NOT_REQUIRED` أو `OBTAINED` أو `UNKNOWN`:
 *   **فشل مؤقت** لا رفض، ولا منح: حالة المنطقة وحدها ليست إذناً، والغياب
 *   الصريح لإذن UMP لا يُحوَّل إلى سماح.
 */
export function adConsentDecision(
  info: AdConsentSnapshot | null | undefined,
  consentFormShown: boolean,
): AdConsentDecision {
  if (canRequestAdsAfterConsent(info)) return 'granted';
  // ما دون ذلك لا يسمح بطلب الإعلان؛ والتصنيف وحده يختلف: رفض أعلنه المستخدم
  // بعد نموذج، أو فشل مؤقت يُعاد ولا يُحفظ.
  if (readAdConsentStatus(info) === 'required') {
    if (consentFormShown) return 'denied';
    return info?.isConsentFormAvailable === true ? 'required' : 'failed';
  }
  return 'failed';
}

/**
 * قرار الموافقة بحسب المنصة.
 *
 * - Android: `adConsentDecision` (لا منح بلا `canRequestAds === true`، وحالة
 *   UMP تحدّد هل التعطّل رفض صريح أم فشل مؤقت).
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

/**
 * هل يُعرض نموذج الموافقة لهذه المنصة؟
 *
 * - Android: فقط عندما تطلبه UMP فعلاً (`REQUIRED` ونموذج متاح). فحالة
 *   `NOT_REQUIRED`/`OBTAINED` لا تُعرض فيها نموذجاً بلا سبب، وغياب الإذن فيها
 *   فشل مؤقت يُعاد.
 * - iOS والويب: كما كانا (`isConsentFormAvailable` وحدها).
 */
export function shouldShowConsentFormFor(
  platform: string,
  info: AdConsentSnapshot | null | undefined,
): boolean {
  if (!shouldShowConsentForm(info)) return false;
  if (platform !== 'android') return true;
  return consentDecision(platform, info, false) === 'required';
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
 *
 * `fastAttempts`/`fastIntervalMs` (اختياريان): نافذة أولى أسرع — تأكيد SSV
 * يصل عادةً خلال ثوانٍ من إغلاق الإعلان، فتُقصَّر المهلة الكلية دون إضعاف
 * الشرط: لا نجاح إلا بصف مطالبة مؤكَّد، والعدد الكلي للقراءات يبقى محدوداً.
 */
export async function waitForConfirmedReward(input: {
  read: AdRewardClaimReader;
  wait: (ms: number) => Promise<void>;
  attempts: number;
  intervalMs: number;
  fastAttempts?: number;
  fastIntervalMs?: number;
}): Promise<AdRewardOutcome> {
  const total = Math.max(0, Math.trunc(input.attempts));
  const fast = Math.min(total, Math.max(0, Math.trunc(input.fastAttempts ?? 0)));
  const fastInterval = input.fastIntervalMs ?? input.intervalMs;
  for (let attempt = 0; attempt < total; attempt += 1) {
    const outcome = await input.read();
    if (outcome.kind === "success") return outcome;
    if (attempt < total - 1) {
      await input.wait(attempt < fast ? fastInterval : input.intervalMs);
    }
  }
  return { kind: "pending" };
}

/**
 * رمز خطأ آمن من الجسر أو الشبكة: رقم أو رمز قصير بلا مسافات.
 *
 * الغرض: إظهار سبب الفشل الحقيقي (لا رسالة عامة) دون تسريب عنوان أو معرّف أو
 * رسالة جسر كاملة. أي قيمة غير مطابقة للصيغة الآمنة تعود '' — فلا يُعرض نص
 * خام في واجهة المستخدم.
 */
export function adRewardErrorCode(error: unknown): string {
  const sanitize = (value: string): string => {
    const text = value.trim();
    return /^[A-Za-z0-9_.:-]{1,40}$/.test(text) ? text : '';
  };
  if (typeof error === "number" && Number.isFinite(error)) {
    return String(Math.trunc(error));
  }
  if (typeof error === "string") return sanitize(error);
  if (error && typeof error === "object") {
    const record = error as { code?: unknown; errorCode?: unknown };
    for (const value of [record.code, record.errorCode]) {
      if (typeof value === "number" && Number.isFinite(value)) {
        return String(Math.trunc(value));
      }
      if (typeof value === "string") {
        const code = sanitize(value);
        if (code) return code;
      }
    }
  }
  return "";
}

/**
 * هل يُعاد تحميل الإعلان بعد فشل مؤكد؟ مرة واحدة فقط، وقبل العرض وحده.
 *
 * فشل التحميل قبل العرض لم يُشاهد ولم يُحجز ظهوره، فإعادة تحميل آمنة بالجلسة
 * نفسها (بلا جلسة خادمية ثانية وبلا مطالبة جديدة). وبعد بدء العرض لا إعادة
 * أبداً: النتيجة غير المحسومة لا تُعاد تلقائياً.
 */
export function shouldRetryAdRewardLoad(input: {
  attempt: number;
  shown: boolean;
}): boolean {
  if (input.shown === true) return false;
  return Math.trunc(input.attempt) === 0;
}

/**
 * بوّابة تسوية واحدة لكل جلسة: الإبلاغ المكرر عن الجلسة نفسها لا يكرر المكافأة
 * ولا يحرّض تحديث رصيد ثانٍ. المفتاح معرّف الجلسة الموقّعة، لا الجلسة المحلية.
 */
export function createAdRewardSettlementGate(): {
  claim: (sessionId: string) => boolean;
} {
  const settled = new Set<string>();
  return {
    claim(sessionId: string): boolean {
      const key = typeof sessionId === "string" ? sessionId.trim() : "";
      if (!key || settled.has(key)) return false;
      settled.add(key);
      return true;
    },
  };
}

/** أثر الجلسة كما يعيدها الخادم (يُمرَّر بين خطوات المسار بلا إعادة قراءة). */
export interface AdRewardFlowSession {
  sessionId: string;
  adUnitId: string;
  customData: string;
  rewardAmount: number;
}

/**
 * خطوات مسار «اكسب مجاناً» — كلها قابلة للحقن، فالمسار يُختبر بلا جهاز:
 * الموافقة ← الجلسة ← التحميل ← العرض ← التحقق الخادمي.
 */
export interface AdRewardFlowSteps {
  consent: () => Promise<{ read: ConsentRead; diagnostic?: string }>;
  session: () => Promise<
    | { ok: true; session: AdRewardFlowSession }
    | { ok: false; code?: string }
  >;
  prepare: (session: AdRewardFlowSession) => Promise<{ ok: boolean; code?: string }>;
  show: (
    session: AdRewardFlowSession,
  ) => Promise<{ ok: true; amount: number } | { ok: false; code?: string }>;
  readClaim: (session: AdRewardFlowSession) => Promise<AdRewardOutcome>;
  onPhase?: (phase: AdRewardPhase) => void;
  /** بوّابة التسوية (اختيارية): تمنع مكافأة ثانية للجلسة نفسها. */
  settle?: (sessionId: string) => boolean;
}

/**
 * مسار «اكسب مجاناً» الكامل — نقي بلا SDK ولا شبكة (يُختبر كاملاً).
 *
 * - لا نجاح قبل صف مطالبة مؤكَّد خادمياً؛ العرض وإغلاقه ليسا نجاحاً.
 * - تحميل الإعلان: محاولة واحدة، وإعادة تحميل آمنة واحدة فقط عند فشل مؤكد
 *   قبل العرض وبالجلسة نفسها (لا جلسة ثانية ولا مطالبة جديدة).
 * - العرض مرة واحدة فقط: لا إعادة عرض تلقائية لأي نتيجة (فشل/إغلاق/غير محسوم).
 * - منح واحد لكل جلسة: تكرار الإبلاغ يعود `duplicate` بلا مكافأة ثانية.
 * - أي فشل يعود برمز آمن من الجسر (`adRewardErrorCode`) ليُعرض سببه الحقيقي.
 */
export async function runAdRewardFlow(
  steps: AdRewardFlowSteps,
): Promise<AdRewardOutcome> {
  const phase = (next: AdRewardPhase) => {
    try {
      steps.onPhase?.(next);
    } catch {
      // فشل الإبلاغ لا يغيّر المسار: المرحلة عرض واجهة وحدها.
    }
  };

  phase("consent");
  let consent: { read: ConsentRead; diagnostic?: string } = { read: "failed" };
  try {
    consent = await steps.consent();
  } catch {
    consent = { read: "failed" };
  }
  const blocked = consentOutcomeForAdReward(consent.read, consent.diagnostic);
  if (blocked) return blocked;

  phase("session");
  const created = await steps.session();
  if (!created.ok) return { kind: "unavailable", code: created.code };
  const session = created.session;

  phase("loading");
  let prepared = await steps.prepare(session);
  if (!prepared.ok && shouldRetryAdRewardLoad({ attempt: 0, shown: false })) {
    prepared = await steps.prepare(session);
  }
  if (!prepared.ok) return { kind: "failed", code: prepared.code };

  phase("showing");
  const shown = await steps.show(session);
  if (!shown.ok) return { kind: "failed", code: shown.code };
  if (shown.amount !== AD_REWARD_AMOUNT) return { kind: "dismissed" };

  phase("verifying");
  const outcome = await steps.readClaim(session);
  if (outcome.kind !== "success") return outcome;
  const settle = steps.settle ?? (() => true);
  if (!settle(session.sessionId)) {
    return { kind: "success", reward: outcome.reward, duplicate: true };
  }
  return outcome;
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
 * `@capacitor-community/admob@8.5.1` (v8.5.1) وعقد جسرها على Android
 * (`AdConsentExecutor.java`): المعلومات ثم النموذج (وهو يعيد قيم UMP بعده) ثم
 * `canRequestAds` ثم التهيئة مرة واحدة، ثم ATT على iOS وحده.
 *
 * 1. `requestConsentInfo()` عند بدء دورة الموافقة (قبل أي تهيئة).
 * 2. `showConsentForm()` فقط عند `isConsentFormAvailable`، وقيمه المُعادة هي
 *    قراءة ما بعد النموذج (عقد الجسر: `showConsentForm` يُعيد `AdmobConsentInfo`).
 *    ولا يوجد على الجسر `getConsentInfo`، فطلبُ قراءة ثانية يرفض المسار دائماً.
 * 3. `canRequestAds === true` صريحة من نتيجة UMP، وإلا لا تهيئة ولا إعلان
 *    (fail-closed). وحالة `NOT_REQUIRED`/`OBTAINED` مع `canRequestAds=false`
 *    فشل مؤقت يُعاد ولا تُحوَّل إلى سماح ولا إلى رفض.
 * 4. `initialize()` مرة واحدة بعد الموافقة وقبل تحميل أي إعلان.
 * 5. ATT على iOS فقط، وبحالة `notDetermined`، وفقط إن لم يُعرض نموذج UMP
 *    (رسائل IDFA في UMP تتولى المطالبة، فلا مطالبتان). فشل ATT لا يمنح
 *    موافقة ولا يمنع الإعلان غير المخصص إذا سمحت UMP.
 * - أي فشل في المعلومات/النموذج/التهيئة = `canRequestAds: false` وفشل مؤقت
 *   مع تشخيص آمن يسمّي المرحلة والقيم الحقيقية (لا بيانات شخصية).
 */
export interface AdConsentFlowSteps {
  /** منصة Capacitor: `ios` | `android` | `web`. */
  platform: string;
  initialize: () => Promise<void>;
  requestConsentInfo: () => Promise<AdConsentSnapshot | null | undefined>;
  /**
   * نموذج الموافقة. يعيد قيم UMP **بعد** النموذج كما يفعل الجسر
   * (`showConsentForm` → `AdmobConsentInfo`)، فتُقرأ منها القراءة الثانية.
   */
  showConsentForm: () => Promise<AdConsentSnapshot | null | undefined>;
  /** حالة ATT الحالية (iOS فقط تُقرأ). */
  trackingStatus: () => Promise<string>;
  requestTracking: () => Promise<void>;
  /** مهلات مستقلة قابلة للحقن لكل عملية UMP/ATT قد تتعلق. */
  timeouts?: AdConsentTimeouts;
  /** ساعة قابلة للحقن لقياس elapsedMs في التشخيص. */
  now?: () => number;
}

export type AdConsentOperation =
  | 'requestConsentInfo'
  | 'showConsentForm'
  | 'showPrivacyOptionsForm'
  | 'initialize'
  | 'trackingStatus'
  | 'requestTracking';

export type AdConsentTimeouts = Partial<Record<AdConsentOperation, number>>;

/** مهلة افتراضية مستقلة لكل عملية موافقة/تهيئة (الجسر لا يعطي إلغاءً لها). */
export const AD_CONSENT_OPERATION_TIMEOUT_MS = 8_000;

/** فشل مؤقت لمهلة عملية واحدة: لا رفض موافقة، والعملية الأصلية قد تكون معلّقة. */
export class AdConsentOperationTimeoutError extends Error {
  readonly operation: AdConsentOperation;
  readonly attemptId?: string;
  readonly startedAt: number;
  readonly elapsedMs: number;
  readonly timeoutMs: number;
  readonly result = 'timeout';
  readonly nativePending = true;
  readonly domain = 'ump';
  constructor(input: {
    operation: AdConsentOperation;
    attemptId?: string;
    timeoutMs: number;
    startedAt: number;
    elapsedMs: number;
  }) {
    super(`consent operation timed out: ${input.operation}`);
    this.name = 'AdConsentOperationTimeoutError';
    this.operation = input.operation;
    this.attemptId = input.attemptId;
    this.timeoutMs = input.timeoutMs;
    this.startedAt = input.startedAt;
    this.elapsedMs = input.elapsedMs;
  }
}

let consentAttemptSequence = 0;
function nextConsentAttemptId(): string {
  consentAttemptSequence += 1;
  return `consent-${consentAttemptSequence}`;
}

function consentTimeoutMs(
  steps: Pick<AdConsentFlowSteps, 'timeouts'>,
  operation: AdConsentOperation,
): number {
  const configured = steps.timeouts?.[operation];
  if (Number.isFinite(configured)) return Math.max(1, Math.trunc(configured as number));
  return AD_CONSENT_OPERATION_TIMEOUT_MS;
}

/**
 * ينتظر عملية SDK بحدّ مستقل. عند انتهاء المهلة يُرفض الوعد بخطأ مؤقت
 * (`AdConsentOperationTimeoutError`)، والعملية الأصلية تبقى معلّقة وتُهمل نتيجتها
 * المتأخرة — ولا يُنتظر إلغاؤها من الجسر لأنه لا يوفّره.
 */
export function waitConsentOperation<T>(
  steps: Pick<AdConsentFlowSteps, 'timeouts' | 'now'>,
  operation: AdConsentOperation,
  work: Promise<T>,
  attemptId?: string,
): Promise<T> {
  const timeoutMs = consentTimeoutMs(steps, operation);
  const now = steps.now ?? Date.now;
  const startedAt = now();
  return new Promise<T>((resolve, reject) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (run: () => void): void => {
      if (done) return;
      done = true;
      if (timer !== null) clearTimeout(timer);
      run();
    };
    timer = setTimeout(() => {
      finish(() => reject(new AdConsentOperationTimeoutError({
        operation,
        attemptId,
        timeoutMs,
        startedAt,
        elapsedMs: Math.max(0, now() - startedAt),
      })));
    }, timeoutMs);
    work.then(
      (value) => finish(() => resolve(value)),
      (error) => finish(() => reject(error)),
    );
  });
}

/**
 * نتيجة الموافقة: `granted` منح صريح، و`denied` رفض صريح أعلنته UMP،
 * و`failed` فشل مؤقت (طلب المعلومات أو النموذج أو التهيئة).
 * التمييز ضروري: الفشل المؤقت لا يُحفظ رفضاً دائماً فتُعاد المحاولة.
 */
export type AdConsentOutcome = 'granted' | 'denied' | 'failed';

export interface AdConsentFlowResult {
  canRequestAds: boolean;
  consentFormShown: boolean;
  trackingRequested: boolean;
  outcome: AdConsentOutcome;
  /** تشخيص مؤقت آمن: المرحلة والقيم الحقيقية (مفيد في النجاح أيضاً). */
  diagnostic: AdConsentDiagnostic;
  /** الخطأ الأصلي من UMP أو `initialize()` عند الفشل المؤقت (للتشخيص). */
  error?: unknown;
}

/** توقف المسار: لا تهيئة ولا إعلان، وفشل مؤقت (أو رفض) مع تشخيصه. */
function stoppedConsentFlow(
  stage: AdConsentStage,
  info: AdConsentSnapshot | null | undefined,
  error: unknown,
  consentFormShown: boolean,
  outcome: AdConsentOutcome = 'failed',
): AdConsentFlowResult {
  return {
    canRequestAds: false,
    consentFormShown,
    trackingRequested: false,
    outcome,
    diagnostic: readAdConsentDiagnostic(stage, info, error),
    ...(error !== undefined ? { error } : {}),
  };
}

export async function runAdConsentFlow(
  steps: AdConsentFlowSteps,
): Promise<AdConsentFlowResult> {
  const attemptId = nextConsentAttemptId();
  // 1) معلومات الموافقة أولاً: قبل التهيئة وقبل أي إعلان.
  let info: AdConsentSnapshot | null | undefined;
  try {
    info = await waitConsentOperation(
      steps,
      'requestConsentInfo',
      steps.requestConsentInfo(),
      attemptId,
    );
  } catch (error) {
    return stoppedConsentFlow('request_info', undefined, error, false);
  }

  // 2) النموذج فقط عندما تطلبه UMP فعلاً (على Android: `REQUIRED` ونموذج
  // متاح)، وقيمُه المُعادة هي قراءة ما بعده — كلها قبل التهيئة. iOS والويب
  // كما كانا. فلا نموذج بلا سبب، وغياب الإذن في منطقة لا تتطلب نموذجاً فشل
  // مؤقت يُعاد لا رفض.
  let consentFormShown = false;
  const formNeeded = shouldShowConsentFormFor(steps.platform, info);
  if (formNeeded) {
    let shown: AdConsentSnapshot | null | undefined;
    try {
      shown = await waitConsentOperation(
        steps,
        'showConsentForm',
        steps.showConsentForm(),
        attemptId,
      );
      consentFormShown = true;
    } catch (error) {
      return stoppedConsentFlow('form', info, error, false);
    }
    // الجسر يعيد الحالة بعد النموذج؛ غيابها فشل مؤقت لا منح.
    if (!shown || typeof shown !== 'object') {
      return stoppedConsentFlow('read_after_form', info, new Error('no consent info after form'), consentFormShown);
    }
    info = shown;
  }

  // 3) قرار الموافقة: `canRequestAds === true` وحدها تسمح بطلب الإعلان.
  // `REQUIRED` بعد نموذج = رفض صريح، و`NOT_REQUIRED`/`OBTAINED`/`UNKNOWN` بلا
  // إذن = فشل مؤقت يُعاد، فلا يُحوَّل `false` إلى `true` ولا يُلفَّق رفض.
  const decision = consentDecision(steps.platform, info, consentFormShown);
  if (decision !== 'granted') {
    return stoppedConsentFlow(
      'decision',
      info,
      undefined,
      consentFormShown,
      decision === 'denied' ? 'denied' : 'failed',
    );
  }

  // 4) التهيئة مرة واحدة بعد الموافقة: فشلها يمنع تحميل أي إعلان، وهو فشل
  // مؤقت لا رفض، فتُعاد المحاولة في الطلب التالي.
  try {
    await waitConsentOperation(steps, 'initialize', steps.initialize(), attemptId);
  } catch (error) {
    return stoppedConsentFlow('initialize', info, error, consentFormShown);
  }

  // 5) ATT على iOS وحده، وبحالة notDetermined، وبلا مطالبة ثانية بعد UMP.
  let trackingRequested = false;
  if (steps.platform === 'ios' && !consentFormShown) {
    let status = '';
    try {
      status = await waitConsentOperation(steps, 'trackingStatus', steps.trackingStatus(), attemptId);
    } catch {
      status = '';
    }
    if (shouldRequestTracking(status)) {
      try {
        await waitConsentOperation(steps, 'requestTracking', steps.requestTracking(), attemptId);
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
    diagnostic: readAdConsentDiagnostic('granted', info),
  };
}

/**
 * عملية واحدة في المرة بلا حفظ نجاح: نداء أثناء العملية ينتظرها (فلا نداء
 * متزامن ثانٍ فوق عملية أصلية ما زالت تعمل)، وبعد انتهائها يبدأ نداء جديد.
 */
export function createSingleFlightOperation<T>(work: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (!pending) {
      const current = work();
      let wrapped!: Promise<T>;
      wrapped = current.finally(() => {
        if (pending === wrapped) pending = null;
      });
      pending = wrapped;
    }
    return pending;
  };
}

/**
 * مهلة انتظار العميل لتهيئة AdMob لا تعني أن العملية الأصلية انتهت.
 *
 * - `AdMob.initialize()` لا يملك إلغاءً، فلا يُستدعى مرتين فوق عملية معلّقة.
 * - `initialize()` أثناء `pending` يعيد الوعد نفسه للمنتظرين المتزامنين.
 * - بعد انتهاء مهلة انتظار العميل (`markWaitTimedOut`) تُرفض المحاولة التالية
 *   بخطأ صريح `still pending` بلا نداء أصلي ثانٍ.
 * - إن انتهت العملية الأصلية فعلاً بنجاح صار `ready` فلا نداء جديد.
 * - إن انتهت بفشل عادت `idle` فتُسمح محاولة جديدة آمنة.
 */
export type AdInitializationState = 'idle' | 'pending' | 'ready';

export class AdInitializationStillPendingError extends Error {
  readonly operation = 'initialize';
  readonly result = 'pending';
  readonly nativePending = true;
  constructor() {
    super('ad initialization still pending; no second initialize');
    this.name = 'AdInitializationStillPendingError';
  }
}

export interface AdInitializationLifecycle {
  /** يبدأ عملية أصلية واحدة أو يشارك الجارية أو يرجع ready. */
  initialize: () => Promise<void>;
  /** يعلّم أن العميل توقف عن الانتظار والعملية الأصلية ما زالت معلّقة. */
  markWaitTimedOut: () => void;
  /** حالة المصدر الحقيقية (لا نجاح زائف). */
  state: () => AdInitializationState;
  /** هل العملية الأصلية ما زالت معلّقة رغم انتهاء انتظار العميل؟ */
  waitTimedOut: () => boolean;
}

export function createAdInitializationLifecycle(
  work: () => Promise<void>,
): AdInitializationLifecycle {
  let state: AdInitializationState = 'idle';
  let task: Promise<void> | null = null;
  let timedOut = false;
  let generation = 0;

  const start = (): Promise<void> => {
    state = 'pending';
    timedOut = false;
    const currentGeneration = ++generation;
    let native: Promise<void>;
    try {
      native = work();
    } catch (error) {
      // رمي متزامن من AdMob.initialize قبل إرجاع Promise: لا تبقى الحالة pending.
      state = 'idle';
      task = null;
      timedOut = false;
      return Promise.reject(error);
    }
    const wrapped = native.then(
      () => {
        if (currentGeneration === generation) {
          state = 'ready';
          task = null;
          timedOut = false;
        }
      },
      (error) => {
        if (currentGeneration === generation) {
          state = 'idle';
          task = null;
          timedOut = false;
        }
        throw error;
      },
    );
    task = wrapped;
    return wrapped;
  };

  return {
    initialize(): Promise<void> {
      if (state === 'ready') return Promise.resolve();
      if (state === 'pending' && task) {
        if (timedOut) return Promise.reject(new AdInitializationStillPendingError());
        return task;
      }
      return start();
    },
    markWaitTimedOut(): void {
      if (state === 'pending') timedOut = true;
    },
    state(): AdInitializationState {
      return state;
    },
    waitTimedOut(): boolean {
      return timedOut;
    },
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
  /**
   * القرار المحفوظ: `granted`/`denied` بعد قراءة صريحة، أو `null` بلا قرار
   * (فشل مؤقت لم يُحفظ، أو قراءة معلّقة). يُستخدم للتمييز بين رفض وفشل.
   */
  snapshot: () => ConsentRead | null;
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
 * - فشل مؤقت (معلومات/نموذج/تهيئة) لا يُحفظ رفضاً دائماً:
 *   الطلب التالي يعيد المحاولة (`keepFailureAsDenial` يحفظه لسلوك iOS السابق).
 * - `reset` بعد خيارات الخصوصية يُبطل القرار **وأي قراءة معلّقة**: قراءة بدأت
 *   قبله لا تُخزَّن نتيجتها بعده، فقراءة جديدة وحدها تقرر.
 */
export function createSharedConsentGate(
  run: () => Promise<ConsentRead>,
  options: SharedConsentGateOptions = {},
): SharedConsentGate {
  /** القرار المحفوظ: `null` تعني لا قرار صريح بعد. */
  let decision: ConsentRead | null = null;
  /** القراءة الجارية: كل نداء متزامن يشاركها. */
  let pending: Promise<boolean> | null = null;
  /** رمز القراءة الجارية: قراءة بدأت قبل `reset` لا تُنهي قراءة أحدث. */
  let pendingToken: object | null = null;
  /** رقم إعادة الضبط: قراءة من جيل سابق لا تُخزَّن نتيجتها. */
  let generation = 0;

  return {
    ensure(): Promise<boolean> {
      if (decision !== null) return Promise.resolve(decision === 'granted');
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
        if (settled && startedAt === generation) decision = read;
        return read === 'granted';
      })();
      pending = attempt;
      return attempt;
    },
    snapshot(): ConsentRead | null {
      return decision;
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

/**
 * نتيجة «اكسب مجاناً» من قراءة الموافقة — تمييز صريح بين الرفض والفشل المؤقت.
 *
 * - `granted` → `null`: يُكمل الطلب.
 * - `denied` (نموذج عُرض ولم يُمنح): رسالة خيارات الخصوصية وحدها.
 * - `failed` (طلب المعلومات أو النموذج أو التهيئة، أو حالة UMP غير معروفة):
 *   رسالة إعادة محاولة، فلا يُقال للمستخدم إنه رفض ما لم يرفض.
 */
export function consentOutcomeForAdReward(
  read: ConsentRead,
  diagnostic = '',
): AdRewardOutcome | null {
  if (read === 'granted') return null;
  const detail = typeof diagnostic === 'string' ? diagnostic.trim() : '';
  return read === 'denied'
    ? { kind: 'consent', diagnostic: detail }
    : { kind: 'consent_retry', diagnostic: detail };
}
