/**
 * اختبار تكامل CORS لخدمة الـAPI — يثبت استقبال طلبات التطبيق من أصل الـWebView.
 *
 * أصل التطبيق على الأجهزة: `https://localhost` (capacitor.config.ts:
 * androidScheme=https) و`capacitor://localhost` على iOS. هذا الاختبار يشغّل
 * تطبيق Express الحقيقي (`src/app.ts`) على منفذ محلي ويستدعيه بـHTTP فعلي:
 *
 *   1. OPTIONS (preflight) من أصل التطبيق يُقبل (204) ويعيد الأصل نفسه و
 *      الطرق، ويعكس ترويسات الطلب: authorization وapikey وx-client-info
 *      وcontent-type — فلا يُرفض طلب بسبب ترويسة يحتاجها العميل.
 *   2. POST من أصل التطبيق يصل إلى المسار فعلاً (لا حجب CORS): الترويسات تصل،
 *      والرد JSON من المعالج نفسه (401/503 بلا جلسة أو بلا إعداد خادمي هنا،
 *      ولا أسرار ولا Supabase حقيقي في الاختبار).
 *   3. ترويسة إضافية غير معروفة لا تُسقط الـpreflight (انعكاس لا قائمة صلبة)،
 *      فلا يتوقف الرفع أو التشخيص عند إضافة ترويسة جديدة إلى العميل.
 *
 * لا يتصل هذا الاختبار بأي خدمة خارجية، ولا يعدّل إعدادات Render.
 */

import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

import app from "../app";

/** أصل الـWebView داخل التطبيق على Android وiOS. */
const APP_ORIGINS = ["https://localhost", "capacitor://localhost"] as const;

/** الترويسات التي يرسلها التطبيق إلى هذا الـAPI. */
const APP_HEADERS = ["authorization", "apikey", "x-client-info", "content-type"] as const;

/** المسارات التي يستدعيها التطبيق فعلاً (src/lib/apiBase.ts في الواجهة). */
const APP_ENDPOINTS: ReadonlyArray<{ path: string; method: "GET" | "POST" }> = [
  { path: "/api/health", method: "GET" },
  { path: "/api/media/imagekit-auth", method: "GET" },
  { path: "/api/media/imagekit-sign", method: "GET" },
  { path: "/api/media/upload", method: "POST" },
  { path: "/api/media/voice", method: "POST" },
  { path: "/api/feed-diagnostics", method: "POST" },
];

async function withApiServer(run: (base: string) => Promise<void>): Promise<void> {
  const server = app.listen(0);
  await new Promise<void>((resolve) => {
    server.once("listening", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => {
      // اتصالات fetch تُبقى مفتوحة (keep-alive)، فتُغلق قبل انتظار الإغلاق
      // حتى لا يتعلّق الاختبار.
      server.closeAllConnections();
      server.close(() => resolve());
    });
  }
}

test("OPTIONS من أصل التطبيق: 204 مع الأصل والطرق وترويسات الطلب", async () => {
  await withApiServer(async (base) => {
    for (const origin of APP_ORIGINS) {
      for (const endpoint of APP_ENDPOINTS) {
        const response = await fetch(`${base}${endpoint.path}`, {
          method: "OPTIONS",
          headers: {
            origin,
            "access-control-request-method": endpoint.method,
            "access-control-request-headers": APP_HEADERS.join(","),
          },
        });

        assert.equal(response.status, 204, `${origin} ${endpoint.path}: preflight رُفض`);
        assert.equal(
          response.headers.get("access-control-allow-origin"),
          origin,
          `${origin} ${endpoint.path}: الأصل لم يُقبل`,
        );
        const allowMethods = response.headers.get("access-control-allow-methods") ?? "";
        for (const method of ["GET", "POST", "OPTIONS"]) {
          assert.equal(
            allowMethods.includes(method),
            true,
            `${endpoint.path}: الطريقة ${method} غير مسموحة`,
          );
        }
        const allowHeaders = (response.headers.get("access-control-allow-headers") ?? "").toLowerCase();
        for (const header of APP_HEADERS) {
          assert.equal(
            allowHeaders.includes(header),
            true,
            `${endpoint.path}: الترويسة ${header} لم تُعكس في الرد`,
          );
        }
      }
    }
  });
});

test("ترويسة إضافية غير معروفة لا تُسقط الـpreflight", async () => {
  await withApiServer(async (base) => {
    const response = await fetch(`${base}/api/media/upload`, {
      method: "OPTIONS",
      headers: {
        origin: "https://localhost",
        "access-control-request-method": "POST",
        "access-control-request-headers": [...APP_HEADERS, "x-aani-file-name"].join(","),
      },
    });

    assert.equal(response.status, 204);
    const allowHeaders = (response.headers.get("access-control-allow-headers") ?? "").toLowerCase();
    assert.equal(allowHeaders.includes("x-aani-file-name"), true);
  });
});

test("POST من أصل التطبيق يصل إلى مسار الرفع بترويساته", async () => {
  await withApiServer(async (base) => {
    const response = await fetch(`${base}/api/media/upload`, {
      method: "POST",
      headers: {
        origin: "https://localhost",
        authorization: "Bearer integration-access-token",
        apikey: "integration-apikey",
        "x-client-info": "capacitor://localhost",
        "content-type": "application/octet-stream",
        "x-aani-file-name": "integration.jpg",
        "x-aani-folder": "integration/test",
      },
      body: new Uint8Array([0x01, 0x02, 0x03]),
    });

    // لا حجب CORS: الرد يحمل أصل التطبيق، والمسار ردّ بنفسه.
    assert.equal(response.headers.get("access-control-allow-origin"), "https://localhost");
    // بلا جلسة صحيحة أو بلا إعداد خادمي (بيئة الاختبار): 401/503، لا 5xx غامض.
    assert.ok(
      [401, 503].includes(response.status),
      `حالة غير متوقعة: ${response.status}`,
    );
    const payload = await response.json().catch(() => null) as { success?: unknown } | null;
    assert.equal(payload?.success, false);
  });
});

test("POST التشخيص من أصل التطبيق يصل إلى المسار بجسم JSON", async () => {
  await withApiServer(async (base) => {
    const response = await fetch(`${base}/api/feed-diagnostics`, {
      method: "POST",
      headers: {
        origin: "capacitor://localhost",
        authorization: "Bearer integration-access-token",
        apikey: "integration-apikey",
        "x-client-info": "capacitor://localhost",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        operation_id: "integration-op-1",
        outcome: "rpc_error",
        rpc_rows: 0,
        requested_posts: 10,
        matched_posts: 0,
        duration_ms: 25,
      }),
    });

    assert.equal(response.headers.get("access-control-allow-origin"), "capacitor://localhost");
    assert.ok(
      [204, 401, 503].includes(response.status),
      `حالة غير متوقعة: ${response.status}`,
    );
  });
});

test("GET الصحة من أصل التطبيق يعمل بلا CORS مانع", async () => {
  await withApiServer(async (base) => {
    const response = await fetch(`${base}/api/health`, {
      headers: { origin: "https://localhost" },
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://localhost");
    const payload = await response.json() as { success?: unknown; status?: unknown };
    assert.equal(payload.success, true);
    assert.equal(payload.status, "ok");
  });
});
