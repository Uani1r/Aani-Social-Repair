// حذف إداري لمستخدم آخر — عبر Supabase Admin API، بلا أسرار في العميل.
//
// التصميم:
// 1) الهوية من رمز الجلسة الموثّق فقط (`/auth/v1/user`)، ولا `admin_id` من
//    جسم الطلب. Service Role Key يبقى في بيئة الدالة وحدها، ولا يُعاد للعميل.
// 2) صلاحية `admin.users.delete` ومنع النفس والحسابات المحمية تُفرض خادمياً في
//    `aani_admin_delete_user` (security definer، الهوية من auth.uid())، لا هنا.
//    الدالة تناديها برمز المسؤول نفسه فلا تُتجاوز أي قاعدة RPC.
// 3) المرحلة الأولى (إخفاء الهوية + التعطيل الدائم + الطابور) تُنفَّذ في RPC
//    واحدة. إعادة المحاولة آمنة: لا تعطيل مكرّر، والاسم البديل ثابت.
// 4) حذف سجل الدخول يتم عبر `DELETE /auth/v1/admin/users/{id}` بمفتاح الخدمة.
//    الرمز 404 = محذوف سابقاً، فيُعدّ نجاحاً (idempotent) لا فشلاً مضلّلاً.
// 5) لا يُعلن النجاح إلا بعد `aani_admin_delete_user_finalize` الذي يتحقق من
//    اختفاء الصف من auth.users فعلاً. فشل جزئي = استجابة فشل صريحة مع المرحلة،
//    والطلب نفسه قابل لإعادة التنفيذ.
// 6) لا يُطبع أي رمز أو معرّف أو جسم خطأ: رموز حالة فقط.

export const ADMIN_USER_DELETION_FUNCTION = "admin-delete-user";
export const ADMIN_DELETE_CONFIRMATION = "DELETE_ACCOUNT";

export const DELETION_UNAUTHORIZED_MESSAGE = "يجب تسجيل الدخول بحساب إداري.";
export const DELETION_CONFIRMATION_MESSAGE = "عبارة تأكيد الحذف غير مطابقة.";
export const DELETION_FORBIDDEN_MESSAGE = "رفض الخادم الحذف: صلاحية أو هدف غير مسموح.";
export const DELETION_PARTIAL_MESSAGE =
  "أُخفيت هوية الحساب وعُطّل، لكن حذف سجل الدخول لم يكتمل. أعد المحاولة.";
export const DELETION_FAILED_MESSAGE = "تعذّر حذف المستخدم. لم يُحذف سجل الدخول.";

type Deps = {
  fetchImpl: typeof fetch;
  env: (name: string) => string | undefined;
};

function corsHeaders(origin: string | null): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function createAdminDeleteUserHandler(deps: Deps): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed." }, 405, origin);
    }

    const supabaseUrl = deps.env("SUPABASE_URL")?.replace(/\/+$/, "");
    const anonKey = deps.env("SUPABASE_ANON_KEY");
    const serviceRoleKey = deps.env("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse({ error: DELETION_FAILED_MESSAGE, phase: "config" }, 500, origin);
    }

    const accessToken = requireBearerToken(request.headers.get("authorization"));
    if (!accessToken) {
      return jsonResponse({ error: DELETION_UNAUTHORIZED_MESSAGE }, 401, origin);
    }

    let body: { userId?: unknown; confirmation?: unknown; reason?: unknown };
    try {
      body = (await request.json()) as { userId?: unknown; confirmation?: unknown; reason?: unknown };
    } catch {
      return jsonResponse({ error: DELETION_CONFIRMATION_MESSAGE }, 400, origin);
    }
    if (!body || body.confirmation !== ADMIN_DELETE_CONFIRMATION) {
      return jsonResponse({ error: DELETION_CONFIRMATION_MESSAGE }, 400, origin);
    }
    const targetId = typeof body.userId === "string" ? body.userId.trim() : "";
    if (!targetId) {
      return jsonResponse({ error: DELETION_CONFIRMATION_MESSAGE }, 400, origin);
    }
    const reason = typeof body.reason === "string" ? body.reason.slice(0, 500) : "";

    const callerHeaders = {
      apikey: anonKey,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    };

    try {
      // 1) هوية المسؤول من الرمز نفسه (لا تُقبل من الجسم).
      const userResponse = await deps.fetchImpl(`${supabaseUrl}/auth/v1/user`, {
        headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
      });
      if (!userResponse.ok) {
        return jsonResponse({ error: DELETION_UNAUTHORIZED_MESSAGE }, 401, origin);
      }
      const sessionUser = (await userResponse.json()) as { id?: unknown };
      const callerId = typeof sessionUser?.id === "string" ? sessionUser.id : "";
      if (!callerId) {
        return jsonResponse({ error: DELETION_UNAUTHORIZED_MESSAGE }, 401, origin);
      }
      if (callerId === targetId) {
        // منع حذف الذات: القاعدة نفسها مفروضة في RPC أيضاً.
        return jsonResponse({ error: DELETION_FORBIDDEN_MESSAGE, phase: "authorize" }, 403, origin);
      }

      // 2) المرحلة الأولى بصلاحية المسؤول نفسه: صلاحية + هدف + عبارة + إخفاء هوية.
      const prepareResponse = await deps.fetchImpl(`${supabaseUrl}/rest/v1/rpc/aani_admin_delete_user`, {
        method: "POST",
        headers: callerHeaders,
        body: JSON.stringify({
          p_user_id: targetId,
          p_confirm: ADMIN_DELETE_CONFIRMATION,
          p_reason: reason,
        }),
      });
      if (!prepareResponse.ok) {
        // 401/403 من RPC = رفض صلاحية/هدف محمي؛ 4xx أخرى = مدخلات.
        const status = prepareResponse.status >= 500 ? 502 : 403;
        return jsonResponse({ error: DELETION_FORBIDDEN_MESSAGE, phase: "authorize" }, status, origin);
      }
      const prepared = await prepareResponse.json().catch(() => null);
      if (!isRecord(prepared) || prepared.ok !== true) {
        return jsonResponse({ error: DELETION_FORBIDDEN_MESSAGE, phase: "authorize" }, 403, origin);
      }

      // 3) حذف سجل الدخول بمفتاح الخدمة (لا يغادر بيئة الدالة).
      const deleteResponse = await deps.fetchImpl(
        `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(targetId)}?should_soft_delete=false`,
        {
          method: "DELETE",
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
          },
        },
      );
      // 404: محذوف سابقاً — إعادة المحاولة بعد فشل جزئي تُكمل بلا فساد بيانات.
      if (!deleteResponse.ok && deleteResponse.status !== 404) {
        console.error(`[admin-delete-user] auth deletion failed: status ${deleteResponse.status}`);
        return jsonResponse({ error: DELETION_PARTIAL_MESSAGE, phase: "auth" }, 502, origin);
      }

      // 4) تأكيد الخادم أن الصف اختفى فعلاً قبل أي نجاح.
      const finalizeResponse = await deps.fetchImpl(
        `${supabaseUrl}/rest/v1/rpc/aani_admin_delete_user_finalize`,
        {
          method: "POST",
          headers: callerHeaders,
          body: JSON.stringify({ p_user_id: targetId }),
        },
      );
      if (!finalizeResponse.ok) {
        return jsonResponse({ error: DELETION_PARTIAL_MESSAGE, phase: "finalize" }, 502, origin);
      }
      const finalized = await finalizeResponse.json().catch(() => null);
      if (!isRecord(finalized) || finalized.ok !== true) {
        return jsonResponse({ error: DELETION_PARTIAL_MESSAGE, phase: "finalize" }, 502, origin);
      }

      return jsonResponse(
        { success: true, userId: targetId, phase: "completed", alreadyAnonymized: prepared.changed === false },
        200,
        origin,
      );
    } catch {
      console.error("[admin-delete-user] unexpected failure");
      return jsonResponse({ error: DELETION_FAILED_MESSAGE, phase: "unexpected" }, 500, origin);
    }
  };
}
