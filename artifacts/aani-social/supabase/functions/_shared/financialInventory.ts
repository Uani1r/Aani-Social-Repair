// جلب محتوى الجرد المالي من مصدر خاص — تحقق خادمي كامل، وCORS بنطاقات معتمدة.
//
// المشكلة التي يحلّها هذا الملف: محتوى التقرير كان ملفاً في المستودع العام
// فيُضمَّن في حزمة العميل، فحص React لا يحمي شيئاً. الآن:
// 1) المحتوى **لا** يوجد هنا: يُحفظ في حاوية Supabase Storage خاصة،
//    ولا يوجد نصّه في هذا الملف ولا في أي ملف عميل أو ترحيل عام.
// 2) CORS: لا يُقبل أي Origin. المسموح فقط الأصل المنشور المعتمد
//    (`PUBLISHED_FINANCIAL_INVENTORY_ORIGIN`) وأي أصل https إضافي يضعه
//    المالك في `FINANCIAL_INVENTORY_ALLOWED_ORIGINS`. أي Origin آخر → 403
//    بلا `Access-Control-Allow-Origin` وبلا أي نداء خارجي. لا wildcard.
//    الطلب بلا Origin (خادم إلى خادم) يمرّ بلا ترويسة CORS.
// 3) الهوية أولاً من رمز الجلسة (`Authorization: Bearer`) فقط، ولا معرّف من الجسم.
//    غياب الرمز → 401 حتى لو غابت إعدادات البيئة، وبلا أي نداء خارجي.
// 4) ثم إعداد الخادم (URL + anon + service role) بعد وجود الهوية فقط؛ غيابه → 500.
// 5) ثم الدور من `aani_current_account_role` ويجب أن يكون `founder`، قبل أي قراءة مخزن.
// 6) ثم الصلاحية القائمة `core.founder.financial.read` عبر `aani_has_permission`،
//    قبل أي قراءة مخزن. أي فشل أو غياب → 403 بلا قراءة.
// 7) قراءة الحاوية الخاصة بمفتاح الخدمة بعد التحقق وحده. المفتاح لا يُعاد
//    للعميل ولا يُطبع، ولا يُستخدم لتقييم صلاحية المستدعي.
// 8) الرد 200 محتواه كما هو من المصدر الخاص، بلا تخزين مؤقت (no-store).
// 9) غياب الملف → 404 صريح (إعداد يدوي مطلوب)، والفشل أو محتوى غير صالح → 502.

export const FINANCIAL_INVENTORY_FUNCTION = "financial-inventory";
export const FINANCIAL_INVENTORY_PERMISSION = "core.founder.financial.read";
export const DEFAULT_FINANCIAL_INVENTORY_BUCKET = "founder-financial-inventory";
export const DEFAULT_FINANCIAL_INVENTORY_OBJECT = "report.json";

/** الأصل المنشور المعتمد للتطبيق (عنوان التشغيل الحالي، https فقط). */
export const PUBLISHED_FINANCIAL_INVENTORY_ORIGIN = "https://aani-social-repair.onrender.com";

/** متغير اختياري لنطاقات إضافية معتمدة (https فقط، مفصولة بفواصل). */
export const FINANCIAL_INVENTORY_ALLOWED_ORIGINS_ENV = "FINANCIAL_INVENTORY_ALLOWED_ORIGINS";

export const INVENTORY_ORIGIN_FORBIDDEN_MESSAGE = "رفض الخادم: Origin غير معتمد لهذه الدالة.";
export const INVENTORY_UNAUTHORIZED_MESSAGE = "يجب تسجيل الدخول بحساب المؤسس المالي.";
export const INVENTORY_FORBIDDEN_MESSAGE = "رفض الخادم: هذا المحتوى للمؤسس المالي وحده.";
export const INVENTORY_NOT_PUBLISHED_MESSAGE = "لم يُرفع محتوى الجرد إلى المصدر الخاص بعد.";
export const INVENTORY_CONFIG_MESSAGE = "المصدر الخاص غير مهيّأ على الخادم بعد.";
export const INVENTORY_FAILED_MESSAGE = "تعذّر جلب محتوى الجرد من المصدر الخاص.";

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

/** النطاقات الإضافية المعتمدة من متغير البيئة: كل عنصر يُفحص كأصل https. */
function extraOrigins(value: string | undefined): string[] {
  if (!value) return [];
  const origins: string[] = [];
  for (const item of value.split(",")) {
    const origin = parseOrigin(item);
    if (origin) origins.push(origin);
  }
  return origins;
}

/** مجموعة المسموح: الأصل المنشور المعتمد + النطاقات الإضافية من البيئة. */
function allowedOrigins(extra: string | undefined): Set<string> {
  return new Set([
    PUBLISHED_FINANCIAL_INVENTORY_ORIGIN.toLowerCase(),
    ...extraOrigins(extra),
  ]);
}

function corsHeaders(origin: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
  // لا ترويسة سماح بلا أصل معتمد: غياب الأصل يعني عميلاً غير متصفح.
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
    // 1) CORS أولاً: أي Origin غير معتمد يُرفض بلا أي نداء خارجي.
    const rawOrigin = request.headers.get("origin");
    const requestOrigin = parseOrigin(rawOrigin);
    const allowed = allowedOrigins(deps.env(FINANCIAL_INVENTORY_ALLOWED_ORIGINS_ENV));
    if (rawOrigin && (!requestOrigin || !allowed.has(requestOrigin))) {
      return jsonResponse({ error: INVENTORY_ORIGIN_FORBIDDEN_MESSAGE }, 403, null);
    }
    const corsOrigin = requestOrigin;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(corsOrigin) });
    }
    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed." }, 405, corsOrigin);
    }

    // 2) الهوية أولاً: لا رمز جلسة → 401 فوراً، بلا أي نداء خارجي.
    const accessToken = requireBearerToken(request.headers.get("authorization"));
    if (!accessToken) {
      return jsonResponse({ error: INVENTORY_UNAUTHORIZED_MESSAGE }, 401, corsOrigin);
    }

    // 3) ثم الإعداد: بعد وجود الهوية فقط، غياب الإعداد → 500 بلا أي نداء خارجي.
    const supabaseUrl = deps.env("SUPABASE_URL")?.replace(/\/+$/, "");
    const anonKey = deps.env("SUPABASE_ANON_KEY");
    const serviceRoleKey = deps.env("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse({ error: INVENTORY_CONFIG_MESSAGE }, 500, corsOrigin);
    }

    // 4) ثم الدور من الخادم: مؤسس مالي فقط، قبل أي قراءة مخزن.
    const role = await callRpc(supabaseUrl, anonKey, accessToken, "aani_current_account_role", {});
    if (!role.ok) {
      return jsonResponse({ error: INVENTORY_FORBIDDEN_MESSAGE }, 403, corsOrigin);
    }
    if (role.data !== "founder") {
      return jsonResponse({ error: INVENTORY_FORBIDDEN_MESSAGE }, 403, corsOrigin);
    }

    // 5) الصلاحية القائمة: تُقرأ من الخادم برمز المستدعي نفسه.
    const permission = await callRpc(supabaseUrl, anonKey, accessToken, "aani_has_permission", {
      p_permission: FINANCIAL_INVENTORY_PERMISSION,
    });
    if (!permission.ok) {
      return jsonResponse({ error: INVENTORY_FORBIDDEN_MESSAGE }, 403, corsOrigin);
    }
    if (permission.data !== true) {
      return jsonResponse({ error: INVENTORY_FORBIDDEN_MESSAGE }, 403, corsOrigin);
    }

    // 6) بعد التحقق وحده: قراءة الحاوية الخاصة بمفتاح الخدمة (لا يُعاد للعميل).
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
      return jsonResponse({ error: INVENTORY_NOT_PUBLISHED_MESSAGE }, 404, corsOrigin);
    }
    if (!download.ok) {
      return jsonResponse({ error: INVENTORY_FAILED_MESSAGE }, 502, corsOrigin);
    }

    const text = await download.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return jsonResponse({ error: INVENTORY_FAILED_MESSAGE }, 502, corsOrigin);
    }

    const headers = new Headers(corsHeaders(corsOrigin));
    headers.set("Content-Type", "application/json");
    return new Response(text, { status: 200, headers });
  };
}
