import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import app from "../app";
import { createSignedPrivateGetUrl, readR2Config } from "../lib/r2";

const ACCESS_TOKEN = "r2-upload-access-token";
const SERVICE_ROLE_KEY = "r2-upload-service-role-key";
const R2_ACCOUNT_ID = "r2-test-account";
const R2_ACCESS_KEY_ID = "r2-test-access-key";
const R2_SECRET_ACCESS_KEY = "r2-test-secret-key";
const R2_PUBLIC_BUCKET = "ani";
const R2_PUBLIC_URL = "https://pub-test.r2.dev";
const R2_PRIVATE_BUCKET = "private-test";

type SuspensionMode = "active" | "suspended" | "missing" | "failure" | "invalid";

type FakeState = {
  userValid: boolean;
  suspension: SuspensionMode;
  suspensionAuthorization: string;
  suspensionApiKey: string;
  suspensionCalls: number;
};

const state: FakeState = {
  userValid: true,
  suspension: "active",
  suspensionAuthorization: "",
  suspensionApiKey: "",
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
  body: unknown,
  token: string | null = ACCESS_TOKEN,
): Promise<{ status: number; body: Record<string, unknown>; raw: string }> {
  const url = new URL("/api/media/r2-upload-auth", `http://127.0.0.1:${portOf(api)}`);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token !== null) headers["authorization"] = `Bearer ${token}`;
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const raw = await response.text();
  const parsed = raw.trim() ? JSON.parse(raw) as Record<string, unknown> : {};
  return { status: response.status, body: parsed, raw };
}

function setR2Env(): void {
  process.env["R2_ACCOUNT_ID"] = R2_ACCOUNT_ID;
  process.env["R2_ACCESS_KEY_ID"] = R2_ACCESS_KEY_ID;
  process.env["R2_SECRET_ACCESS_KEY"] = R2_SECRET_ACCESS_KEY;
  process.env["R2_PUBLIC_BUCKET"] = R2_PUBLIC_BUCKET;
  process.env["R2_PUBLIC_URL"] = R2_PUBLIC_URL;
  process.env["R2_PRIVATE_BUCKET"] = R2_PRIVATE_BUCKET;
}

before(async () => {
  fakeSupabase = await start(createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/auth/v1/user") {
      const authorization = String(req.headers["authorization"] ?? "");
      if (!state.userValid || authorization !== `Bearer ${ACCESS_TOKEN}`) {
        return json(res, 401, { message: "invalid session" });
      }
      return json(res, 200, { id: "a0000000-0000-4000-8000-000000000011" });
    }
    if (url.pathname === "/rest/v1/rpc/aani_current_account_suspended") {
      state.suspensionAuthorization = String(req.headers["authorization"] ?? "");
      state.suspensionApiKey = String(req.headers["apikey"] ?? "");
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
  setR2Env();

  api = await start(app.listen(0, "127.0.0.1") as unknown as Server);
});

beforeEach(() => {
  state.userValid = true;
  state.suspension = "active";
  state.suspensionAuthorization = "";
  state.suspensionApiKey = "";
  state.suspensionCalls = 0;
  setR2Env();
});

after(async () => {
  await new Promise<void>(resolve => api.close(() => resolve()));
  await new Promise<void>(resolve => fakeSupabase.close(() => resolve()));
});

const IMAGE_BODY = { category: "image", mimeType: "image/png", extension: "png" };
const VIDEO_BODY = { category: "video", mimeType: "video/mp4", extension: "mp4" };

test("طلب غير مصادق عليه: 401 بلا رابط رفع", async () => {
  const missing = await requestAuth(IMAGE_BODY, null);
  assert.equal(missing.status, 401);
  assert.equal(missing.body["uploadUrl"], undefined);

  state.userValid = false;
  const invalid = await requestAuth(IMAGE_BODY);
  assert.equal(invalid.status, 401);
});

test("حساب موقوف: 403 بلا رابط رفع", async () => {
  state.suspension = "suspended";
  const { status, body } = await requestAuth(IMAGE_BODY);
  assert.equal(status, 403);
  assert.equal(body["uploadUrl"], undefined);
  assert.equal(state.suspensionCalls, 1);
});

test("فشل التحقق من التعطيل (404/500/جسم غير Boolean): 503 Fail-Closed", async () => {
  for (const mode of ["missing", "failure", "invalid"] as const) {
    state.suspension = mode;
    state.suspensionCalls = 0;
    const { status, body } = await requestAuth(IMAGE_BODY);
    assert.equal(status, 503, `${mode} must fail closed`);
    assert.equal(body["uploadUrl"], undefined);
  }
});

test("رفض الفئات وأنواع MIME والامتدادات غير المسموحة", async () => {
  const badBodies = [
    { category: "audio", mimeType: "audio/mpeg", extension: "mp3" },
    { category: "image", mimeType: "image/svg+xml", extension: "svg" },
    { category: "image", mimeType: "image/png", extension: "jpg" },
    { category: "video", mimeType: "video/mp4", extension: "webm" },
    { category: "image", mimeType: "image/png", extension: "" },
  ];
  for (const body of badBodies) {
    const result = await requestAuth(body);
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.equal(result.body["uploadUrl"], undefined);
  }
});

test("رفض bucket أو objectKey أو مسار التخزين القادم من العميل", async () => {
  for (const extra of [
    { bucket: "attacker-bucket" },
    { objectKey: "../other/file.png" },
    { key: "image/client.png" },
    { path: "/image/client.png" },
  ]) {
    const result = await requestAuth({ ...IMAGE_BODY, ...extra });
    assert.equal(result.status, 400, JSON.stringify(extra));
  }
});

test("إصدار رابط PUT موقّع للصور والفيديو بمفتاح كائن من الخادم", async () => {
  const image = await requestAuth(IMAGE_BODY);
  assert.equal(image.status, 200);
  assert.equal(image.body["success"], true);
  assert.equal(image.body["method"], "PUT");
  assert.equal(image.body["contentType"], "image/png");
  assert.match(String(image.body["objectKey"]), /^image\/[0-9a-f-]{36}\.png$/);
  assert.equal(image.body["publicUrl"], `${R2_PUBLIC_URL}/${String(image.body["objectKey"])}`);
  assert.equal(image.body["expiresIn"], 300);
  assert.ok(Number.isFinite(Number(image.body["maxBytes"])));
  const uploadUrl = String(image.body["uploadUrl"]);
  assert.ok(uploadUrl.startsWith(`https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/`));
  assert.ok(uploadUrl.includes(String(image.body["objectKey"])));
  assert.match(uploadUrl, /X-Amz-Expires=300/);
  assert.match(uploadUrl, /X-Amz-Signature=/);
  assert.deepEqual(image.body["headers"], { "Content-Type": "image/png" });
  assert.ok(!image.raw.includes(R2_SECRET_ACCESS_KEY));
  assert.equal(state.suspensionCalls, 1);
  assert.equal(state.suspensionAuthorization, `Bearer ${ACCESS_TOKEN}`);
  assert.equal(state.suspensionApiKey, SERVICE_ROLE_KEY);

  const video = await requestAuth(VIDEO_BODY);
  assert.equal(video.status, 200);
  assert.equal(video.body["contentType"], "video/mp4");
  assert.match(String(video.body["objectKey"]), /^video\/[0-9a-f-]{36}\.mp4$/);
  assert.equal(video.body["method"], "PUT");
  assert.equal(state.suspensionCalls, 2);
});

test("R2 غير مهيّأ: 503 بلا رابط", async () => {
  delete process.env["R2_PUBLIC_BUCKET"];
  const result = await requestAuth(IMAGE_BODY);
  assert.equal(result.status, 503);
  assert.equal(result.body["uploadUrl"], undefined);
});

test("الحاوية الخاصة: رفض واضح عند غيابها دون الرجوع إلى العامة", async () => {
  process.env["R2_PRIVATE_BUCKET"] = "";
  const config = readR2Config();
  assert.ok(config);
  assert.equal(config.privateBucket, null);
  await assert.rejects(
    () => createSignedPrivateGetUrl(config, { objectKey: "private/secret.png" }),
    /R2_PRIVATE_BUCKET/,
  );

  process.env["R2_PRIVATE_BUCKET"] = R2_PRIVATE_BUCKET;
  const withPrivate = readR2Config();
  assert.ok(withPrivate);
  const privateUrl = await createSignedPrivateGetUrl(withPrivate, { objectKey: "private/secret.png" });
  assert.ok(privateUrl.includes(`/${R2_PRIVATE_BUCKET}/`));
  assert.ok(!privateUrl.includes(`/${R2_PUBLIC_BUCKET}/`));
});
