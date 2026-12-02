/**
 * اختبار تكامل HTTP لمسار بيانات رفع ImageKit (`src/routes/imagekitAuth.ts`).
 *
 * يُشغّل تطبيق Express الحقيقي على منفذ محلي، وبديلاً محلياً لـSupabase على
 * منفذ آخر يُجيب على `GET /auth/v1/user` و
 * `POST /rest/v1/rpc/aani_current_account_suspended`. لا مشروع Supabase، ولا
 * ImageKit حقيقي، ولا مفتاح أو بيانات إنتاج: القيم هنا قيم اختبار، والتوقيع
 * يُتحقق منه بـHMAC داخل الاختبار.
 *
 * يُثبت:
 *   1. حساب غير موقوف: الدالة ترجع `false` ⇒ 200 مع token/expire/signature
 *      صالحة للتحقق، والفحص يُستدعى بجلسة المستخدم نفسها لا بمفتاح الخدمة.
 *   2. حساب موقوف: الدالة ترجع `true` ⇒ 403 بلا token ولا signature ولا
 *      publicKey ولا urlEndpoint.
 *   3. تعذّر التحقق (دالة غائبة 404، أو فشل 500، أو جسم ليس Boolean): 503
 *      بلا بيانات رفع، ولا يُصنَّف الحساب على أنه موقوف — لا في الحالة ولا في
 *      رسالة الخطأ.
 *   4. جلسة غير صالحة أو غائبة: 401 بلا بيانات رفع.
 *   5. لا فعل بديل (POST) يُصدر بيانات رفع.
 *   6. ImageKit غير مهيّأ: 503 بلا بيانات رفع.
 *   7. لا بيانات حساسة (المفتاح الخاص، التوقيع، المفتاح العام، الـendpoint) في
 *      أي استجابة رفض — بما فيها 503.
 *
 * ما لا يُثبته: أن ImageKit نفسها ترفض التوكن الموقّع (سلوك خدمة خارجية)، وأن
 * رفع الحساب الموقوف إلى ImageKit محجوب من طرفها — يُمنع هنا بإصدار البيانات
 * فقط. مرفقات الطعن لا تمرّ من هذا المسار (Supabase Storage).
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

/** نتيجة الدالة: false غير موقوف، true موقوف، أو تعذّر تحقق. */
type SuspensionMode = "active" | "suspended" | "missing" | "failure" | "invalid";

type FakeState = {
  userValid: boolean;
  suspension: SuspensionMode;
  /** ترويسة Authorization التي وصلت بها آخر استدعاء لدالة الفحص. */
  suspensionAuthorization: string;
  suspensionCalls: number;
};

const state: FakeState = {
  userValid: true,
  suspension: "active",
  suspensionAuthorization: "",
  suspensionCalls: 0,
};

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
    if (url.pathname === "/rest/v1/rpc/aani_current_account_suspended") {
      state.suspensionAuthorization = String(req.headers["authorization"] ?? "");
      state.suspensionCalls += 1;
      if (state.suspension === "missing") return json(res, 404, { message: "function not found" });
      if (state.suspension === "failure") return json(res, 500, { message: "internal error" });
      if (state.suspension === "invalid") return json(res, 200, "suspended");
      return json(res, 200, state.suspension === "suspended");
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
  state.suspension = "active";
  state.suspensionAuthorization = "";
  state.suspensionCalls = 0;
  process.env["IMAGEKIT_URL_ENDPOINT"] = IMAGEKIT_ENDPOINT;
  process.env["IMAGEKIT_PUBLIC_KEY"] = IMAGEKIT_PUBLIC_KEY;
  process.env["IMAGEKIT_PRIVATE_KEY"] = IMAGEKIT_PRIVATE_KEY;
});

after(async () => {
  await new Promise<void>(resolve => api.close(() => resolve()));
  await new Promise<void>(resolve => fakeSupabase.close(() => resolve()));
});

test("حساب غير موقوف: 200 ببيانات رفع صالحة، والفحص بجلسة المستخدم نفسها", async () => {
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

  // الفحص مرة واحدة، برمز المستخدم نفسه لا بمفتاح الخدمة.
  assert.equal(state.suspensionCalls, 1);
  assert.equal(state.suspensionAuthorization, `Bearer ${ACCESS_TOKEN}`);
  assert.notEqual(state.suspensionAuthorization, `Bearer ${SERVICE_ROLE_KEY}`);
});

test("حساب موقوف: 403 بلا أي بيانات رفع", async () => {
  state.suspension = "suspended";
  const { status, body, raw } = await requestAuth();
  assert.equal(status, 403);
  assert.equal(body["success"], false);
  assert.equal(state.suspensionCalls, 1);
  assertNoUploadCredentials(raw);
});

test("تعذّر التحقق (404/500/جسم غير صالح): 503 ولا يُصنَّف الحساب موقوفاً", async () => {
  for (const mode of ["missing", "failure", "invalid"] as const) {
    state.suspension = mode;
    state.suspensionCalls = 0;
    const { status, body, raw } = await requestAuth();
    assert.equal(status, 503, `${mode}: an unverifiable check must answer 503, not a suspension`);
    assert.equal(body["success"], false);
    assert.equal(body["suspended"], undefined, `${mode}: the body must not carry a suspension flag`);
    assert.doesNotMatch(
      String(body["error"] ?? ""),
      /account is suspended/i,
      `${mode}: the account must not be reported as suspended`,
    );
    assertNoUploadCredentials(raw);
  }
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
