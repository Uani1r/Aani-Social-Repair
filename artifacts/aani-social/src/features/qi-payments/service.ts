/**
 * خدمة مشتريات Qi في التطبيق — قراءة الكتالوج والطلبات، وطلب الشراء.
 *
 * - الكتالوج والطلبات تُقرأ من قاعدة البيانات بحماية RLS: المستخدم يرى
 *   صفوفه وحدها، ولا يكتب في أي جدول.
 * - إنشاء الطلب يمر عبر دالة Edge وحدها (`qi-payments`)، وهي تتحقق من
 *   الجلسة وتنسخ المبلغ والعملات من الكتالوج. لا مبلغ ولا عملات من العميل.
 * - لا نجاح محلي: عند غياب تكامل Qi يبقى الطلب pending وتُعرض رسالة صريحة.
 * - لا يمسّ هذا الملف Sandbox ولا الهدايا ولا profiles.is_verified.
 */
import { supabase } from '@/lib/supabase';

import {
  QI_PAYMENT_METHOD,
  parseCatalogRows,
  parseOrderRows,
  type QiCatalogItem,
  type QiPurchaseOrder,
} from './model';

export const QI_PAYMENTS_FUNCTION = 'qi-payments';

export const QI_CATALOG_READ_ERROR = 'تعذّر تحميل الكتالوج الآن.';
export const QI_ORDERS_READ_ERROR = 'تعذّر تحميل سجل المشتريات الآن.';
export const QI_CREATE_FAILED = 'تعذّر إنشاء طلب الشراء الآن.';
export const QI_CREATE_RESPONSE_INVALID = 'ردّ الخادم على طلب الشراء غير صالح.';

export type QiReadResult<T> = {
  ok: boolean;
  data: T;
  error: string | null;
};

export type QiCreateResult = {
  ok: boolean;
  order: QiPurchaseOrder | null;
  code: string | null;
  message: string;
};

/**
 * ملخّص الطلب كما يعيده الخادم. يُقبل فقط pending بمبلغ موجب من الكتالوج:
 * أي ردّ آخر لا يُختلق منه طلب، ولا يُحوَّل إلى نجاح.
 */
function orderFromSummary(
  raw: unknown,
  input: { kind: 'coin_pack' | 'service'; itemCode: string },
): QiPurchaseOrder | null {
  const summary = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const orderId = summary && typeof summary.id === 'string' ? summary.id : null;
  const price = summary && typeof summary.priceIqd === 'number' && summary.priceIqd > 0
    ? summary.priceIqd
    : null;
  const coinAmount =
    summary && typeof summary.coinAmount === 'number' && summary.coinAmount > 0
      ? summary.coinAmount
      : null;
  const status = summary && summary.status === 'pending' ? ('pending' as const) : null;
  if (!orderId || !price || !status) return null;
  const kind = input.kind;
  return {
    id: orderId,
    kind,
    title: '',
    coinAmount: kind === 'coin_pack' ? coinAmount : null,
    priceIqd: price,
    status,
    serviceCode: kind === 'service' ? input.itemCode : null,
    createdAt: new Date().toISOString(),
    paidAt: null,
  };
}

/** الكتالوج المعتمد فقط: RLS يخفي غير المعتمد، والتصفية هنا احتياط. */
export async function readQiCatalog(): Promise<QiReadResult<QiCatalogItem[]>> {
  const { data, error } = await supabase
    .from('aani_qi_catalog_items')
    .select('code, kind, title_ar, description_ar, coin_amount, price_iqd, service_code')
    .eq('active', true)
    .order('sort_order', { ascending: true });
  if (error) return { ok: false, data: [], error: QI_CATALOG_READ_ERROR };
  return { ok: true, data: parseCatalogRows(data), error: null };
}

/** طلبات المستخدم وحدها (RLS)، الأحدث أولاً. */
export async function readQiOrders(): Promise<QiReadResult<QiPurchaseOrder[]>> {
  const { data, error } = await supabase
    .from('aani_qi_purchase_orders')
    .select('id, kind, title_ar, coin_amount, price_iqd, status, service_code, created_at, paid_at')
    .order('created_at', { ascending: false });
  if (error) return { ok: false, data: [], error: QI_ORDERS_READ_ERROR };
  return { ok: true, data: parseOrderRows(data), error: null };
}

export async function cancelQiOrder(
  orderId: string,
): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.rpc('aani_qi_cancel_purchase_order', { p_order_id: orderId });
  if (error) {
    return { ok: false, message: 'تعذّر إلغاء الطلب؛ لم يتغيّر شيء وأعد المحاولة.' };
  }
  const payload = data as { ok?: unknown; status?: unknown } | null;
  if (!payload || payload.ok !== true) {
    return { ok: false, message: 'لم يُلغَ الطلب؛ أعد المحاولة.' };
  }
  return { ok: true, message: 'أُلغي الطلب قبل الدفع؛ لم تُضف أي عملات.' };
}

/**
 * إنشاء طلب شراء. المبلغ والعملات من الكتالوج، والحالة من الخادم:
 * أي ردّ غير صالح أو 503 يعني «لم يُنشأ دفع»، لا نجاحاً.
 */
export async function createQiPurchase(input: {
  kind: 'coin_pack' | 'service';
  itemCode: string;
  idempotencyKey: string;
}): Promise<QiCreateResult> {
  const { data, error } = await supabase.functions.invoke(QI_PAYMENTS_FUNCTION, {
    body: {
      kind: input.kind,
      itemCode: input.itemCode,
      idempotencyKey: input.idempotencyKey,
      paymentMethod: QI_PAYMENT_METHOD,
    },
  });

  const payload = (data ?? null) as
    | {
        ok?: unknown;
        error?: unknown;
        message?: unknown;
        code?: unknown;
        order?: unknown;
      }
    | null;

  if (error) {
    // ردّ غير 2xx: نقرأ جسم الرد (503 مثلاً) لعرض سبب الخادم العربي بدقة،
    // ونستعيد الطلب الذي أُنشئ بالفعل حتى لا تضيع حالته: يبقى pending بلا
    // دفع ولا عملات، ويُعرض للمستخدم مع إعادة المحاولة بالمفتاح نفسه.
    const context = (error as { context?: unknown } | null)?.context;
    let body: unknown = null;
    if (context instanceof Response) {
      try {
        body = await context.clone().json();
      } catch {
        body = null;
      }
    }
    const bodyRecord = body && typeof body === 'object'
      ? (body as Record<string, unknown>)
      : null;
    const bodyError = bodyRecord?.error;
    return {
      ok: false,
      order: orderFromSummary(bodyRecord?.order, input),
      code: typeof bodyRecord?.code === 'string' ? bodyRecord.code : null,
      message: typeof bodyError === 'string' && bodyError.trim()
        ? bodyError.trim()
        : QI_CREATE_FAILED,
    };
  }

  if (!payload || typeof payload !== 'object') {
    return { ok: false, order: null, code: null, message: QI_CREATE_RESPONSE_INVALID };
  }

  if (payload.ok !== true) {
    return {
      ok: false,
      order: orderFromSummary(payload.order, input),
      code: typeof payload.code === 'string' ? payload.code : null,
      message: typeof payload.error === 'string' && payload.error.trim()
        ? payload.error.trim()
        : QI_CREATE_FAILED,
    };
  }

  return { ok: true, order: null, code: null, message: '' };
}
