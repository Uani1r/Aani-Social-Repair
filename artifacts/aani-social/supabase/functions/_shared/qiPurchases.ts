/**
 * معالجة إشعارات الدفع الخاصة بمشتريات Qi — منطق نقي قابل للاختبار.
 *
 * القاعدة الصارمة: لا تُمنح عملات ولا استحقاق خدمة إلا بعد:
 *   1) تحقق من توقيع الإشعار (من وثائق Qi) — غير متاح الآن.
 *   2) تحقق خادمي من حالة المعاملة عند المزوّد — غير متاح الآن.
 *   3) مطابقة الطلب والمستخدم والمبلغ والمرجع في قاعدة البيانات.
 *
 * لا يمنح هذا الملف شيئاً بنفسه: يقرر، ثم يطلب من المستودع تنفيذ التأكيد
 * الخادمي. تكرار الإشعار لا يمنح مرتين: مفتاح الحدث الفريد في القاعدة، وحالة
 * الطلب تُقفل قبل المنح.
 *
 * يُستدعى هذا المنطق من دالة Webhook فقط، وهي الآن ترفض كل إشعار قبل الوصول
 * إلى هنا (لا توثيق). الاختبارات تشغّل هذا المنطق بأحداث موثّقة اصطناعياً.
 */

export type QiPurchaseKind = "coin_pack" | "service";

export type QiOrderStatus =
  | "pending"
  | "paid"
  | "failed"
  | "cancelled"
  | "refunded";

export type QiPaymentEventType =
  | "payment.succeeded"
  | "payment.failed"
  | "payment.refunded";

export interface QiPurchaseOrder {
  id: string;
  userId: string;
  kind: QiPurchaseKind;
  priceIqd: number;
  coinAmount: number | null;
  serviceCode: string | null;
  status: QiOrderStatus;
  provider: string;
  providerOrderRef: string | null;
}

/**
 * الحدث بصيغة داخلية موحدة. ليس حمولة Qi على السلك: تحويل الحمولة إلى هذه
 * الصيغة ينتظر وثائق المزوّد، و`signatureVerified`/`transactionVerified`
 * يضبطهما مسار Webhook بعد التحقق فقط، وليسا من مدخلات العميل أبداً.
 */
export interface QiPaymentEvent {
  providerEventId: string;
  type: QiPaymentEventType;
  orderId: string;
  providerOrderRef: string;
  amountIqd: number;
  userId: string | null;
  signatureVerified: boolean;
  transactionVerified: boolean;
}

export interface QiConfirmedPayment {
  status: QiOrderStatus;
  credited: boolean;
  duplicate: boolean;
  balance: number | null;
}

export interface QiRefundedPayment {
  status: QiOrderStatus;
  duplicate: boolean;
  coinsReversed: number;
  coinsShortfall: number;
}

/** ما يحتاجه المنطق من قاعدة البيانات. لا كتابة مباشرة من العميل. */
export interface QiPurchaseRepository {
  hasEvent(providerEventId: string): Promise<boolean>;
  findOrder(orderId: string): Promise<QiPurchaseOrder | null>;
  confirmPaid(
    orderId: string,
    input: {
      providerEventId: string;
      providerOrderRef: string;
      amountIqd: number;
    },
  ): Promise<QiConfirmedPayment>;
  markFailed(
    orderId: string,
    input: { providerEventId: string; reason: string | null },
  ): Promise<{ status: QiOrderStatus; duplicate: boolean }>;
  refundPaid(
    orderId: string,
    input: {
      providerEventId: string;
      providerRefundRef: string;
      amountIqd: number;
    },
  ): Promise<QiRefundedPayment>;
}

export type QiEventResultCode =
  | "QI_CREDITED"
  | "QI_ALREADY_PROCESSED"
  | "QI_SIGNATURE_UNVERIFIED"
  | "QI_TRANSACTION_UNVERIFIED"
  | "QI_ORDER_UNKNOWN"
  | "QI_ORDER_USER_MISMATCH"
  | "QI_ORDER_REF_MISMATCH"
  | "QI_AMOUNT_MISMATCH"
  | "QI_ORDER_NOT_PENDING"
  | "QI_EVENT_INVALID";

export interface QiEventResult {
  ok: boolean;
  code: QiEventResultCode;
  message: string;
  granted: boolean;
  duplicate: boolean;
  orderId: string | null;
  status: QiOrderStatus | null;
}

const REJECTED: Record<
  Exclude<QiEventResultCode, "QI_CREDITED" | "QI_ALREADY_PROCESSED">,
  string
> = {
  QI_SIGNATURE_UNVERIFIED:
    "إشعار غير موثّق: لم يُعالج ولم تُمنح أي عملات.",
  QI_TRANSACTION_UNVERIFIED:
    "لم يتحقق الخادم من حالة المعاملة: لم تُمنح أي عملات.",
  QI_ORDER_UNKNOWN: "الإشعار لا يطابق أي طلب شراء معروف: لم تُمنح أي عملات.",
  QI_ORDER_USER_MISMATCH: "الإشعار لا يطابق صاحب الطلب: لم تُمنح أي عملات.",
  QI_ORDER_REF_MISMATCH: "مرجع الطلب لا يطابق المرجع المحفوظ: لم تُمنح أي عملات.",
  QI_AMOUNT_MISMATCH: "مبلغ الإشعار لا يساوي مبلغ الطلب: لم تُمنح أي عملات.",
  QI_ORDER_NOT_PENDING: "حالة الطلب لا تسمح بهذا الإشعار: لم تُمنح أي عملات.",
  QI_EVENT_INVALID: "الإشعار ناقص أو غير مدعوم: لم يُعالج ولم تُمنح أي عملات.",
};

function reject(
  code: keyof typeof REJECTED,
  orderId?: string | null,
): QiEventResult {
  return {
    ok: false,
    code,
    message: REJECTED[code],
    granted: false,
    duplicate: false,
    orderId: orderId ?? null,
    status: null,
  };
}

/** تحقق من اكتمال الحدث الداخلي قبل أي قراءة من القاعدة. */
export function validateQiPaymentEvent(
  event: QiPaymentEvent,
): QiEventResult | null {
  if (!event.providerEventId || !event.providerEventId.trim()) {
    return reject("QI_EVENT_INVALID");
  }
  if (!event.orderId || !event.orderId.trim()) {
    return reject("QI_EVENT_INVALID");
  }
  if (!event.providerOrderRef || !event.providerOrderRef.trim()) {
    return reject("QI_EVENT_INVALID");
  }
  if (
    event.type !== "payment.succeeded" &&
    event.type !== "payment.failed" &&
    event.type !== "payment.refunded"
  ) {
    return reject("QI_EVENT_INVALID");
  }
  if (!Number.isInteger(event.amountIqd) || event.amountIqd <= 0) {
    return reject("QI_EVENT_INVALID");
  }
  return null;
}

/**
 * يعالج إشعاراً داخلياً موحّداً. لا منح إلا بعد تحقق التوقيع والمعاملة،
 * ومطابقة الطلب والمستخدم والمرجع والمبلغ، ومرة واحدة لكل حدث.
 */
export async function processQiPaymentEvent(input: {
  event: QiPaymentEvent;
  repository: QiPurchaseRepository;
}): Promise<QiEventResult> {
  const { event, repository } = input;

  const invalid = validateQiPaymentEvent(event);
  if (invalid) return invalid;

  // التحقق من التوقيع أولاً: لا قراءة ولا منح لإشعار غير موثّق.
  if (event.signatureVerified !== true) {
    return { ...reject("QI_SIGNATURE_UNVERIFIED", event.orderId), status: null };
  }
  // ثم التحقق الخادمي من حالة المعاملة عند المزوّد.
  if (event.transactionVerified !== true) {
    return { ...reject("QI_TRANSACTION_UNVERIFIED", event.orderId), status: null };
  }

  // الإشعار نفسه لا يُعالج مرتين (وفوق ذلك: قيد فريد في القاعدة).
  if (await repository.hasEvent(event.providerEventId)) {
    return {
      ok: true,
      code: "QI_ALREADY_PROCESSED",
      message: "الإشعار عُولج سابقاً؛ لا تُمنح العملات مرة أخرى.",
      granted: false,
      duplicate: true,
      orderId: event.orderId,
      status: null,
    };
  }

  const order = await repository.findOrder(event.orderId);
  if (!order) return reject("QI_ORDER_UNKNOWN", event.orderId);
  if (order.provider !== "qi") return reject("QI_ORDER_UNKNOWN", order.id);
  if (event.userId !== null && event.userId !== order.userId) {
    return reject("QI_ORDER_USER_MISMATCH", order.id);
  }
  if (order.providerOrderRef && order.providerOrderRef !== event.providerOrderRef) {
    return reject("QI_ORDER_REF_MISMATCH", order.id);
  }

  if (event.type === "payment.succeeded") {
    if (order.status === "paid") {
      return {
        ok: true,
        code: "QI_ALREADY_PROCESSED",
        message: "الطلب مدفوع ومؤكّد سابقاً؛ لا تُمنح العملات مرة أخرى.",
        granted: false,
        duplicate: true,
        orderId: order.id,
        status: order.status,
      };
    }
    if (order.status !== "pending") {
      return reject("QI_ORDER_NOT_PENDING", order.id);
    }
    if (event.amountIqd !== order.priceIqd) {
      return reject("QI_AMOUNT_MISMATCH", order.id);
    }

    const confirmed = await repository.confirmPaid(order.id, {
      providerEventId: event.providerEventId,
      providerOrderRef: event.providerOrderRef,
      amountIqd: event.amountIqd,
    });
    return {
      ok: true,
      code: confirmed.credited ? "QI_CREDITED" : "QI_ALREADY_PROCESSED",
      message: confirmed.credited
        ? order.kind === "coin_pack"
          ? "تم تأكيد الدفع خادمياً وأُضيفت العملات إلى المحفظة."
          : "تم تأكيد الدفع خادمياً وسُجّل استحقاق الخدمة."
        : "الطلب مؤكّد سابقاً؛ لا تُمنح العملات مرة أخرى.",
      granted: confirmed.credited,
      duplicate: confirmed.duplicate,
      orderId: order.id,
      status: confirmed.status,
    };
  }

  if (order.status !== "pending" && event.type === "payment.failed") {
    return reject("QI_ORDER_NOT_PENDING", order.id);
  }

  if (event.type === "payment.failed") {
    const failed = await repository.markFailed(order.id, {
      providerEventId: event.providerEventId,
      reason: "QI_PAYMENT_FAILED",
    });
    return {
      ok: true,
      code: "QI_ALREADY_PROCESSED",
      message: "سُجّل فشل الدفع؛ لم تُضف أي عملات.",
      granted: false,
      duplicate: failed.duplicate,
      orderId: order.id,
      status: failed.status,
    };
  }

  if (order.status !== "paid") {
    return reject("QI_ORDER_NOT_PENDING", order.id);
  }
  // الاسترداد كامل فقط: المبلغ يساوي قيمة الطلب تماماً. لا استرداد جزئي
  // يعكس كل العملات أو يلغي الاستحقاق كاملاً، إلى أن تُنفَّذ سياسة تناسبية
  // واضحة ومختبرة (غير موجودة هنا).
  if (event.amountIqd !== order.priceIqd) {
    return reject("QI_AMOUNT_MISMATCH", order.id);
  }

  const refunded = await repository.refundPaid(order.id, {
    providerEventId: event.providerEventId,
    providerRefundRef: event.providerOrderRef,
    amountIqd: event.amountIqd,
  });
  return {
    ok: true,
    code: "QI_ALREADY_PROCESSED",
    message:
      refunded.coinsShortfall > 0
        ? "سُجّل الاسترداد؛ أُعيدت العملات المتوفرة وسُجّل النقص للمراجعة المالية."
        : "سُجّل الاسترداد وأُعيدت العملات أو أُلغي الاستحقاق.",
    granted: false,
    duplicate: refunded.duplicate,
    orderId: order.id,
    status: refunded.status,
  };
}

/** مدخل إنشاء طلب من التطبيق — بلا مبلغ ولا عدد عملات من العميل. */
export interface QiCreatePurchaseRequest {
  kind: QiPurchaseKind;
  itemCode: string;
  idempotencyKey: string;
}

export function parseQiCreatePurchaseRequest(value: unknown): {
  ok: true;
  request: QiCreatePurchaseRequest;
} | { ok: false; message: string } {
  if (!value || typeof value !== "object") {
    return { ok: false, message: "طلب الشراء غير صالح." };
  }
  const record = value as Record<string, unknown>;
  const kind = record.kind;
  const itemCode = record.itemCode;
  const idempotencyKey = record.idempotencyKey;
  if (kind !== "coin_pack" && kind !== "service") {
    return { ok: false, message: "نوع الشراء غير معتمد." };
  }
  if (typeof itemCode !== "string" || !itemCode.trim()) {
    return { ok: false, message: "العنصر المطلوب غير محدد." };
  }
  if (typeof idempotencyKey !== "string") {
    return { ok: false, message: "مفتاح العملية مطلوب لمنع التكرار." };
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(idempotencyKey.trim())) {
    return { ok: false, message: "مفتاح العملية غير صالح." };
  }
  return {
    ok: true,
    request: {
      kind,
      itemCode: itemCode.trim(),
      idempotencyKey: idempotencyKey.trim(),
    },
  };
}
