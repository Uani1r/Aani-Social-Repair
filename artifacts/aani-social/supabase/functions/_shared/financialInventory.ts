// جلب محتوى الجرد المالي من مصدر خاص — تحقق خادمي كامل.
//
// المشكلة التي يحلّها هذا الملف: محتوى التقرير كان ملفاً في المستودع العام
// فيُضمَّن في حزمة العميل، فحص React لا يحمي شيئاً. الآن:
// 1) المحتوى **لا** يوجد هنا: يُحفظ في حاوية Supabase Storage خاصة،
//    ولا يوجد نصّه في هذا الملف ولا في أي ملف عميل أو ترحيل عام.
// 2) الهوية أولاً من رمز الجلسة (`Authorization: Bearer`) فقط، ولا معرّف من الجسم.
//    غياب الرمز → 401 حتى لو غابت إعدادات البيئة، وبلا أي نداء خارجي.
// 3) ثم إعداد الخادم (URL + anon + service role) بعد وجود الهوية فقط؛ غيابه → 500.
// 4) ثم الدور من `aani_current_account_role` ويجب أن يكون `founder`، قبل أي قراءة مخزن.
// 5) ثم الصلاحية القائمة `core.founder.financial.read` عبر `aani_has_permission`،
//    قبل أي قراءة مخزن. أي فشل أو غياب → 403 بلا قراءة.
// 6) قراءة الحاوية الخاصة بمفتاح الخدمة بعد التحقق وحده. المفتاح لا يُعاد
//    للعميل ولا يُطبع، ولا يُستخدم لتقييم صلاحية المستدعي.
// 7) الرد 200 محتواه كما هو من المصدر الخاص، بلا تخزين مؤقت (no-store).
// 8) غياب الملف → 404 صريح (إعداد يدوي مطلوب)، والفشل أو محتوى غير صالح → 502.

export const FINANCIAL_INVENTORY_FUNCTION = "financial-inventory";
export const FINANCIAL_INVENTORY_PERMISSION = "core.founder.financial.read";
export const DEFAULT_FINANCIAL_INVENTORY_BUCKET = "founder-financial-inventory";
export const DEFAULT_FINANCIAL_INVENTORY_OBJECT = "report.json";

export const INVENTORY_UNAUTHORIZED_MESSAGE = "يجب تسجيل الدخول بحساب المؤسس المالي.";
export const INVENTORY_FORBIDDEN_MESSAGE = "رفض الخادم: هذا المحتوى للمؤسس المالي وحده.";
export const INVENTORY_NOT_PUBLISHED_MESSAGE = "لم يُرفع محتوى الجرد إلى المصدر الخاص بعد.";
export const INVENTORY_CONFIG_MESSAGE = "المصدر الخاص غير مهيّأ على الخادم بعد.";
export const INVENTORY_FAILED_MESSAGE = "تعذّر جلب محتوى الجرد من المصدر الخاص.";

type Deps = {
  fetchImpl: typeof fetch;
  env: (name: string) => string | undefined;
};

function corsHeaders(origin: string | null): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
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

export function createFinancialInventoryHandler(deps: Deps): (request: Request) => Promise<Response> {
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

  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed." }, 405, origin);
    }

    // 1) الهوية أولاً: لا رمز جلسة → 401 فوراً، بلا أي نداء خارجي.
    const accessToken = requireBearerToken(request.headers.get("authorization"));
    if (!accessToken) {
      return jsonResponse({ error: INVENTORY_UNAUTHORIZED_MESSAGE }, 401, origin);
    }

    // 2) ثم الإعداد: بعد وجود الهوية فقط، غياب الإعداد → 500 بلا أي نداء خارجي.
    const supabaseUrl = deps.env("SUPABASE_URL")?.replace(/\/+$/, "");
    const anonKey = deps.env("SUPABASE_ANON_KEY");
    const serviceRoleKey = deps.env("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse({ error: INVENTORY_CONFIG_MESSAGE }, 500, origin);
    }

    // 3) ثم الدور من الخادم: مؤسس مالي فقط، قبل أي قراءة مخزن.
    const role = await callRpc(supabaseUrl, anonKey, accessToken, "aani_current_account_role", {});
    if (!role.ok) {
      return jsonResponse({ error: INVENTORY_FORBIDDEN_MESSAGE }, 403, origin);
    }
    if (role.data !== "founder") {
      return jsonResponse({ error: INVENTORY_FORBIDDEN_MESSAGE }, 403, origin);
    }

    // الصلاحية القائمة: تُقرأ من الخادم برمز المستدعي نفسه.
    const allowed = await callRpc(supabaseUrl, anonKey, accessToken, "aani_has_permission", {
      p_permission: FINANCIAL_INVENTORY_PERMISSION,
    });
    if (!allowed.ok) {
      return jsonResponse({ error: INVENTORY_FORBIDDEN_MESSAGE }, 403, origin);
    }
    if (allowed.data !== true) {
      return jsonResponse({ error: INVENTORY_FORBIDDEN_MESSAGE }, 403, origin);
    }

    // بعد التحقق وحده: قراءة الحاوية الخاصة بمفتاح الخدمة (لا يُعاد للعميل).
    const bucket = deps.env("FINANCIAL_INVENTORY_BUCKET") || DEFAULT_FINANCIAL_INVENTORY_BUCKET;
    const object = deps.env("FINANCIAL_INVENTORY_OBJECT") || DEFAULT_FINANCIAL_INVENTORY_OBJECT;
    const download = await deps.fetchImpl(
      `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeURIComponent(object)}`,
      {
        method: "GET",
        headers: {
          apikey: serviceRoleKey,
          authorization: `Bearer ${serviceRoleKey}`,
        },
      },
    );
    if (download.status === 404) {
      return jsonResponse({ error: INVENTORY_NOT_PUBLISHED_MESSAGE }, 404, origin);
    }
    if (!download.ok) {
      return jsonResponse({ error: INVENTORY_FAILED_MESSAGE }, 502, origin);
    }

    const text = await download.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return jsonResponse({ error: INVENTORY_FAILED_MESSAGE }, 502, origin);
    }

    const headers = new Headers(corsHeaders(origin));
    headers.set("Content-Type", "application/json");
    return new Response(text, { status: 200, headers });
  };
}
