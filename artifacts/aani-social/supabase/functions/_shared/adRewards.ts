// منطق مكافأة الإعلان الخادمي — نقي وقابل للاختبار (بلا شبكة ولا قاعدة).
//
// يثبت هذا الملف ما يلي، كله بلا اعتماد على callback العميل:
//   1) قراءة معلمات إشعار SSV من Google بالترتيب الرسمي (signature ثم key_id).
//   2) التحقق من التوقيع ECDSA (P-256، SHA-256، DER، base64url) بالمفتاح
//      العام المطابق لـkey_id من خادم مفاتيح AdMob.
//   3) التحقق من الحدث زمنياً (رفض القديم والمستقبلي).
//   4) التحقق من وحدة الإعلان والقيمة والعنصر من إعدادات الخادم.
//   5) ربط الجلسة بالمستخدم عبر custom_data موقّع بـHMAC (لا يقبله العميل
//      ولا يمكن تغيير هوية المستفيد بعد بدء الإعلان).
//
// لا أسرار في هذا الملف: السر يأتي من بيئة الدالة وحدها.

/** القيمة الثابتة للمكافأة: 5 عملات مجانية إلى free_balance فقط. */
export const AD_REWARD_AMOUNT = 5;

/** عنصر المكافأة كما يُضبط في وحدة الإعلان. */
export const AD_REWARD_ITEM = "coins";

/**
 * وحدات إعلان اختبارية موثقة من Google (ليست إنتاجية، ولا تمنح SSV:
 * إشعارات SSV لا تُرسل للإعلانات الاختبارية، بل للإنتاجية فقط).
 */
export const AD_REWARD_TEST_AD_UNIT_ANDROID =
  "ca-app-pub-3940256099942544/5224354917";
export const AD_REWARD_TEST_AD_UNIT_IOS =
  "ca-app-pub-3940256099942544/1712485313";

/** خادم المفاتيح العام الرسمي لـAdMob SSV. */
export const ADMOB_VERIFIER_KEYS_URL =
  "https://gstatic.com/admob/reward/verifier-keys.json";

/** إعدادات الدوال (أسماء متغيرات البيئة، بلا قيم هنا). */
export const AD_REWARD_SECRET_ENV = "AD_REWARD_SESSION_SECRET";
export const AD_REWARD_AD_UNIT_ENV = "AD_REWARD_AD_UNIT_ID";
export const AD_REWARD_ITEM_ENV = "AD_REWARD_ITEM";

/** صلاحية الحدث: ساعة واحدة، وهامش مستقبلي دقيقة واحدة. */
export const AD_REWARD_MAX_AGE_MS = 60 * 60 * 1000;
export const AD_REWARD_FUTURE_SKEW_MS = 60 * 1000;

export type AdRewardConfiguration = {
  adUnitId: string;
  rewardAmount: number;
  rewardItem: string;
  sessionSecret: string;
};

export type AdRewardCallbackParams = {
  adNetwork: string;
  adUnit: string;
  customData: string;
  keyId: string;
  rewardAmount: string;
  rewardItem: string;
  signature: string;
  timestamp: string;
  transactionId: string;
  userId: string;
};

export type AdRewardRejectionCode =
  | "callback_malformed"
  | "configuration_missing"
  | "signature_invalid"
  | "key_unknown"
  | "callback_stale"
  | "callback_future"
  | "ad_unit_unapproved"
  | "reward_amount_mismatch"
  | "reward_item_mismatch"
  | "custom_data_invalid"
  | "custom_data_user_mismatch"
  | "transaction_invalid"
  | "user_missing";

export type AdRewardDecision =
  | {
    ok: true;
    userId: string;
    sessionId: string;
    transactionId: string;
    adUnitId: string;
    rewardAmount: number;
    rewardItem: string;
  }
  | { ok: false; code: AdRewardRejectionCode };

export type AdRewardSessionToken = {
  sessionId: string;
  userId: string;
};

/** إعدادات الخادم: تُقرأ من البيئة، ولا تُشتق من العميل. */
export function readAdRewardConfiguration(
  env: (name: string) => string | undefined,
): AdRewardConfiguration | null {
  const adUnitId = env(AD_REWARD_AD_UNIT_ENV)?.trim() ?? "";
  const sessionSecret = env(AD_REWARD_SECRET_ENV)?.trim() ?? "";
  const rewardItem = (env(AD_REWARD_ITEM_ENV) ?? AD_REWARD_ITEM).trim();
  // fail-closed: بلا وحدة إعلان أو سر جلسة لا يوجد مسار منح.
  if (!adUnitId || !sessionSecret) return null;
  if (!rewardItem) return null;
  return {
    adUnitId,
    rewardAmount: AD_REWARD_AMOUNT,
    rewardItem,
    sessionSecret,
  };
}

function readParam(query: string, name: string): string {
  const pairs = query.split("&");
  for (const pair of pairs) {
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    if (pair.slice(0, index) !== name) continue;
    return pair.slice(index + 1);
  }
  return "";
}

/**
 * يقرأ معلمات الإشعار. يعيد null إذا غاب أي حقل مطلوب أو فقدت معلمتا
 * signature/key_id ترتيبهما الرسمي (آخر معلمتين، signature ثم key_id).
 */
export function parseAdRewardQuery(
  queryString: string,
): { params: AdRewardCallbackParams; content: string } | null {
  const query = queryString.startsWith("?") ? queryString.slice(1) : queryString;
  if (!query) return null;

  const signatureIndex = query.lastIndexOf("&signature=");
  if (signatureIndex < 1) return null;
  const tail = query.slice(signatureIndex + 1);
  const keyIndex = tail.indexOf("&key_id=");
  if (keyIndex < 0) return null;
  if (tail.indexOf("&", keyIndex + 8) >= 0) return null;

  const signature = tail.slice("signature=".length, keyIndex);
  const keyId = tail.slice(keyIndex + "&key_id=".length);
  const content = query.slice(0, signatureIndex);

  const params: AdRewardCallbackParams = {
    adNetwork: readParam(content, "ad_network"),
    adUnit: readParam(content, "ad_unit"),
    customData: readParam(content, "custom_data"),
    keyId,
    rewardAmount: readParam(content, "reward_amount"),
    rewardItem: readParam(content, "reward_item"),
    signature,
    timestamp: readParam(content, "timestamp"),
    transactionId: readParam(content, "transaction_id"),
    userId: readParam(content, "user_id"),
  };

  if (!signature || !keyId) return null;
  return { params, content };
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (value.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Web Crypto يتوقع توقيع ECDSA كـr||s (64 بايت)، وتوقيع Google DER.
 * هنا تحويل DER → raw برفض أي DER غير مطابق (لا قبول توقيع غامض).
 */
export function derSignatureToRaw(
  der: Uint8Array<ArrayBuffer>,
): Uint8Array<ArrayBuffer> | null {
  if (der.length < 8 || der[0] !== 0x30) return null;
  let offset = 1;
  let length = der[offset];
  offset += 1;
  if (length & 0x80) {
    const size = length & 0x7f;
    if (size !== 1 || offset >= der.length) return null;
    length = der[offset];
    offset += 1;
  }
  if (length !== der.length - offset) return null;
  if (der[offset] !== 0x02) return null;

  const readInteger = (position: number): { value: Uint8Array; next: number } | null => {
    if (der[position] !== 0x02 || position + 1 >= der.length) return null;
    const size = der[position + 1];
    const start = position + 2;
    const end = start + size;
    if (size === 0 || end > der.length) return null;
    let slice = der.subarray(start, end);
    // إزالة صفر البادئة (علامة العدد) إن وُجد.
    while (slice.length > 1 && slice[0] === 0) slice = slice.subarray(1);
    if (slice.length > 32) return null;
    const raw = new Uint8Array(32);
    raw.set(slice, 32 - slice.length);
    return { value: raw, next: end };
  };

  const r = readInteger(offset);
  if (!r) return null;
  const s = readInteger(r.next);
  if (!s || s.next !== der.length) return null;

  const raw = new Uint8Array(64);
  raw.set(r.value, 0);
  raw.set(s.value, 32);
  return raw;
}

/** يقرأ المفتاح العام (base64) من JSON خادم مفاتيح AdMob حسب key_id. */
export function readVerifierKey(keysJson: string, keyId: string): string | null {
  try {
    const parsed = JSON.parse(keysJson) as { keys?: Array<{ keyId?: unknown; base64?: unknown }> };
    if (!Array.isArray(parsed.keys)) return null;
    const wanted = keyId.trim();
    for (const key of parsed.keys) {
      if (String(key.keyId ?? "") !== wanted) continue;
      const base64 = typeof key.base64 === "string" ? key.base64.trim() : "";
      return base64 || null;
    }
    return null;
  } catch {
    return null;
  }
}

/** التحقق من توقيع SSV: صحيح فقط إذا طابق توقيع المحتوى بالمفتاح المطابق. */
export async function verifyAdRewardSignature(input: {
  publicKeyBase64: string;
  content: string;
  signature: string;
}): Promise<boolean> {
  const signatureBytes = base64UrlToBytes(input.signature);
  if (!signatureBytes) return false;
  const raw = derSignatureToRaw(signatureBytes);
  if (!raw) return false;

  let keyBytes: Uint8Array<ArrayBuffer>;
  try {
    keyBytes = Uint8Array.from(atob(input.publicKeyBase64), (char) => char.charCodeAt(0));
  } catch {
    return false;
  }

  try {
    const key = await crypto.subtle.importKey(
      "spki",
      keyBytes,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      raw,
      new TextEncoder().encode(input.content),
    );
  } catch {
    return false;
  }
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

/**
 * custom_data = v1.<base64url(payload)>.<base64url(HMAC)>
 * payload = {"sid": sessionId, "uid": userId, "exp": epoch ms}
 */
export async function signAdRewardCustomData(input: {
  sessionId: string;
  userId: string;
  expiresAtMs: number;
  secret: string;
}): Promise<string> {
  const payload = JSON.stringify({
    sid: input.sessionId,
    uid: input.userId,
    exp: input.expiresAtMs,
  });
  const encoded = bytesToBase64Url(new TextEncoder().encode(payload));
  const signature = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(input.secret),
    new TextEncoder().encode(encoded),
  );
  return `v1.${encoded}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

/** يتحقق من custom_data ويستخرج الجلسة والمستخدم؛ null عند أي تلاعب. */
export async function verifyAdRewardCustomData(input: {
  customData: string;
  secret: string;
  now: number;
}): Promise<AdRewardSessionToken | null> {
  const parts = input.customData.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;

  const expected = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(input.secret),
    new TextEncoder().encode(parts[1]),
  );
  const provided = base64UrlToBytes(parts[2]);
  if (!provided) return null;
  const expectedBytes = new Uint8Array(expected);
  if (provided.length !== expectedBytes.length) return null;
  let difference = 0;
  for (let index = 0; index < expectedBytes.length; index += 1) {
    difference |= provided[index] ^ expectedBytes[index];
  }
  if (difference !== 0) return null;

  const payloadBytes = base64UrlToBytes(parts[1]);
  if (!payloadBytes) return null;
  let payload: { sid?: unknown; uid?: unknown; exp?: unknown };
  try {
    payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return null;
  }
  const sessionId = typeof payload.sid === "string" ? payload.sid : "";
  const userId = typeof payload.uid === "string" ? payload.uid : "";
  const expiresAt = typeof payload.exp === "number" ? payload.exp : 0;
  if (!sessionId || !userId) return null;
  if (!Number.isFinite(expiresAt) || expiresAt <= input.now) return null;
  return { sessionId, userId };
}

/**
 * قرار الإشعار: التوقيع يُتحقق خارج هذا القرار (يحتاج المفتاح العام)،
 * وهذا يتحقق من الحدث نفسه: الزمن، الوحدة، القيمة، العنصر، ثم الربط
 * الموقّع بالجلسة والمستخدم.
 */
export async function evaluateAdRewardCallback(input: {
  params: AdRewardCallbackParams;
  configuration: AdRewardConfiguration;
  now: number;
}): Promise<AdRewardDecision> {
  const { params, configuration, now } = input;

  if (!params.transactionId.trim()) return { ok: false, code: "transaction_invalid" };
  if (!params.userId.trim()) return { ok: false, code: "user_missing" };

  const timestamp = Number(params.timestamp);
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return { ok: false, code: "callback_malformed" };
  }
  if (now - timestamp > AD_REWARD_MAX_AGE_MS) {
    return { ok: false, code: "callback_stale" };
  }
  if (timestamp - now > AD_REWARD_FUTURE_SKEW_MS) {
    return { ok: false, code: "callback_future" };
  }

  if (params.adUnit.trim() !== configuration.adUnitId) {
    return { ok: false, code: "ad_unit_unapproved" };
  }
  const rewardAmount = Number(params.rewardAmount);
  if (!Number.isInteger(rewardAmount) || rewardAmount !== configuration.rewardAmount) {
    return { ok: false, code: "reward_amount_mismatch" };
  }
  if (params.rewardItem.trim() !== configuration.rewardItem) {
    return { ok: false, code: "reward_item_mismatch" };
  }

  if (!params.customData.trim()) {
    return { ok: false, code: "custom_data_invalid" };
  }
  const token = await verifyAdRewardCustomData({
    customData: params.customData,
    secret: configuration.sessionSecret,
    now,
  });
  if (!token) return { ok: false, code: "custom_data_invalid" };
  // هوية المستفيد من الجلسة الموقّعة، لا من جسم يرسله العميل.
  if (token.userId !== params.userId.trim()) {
    return { ok: false, code: "custom_data_user_mismatch" };
  }

  return {
    ok: true,
    userId: token.userId,
    sessionId: token.sessionId,
    transactionId: params.transactionId.trim(),
    adUnitId: configuration.adUnitId,
    rewardAmount: configuration.rewardAmount,
    rewardItem: configuration.rewardItem,
  };
}
