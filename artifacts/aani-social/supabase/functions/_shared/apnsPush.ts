/**
 * إرسال APNs المباشر لتطبيقات iOS الأصلية: إشعارات alert العادية (apns/pushkit
 * غير مكالمة) وإشعارات VoIP عبر PushKit (provider = pushkit، موضوع
 * <bundle>.voip). FCM يبقى مسار Web Push وAndroid، أما iOS الأصلي فيتطلب APNs.
 *
 * لا أسرار في العميل: مفتاح APNs (.p8) يقرأه عامل push-outbox من أسرار Edge
 * Function (APNS_KEY_ID وAPNS_TEAM_ID وAPNS_PRIVATE_KEY وAPNS_BUNDLE_ID).
 * الإرسال عبر HTTP/2 إلى api.push.apple.com (أو api.sandbox.push.apple.com).
 */

import { buildFcmMessage, type ActorProfile, type DeviceTokenRow, type OutboxTask, type SendOutcome } from "./pushOutbox.ts";

export type ApnsConfig = {
  keyId: string;
  teamId: string;
  privateKeyPem: string;
  bundleId: string;
  production: boolean;
};

export function readApnsConfig(env: (name: string) => string | undefined): ApnsConfig | null {
  const keyId = (env("APNS_KEY_ID") || "").trim();
  const teamId = (env("APNS_TEAM_ID") || "").trim();
  const privateKeyPem = (env("APNS_PRIVATE_KEY") || "").replace(/\\n/g, "\n").trim();
  const bundleId = (env("APNS_BUNDLE_ID") || "com.aani.social").trim();
  if (!keyId || !teamId || !privateKeyPem || !bundleId) return null;
  const envName = (env("APNS_ENVIRONMENT") || env("APNS_PRODUCTION") || "").trim().toLowerCase();
  const production = envName === "production" || envName === "true" || envName === "1";
  return { keyId, teamId, privateKeyPem, bundleId, production };
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlText(value: string): string {
  return base64Url(new TextEncoder().encode(value));
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** رمز JWT لمصادقة APNs (ES256) من مفتاح .p8. */
export async function createApnsJwt(
  config: Pick<ApnsConfig, "keyId" | "teamId" | "privateKeyPem">,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  const header = base64UrlText(JSON.stringify({ alg: "ES256", kid: config.keyId }));
  const claims = base64UrlText(JSON.stringify({ iss: config.teamId, iat: nowSeconds }));
  const unsigned = `${header}.${claims}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(config.privateKeyPem),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

/**
 * حمولة APNs لأي حدث:
 *   * PushKit VoIP (provider = pushkit): بيانات المكالمة في المستوى الأعلى
 *     ليقرأها PKPushRegistry في التطبيق، مع aps.content-available.
 *   * APNs عادي: aps.alert بالعنوان والنص، mutable-content لتشغيل امتداد
 *     خدمة الإشعارات (تأكيد التسليم)، والصوت.
 * حقول data نفسها التي يبنيها buildFcmMessage تبقى في المستوى الأعلى أيضاً
 * (message_id, delivery_token, call_id, caller_id, ...).
 */
export function buildApnsPayload(
  task: OutboxTask,
  device: DeviceTokenRow,
  actor?: ActorProfile | null,
  options: { avatarHosts?: readonly string[]; deliveryToken?: string } = {},
): Record<string, unknown> {
  const base = buildFcmMessage(task, device, actor, options);
  const data = (base.data || {}) as Record<string, string>;
  const notification = (base.notification || {}) as Record<string, string>;
  const eventType = (data.event_type || "").toLowerCase();
  const provider = (device.provider || "").toLowerCase();
  const isVoip = provider === "pushkit" && eventType === "call";
  if (isVoip) {
    return {
      ...data,
      ...(data.sender_id ? {} : { sender_id: data.actor_id || "" }),
      aps: { "content-available": 1 },
    };
  }
  const title = notification.title || data.title || "آني";
  const body = notification.body || data.body || "";
  return {
    ...data,
    aps: {
      alert: { title, body },
      sound: "default",
      "mutable-content": 1,
      ...(eventType === "call" ? { "interruption-level": "time-sensitive" } : {}),
    },
  };
}

/**
 * تحويل رسالة FCM المبنية مسبقاً (نفس الحمولة والحقول) إلى حمولة APNs.
 * Provider يحدد هل الإرسال VoIP عبر PushKit أم إشعار alert عادي.
 */
export function apnsPayloadFromFcmMessage(
  message: Record<string, unknown>,
  device: Pick<DeviceTokenRow, 'provider'>,
): Record<string, unknown> {
  const data = (message.data && typeof message.data === 'object' ? message.data : {}) as Record<string, unknown>;
  const flat: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string") flat[key] = value;
  }
  const eventType = (flat.event_type || "").toLowerCase();
  const provider = (device.provider || "").toLowerCase();
  const isVoip = provider === "pushkit" && eventType === "call";
  if (isVoip) {
    return { ...flat, aps: { "content-available": 1 } };
  }
  const notification = (message.notification && typeof message.notification === "object"
    ? message.notification
    : {}) as Record<string, unknown>;
  const title = typeof notification.title === "string" ? notification.title : (flat.title || "آني");
  const body = typeof notification.body === "string" ? notification.body : (flat.body || "");
  return {
    ...flat,
    aps: {
      alert: { title, body },
      sound: "default",
      "mutable-content": 1,
      ...(eventType === "call" ? { "interruption-level": "time-sensitive" } : {}),
    },
  };
}

export type ApnsRequest = {
  url: string;
  headers: Record<string, string>;
  body: string;
};

/** بناء طلب APNs كامل من حمولة؛ يُستخدم للإرسال وللاختبار بلا شبكة. */
export async function buildApnsRequest(
  config: ApnsConfig,
  device: DeviceTokenRow,
  payload: Record<string, unknown>,
  jwt?: string,
): Promise<ApnsRequest> {
  const provider = (device.provider || "").toLowerCase();
  const voip = provider === "pushkit";
  const topic = voip ? `${config.bundleId}.voip` : config.bundleId;
  const host = config.production ? "api.push.apple.com" : "api.sandbox.push.apple.com";
  const token = jwt || await createApnsJwt(config);
  return {
    url: `https://${host}/3/device/${encodeURIComponent(device.token)}`,
    headers: {
      authorization: `bearer ${token}`,
      "apns-topic": topic,
      "apns-push-type": voip ? "voip" : "alert",
      "apns-priority": "10",
      ...(voip ? { "apns-expiration": "0" } : {}),
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  };
}

function classifyApnsResponse(status: number, body: string): SendOutcome {
  if (status >= 200 && status < 300) {
    return { ok: true, status, providerMessageId: undefined };
  }
  const reason = (() => {
    try {
      const parsed = JSON.parse(body || "{}") as { reason?: unknown };
      return typeof parsed.reason === "string" ? parsed.reason : "";
    } catch {
      return "";
    }
  })();
  if (status === 410 || reason === "Unregistered" || reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic") {
    return { ok: false, status, invalidToken: true, error: reason.toLowerCase() || "unregistered" };
  }
  if (status === 429 || status >= 500 || reason === "TooManyRequests") {
    return { ok: false, status, retryable: true, error: "transient" };
  }
  return { ok: false, status, error: reason.toLowerCase() || "rejected" };
}

export async function sendApnsPush(
  config: ApnsConfig,
  device: DeviceTokenRow,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<SendOutcome> {
  try {
    const request = await buildApnsRequest(config, device, payload);
    const response = await fetchImpl(request.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
    });
    const body = await response.text().catch(() => "");
    return classifyApnsResponse(response.status, body);
  } catch {
    return { ok: false, status: 0, retryable: true, error: "transport" };
  }
}
