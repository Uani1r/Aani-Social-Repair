/**
 * نموذج مشتريات Qi في التطبيق — قراءة وعرض فقط، بلا محتوى مالي ثابت.
 *
 * - لا أسعار ولا باقات في هذا الملف: الكتالوج يأتي من قاعدة البيانات التي
 *   يعتمدها المشغّل، وأي صف غير معتمد أو غير صالح يُهمَل.
 * - وسيلة الدفع الوحيدة: بطاقة Qi Mastercard الصادرة بالتعاون مع مصرف
 *   الرافدين. لا محفظة ولا بوابة أخرى.
 * - لا يمنح هذا الملف عملات ولا استحقاقاً: العرض يقرأ حالة الطلب التي
 *   يغيّرها الخادم وحده بعد تأكيد الدفع.
 * - Sandbox منفصل تماماً: لا يُقرأ ولا يُكتب هنا.
 */

export const QI_PAYMENT_METHOD = 'qi_mastercard_rafidain';
export const QI_PAYMENT_METHOD_LABEL = 'بطاقة Qi Mastercard — مصرف الرافدين';

export type QiCatalogKind = 'coin_pack' | 'service';

export type QiOrderStatus =
  | 'pending'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'refunded';

export interface QiCatalogItem {
  code: string;
  kind: QiCatalogKind;
  title: string;
  description: string | null;
  coinAmount: number | null;
  priceIqd: number;
  serviceCode: string | null;
}

export interface QiPurchaseOrder {
  id: string;
  kind: QiCatalogKind;
  title: string;
  coinAmount: number | null;
  priceIqd: number;
  status: QiOrderStatus;
  serviceCode: string | null;
  createdAt: string;
  paidAt: string | null;
}

export const QI_ORDER_STATUS_LABELS: Record<QiOrderStatus, string> = {
  pending: 'بانتظار تأكيد الدفع',
  paid: 'مدفوع ومؤكّد خادمياً',
  failed: 'فشل الدفع',
  cancelled: 'ملغى',
  refunded: 'مسترد',
};

export const QI_STATUS_NOTES: Record<QiOrderStatus, string> = {
  pending: 'لم يكتمل الدفع بعد، ولم تُضف أي عملات.',
  paid: 'أكّد الخادم الدفع؛ العملات أو الاستحقاق مسجّلة على الخادم.',
  failed: 'لم ينجح الدفع؛ لم تُضف أي عملات.',
  cancelled: 'أُلغي الطلب قبل الدفع؛ لم تُضف أي عملات.',
  refunded: 'سُجّل الاسترداد؛ عُكس ما أمكن من العملات أو أُلغي الاستحقاق.',
};

export const QI_CATALOG_EMPTY_NOTICE =
  'الكتالوج غير مهيّأ بعد. لا تُعرض أسعار أو باقات غير معتمدة من المشغّل.';

export const QI_PURCHASES_EMPTY_NOTICE =
  'لا مشتريات بعد. تظهر هنا الفواتير وحالة كل عملية.';

export const QI_PAYMENT_DISABLED_NOTICE =
  'الدفع عبر Qi غير مفعّل بعد: يُنشأ الطلب ويبقى بانتظار الدفع حتى تصل وثائق Qi وحساب التاجر.';

export const QI_BROWSER_RETURN_NOTICE =
  'العودة من صفحة الدفع ليست دليلاً على نجاح العملية: الحالة تُقرأ من الخادم وحده.';

export const QI_VERIFICATION_BADGE_NOTICE =
  'دفع طلب التوثيق لا يمنح شارة التوثيق. تبقى الموافقة على الشارة في آلية التوثيق الإدارية القائمة، ولا تُكتب من هنا.';

export const QI_NO_COIN_DEDUCTION_NOTICE =
  'شراء الإضافات والتوثيق يتم بالدفع المباشر: لا تُخصم أي عملات من المحفظة.';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** تنسيق المبلغ بالدينار العراقي — تنسيق رقم قادم من الكتالوج، لا سعر. */
export function formatIqd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return `${value.toLocaleString('ar-IQ')} د.ع`;
}

export function parseCatalogItem(value: unknown): QiCatalogItem | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const code = record.code;
  const kind = record.kind;
  const title = record.title_ar;
  if (typeof code !== 'string' || !code.trim()) return null;
  if (kind !== 'coin_pack' && kind !== 'service') return null;
  if (typeof title !== 'string' || !title.trim()) return null;
  if (!isPositiveInteger(record.price_iqd)) return null;

  if (kind === 'coin_pack') {
    if (!isPositiveInteger(record.coin_amount)) return null;
    if (record.service_code !== null && record.service_code !== undefined) return null;
    return {
      code: code.trim(),
      kind,
      title: title.trim(),
      description:
        typeof record.description_ar === 'string' && record.description_ar.trim()
          ? record.description_ar.trim()
          : null,
      coinAmount: record.coin_amount,
      priceIqd: record.price_iqd,
      serviceCode: null,
    };
  }

  if (typeof record.service_code !== 'string' || !record.service_code.trim()) return null;
  if (record.coin_amount !== null && record.coin_amount !== undefined) return null;
  return {
    code: code.trim(),
    kind,
    title: title.trim(),
    description:
      typeof record.description_ar === 'string' && record.description_ar.trim()
        ? record.description_ar.trim()
        : null,
    coinAmount: null,
    priceIqd: record.price_iqd,
    serviceCode: record.service_code.trim(),
  };
}

export function parseCatalogRows(value: unknown): QiCatalogItem[] {
  if (!Array.isArray(value)) return [];
  const items: QiCatalogItem[] = [];
  for (const row of value) {
    const item = parseCatalogItem(row);
    if (item) items.push(item);
  }
  return items;
}

const ORDER_STATUSES: QiOrderStatus[] = [
  'pending',
  'paid',
  'failed',
  'cancelled',
  'refunded',
];

export function parseOrder(value: unknown): QiPurchaseOrder | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || !UUID_PATTERN.test(record.id)) return null;
  const kind = record.kind;
  if (kind !== 'coin_pack' && kind !== 'service') return null;
  const status = record.status;
  if (typeof status !== 'string' || !ORDER_STATUSES.includes(status as QiOrderStatus)) {
    return null;
  }
  if (!isPositiveInteger(record.price_iqd)) return null;
  const coinAmount = record.coin_amount;
  const serviceCode = record.service_code;
  if (kind === 'coin_pack' && !isPositiveInteger(coinAmount)) return null;
  if (kind === 'service' && (typeof serviceCode !== 'string' || !serviceCode.trim())) {
    return null;
  }
  return {
    id: record.id,
    kind,
    title: typeof record.title_ar === 'string' && record.title_ar.trim()
      ? record.title_ar.trim()
      : kind === 'coin_pack'
        ? 'باقة عملات'
        : 'خدمة رقمية',
    coinAmount: kind === 'coin_pack' ? (coinAmount as number) : null,
    priceIqd: record.price_iqd,
    status: status as QiOrderStatus,
    serviceCode: kind === 'service' ? (serviceCode as string).trim() : null,
    createdAt: typeof record.created_at === 'string' ? record.created_at : '',
    paidAt: typeof record.paid_at === 'string' ? record.paid_at : null,
  };
}

export function parseOrderRows(value: unknown): QiPurchaseOrder[] {
  if (!Array.isArray(value)) return [];
  const orders: QiPurchaseOrder[] = [];
  for (const row of value) {
    const order = parseOrder(row);
    if (order) orders.push(order);
  }
  return orders;
}

export function canCreatePaymentFor(order: QiPurchaseOrder | null): boolean {
  return order !== null && order.status === 'pending';
}

export function canCancelOrder(order: QiPurchaseOrder | null): boolean {
  return order !== null && order.status === 'pending';
}

export type QiVerificationRequestState =
  | 'not_requested'
  | 'paid_pending_review'
  | 'refunded';

/**
 * حالة طلب التوثيق من طلبات الشراء وحدها. لا تقرأ profiles.is_verified
 * ولا تمنح الشارة: الدفع يسجّل الطلب، والمراجعة الإدارية تبقى منفصلة.
 */
export function describeVerificationRequest(
  orders: QiPurchaseOrder[],
): { state: QiVerificationRequestState; order: QiPurchaseOrder | null } {
  const verification = orders
    .filter(order => order.kind === 'service' && order.serviceCode === 'verification_request')
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  if (verification.length === 0) return { state: 'not_requested', order: null };
  const latest = verification[0];
  if (latest.status === 'paid') return { state: 'paid_pending_review', order: latest };
  if (latest.status === 'refunded') return { state: 'refunded', order: latest };
  return { state: 'not_requested', order: latest };
}

export const QI_VERIFICATION_STATE_LABELS: Record<QiVerificationRequestState, string> = {
  not_requested: 'لا طلب توثيق مدفوع بعد.',
  paid_pending_review: 'دُفع طلب التوثيق — بانتظار المراجعة الإدارية.',
  refunded: 'استُرد طلب التوثيق؛ لا توثيق مقابل الدفع.',
};

const EXTRA_SERVICE_TITLES: Record<string, string> = {
  verification_request: 'طلب التوثيق',
};

/** عنوان الخدمة من الكتالوج أو من رمزها المعروف؛ بلا سعر مخترع. */
export function serviceLabel(item: QiCatalogItem): string {
  return item.title || EXTRA_SERVICE_TITLES[item.serviceCode ?? ''] || 'خدمة رقمية';
}

/** فاتورة الصف: مرجع ثابت من الطلب، لا تنسيق يحتوي أي بيانات دفع. */
export function invoiceReference(order: QiPurchaseOrder): string {
  return order.id.slice(0, 8).toUpperCase();
}
