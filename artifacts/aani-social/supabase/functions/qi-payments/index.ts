// إنشاء طلب شراء عبر Qi — طبقة الخادم وحدها.
//
// ما تفعله هذه الدالة فعلياً اليوم:
//   1) تتحقق من CORS (الأصل المنشور المعتمد فقط أو نطاقات https من البيئة).
//   2) تتحقق من جلسة المستخدم (`Authorization: Bearer`) قبل أي شيء آخر.
//   3) تُنشئ طلب شراء مستقلاً في قاعدة البيانات عبر RPC محمي، بمفتاح عملية
//      يمنع التكرار، وبمبلغ وعدد عملات يأتيان من الكتالوج لا من العميل.
//   4) تحاول إنشاء جلسة دفع Qi، فترفض دائماً بوضوح: التكامل غير مفعّل حتى
//      تصل وثائق Qi وحساب التاجر. لا رابط دفع ولا ادّعاء نجاح.
//
// لا تمنح هذه الدالة عملات ولا استحقاق خدمة: المنح في مسار تأكيد الدفع
// الخادمي وحده (Webhook بعد التحقق)، والطلب يبقى pending حتى ذلك.

import {
  allowedQiOrigins,
  createQiCheckoutSession,
  parseQiWebhookPayload,
  PUBLISHED_QI_ORIGIN,
  QI_ALLOWED_ORIGINS_ENV,
  QI_METHOD_FORBIDDEN_MESSAGE,
  QI_NOT_CONFIGURED_MESSAGE,
  QI_ORIGIN_FORBIDDEN_MESSAGE,
  QI_PAYMENT_METHOD,
  QI_PAYMENT_METHOD_LABEL,
  QI_REQUEST_INVALID_MESSAGE,
  QI_UNAUTHORIZED_MESSAGE,
  QiUnavailableError,
  qiErrorStatus,
  readQiConfiguration,
} from "../_shared/qi.ts";
import { parseQiCreatePurchaseRequest } from "../_shared/qiPurchases.ts";

export const QI_PAYMENTS_FUNCTION = "qi-payments";

type Deps = {
  fetchImpl: typeof fetch;
  env: (name: string) => string | undefined;
};

/** أصل صرف فقط: https://host[:port] بلا مسار أو استعلام أو بيانات دخول. */
function parseOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.origin === "null") return null;
    if (url.protocol !== "https:") return null;
    if (url.pathname !== "/" || url.search || url.hash) return null;
    if (url.username || url.password) return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

function corsHeaders(origin: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function jsonResponse(body: Record<string, unknown>, status: number, origin: string | null): Response {
  const headers = new Headers(corsHeaders(origin));
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(body), { status, headers });
}

function requireBearerToken(authorization: string | null): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match && match[1] ? match[1] : null;
}

type RpcResult = { ok: boolean; status: number; data: unknown };

export function createQiPaymentsHandler(deps: Deps): (request: Request) => Promise<Response> {
  async function callRpc(
    supabaseUrl: string,
    anonKey: string,
    accessToken: string,
    name: string,
    params: Record<string, unknown>,
  ): Promise<RpcResult> {
    const response = await deps.fetchImpl(`${supabaseUrl}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(params),
    });
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  }

  async function getUser(
    supabaseUrl: string,
    anonKey: string,
    accessToken: string,
  ): Promise<{ ok: boolean; id: string | null }> {
    const response = await deps.fetchImpl(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: { apikey: anonKey, authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return { ok: false, id: null };
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    const id = typeof (data as { id?: unknown } | null)?.id === "string"
      ? (data as { id: string }).id
      : null;
    return { ok: Boolean(id), id };
  }

  return async (request: Request): Promise<Response> => {
    // 1) CORS أولاً: أي Origin غير معتمد يُرفض بلا أي نداء خارجي.
    const rawOrigin = request.headers.get("origin");
    const requestOrigin = parseOrigin(rawOrigin);
    const allowed = new Set(allowedQiOrigins(deps.env).map((origin) => origin.toLowerCase()));
    if (rawOrigin && (!requestOrigin || !allowed.has(requestOrigin))) {
      return jsonResponse({ error: QI_ORIGIN_FORBIDDEN_MESSAGE }, 403, null);
    }
    const corsOrigin = requestOrigin;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(corsOrigin) });
    }
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed." }, 405, corsOrigin);
    }

    // 2) الهوية قبل كل شيء: لا جلسة → 401 بلا أي نداء خارجي.
    const accessToken = requireBearerToken(request.headers.get("authorization"));
    if (!accessToken) {
      return jsonResponse({ error: QI_UNAUTHORIZED_MESSAGE }, 401, corsOrigin);
    }

    // 3) ثم إعداد الخادم (رموز الوصول لا تُعاد للعميل أبداً).
    const supabaseUrl = deps.env("SUPABASE_URL")?.replace(/\/+$/, "");
    const anonKey = deps.env("SUPABASE_ANON_KEY");
    const serviceRoleKey = deps.env("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse({ error: "الخدمة غير مهيّأة على الخادم بعد." }, 500, corsOrigin);
    }

    // 4) جلسة حقيقية من الخادم، لا معرّف من الجسم.
    const user = await getUser(supabaseUrl, anonKey, accessToken);
    if (!user.ok || !user.id) {
      return jsonResponse({ error: QI_UNAUTHORIZED_MESSAGE }, 401, corsOrigin);
    }

    let payload: unknown = null;
    try {
      payload = await request.json();
    } catch {
      payload = null;
    }
    const parsed = parseQiCreatePurchaseRequest(payload);
    if (!parsed.ok) {
      return jsonResponse(
        { error: QI_REQUEST_INVALID_MESSAGE, detail: parsed.message },
        400,
        corsOrigin,
      );
    }

    // وسيلة الدفع في الطلب، إن أرسلت، يجب أن تكون Qi Mastercard وحدها.
    const requestedMethod = (payload as { paymentMethod?: unknown } | null)?.paymentMethod;
    if (requestedMethod !== undefined && requestedMethod !== QI_PAYMENT_METHOD) {
      return jsonResponse({ error: QI_METHOD_FORBIDDEN_MESSAGE }, 400, corsOrigin);
    }

    // 5) إنشاء الطلب في القاعدة: المبلغ والعملات من الكتالوج، والحالة pending.
    const created = await callRpc(
      supabaseUrl,
      anonKey,
      accessToken,
      "aani_qi_create_purchase_order",
      {
        p_kind: parsed.request.kind,
        p_item_code: parsed.request.itemCode,
        p_idempotency_key: parsed.request.idempotencyKey,
      },
    );
    const order = created.data as
      | {
          ok?: unknown;
          duplicate?: unknown;
          order_id?: unknown;
          status?: unknown;
          price_iqd?: unknown;
          coin_amount?: unknown;
          kind?: unknown;
        }
      | null;
    if (!created.ok || !order || order.ok !== true || typeof order.order_id !== "string") {
      return jsonResponse(
        {
          error: QI_REQUEST_INVALID_MESSAGE,
          detail: "تعذّر إنشاء الطلب؛ تحقق من العنصر المعتمد في الكتالوج.",
        },
        400,
        corsOrigin,
      );
    }

    const orderSummary: {
      id: string;
      status: string;
      priceIqd: number | null;
      coinAmount: number | null;
      kind: "coin_pack" | "service";
      duplicate: boolean;
    } = {
      id: order.order_id,
      status: typeof order.status === "string" ? order.status : "pending",
      priceIqd: typeof order.price_iqd === "number" ? order.price_iqd : null,
      coinAmount: typeof order.coin_amount === "number" ? order.coin_amount : null,
      kind: order.kind === "service" ? "service" : "coin_pack",
      duplicate: order.duplicate === true,
    };

    // 6) محاولة جلسة الدفع: ترفض دائماً اليوم، والطلب يبقى pending.
    try {
      createQiCheckoutSession({
        configuration: readQiConfiguration(deps.env),
        order: {
          id: orderSummary.id,
          kind: orderSummary.kind,
          priceIqd: orderSummary.priceIqd ?? 0,
          coinAmount: orderSummary.coinAmount,
          serviceCode: null,
        },
      });
    } catch (error) {
      const failure = error instanceof QiUnavailableError
        ? error
        : new QiUnavailableError("QI_DOCUMENTATION_PENDING", QI_NOT_CONFIGURED_MESSAGE);
      return jsonResponse(
        {
          ok: false,
          code: failure.code,
          error: failure.message,
          order: orderSummary,
          paymentMethod: QI_PAYMENT_METHOD,
          paymentMethodLabel: QI_PAYMENT_METHOD_LABEL,
        },
        qiErrorStatus(failure.code),
        corsOrigin,
      );
    }

    // لا يُبلغ عن نجاح دفع من هنا أبداً: لا رابط ولا دفع في هذه الحالة.
    return jsonResponse(
      {
        ok: false,
        error: QI_NOT_CONFIGURED_MESSAGE,
        order: orderSummary,
        paymentMethod: QI_PAYMENT_METHOD,
        paymentMethodLabel: QI_PAYMENT_METHOD_LABEL,
      },
      503,
      corsOrigin,
    );
  };
}

// تصدير مساعد للاختبار فقط: لا يُستخدم في المسار.
export const qiPaymentsPreview = {
  publishedOrigin: PUBLISHED_QI_ORIGIN,
  originEnv: QI_ALLOWED_ORIGINS_ENV,
  parseQiWebhookPayload,
};
