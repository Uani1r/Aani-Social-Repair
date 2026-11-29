// اختبارات دالة الحذف الإداري — بلا شبكة ولا أسرار.
//
// كل fetch مُحقون: نتحقق من تسلسل المراحل (هوية ← RPC المرحلة الأولى ← Admin
// API ← تأكيد الخادم) ومن أن النجاح لا يُعلن قبل تأكيد الاختفاء، ومن معالجة
// الفشل الجزئي وإعادة المحاولة، ومن عدم تسريب المفتاح أو المعرّفات في الرد.
//
// التشغيل: deno test supabase/functions/tests/admin-user-deletion.test.ts

import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  ADMIN_DELETE_CONFIRMATION,
  createAdminDeleteUserHandler,
  DELETION_FORBIDDEN_MESSAGE,
  DELETION_PARTIAL_MESSAGE,
  DELETION_UNAUTHORIZED_MESSAGE,
} from "../_shared/adminUserDeletion.ts";

const CALLER_ID = "11111111-1111-4111-8111-111111111111";
const TARGET_ID = "22222222-2222-4222-8222-222222222222";

type Call = { url: string; method: string; auth: string | null; body: string | null };

function env(name: string): string | undefined {
  if (name === "SUPABASE_URL") return "https://project.supabase.co";
  if (name === "SUPABASE_ANON_KEY") return "anon-key";
  if (name === "SUPABASE_SERVICE_ROLE_KEY") return "service-role-key";
  return undefined;
}

function request(body: unknown, token = "caller-token"): Request {
  return new Request("https://functions.local/admin-delete-user", {
    method: "POST",
    headers: { origin: "https://aani.app", authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function makeFetch(script: {
  callerId?: string;
  callerStatus?: number;
  prepareStatus?: number;
  prepareBody?: unknown;
  authDeleteStatus?: number;
  finalizeStatus?: number;
  finalizeBody?: unknown;
}) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      method: init?.method ?? "GET",
      auth: new Headers(init?.headers).get("authorization"),
      body: typeof init?.body === "string" ? init.body : null,
    });
    if (url.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: script.callerId ?? CALLER_ID }), {
        status: script.callerStatus ?? 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/rest/v1/rpc/aani_admin_delete_user")) {
      return new Response(JSON.stringify(script.prepareBody ?? { ok: true, phase: "anonymized" }), {
        status: script.prepareStatus ?? 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/auth/v1/admin/users/")) {
      return new Response(null, { status: script.authDeleteStatus ?? 200 });
    }
    if (url.endsWith("/rest/v1/rpc/aani_admin_delete_user_finalize")) {
      return new Response(JSON.stringify(script.finalizeBody ?? { ok: true, deleted: true }), {
        status: script.finalizeStatus ?? 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function handler(script: Parameters<typeof makeFetch>[0]) {
  const { fetchImpl, calls } = makeFetch(script);
  return { handle: createAdminDeleteUserHandler({ fetchImpl, env }), calls };
}

Deno.test("يرفض غير المسجّل بلا أي نداء للخادم", async () => {
  const { handle, calls } = handler({});
  const response = await handle(request({ userId: TARGET_ID, confirmation: ADMIN_DELETE_CONFIRMATION }, ""));
  assertEquals(response.status, 401);
  assertEquals(((await response.json()) as { error: string }).error, DELETION_UNAUTHORIZED_MESSAGE);
  assertEquals(calls.length, 0);
});

Deno.test("يرفض عبارة تأكيد غير مطابقة قبل أي نداء", async () => {
  const { handle, calls } = handler({});
  const response = await handle(request({ userId: TARGET_ID, confirmation: "delete" }));
  assertEquals(response.status, 400);
  assertEquals(calls.length, 0);
});

Deno.test("يمنع حذف المسؤول لنفسه قبل نداء RPC", async () => {
  const { handle, calls } = handler({ callerId: TARGET_ID });
  const response = await handle(request({ userId: TARGET_ID, confirmation: ADMIN_DELETE_CONFIRMATION }));
  assertEquals(response.status, 403);
  assertEquals(((await response.json()) as { phase: string }).phase, "authorize");
  assertEquals(calls.filter((call) => call.url.includes("/rpc/")).length, 0);
});

Deno.test("نجاح كامل: هوية ← RPC المرحلة الأولى ← Admin API ← تأكيد الخادم", async () => {
  const { handle, calls } = handler({});
  const response = await handle(
    request({ userId: TARGET_ID, confirmation: ADMIN_DELETE_CONFIRMATION, reason: "إساءة" }),
  );
  const body = (await response.json()) as { success: boolean; phase: string };
  assertEquals(response.status, 200);
  assertEquals(body.success, true);
  assertEquals(body.phase, "completed");
  assertEquals(calls.map((call) => call.url), [
    "https://project.supabase.co/auth/v1/user",
    "https://project.supabase.co/rest/v1/rpc/aani_admin_delete_user",
    `https://project.supabase.co/auth/v1/admin/users/${TARGET_ID}?should_soft_delete=false`,
    "https://project.supabase.co/rest/v1/rpc/aani_admin_delete_user_finalize",
  ]);
  // Admin API يُنادى بمفتاح الخدمة، والمرحلتان برمز المسؤول وحده.
  assertEquals(calls[2].auth, "Bearer service-role-key");
  assertEquals(calls[1].auth, "Bearer caller-token");
  assertEquals(calls[3].auth, "Bearer caller-token");
  // السبب يُمرّر إلى المرحلة الأولى، والعبارة الخادمية فقط.
  assertEquals(calls[1].body, JSON.stringify({
    p_user_id: TARGET_ID,
    p_confirm: ADMIN_DELETE_CONFIRMATION,
    p_reason: "إساءة",
  }));
});

Deno.test("رفض الصلاحية من RPC: فشل صريح بلا حذف سجل الدخول", async () => {
  const { handle, calls } = handler({ prepareStatus: 403, prepareBody: { message: "not authorized" } });
  const response = await handle(request({ userId: TARGET_ID, confirmation: ADMIN_DELETE_CONFIRMATION }));
  assertEquals(response.status, 403);
  assertEquals(((await response.json()) as { error: string }).error, DELETION_FORBIDDEN_MESSAGE);
  assertEquals(calls.some((call) => call.url.includes("/auth/v1/admin/users/")), false);
});

Deno.test("فشل Admin API: يعلن فشلاً جزئياً ولا يؤكد الحذف", async () => {
  const { handle, calls } = handler({ authDeleteStatus: 500 });
  const response = await handle(request({ userId: TARGET_ID, confirmation: ADMIN_DELETE_CONFIRMATION }));
  assertEquals(response.status, 502);
  assertEquals(((await response.json()) as { phase: string }).phase, "auth");
  assertEquals(calls.some((call) => call.url.endsWith("aani_admin_delete_user_finalize")), false);
});

Deno.test("Admin API يعيد 404 (محذوف سابقاً) ثم يؤكد فشل التحقق: لا نجاح", async () => {
  const { handle } = handler({ authDeleteStatus: 404, finalizeBody: { ok: false, error: "auth user still present" } });
  const response = await handle(request({ userId: TARGET_ID, confirmation: ADMIN_DELETE_CONFIRMATION }));
  assertEquals(response.status, 502);
  assertEquals(((await response.json()) as { phase: string }).phase, "finalize");
});

Deno.test("إعادة المحاولة: 404 على سجل محذوف تعدّ نجاحاً إن أكد الخادم الاختفاء", async () => {
  const { handle } = handler({ authDeleteStatus: 404 });
  const response = await handle(request({ userId: TARGET_ID, confirmation: ADMIN_DELETE_CONFIRMATION }));
  assertEquals(response.status, 200);
  assertEquals(((await response.json()) as { success: boolean }).success, true);
});

Deno.test("لا يُسرَّب المفتاح ولا معرّف المسؤول في الرد", async () => {
  const { handle } = handler({});
  const response = await handle(request({ userId: TARGET_ID, confirmation: ADMIN_DELETE_CONFIRMATION }));
  const text = await response.text();
  assertEquals(text.includes("service-role-key"), false);
  assertEquals(text.includes(CALLER_ID), false);
  assertEquals(text.includes(DELETION_PARTIAL_MESSAGE), false);
});
