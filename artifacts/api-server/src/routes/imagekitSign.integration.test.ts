/**
 * اختبار تكامل HTTP لمسار توقيع ImageKit الحقيقي (`src/routes/imagekitSign.ts`).
 *
 * يُشغّل تطبيق Express الحقيقي على منفذ محلي، ويُشغّل بديلاً محلياً لـSupabase
 * على منفذ آخر يُجيب على نقطتَي `GET /auth/v1/user` و
 * `POST /rest/v1/rpc/<media decision>`. لا مشروع Supabase، ولا ImageKit حقيقي،
 * ولا بيانات أو مفاتيح إنتاج: المفتاح الخاص هنا قيمة اختبار محلية.
 *
 * ما يُثبته فعلاً (عبر HTTP حقيقي، وHMAC حقيقي):
 *   1. حساب طبيعي: 200 مع `ik-t` و`ik-s`، والتوقيع يُتحقَّق منه بالمفتاح.
 *   2. حساب معطّل: البوابة تُعيد false بينما القرار القديم يُعيد true ⇒ 403
 *      بلا `url` وبلا توقيع: لا يُمنح رابط عام ولا خام.
 *   3. بوابة غير مثبّتة (404/PGRST202) ⇒ 403 (fail-closed)، لا رجوع للقرار
 *      الذي لا يفحص التعطيل.
 *   4. بعد قبول الطعن (البوابة true) ⇒ 200 من جديد.
 *   5. جلسة غير صالحة ⇒ 401 بلا `url`.
 *   6. ImageKit غير مهيّأ ⇒ 503 بلا `url`.
 *
 * ما لا يُثبته: أن ImageKit نفسها ترفض الروابط غير الموقّعة/المنتهية — ذلك
 * سلوك خدمة خارجية يُختبر بتفعيل "Restrict unsigned URLs" في لوحة ImageKit.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import app from "../app";

const USER_ID = "a0000000-0000-4000-8000-000000000010";
const ACCESS_TOKEN = "integration-access-token";
const SERVICE_ROLE_KEY = "integration-service-role-key";
const IMAGEKIT_ENDPOINT = "https://ik.imagekit.io/testaccount";
const IMAGEKIT_PRIVATE_KEY = "integration-imagekit-private-key";
const OBJECT_PATH = "/community/a0000000/posts/a.jpg";
const RELATIVE_PATH = "community/a0000000/posts/a.jpg";

type FakeState = {
  /** هل رمز الجلسة صالح في خدمة المصادقة البديلة؟ */
  userValid: boolean;
  /** قرار البوابة: null = الدالة غير مثبّتة بعد (404). */
  gatedDecision: boolean | null;
  /** القرار القديم الذي لا يفحص تعطيل المستدعي. */
  reviewedDecision: boolean;
};

const state: FakeState = { userValid: true, gatedDecision: true, reviewedDecision: true };

let fakeSupabase: Server;
let api: Server;

function json(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function startFakeSupabase(): Promise<Server> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/auth/v1/user") {
      const authorization = String(req.headers["authorization"] ?? "");
      if (!state.userValid || authorization !== `Bearer ${ACCESS_TOKEN}`) {
        return json(res, 401, { message: "invalid session" });
      }
      return json(res, 200, { id: USER_ID });
    }
    if (url.pathname === "/rest/v1/rpc/aani_can_read_media_object_gated") {
      if (state.gatedDecision === null) {
        // الترحيل 20271210000000 غير مطبَّق بعد: PostgREST يُعيد 404.
        return json(res, 404, { code: "PGRST202", message: "function not found" });
      }
      return json(res, 200, state.gatedDecision);
    }
    if (url.pathname === "/rest/v1/rpc/aani_can_read_media_object") {
      // القرار القديم لا يفحص تعطيل المستدعي — يُختبر أن المسار لا يعتمده.
      return json(res, 200, state.reviewedDecision);
    }
    return json(res, 404, { message: "unknown endpoint" });
  });
  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function startApi(): Promise<Server> {
  return new Promise(resolve => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function portOf(server: Server): number {
  return (server.address() as AddressInfo).port;
}

async function requestSignature(path: string, token: string | null = ACCESS_TOKEN): Promise<{
  status: number;
  body: Record<string, unknown>;
  raw: string;
}> {
  const url = new URL("/api/media/imagekit-sign", `http://127.0.0.1:${portOf(api)}`);
  url.searchParams.set("path", path);
  const headers: Record<string, string> = {};
  if (token !== null) headers["authorization"] = `Bearer ${token}`;
  const response = await fetch(url, { headers });
  const raw = await response.text();
  return { status: response.status, body: JSON.parse(raw) as Record<string, unknown>, raw };
}

function expectedSignature(relativePath: string, expire: number): string {
  return crypto
    .createHmac("sha1", IMAGEKIT_PRIVATE_KEY)
    .update(`${relativePath}${expire}`)
    .digest("hex")
    .toLowerCase();
}

/** رابط عام أو خام لا يجوز أن يظهر في أي استجابة. */
function assertNoPublicOrRawUrl(raw: string): void {
  assert.ok(!raw.includes("/storage/v1/object/public/"), `a public storage URL leaked: ${raw}`);
  assert.ok(!raw.includes("ik-s="), `a signature leaked: ${raw}`);
  assert.ok(!raw.includes(IMAGEKIT_ENDPOINT), `a raw ImageKit URL leaked: ${raw}`);
}

before(async () => {
  fakeSupabase = await startFakeSupabase();
  process.env["SUPABASE_URL"] = `http://127.0.0.1:${portOf(fakeSupabase)}`;
  delete process.env["VITE_SUPABASE_URL"];
  process.env["SUPABASE_SERVICE_ROLE_KEY"] = SERVICE_ROLE_KEY;
  process.env["IMAGEKIT_URL_ENDPOINT"] = IMAGEKIT_ENDPOINT;
  process.env["IMAGEKIT_PRIVATE_KEY"] = IMAGEKIT_PRIVATE_KEY;
  api = await startApi();
});

beforeEach(() => {
  state.userValid = true;
  state.gatedDecision = true;
  state.reviewedDecision = true;
  process.env["IMAGEKIT_URL_ENDPOINT"] = IMAGEKIT_ENDPOINT;
  process.env["IMAGEKIT_PRIVATE_KEY"] = IMAGEKIT_PRIVATE_KEY;
});

after(async () => {
  await new Promise<void>(resolve => api.close(() => resolve()));
  await new Promise<void>(resolve => fakeSupabase.close(() => resolve()));
});

test("حساب طبيعي: توقيع صالح يُتحقَّق منه بالمفتاح", async () => {
  const { status, body } = await requestSignature(OBJECT_PATH);
  assert.equal(status, 200);
  assert.equal(body["success"], true);
  const url = String(body["url"]);
  const expire = Number(body["expire"]);
  assert.ok(Number.isFinite(expire), "expire must be a number");

  const parsed = new URL(url);
  assert.equal(parsed.origin, new URL(IMAGEKIT_ENDPOINT).origin);
  assert.equal(parsed.searchParams.get("ik-t"), String(expire));
  assert.equal(parsed.searchParams.get("ik-s"), expectedSignature(RELATIVE_PATH, expire));
  assert.ok(expire > Math.floor(Date.now() / 1000), "the signed URL must not be expired");
  // لا سرّ في الاستجابة.
  assert.ok(!JSON.stringify(body).includes(IMAGEKIT_PRIVATE_KEY));
});

test("حساب معطّل: لا توقيع ولا رابط خام حتى لو سمح القرار القديم", async () => {
  // القرار القديم (الذي لا يفحص التعطيل) يُعيد true — البوابة وحدها ترفض.
  state.reviewedDecision = true;
  state.gatedDecision = false;

  const { status, body, raw } = await requestSignature(OBJECT_PATH);
  assert.equal(status, 403);
  assert.equal(body["success"], false);
  assert.equal(body["url"], undefined);
  assertNoPublicOrRawUrl(raw);
});

test("بوابة غير مثبّتة (404): رفض fail-closed لا رجوع للقرار غير المفحوص", async () => {
  state.gatedDecision = null;
  state.reviewedDecision = true;

  const { status, body, raw } = await requestSignature(OBJECT_PATH);
  assert.equal(status, 403);
  assert.equal(body["url"], undefined);
  assertNoPublicOrRawUrl(raw);
});

test("بعد قبول الطعن: التوقيع يعود", async () => {
  state.gatedDecision = false;
  const refused = await requestSignature(OBJECT_PATH);
  assert.equal(refused.status, 403);

  // قبول الطعن يعيد التفعيل في الخادم ⇒ البوابة تُعيد true من جديد.
  state.gatedDecision = true;
  const accepted = await requestSignature(OBJECT_PATH);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body["success"], true);
  assert.ok(String(accepted.body["url"]).includes("ik-s="));
});

test("جلسة غير صالحة: 401 بلا توقيع", async () => {
  state.userValid = false;
  const invalid = await requestSignature(OBJECT_PATH);
  assert.equal(invalid.status, 401);
  assertNoPublicOrRawUrl(invalid.raw);

  const missing = await requestSignature(OBJECT_PATH, null);
  assert.equal(missing.status, 401);
  assertNoPublicOrRawUrl(missing.raw);
});

test("ImageKit غير مهيّأ: 503 بلا رابط عام أو خام", async () => {
  delete process.env["IMAGEKIT_URL_ENDPOINT"];
  delete process.env["IMAGEKIT_PRIVATE_KEY"];
  const { status, body, raw } = await requestSignature(OBJECT_PATH);
  assert.equal(status, 503);
  assert.equal(body["url"], undefined);
  assertNoPublicOrRawUrl(raw);
});

test("مسار غير صالح: 400 بلا توقيع", async () => {
  for (const bad of ["", "//evil.example/a.jpg", "/a/../../b.jpg", "https://evil.example/a.jpg"]) {
    const { status, raw } = await requestSignature(bad);
    assert.equal(status, 400, `path ${JSON.stringify(bad)} must be refused`);
    assertNoPublicOrRawUrl(raw);
  }
});
