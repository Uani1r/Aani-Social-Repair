/**
 * اختبار تكامل HTTP لمسار بيانات رفع ImageKit (`src/routes/imagekitAuth.ts`).
 *
 * يُشغّل تطبيق Express الحقيقي على منفذ محلي، وبديلاً محلياً لـSupabase على
 * منفذ آخر يُجيب على `GET /auth/v1/user` و`POST /rest/v1/rpc/aani_assert_not_suspended`.
 * لا مشروع Supabase، ولا ImageKit حقيقي، ولا مفتاح أو بيانات إنتاج: القيم هنا
 * قيم اختبار، والتوقيع يُتحقق منه بـHMAC داخل الاختبار.
 *
 * يُثبت:
 *   1. حساب طبيعي: 200 مع token/expire/signature صالحة للتحقق.
 *   2. حساب معطّل: 403 بلا token ولا signature ولا publicKey ولا urlEndpoint.
 *   3. دالة الفحص غير مثبّتة (404) أو فاشلة (500): 403 (fail-closed).
 *   4. جلسة غير صالحة: 401 بلا بيانات رفع.
 *   5. لا فعل بديل (POST) يُصدر بيانات رفع.
 *   6. ImageKit غير مهيّأ: 503 بلا بيانات رفع.
 *
 * ما لا يُثبته: أن ImageKit نفسها ترفض التوكن الموقّع (سلوك خدمة خارجية)،
 * وأن رفع الحساب المعطّل إلى ImageKit محجوب من طرفها — يُمنع هنا بإصدار
 * البيانات فقط. مرفقات الطعن لا تمرّ من هذا المسار (Supabase Storage).
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import app from "../app";

const ACCESS_TOKEN = "upload-access-token";
const SERVICE_ROLE_KEY = "upload-service-role-key";
const IMAGEKIT_ENDPOINT = "https://ik.imagekit.io/uploadtest";
const IMAGEKIT_PUBLIC_KEY = "public_upload_test_key";
const IMAGEKIT_PRIVATE_KEY = "upload-imagekit-private-key";

type FakeState = {
  userValid: boolean;
  /** 200 = غير معطّل، 403 = معطّل، 404 = الدالة غير مثبّتة، 500 = فشل. */
  suspensionStatus: number;
};

const state: FakeState = { userValid: true, suspensionStatus: 200 };

let fakeSupabase: Server;
let api: Server;

function json(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function start(server: Server): Promise<Server> {
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function portOf(server: Server): number {
  return (server.address() as AddressInfo).port;
}

async function requestAuth(
  method: "GET" | "POST" = "GET",
  token: string | null = ACCESS_TOKEN,
): Promise<{ status: number; body: Record<string, unknown>; raw: string }> {
  const url = new URL("/api/media/imagekit-auth", `http://127.0.0.1:${portOf(api)}`);
  const headers: Record<string, string> = {};
  if (token !== null) headers["authorization"] = `Bearer ${token}`;
  const response = await fetch(url, { method, headers });
  const raw = await response.text();
  const contentType = response.headers.get("content-type") ?? "";
  // الفعل غير المسموح يردّ 404 بصفحة HTML من Express لا JSON: يُقرأ الجسم نصاً
  // ويُحلَّل فقط إذا أعلنت الاستجابة أنها JSON، فلا يُفترض شكل غير قائم.
  const body = contentType.includes("application/json") && raw.trim()
    ? (JSON.parse(raw) as Record<string, unknown>)
    : {};
  return { status: response.status, body, raw };
}

/** لا بيانات رفع ولا سرّ في أي استجابة رفض. */
function assertNoUploadCredentials(raw: string): void {
  assert.ok(!raw.includes("signature"), `a signature leaked: ${raw}`);
  assert.ok(!raw.includes("publicKey"), `a public key leaked: ${raw}`);
  assert.ok(!raw.includes("urlEndpoint"), `an endpoint leaked: ${raw}`);
  assert.ok(!raw.includes(IMAGEKIT_PRIVATE_KEY), `the private key leaked: ${raw}`);
}

before(async () => {
  fakeSupabase = await start(createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/auth/v1/user") {
      const authorization = String(req.headers["authorization"] ?? "");
      if (!state.userValid || authorization !== `Bearer ${ACCESS_TOKEN}`) {
        return json(res, 401, { message: "invalid session" });
      }
      return json(res, 200, { id: "a0000000-0000-4000-8000-000000000010" });
    }
    if (url.pathname === "/rest/v1/rpc/aani_assert_not_suspended") {
      if (state.suspensionStatus === 200) return json(res, 200, null);
      return json(res, state.suspensionStatus, { message: "refused" });
    }
    return json(res, 404, { message: "unknown endpoint" });
  }));

  process.env["SUPABASE_URL"] = `http://127.0.0.1:${portOf(fakeSupabase)}`;
  delete process.env["VITE_SUPABASE_URL"];
  process.env["SUPABASE_SERVICE_ROLE_KEY"] = SERVICE_ROLE_KEY;
  process.env["IMAGEKIT_URL_ENDPOINT"] = IMAGEKIT_ENDPOINT;
  process.env["IMAGEKIT_PUBLIC_KEY"] = IMAGEKIT_PUBLIC_KEY;
  process.env["IMAGEKIT_PRIVATE_KEY"] = IMAGEKIT_PRIVATE_KEY;

  api = await start(app.listen(0, "127.0.0.1") as unknown as Server);
});

beforeEach(() => {
  state.userValid = true;
  state.suspensionStatus = 200;
  process.env["IMAGEKIT_URL_ENDPOINT"] = IMAGEKIT_ENDPOINT;
  process.env["IMAGEKIT_PUBLIC_KEY"] = IMAGEKIT_PUBLIC_KEY;
  process.env["IMAGEKIT_PRIVATE_KEY"] = IMAGEKIT_PRIVATE_KEY;
});

after(async () => {
  await new Promise<void>(resolve => api.close(() => resolve()));
  await new Promise<void>(resolve => fakeSupabase.close(() => resolve()));
});

test("حساب طبيعي: بيانات رفع صالحة وتوقيع يُتحقَّق منه", async () => {
  const { status, body } = await requestAuth();
  assert.equal(status, 200);
  assert.equal(body["success"], true);
  const token = String(body["token"]);
  const expire = Number(body["expire"]);
  assert.ok(token.length > 0 && Number.isFinite(expire));
  assert.equal(body["publicKey"], IMAGEKIT_PUBLIC_KEY);
  assert.equal(body["urlEndpoint"], IMAGEKIT_ENDPOINT);
  const expected = crypto
    .createHmac("sha1", IMAGEKIT_PRIVATE_KEY)
    .update(`${token}${expire}`)
    .digest("hex")
    .toLowerCase();
  assert.equal(body["signature"], expected);
  assert.ok(!JSON.stringify(body).includes(IMAGEKIT_PRIVATE_KEY));
});

test("حساب معطّل: 403 بلا أي بيانات رفع", async () => {
  state.suspensionStatus = 403;
  const { status, body, raw } = await requestAuth();
  assert.equal(status, 403);
  assert.equal(body["success"], false);
  assertNoUploadCredentials(raw);
});

test("دالة الفحص غير مثبّتة (404): رفض fail-closed", async () => {
  state.suspensionStatus = 404;
  const { status, raw } = await requestAuth();
  assert.equal(status, 403);
  assertNoUploadCredentials(raw);
});

test("فشل الفحص (500): رفض fail-closed", async () => {
  state.suspensionStatus = 500;
  const { status, raw } = await requestAuth();
  assert.equal(status, 403);
  assertNoUploadCredentials(raw);
});

test("جلسة غير صالحة أو غائبة: 401 بلا بيانات رفع", async () => {
  state.userValid = false;
  const invalid = await requestAuth();
  assert.equal(invalid.status, 401);
  assertNoUploadCredentials(invalid.raw);

  state.userValid = true;
  const missing = await requestAuth("GET", null);
  assert.equal(missing.status, 401);
  assertNoUploadCredentials(missing.raw);
});

test("لا فعل بديل يُصدر بيانات رفع", async () => {
  const posted = await requestAuth("POST");
  // المسار GET وحده: الفعل الآخر غير مسجَّل، ورده 404 (صفحة افتراضية، ليست JSON).
  assert.equal(posted.status, 404, "POST must not be routed at all");
  assert.deepEqual(posted.body, {});
  assertNoUploadCredentials(posted.raw);
});

test("ImageKit غير مهيّأ: 503 بلا بيانات رفع", async () => {
  delete process.env["IMAGEKIT_PUBLIC_KEY"];
  const { status, raw } = await requestAuth();
  assert.equal(status, 503);
  assertNoUploadCredentials(raw);
});
