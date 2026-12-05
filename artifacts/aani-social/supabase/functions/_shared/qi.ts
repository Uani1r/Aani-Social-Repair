/**
 * تكامل Qi — الحدود الآمنة فقط، بلا بروتوكول مخترع.
 *
 * المصدر الوحيد للمشتريات: بطاقة Qi Mastercard الصادرة بالتعاون مع مصرف
 * الرافدين. لا محفظة ولا بوابة أخرى هنا.
 *
 * حالة هذا الملف، بصراحة:
 *   - لم تصل وثائق Qi الرسمية ولم يُفتح حساب تاجر، لذلك التكامل غير مفعّل.
 *   - لا يوجد في هذا الملف أي عنوان API أو حقل أو توقيع أو رابط دفع مخترع:
 *     أسماء متغيّرات البيئة أدناه هي أسماء إعدادات **خاصة بنا** ننتظر أن نعرف
 *     كيف تملؤها من وثائق Qi، وليست حقلاً من حقول Qi.
 *   - لا يقع أي اتصال شبكي في أي حالة. عند غياب الإعدادات يرفض
 *     `createQiCheckoutSession` بوضوح، وعند حضورها يبقى الرفض لأن آلية
 *     الطلب والتوقيع غير موثّقة بعد — لا نجاح وهمي ولا رابط دفع.
 *   - `verifyQiWebhookRequest` ترفض كل إشعار: لا نعرف خوارزمية التحقق من
 *     وثائق Qi، واستخدام توقيع مخترع أسوأ من الرفض. ولهذا لا يُعالج أي إشعار
 *     ولا تُمنح عملات من مسار Webhook قبل وثائق رسمية.
 */

/** مزوّد الدفع الوحيد المسموح في هذا التكامل. */
export const QI_PROVIDER = "qi";

/** وسيلة الدفع الوحيدة: بطاقة Qi Mastercard — مصرف الرافدين. */
export const QI_PAYMENT_METHOD = "qi_mastercard_rafidain";
export const QI_PAYMENT_METHOD_LABEL = "بطاقة Qi Mastercard — مصرف الرافدين";

/** أسماء إعداداتنا (لا حقول Qi): تُملأ من وثائق مزوّد الدفع وحساب التاجر. */
export const QI_MERCHANT_ACCOUNT_ENV = "QI_MERCHANT_ACCOUNT_ID";
export const QI_WEBHOOK_SECRET_ENV = "QI_WEBHOOK_SECRET";
export const QI_GATEWAY_ORIGIN_ENV = "QI_GATEWAY_ORIGIN";

/** نطاق الويب المنشور، لأصل CORS في دالة الدفع. */
export const PUBLISHED_QI_ORIGIN = "https://aani-social-repair.onrender.com";
export const QI_ALLOWED_ORIGINS_ENV = "QI_ALLOWED_ORIGINS";

export const QI_ORIGIN_FORBIDDEN_MESSAGE =
  "هذا الأصل غير مسموح بالوصول إلى خدمة الشراء.";
export const QI_UNAUTHORIZED_MESSAGE =
  "يلزم تسجيل الدخول لإتمام عملية الشراء.";
export const QI_METHOD_FORBIDDEN_MESSAGE =
  "الطلب يستخدم وسيلة دفع غير معتمدة؛ لا تُقبل إلا بطاقة Qi Mastercard.";
export const QI_REQUEST_INVALID_MESSAGE =
  "طلب الشراء غير صالح؛ لم يُنشأ أي دفع ولم تُضف أي عملات.";
export const QI_NOT_CONFIGURED_MESSAGE =
  "بوابة Qi غير مفعّلة بعد: لم يُنشأ أي دفع ولم تُضف عملات. يلزم حساب تاجر ووثائق Qi الرسمية.";
export const QI_DOCUMENTATION_PENDING_MESSAGE =
  "تكامل Qi بانتظار وثائق المزوّد الرسمية: لا يُنشأ رابط دفع ولا تُمنح عملات حتى تُعتمد الآلية.";
export const QI_WEBHOOK_UNVERIFIED_MESSAGE =
  "إشعار دفع غير موثّق: لم يُعالج الإشعار ولم تُمنح أي عملات.";
export const QI_TRANSACTION_UNVERIFIED_MESSAGE =
  "لم يتحقق الخادم من حالة المعاملة عند المزوّد: لم تُمنح أي عملات.";
export const QI_PURCHASE_FAILED_MESSAGE =
  "لم يكتمل الدفع؛ لم تُضف أي عملات. يمكنك إنشاء طلب جديد.";

export type QiErrorCode =
  | "QI_ORIGIN_FORBIDDEN"
  | "QI_UNAUTHORIZED"
  | "QI_REQUEST_INVALID"
  | "QI_NOT_CONFIGURED"
  | "QI_DOCUMENTATION_PENDING"
  | "QI_WEBHOOK_UNVERIFIED"
  | "QI_UPSTREAM_FAILED";

export interface QiPaymentConfiguration {
  /** معرّف حساب التاجر كما تُسمّيه وثائق Qi (لم يصل بعد). */
  merchantAccountId: string;
  /** سرّ التحقق من إشعار الدفع كما تُسمّيه وثائق Qi (لم يصل بعد). */
  webhookSecret: string;
  /** أصل بوابة الدفع (https فقط)، تُحدده وثائق Qi. */
  gatewayOrigin: string;
}

/**
 * حالة الخطأ الموحدة لهذا التكامل: الرمز للعميل، والرسالة العربية للعرض.
 */
export class QiUnavailableError extends Error {
  readonly code: QiErrorCode;

  constructor(code: QiErrorCode, message: string) {
    super(message);
    this.name = "QiUnavailableError";
    this.code = code;
  }
}

export function qiErrorStatus(code: QiErrorCode): number {
  switch (code) {
    case "QI_ORIGIN_FORBIDDEN":
    case "QI_REQUEST_INVALID":
      return 400;
    case "QI_UNAUTHORIZED":
      return 401;
    case "QI_NOT_CONFIGURED":
    case "QI_DOCUMENTATION_PENDING":
      return 503;
    case "QI_WEBHOOK_UNVERIFIED":
      return 400;
    default:
      return 502;
  }
}

/**
 * يقرأ إعداداتنا من البيئة. غياب أي جزء يعني «غير مفعّل» — لا قيمة افتراضية
 * ولا رابط ولا مفتاح مخترع.
 */
export function readQiConfiguration(
  env: (name: string) => string | undefined,
): QiPaymentConfiguration | null {
  const merchantAccountId = (env(QI_MERCHANT_ACCOUNT_ENV) ?? "").trim();
  const webhookSecret = (env(QI_WEBHOOK_SECRET_ENV) ?? "").trim();
  const gatewayOrigin = (env(QI_GATEWAY_ORIGIN_ENV) ?? "").trim();
  if (!merchantAccountId || !webhookSecret || !gatewayOrigin) return null;
  if (!gatewayOrigin.startsWith("https://")) return null;
  return { merchantAccountId, webhookSecret, gatewayOrigin };
}

/** أصول CORS المسموحة: المنشور المعتمد + نطاقات https إضافية من البيئة. */
export function allowedQiOrigins(
  env: (name: string) => string | undefined,
): string[] {
  const origins = new Set<string>([PUBLISHED_QI_ORIGIN]);
  for (const entry of (env(QI_ALLOWED_ORIGINS_ENV) ?? "").split(",")) {
    const candidate = entry.trim();
    if (candidate && candidate.startsWith("https://")) origins.add(candidate);
  }
  return [...origins];
}

export interface QiCheckoutInput {
  configuration: QiPaymentConfiguration | null;
  order: {
    id: string;
    kind: "coin_pack" | "service";
    priceIqd: number;
    coinAmount: number | null;
    serviceCode: string | null;
  };
  /** يُستدعى فقط إذا اعتمدت وثائق Qi طريقة إنشاء الدفع؛ غير مستخدم الآن. */
  fetchImpl?: typeof fetch;
}

export interface QiCheckoutSession {
  /** رابط الدفع — لا يوجد حتى تُعتمد وثائق Qi، فلا يُعاد رابط مخترع. */
  paymentUrl: string;
  providerOrderRef: string;
}

/**
 * لا تُنشئ جلسة دفع لأي طلب. السبب غير مفعّل حتى تصل وثائق Qi وحساب
 * التاجر: الطلب يبقى في قاعدة البيانات بحالة pending بلا رابط ولا دفع.
 * لا نداء شبكي هنا، ولا رابط بديل.
 */
export function createQiCheckoutSession(
  input: QiCheckoutInput,
): never {
  void input;
  throw new QiUnavailableError(
    "QI_DOCUMENTATION_PENDING",
    `${QI_DOCUMENTATION_PENDING_MESSAGE} ${QI_NOT_CONFIGURED_MESSAGE}`,
  );
}

export interface QiWebhookVerification {
  verified: boolean;
  code: "QI_NOT_CONFIGURED" | "QI_DOCUMENTATION_PENDING";
  message: string;
}

/**
 * التحقق من إشعار الدفع. يرفض دائماً إلى أن تصل وثائق Qi التي تحدد خوارزمية
 * التوقيع والترويسات: لا نخترع توقيعاً ولا نتحقق من ترويسة غير موثّقة.
 * لذلك كل إشعار يُرفض، ولا يتغيّر أي طلب ولا رصيد من مسار Webhook.
 */
export function verifyQiWebhookRequest(input: {
  configuration: QiPaymentConfiguration | null;
  rawBody: string;
  headers: Headers;
}): QiWebhookVerification {
  void input;
  return {
    verified: false,
    code: "QI_DOCUMENTATION_PENDING",
    message: QI_WEBHOOK_UNVERIFIED_MESSAGE,
  };
}

/**
 * لا تُقرأ حمولة إشعار Qi هنا: حقولها جزء من بروتوكول المزوّد ولم تُوثَّق بعد.
 * تُعاد null دائماً، فلا يصل إلى معالجة أي حدث ولا تُمنح عملات.
 */
export function parseQiWebhookPayload(rawBody: string): null {
  void rawBody;
  return null;
}

/**
 * التحقق الخادمي من حالة المعاملة عند Qi. بلا إعدادات: غير مفعّل. ومعها:
 * بانتظار الوثائق. لا نداء شبكي، والنتيجة دائماً غير متحققة.
 */
export async function verifyQiTransaction(input: {
  configuration: QiPaymentConfiguration | null;
  providerOrderRef: string;
  amountIqd: number;
  fetchImpl?: typeof fetch;
}): Promise<{ verified: false; code: "QI_NOT_CONFIGURED" | "QI_DOCUMENTATION_PENDING" }> {
  void input;
  return {
    verified: false,
    code: "QI_DOCUMENTATION_PENDING",
  };
}
