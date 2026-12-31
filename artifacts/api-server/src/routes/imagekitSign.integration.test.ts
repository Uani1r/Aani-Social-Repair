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
 *   3. بوابة غير مثبّتة (404/PGRST202) ⇒ 503 بكود آمن ثابت
 *      `media_access_gate_missing` (fail-closed، لا 403 عام ولا رسالة خام)،
 *      والتطبيق يصنّفه غياب بوابة لا رفض صلاحية.
 *   4. خطأ خدمة آخر من RPC ⇒ 503 بكود `media_access_gate_unavailable` بلا
 *      توقيع وبلا رسالة خام (fail-closed).
 *   5. بعد قبول الطعن (البوابة true) ⇒ 200 من جديد.
 *   6. جلسة غير صالحة ⇒ 401 بلا `url`.
 *   7. ImageKit غير مهيّأ ⇒ 503 بلا `url`.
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
// مسار صورة الحساب الحقيقي الذي يطلبه UserSuggestionCard عبر ImageKit.
const AVATAR_OWNER_ID = "b0000000-0000-4000-8000-000000000001";
const ACCOUNT_AVATAR_PATH = `/anisocial/aani/${AVATAR_OWNER_ID}/profile/avatar.webp`;
const ACCOUNT_AVATAR_ENDPOINT = "https://ik.imagekit.io/anisocial";
const ACCOUNT_AVATAR_RELATIVE_PATH = `aani/${AVATAR_OWNER_ID}/profile/avatar.webp`;

type FakeState = {
  /** هل رمز الجلسة صالح في خدمة المصادقة البديلة؟ */
  userValid: boolean;
  /** قرار البوابة: null = الدالة غير مثبّتة بعد (404). */
  gatedDecision: boolean | null;
  /** خطأ خدمة آخر من RPC (غير PGRST202): رمز HTTP اختياري. */
  gatedFailureStatus: number | null;
  /** جسم خطأ خدمة آخر الخام (لا يُفترض أن يصل إلى الاستجابة). */
  gatedFailureBody: Record<string, unknown>;
  /** القرار القديم الذي لا يفحص تعطيل المستدعي. */
  reviewedDecision: boolean;
  /** أجسام طلبات البوابة كما وصلت فعلاً إلى RPC. */
  gatedRequests: Array<Record<string, unknown>>;
};

const state: FakeState = {
  userValid: true,
  gatedDecision: true,
  gatedFailureStatus: null,
  gatedFailureBody: {},
  reviewedDecision: true,
  gatedRequests: [],
};

/**
 * نسخة اختبارية من قاعدة استخراج المالك في aani_media_owner_id (20270208000000):
 * <endpointId>/aani/<userId>/...  ← segments[2]، و/aani/<userId>/... ← segments[1].
 */
function extractMediaOwnerFromPath(path: string): string | null {
  const cleaned = path
    .split("#")[0]
    .split("?")[0]
    .replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/]+/, "");
  const segments = cleaned
    .split("/")
    .filter(segment => segment !== "" && !/^tr:/i.test(segment));
  let ownerId: string | null = null;
  if (segments.length >= 3 && segments[1] === "aani") ownerId = segments[2];
  else if (segments.length >= 2 && segments[0] === "aani") ownerId = segments[1];
  else if (segments.length >= 1) ownerId = segments[0];
  return ownerId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ownerId)
    ? ownerId.toLowerCase()
    : null;
}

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
    if (url.pathname === "/rest/v1/rpc/aani_can_read_media_object_visible") {
      let rawBody = "";
      req.on("data", chunk => { rawBody += String(chunk); });
      req.on("end", () => {
        try {
          state.gatedRequests.push(JSON.parse(rawBody) as Record<string, unknown>);
        } catch {
          state.gatedRequests.push({});
        }
        if (state.gatedFailureStatus !== null) {
          return json(res, state.gatedFailureStatus, state.gatedFailureBody);
        }
        if (state.gatedDecision === null) {
          // الترحيل 20271210000000 غير مطبَّق بعد: PostgREST يُعيد 404/PGRST202.
          return json(res, 404, {
            code: "PGRST202",
            message: "function not found",
            details: "raw postgres detail secret=/private/path",
          });
        }
        return json(res, 200, state.gatedDecision);
      });
      return;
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

/** رابط عام أو خام أو سرّ لا يجوز أن يظهر في أي استجابة خطأ. */
function assertNoPublicOrRawUrl(raw: string): void {
  assert.ok(!raw.includes("/storage/v1/object/public/"), `a public storage URL leaked: ${raw}`);
  assert.ok(!raw.includes("ik-s="), `a signature leaked: ${raw}`);
  assert.ok(!raw.includes(IMAGEKIT_ENDPOINT), `a raw ImageKit URL leaked: ${raw}`);
}

/** استجابة خطأ آمنة: بلا مسار الملف أو بيانات مستخدم أو مفاتيح خدمة أو نص RPC خام. */
function assertSafeErrorResponse(raw: string): void {
  assertNoPublicOrRawUrl(raw);
  assert.ok(!raw.includes(OBJECT_PATH), `object path leaked: ${raw}`);
  assert.ok(!raw.includes(USER_ID), `user id leaked: ${raw}`);
  assert.ok(!raw.includes(ACCESS_TOKEN), `access token leaked: ${raw}`);
  assert.ok(!raw.includes(SERVICE_ROLE_KEY), `service role key leaked: ${raw}`);
  assert.ok(!raw.includes(IMAGEKIT_PRIVATE_KEY), `imagekit private key leaked: ${raw}`);
  assert.ok(!raw.includes("raw postgres detail"), `raw RPC detail leaked: ${raw}`);
  assert.ok(!raw.includes("PGRST202"), `raw PostgREST code leaked: ${raw}`);
}

/** يقرأ وحدة تشخيص التطبيق الفعلية (نقية بلا React) لتصنيف استجابة API كما يفعل التطبيق. */
async function loadClientDiagnostics(): Promise<{
  readSafeServerErrorCode(payload: unknown): string | null;
  classifyMediaSignerOutcome(input: {
    status: number | null;
    serverErrorCode?: string | null;
  }): string;
}> {
  return await import(
    new URL("../../../aani-social/src/lib/mediaSignDiagnostics.ts", import.meta.url).href
  ) as {
    readSafeServerErrorCode(payload: unknown): string | null;
    classifyMediaSignerOutcome(input: {
      status: number | null;
      serverErrorCode?: string | null;
    }): string;
  };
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
  state.gatedFailureStatus = null;
  state.gatedFailureBody = {};
  state.reviewedDecision = true;
  state.gatedRequests = [];
  process.env["IMAGEKIT_URL_ENDPOINT"] = IMAGEKIT_ENDPOINT;
  process.env["IMAGEKIT_PRIVATE_KEY"] = IMAGEKIT_PRIVATE_KEY;
});

after(async () => {
  await new Promise<void>(resolve => api.close(() => resolve()));
  await new Promise<void>(resolve => fakeSupabase.close(() => resolve()));
});

test("صورة الحساب: استخراج المالك من المسار وقبول البوابة وتوقيع ImageKit", async () => {
  process.env["IMAGEKIT_URL_ENDPOINT"] = ACCOUNT_AVATAR_ENDPOINT;
  const { status, body } = await requestSignature(ACCOUNT_AVATAR_PATH);
  assert.equal(status, 200);
  assert.equal(body["success"], true);

  const gateBody = state.gatedRequests.at(-1);
  assert.equal(gateBody?.["p_object_name"], ACCOUNT_AVATAR_PATH, "the exact account avatar path reaches the gate");
  assert.equal(extractMediaOwnerFromPath(String(gateBody?.["p_object_name"])), AVATAR_OWNER_ID);

  const expire = Number(body["expire"]);
  assert.ok(Number.isFinite(expire), "expire must be a number");
  assert.ok(expire > Math.floor(Date.now() / 1000), "the signed URL must not be expired");
  const url = String(body["url"]);
  const parsed = new URL(url);
  assert.equal(parsed.origin, "https://ik.imagekit.io");
  assert.equal(parsed.pathname, ACCOUNT_AVATAR_PATH);
  assert.equal(parsed.searchParams.get("ik-t"), String(expire));
  assert.equal(parsed.searchParams.get("ik-s"), expectedSignature(ACCOUNT_AVATAR_RELATIVE_PATH, expire));
  assert.ok(!JSON.stringify(body).includes(IMAGEKIT_PRIVATE_KEY));
});

test("صورة الحساب: رفض البوابة ⇒ 403 بلا رابط أو توقيع", async () => {
  process.env["IMAGEKIT_URL_ENDPOINT"] = ACCOUNT_AVATAR_ENDPOINT;
  state.gatedDecision = false;
  const { status, body, raw } = await requestSignature(ACCOUNT_AVATAR_PATH);
  assert.equal(status, 403);
  assert.equal(body["success"], false);
  assert.equal(body["url"], undefined);
  assert.equal(state.gatedRequests.at(-1)?.["p_object_name"], ACCOUNT_AVATAR_PATH);
  assert.equal(extractMediaOwnerFromPath(String(state.gatedRequests.at(-1)?.["p_object_name"])), AVATAR_OWNER_ID);
  assert.ok(!raw.includes("ik-s="), `a signature leaked: ${raw}`);
  assert.ok(!raw.includes(ACCOUNT_AVATAR_PATH), `avatar path leaked: ${raw}`);
  assert.ok(!raw.includes(AVATAR_OWNER_ID), `avatar owner leaked: ${raw}`);
});

test("صورة الحساب: غياب الجلسة 401 وفشل البوابة 503 بلا توقيع", async () => {
  process.env["IMAGEKIT_URL_ENDPOINT"] = ACCOUNT_AVATAR_ENDPOINT;

  const missing = await requestSignature(ACCOUNT_AVATAR_PATH, null);
  assert.equal(missing.status, 401);
  assert.equal(missing.body["url"], undefined);
  assert.ok(!missing.raw.includes("ik-s="), "no signature without a session");

  state.userValid = false;
  const invalid = await requestSignature(ACCOUNT_AVATAR_PATH);
  assert.equal(invalid.status, 401);
  assert.equal(invalid.body["url"], undefined);
  assert.equal(state.gatedRequests.length, 0, "the gate is not called with an invalid session");

  state.userValid = true;
  state.gatedFailureStatus = 500;
  state.gatedFailureBody = { code: "XX000", message: "raw postgres detail secret=/private/path" };
  const unavailable = await requestSignature(ACCOUNT_AVATAR_PATH);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.body["code"], "media_access_gate_unavailable");
  assert.equal(unavailable.body["url"], undefined);
  assert.ok(!unavailable.raw.includes("ik-s="), "no signature when the gate fails");
  assert.equal(unavailable.raw.includes("XX000"), false, "raw service code leaked");

  state.gatedFailureStatus = null;
  state.gatedFailureBody = {};
  state.gatedDecision = null;
  const missingGate = await requestSignature(ACCOUNT_AVATAR_PATH);
  assert.equal(missingGate.status, 503);
  assert.equal(missingGate.body["code"], "media_access_gate_missing");
  assert.equal(missingGate.body["url"], undefined);
  assert.ok(!missingGate.raw.includes("ik-s="), "no signature when the gate is missing");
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
  assert.equal(body["error"], "This media is not accessible.");
  assert.equal(body["code"], undefined);
  assert.equal(body["url"], undefined);
  assertSafeErrorResponse(raw);
});

test("بوابة غير مثبّتة (404/PGRST202): 503 بكود media_access_gate_missing لا 403 عام", async () => {
  state.gatedDecision = null;
  state.reviewedDecision = true;

  const { status, body, raw } = await requestSignature(OBJECT_PATH);
  assert.equal(status, 503);
  assert.notEqual(status, 403);
  assert.equal(body["success"], false);
  assert.equal(body["code"], "media_access_gate_missing");
  assert.equal(body["error"], "media_access_gate_missing");
  assert.equal(body["url"], undefined);
  assert.equal(body["message"], undefined);
  assertSafeErrorResponse(raw);

  // PGRST202 من RPC ← كود API الآمن ← تصنيف التطبيق الفعلي: غياب بوابة لا رفض.
  const client = await loadClientDiagnostics();
  const code = client.readSafeServerErrorCode(body);
  assert.equal(code, "media_access_gate_missing");
  const outcome = client.classifyMediaSignerOutcome({ status, serverErrorCode: code });
  assert.equal(outcome, "missing_rpc");
  assert.notEqual(outcome, "forbidden");
});

test("خطأ خدمة آخر من RPC: 503 بكود media_access_gate_unavailable بلا تجاوز", async () => {
  state.gatedFailureStatus = 500;
  state.gatedFailureBody = {
    code: "XX000",
    message: "raw postgres detail secret=/private/path",
  };
  state.reviewedDecision = true;

  const { status, body, raw } = await requestSignature(OBJECT_PATH);
  assert.equal(status, 503);
  assert.equal(body["success"], false);
  assert.equal(body["code"], "media_access_gate_unavailable");
  assert.equal(body["error"], "media_access_gate_unavailable");
  assert.equal(body["url"], undefined);
  assert.equal(body["message"], undefined);
  assert.equal(raw.includes("XX000"), false, "raw service code leaked");
  assertSafeErrorResponse(raw);

  const client = await loadClientDiagnostics();
  const code = client.readSafeServerErrorCode(body);
  assert.equal(code, "media_access_gate_unavailable");
  assert.equal(
    client.classifyMediaSignerOutcome({ status, serverErrorCode: code }),
    "service_unavailable",
  );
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
