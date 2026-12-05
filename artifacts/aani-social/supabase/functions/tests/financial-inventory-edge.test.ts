// اختبارات دالة الجرد المالي الخاصة — بلا شبكة ولا أسرار.
//
// كل fetch مُحقون: نتحقق من أن Origin غير المعتمد يُرفض قبل أي نداء، وأن الأصل
// المنشور المعتمد والنطاقات الإضافية من البيئة تُقبل، وأن التحقق الخادمي
// (الجلسة ← الدور ← الصلاحية) يسبق قراءة الحاوية الخاصة دائماً، وأن أي حساب
// آخر أو أي فشل يُرفض قبل أي قراءة مخزن، وأن رد النجاح محتواه كما هو من المصدر
// الخاص بلا تخزين مؤقت، وأن المفتاح لا يُعاد للعميل.
//
// التشغيل: deno test supabase/functions/tests/financial-inventory-edge.test.ts

import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  createFinancialInventoryHandler,
  DEFAULT_FINANCIAL_INVENTORY_BUCKET,
  DEFAULT_FINANCIAL_INVENTORY_OBJECT,
  FINANCIAL_INVENTORY_ALLOWED_ORIGINS_ENV,
  FINANCIAL_INVENTORY_PERMISSION,
  INVENTORY_CONFIG_MESSAGE,
  INVENTORY_FAILED_MESSAGE,
  INVENTORY_FORBIDDEN_MESSAGE,
  INVENTORY_NOT_PUBLISHED_MESSAGE,
  INVENTORY_ORIGIN_FORBIDDEN_MESSAGE,
  INVENTORY_UNAUTHORIZED_MESSAGE,
  PUBLISHED_FINANCIAL_INVENTORY_ORIGIN,
} from "../_shared/financialInventory.ts";

const SUPABASE_URL = "https://project.supabase.co";
const ANON_KEY = "anon-key";
const SERVICE_KEY = "service-role-key";
const ORIGIN = PUBLISHED_FINANCIAL_INVENTORY_ORIGIN;
const REPORT_JSON = JSON.stringify({
  title: "جرد",
  subtitle: "مرجع",
  reference: [{ label: "الفرع", value: "main" }],
  sections: [{ id: "scope", title: "النطاق", blocks: [{ kind: "paragraph", text: "نص" }] }],
});

type Call = {
  url: string;
  method: string;
  authorization: string | null;
  apikey: string | null;
  body: string | null;
};

type Script = {
  roleStatus?: number;
  roleBody?: unknown;
  permissionStatus?: number;
  permissionBody?: unknown;
  storageStatus?: number;
  storageBody?: string;
  env?: (name: string) => string | undefined;
};

function baseEnv(name: string): string | undefined {
  if (name === "SUPABASE_URL") return SUPABASE_URL;
  if (name === "SUPABASE_ANON_KEY") return ANON_KEY;
  if (name === "SUPABASE_SERVICE_ROLE_KEY") return SERVICE_KEY;
  return undefined;
}

function getRequest(token = "caller-token", origin: string | null = ORIGIN): Request {
  const headers: Record<string, string> = {};
  if (origin) headers.origin = origin;
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request("https://functions.local/financial-inventory", { method: "GET", headers });
}

function handler(script: Script = {}) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const url = String(input);
    calls.push({
      url,
      method: init?.method ?? "GET",
      authorization: headers.get("authorization"),
      apikey: headers.get("apikey"),
      body: typeof init?.body === "string" ? init.body : null,
    });
    if (url.endsWith("/rest/v1/rpc/aani_current_account_role")) {
      return new Response(JSON.stringify(script.roleBody ?? "founder"), {
        status: script.roleStatus ?? 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/rest/v1/rpc/aani_has_permission")) {
      return new Response(JSON.stringify(script.permissionBody ?? true), {
        status: script.permissionStatus ?? 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/storage/v1/object/")) {
      return new Response(script.storageStatus === 404 ? "" : script.storageBody ?? REPORT_JSON, {
        status: script.storageStatus ?? 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  return {
    handle: createFinancialInventoryHandler({ fetchImpl, env: script.env ?? baseEnv }),
    calls,
  };
}

function storageCalls(calls: Call[]): Call[] {
  return calls.filter((call) => call.url.includes("/storage/v1/object/"));
}

Deno.test("يرفض Origin غير معتمد قبل أي جلسة أو نداء خارجي", async () => {
  const { handle, calls } = handler();
  const response = await handle(getRequest("caller-token", "https://evil.example"));
  assertEquals(response.status, 403);
  assertEquals(((await response.json()) as { error: string }).error, INVENTORY_ORIGIN_FORBIDDEN_MESSAGE);
  assertEquals(response.headers.get("access-control-allow-origin"), null);
  assertEquals(calls.length, 0);
});

Deno.test("يرفض OPTIONS من Origin غير معتمد بلا أي نداء", async () => {
  const { handle, calls } = handler();
  const response = await handle(new Request("https://functions.local/financial-inventory", {
    method: "OPTIONS",
    headers: { origin: "https://evil.example" },
  }));
  assertEquals(response.status, 403);
  assertEquals(response.headers.get("access-control-allow-origin"), null);
  assertEquals(calls.length, 0);
});

Deno.test("يقبل النطاق المنشور المعتمد ويعيده في ترويسة CORS", async () => {
  const { handle, calls } = handler();
  const response = await handle(getRequest());
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("access-control-allow-origin"), ORIGIN);
  assertEquals(storageCalls(calls).length, 1);
});

Deno.test("يقبل نطاقاً إضافياً معتمداً من البيئة ويعيده في ترويسة CORS", async () => {
  const extra = "https://preview.example";
  const { handle } = handler({
    env: (name) => (name === FINANCIAL_INVENTORY_ALLOWED_ORIGINS_ENV ? extra : baseEnv(name)),
  });
  const response = await handle(getRequest("caller-token", extra));
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("access-control-allow-origin"), extra);
});

Deno.test("طلب بلا Origin يمرّ بلا ترويسة CORS", async () => {
  const { handle, calls } = handler();
  const response = await handle(getRequest("caller-token", null));
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("access-control-allow-origin"), null);
  assertEquals(storageCalls(calls).length, 1);
});

Deno.test("يرفض غير المسجّل بلا أي نداء للخادم", async () => {
  const { handle, calls } = handler();
  const response = await handle(getRequest(""));
  assertEquals(response.status, 401);
  assertEquals(((await response.json()) as { error: string }).error, INVENTORY_UNAUTHORIZED_MESSAGE);
  assertEquals(calls.length, 0);
});

Deno.test("غياب Bearer يعيد 401 حتى مع غياب إعداد البيئة وبلا أي نداء خارجي", async () => {
  const { handle, calls } = handler({ env: () => undefined });
  const response = await handle(getRequest(""));
  assertEquals(response.status, 401);
  assertEquals(((await response.json()) as { error: string }).error, INVENTORY_UNAUTHORIZED_MESSAGE);
  assertEquals(calls.length, 0);
});

Deno.test("يرفض كل دور غير founder قبل أي قراءة مخزن", async () => {
  for (const role of ["admin", "official", "user", "founder "]) {
    const { handle, calls } = handler({ roleBody: role });
    const response = await handle(getRequest());
    assertEquals(response.status, 403);
    assertEquals(((await response.json()) as { error: string }).error, INVENTORY_FORBIDDEN_MESSAGE);
    assertEquals(storageCalls(calls).length, 0);
  }
});

Deno.test("يرفض فشل قراءة الدور بلا أي قراءة مخزن", async () => {
  const { handle, calls } = handler({ roleStatus: 500, roleBody: { message: "boom" } });
  const response = await handle(getRequest());
  assertEquals(response.status, 403);
  assertEquals(storageCalls(calls).length, 0);
});

Deno.test("يرفض غياب الصلاحية core.founder.financial.read قبل أي قراءة مخزن", async () => {
  for (const script of [
    { permissionStatus: 500, permissionBody: { message: "boom" } },
    { permissionBody: false },
    { permissionBody: "true" },
  ]) {
    const { handle, calls } = handler(script);
    const response = await handle(getRequest());
    assertEquals(response.status, 403);
    assertEquals(storageCalls(calls).length, 0);
  }
});

Deno.test("يجلب المحتوى للمؤسس المالي بعد التحقق وحده بمفتاح الخدمة", async () => {
  const { handle, calls } = handler();
  const response = await handle(getRequest());
  assertEquals(response.status, 200);
  const body = await response.text();
  assertEquals(body, REPORT_JSON);
  assertEquals(response.headers.get("cache-control"), "no-store");

  // الترتيب: الدور ← الصلاحية ← الحاوية الخاصة، ورمز المستدعي هو المستخدم.
  assertEquals(calls.map((call) => call.url), [
    `${SUPABASE_URL}/rest/v1/rpc/aani_current_account_role`,
    `${SUPABASE_URL}/rest/v1/rpc/aani_has_permission`,
    `${SUPABASE_URL}/storage/v1/object/${DEFAULT_FINANCIAL_INVENTORY_BUCKET}/${DEFAULT_FINANCIAL_INVENTORY_OBJECT}`,
  ]);
  assertEquals(calls[0].authorization, "Bearer caller-token");
  assertEquals(calls[0].apikey, ANON_KEY);
  assertEquals(calls[1].authorization, "Bearer caller-token");
  assertEquals(calls[1].body, JSON.stringify({ p_permission: FINANCIAL_INVENTORY_PERMISSION }));

  // قراءة الحاوية الخاصة بمفتاح الخدمة وحده، والمفتاح لا يُعاد للعميل.
  assertEquals(storageCalls(calls)[0].authorization, `Bearer ${SERVICE_KEY}`);
  assertEquals(storageCalls(calls)[0].apikey, SERVICE_KEY);
  assertEquals(body.includes(SERVICE_KEY), false);
  assertEquals(body.includes("caller-token"), false);
});

Deno.test("غياب الملف يعود 404 صريحاً لا محتوى بديلاً", async () => {
  const { handle } = handler({ storageStatus: 404 });
  const response = await handle(getRequest());
  assertEquals(response.status, 404);
  assertEquals(((await response.json()) as { error: string }).error, INVENTORY_NOT_PUBLISHED_MESSAGE);
});

Deno.test("فشل قراءة الحاوية أو محتواها غير الصالح يعود 502", async () => {
  for (const script of [
    { storageStatus: 503 },
    { storageBody: "not json" },
    { storageBody: "null" },
    { storageBody: "[]" },
  ]) {
    const { handle } = handler(script);
    const response = await handle(getRequest());
    assertEquals(response.status, 502);
    assertEquals(((await response.json()) as { error: string }).error, INVENTORY_FAILED_MESSAGE);
  }
});

Deno.test("غياب إعداد الخادم مع وجود Bearer يعود 500 بلا أي نداء", async () => {
  const { handle, calls } = handler({
    env: (name) => (name === "SUPABASE_URL" ? SUPABASE_URL : undefined),
  });
  const response = await handle(getRequest());
  assertEquals(response.status, 500);
  assertEquals(((await response.json()) as { error: string }).error, INVENTORY_CONFIG_MESSAGE);
  assertEquals(calls.length, 0);
});

Deno.test("طرق غير GET تُرفض 405، وOPTIONS يعود 204", async () => {
  const { handle, calls } = handler();
  const post = new Request("https://functions.local/financial-inventory", {
    method: "POST",
    headers: { origin: ORIGIN, authorization: "Bearer caller-token" },
    body: "{}",
  });
  assertEquals((await handle(post)).status, 405);
  assertEquals(calls.length, 0);

  const options = new Request("https://functions.local/financial-inventory", {
    method: "OPTIONS",
    headers: { origin: ORIGIN },
  });
  const response = await handle(options);
  assertEquals(response.status, 204);
  assertEquals(response.headers.get("access-control-allow-methods"), "GET, OPTIONS");
  assertEquals(response.headers.get("access-control-allow-origin"), ORIGIN);
  assertEquals(calls.length, 0);
});
