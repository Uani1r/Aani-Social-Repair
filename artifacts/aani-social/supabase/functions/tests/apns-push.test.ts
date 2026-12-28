// اختبار Deno لمسار APNs المباشر (iOS الأصلي): بناء حمولة VoIP/alert وطلب
// APNs وترويسات الموضوع والنوع، وتصنيف ردود APNs. بلا شبكة حقيقية.
// يُشغَّل بـ: deno test --allow-read tests/apns-push.test.ts

import {
  apnsPayloadFromFcmMessage,
  buildApnsPayload,
  buildApnsRequest,
  createApnsJwt,
  readApnsConfig,
  sendApnsPush,
  type ApnsConfig,
} from "../_shared/apnsPush.ts";
import { buildFcmMessage, type DeviceTokenRow, type OutboxTask } from "../_shared/pushOutbox.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const TASK_CALL: OutboxTask = {
  id: "t1",
  recipient_user_id: "b0000000-0000-0000-0000-00000000000b",
  event_type: "call",
  payload: {
    type: "call",
    call_id: "call-123",
    sender_id: "a0000000-0000-0000-0000-00000000000a",
    mode: "video",
  },
};

const TASK_MESSAGE: OutboxTask = {
  id: "t2",
  recipient_user_id: "b0000000-0000-0000-0000-00000000000b",
  event_type: "message",
  payload: { type: "message", message_id: "m-1", sender_id: "a0000000-0000-0000-0000-00000000000a" },
};

const ACTOR = { id: "a0000000-0000-0000-0000-00000000000a", name: "سارة", avatarUrl: "" };

const APNS_DEVICE: DeviceTokenRow = {
  id: "d-apns",
  token: "apns-token",
  platform: "ios",
  provider: "apns",
  metadata: { surface: "native" },
};

const PUSHKIT_DEVICE: DeviceTokenRow = {
  id: "d-voip",
  token: "voip-token",
  platform: "ios",
  provider: "pushkit",
  metadata: { surface: "native" },
};

Deno.test("APNs alert: mutable-content وصوت وعنوان ونص لحقول data", () => {
  const payload = buildApnsPayload(TASK_MESSAGE, APNS_DEVICE, ACTOR, { deliveryToken: "a".repeat(64) });
  const aps = payload.aps as Record<string, unknown>;
  assertEqual(aps["mutable-content"], 1, "mutable-content يشغّل Notification Service Extension");
  assertEqual(aps.sound, "default", "الصوت مفعّل");
  assert(aps.alert, "aps.alert موجود");
  assertEqual(payload.message_id, "m-1", "message_id في المستوى الأعلى");
  assertEqual(payload.delivery_token, "a".repeat(64), "delivery_token في المستوى الأعلى");
  assertEqual(payload.type, "message", "نوع الحدث message");
});

Deno.test("PushKit VoIP: موضوع <bundle>.voip ونوع voip وحمولة بلا alert", () => {
  const payload = buildApnsPayload(TASK_CALL, PUSHKIT_DEVICE, ACTOR);
  const aps = payload.aps as Record<string, unknown>;
  assertEqual(aps["content-available"], 1, "aps.content-available");
  assertEqual((aps as Record<string, unknown>).alert, undefined, "VoIP بلا alert");
  assertEqual(payload.call_id, "call-123", "call_id في الحمولة");
  assertEqual(payload.sender_id, "a0000000-0000-0000-0000-00000000000a", "sender_id في الحمولة");
  assertEqual(payload.mode, "video", "mode في الحمولة");
});

Deno.test("apnsPayloadFromFcmMessage يحوّل نفس رسالة FCM بلا فقدان الحقول", () => {
  const fcm = buildFcmMessage(TASK_CALL, PUSHKIT_DEVICE, ACTOR, {});
  const payload = apnsPayloadFromFcmMessage(fcm, PUSHKIT_DEVICE);
  assertEqual(payload.call_id, "call-123", "call_id محفوظ");
  assertEqual(payload.type, "call", "type محفوظ");
  assertEqual((payload.aps as Record<string, unknown>)["content-available"], 1, "VoIP payload");

  const alertFcm = buildFcmMessage(TASK_MESSAGE, APNS_DEVICE, ACTOR, { deliveryToken: "b".repeat(64) });
  const alertPayload = apnsPayloadFromFcmMessage(alertFcm, APNS_DEVICE);
  assertEqual((alertPayload.aps as Record<string, unknown>)["mutable-content"], 1, "alert mutable-content");
  assertEqual(alertPayload.delivery_token, "b".repeat(64), "delivery_token محفوظ");
});

Deno.test("readApnsConfig يقرأ الأسرار أو يعيد null عند النقص", () => {
  const env = (values: Record<string, string>) => (name: string) => values[name];
  assertEqual(readApnsConfig(env({})), null, "بلا مفاتيح لا إعداد APNs");
  const partial = readApnsConfig(env({ APNS_KEY_ID: "K", APNS_TEAM_ID: "T" }));
  assertEqual(partial, null, "بلا مفتاح خاص لا إعداد");
  const configured = readApnsConfig(env({
    APNS_KEY_ID: "KEY123",
    APNS_TEAM_ID: "TEAM123",
    APNS_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nAAAA\\n-----END PRIVATE KEY-----",
    APNS_ENVIRONMENT: "production",
  }));
  assert(configured, "الإعداد الكامل يُقرأ");
  assertEqual(configured?.bundleId, "com.aani.social", "bundle الافتراضي");
  assertEqual(configured?.production, true, "production");
  assert(configured?.privateKeyPem.includes("\n"), "\\n يتحول إلى سطر");
});

Deno.test("createApnsJwt يوقّع ES256 بمفتاح P-256 ويُبنى الطلب بترويسات صحيحة", async () => {
  const key = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", key.privateKey);
  const bytes = new Uint8Array(pkcs8);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(binary)}\n-----END PRIVATE KEY-----`;
  const config: ApnsConfig = {
    keyId: "KEY123",
    teamId: "TEAM123",
    privateKeyPem: pem,
    bundleId: "com.aani.social",
    production: false,
  };
  const jwt = await createApnsJwt(config, 1_700_000_000);
  const parts = jwt.split(".");
  assertEqual(parts.length, 3, "JWT بثلاثة أجزاء");
  const header = JSON.parse(atob(parts[0].replace(/-/g, "+").replace(/_/g, "/")));
  const claims = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
  assertEqual(header.alg, "ES256", "الخوارزمية ES256");
  assertEqual(header.kid, "KEY123", "kid");
  assertEqual(claims.iss, "TEAM123", "iss");
  assertEqual(claims.iat, 1_700_000_000, "iat");

  const voipRequest = await buildApnsRequest(config, PUSHKIT_DEVICE, { aps: { "content-available": 1 } }, jwt);
  assertEqual(voipRequest.url, "https://api.sandbox.push.apple.com/3/device/voip-token", "عنوان sandbox للجهاز");
  assertEqual(voipRequest.headers["apns-topic"], "com.aani.social.voip", "موضوع VoIP");
  assertEqual(voipRequest.headers["apns-push-type"], "voip", "نوع voip");
  assertEqual(voipRequest.headers.authorization, `bearer ${jwt}`, "ترويسة المصادقة");

  const alertRequest = await buildApnsRequest({ ...config, production: true }, APNS_DEVICE, { aps: { alert: { title: "x", body: "y" } } }, jwt);
  assertEqual(alertRequest.url, "https://api.push.apple.com/3/device/apns-token", "عنوان production");
  assertEqual(alertRequest.headers["apns-topic"], "com.aani.social", "موضوع التطبيق");
  assertEqual(alertRequest.headers["apns-push-type"], "alert", "نوع alert");
});

Deno.test("sendApnsPush يصنّف النجاح والرمز غير الصالح والفشل المؤقت", async () => {
  const key = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", key.privateKey));
  let binary = "";
  for (const byte of pkcs8) binary += String.fromCharCode(byte);
  const config: ApnsConfig = {
    keyId: "K",
    teamId: "T",
    privateKeyPem: `-----BEGIN PRIVATE KEY-----\n${btoa(binary)}\n-----END PRIVATE KEY-----`,
    bundleId: "com.aani.social",
    production: false,
  };
  const fakeFetch = (status: number, body: string) => (async () => ({
    status,
    text: async () => body,
  })) as unknown as typeof fetch;
  assertEqual((await sendApnsPush(config, APNS_DEVICE, { aps: {} }, fakeFetch(200, ""))).ok, true, "200 نجاح");
  const invalid = await sendApnsPush(config, APNS_DEVICE, { aps: {} }, fakeFetch(410, JSON.stringify({ reason: "Unregistered" })));
  assertEqual(invalid.invalidToken, true, "410 رمز غير صالح");
  const retry = await sendApnsPush(config, APNS_DEVICE, { aps: {} }, fakeFetch(503, ""));
  assertEqual(retry.retryable, true, "503 مؤقت");
  const rejected = await sendApnsPush(config, APNS_DEVICE, { aps: {} }, fakeFetch(400, JSON.stringify({ reason: "BadTopic" })));
  assertEqual(rejected.ok, false, "400 رفض");
});
