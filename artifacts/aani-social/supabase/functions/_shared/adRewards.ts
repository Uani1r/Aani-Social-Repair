// منطق مكافأة الإعلان الخادمي — نقي وقابل للاختبار (بلا شبكة ولا قاعدة).
//
// يثبت هذا الملف ما يلي، كله بلا اعتماد على callback العميل:
//   0) مفتاح إيقاف خادمي مستقل عن مفتاح العميل، ووحدة إعلان لكل منصة.
//   1) قراءة معلمات إشعار SSV من Google بالترتيب الرسمي (signature ثم key_id).
//   2) التحقق من التوقيع ECDSA (P-256، SHA-256، DER، base64url) بالمفتاح
//      العام المطابق لـkey_id من خادم مفاتيح AdMob.
//   3) التحقق من الحدث زمنياً بوحدة milliseconds (ms) المعتمدة حصراً (لا
//      تحويل ولا استنتاج من عدد الخانات).
//   4) التحقق من وحدة الإعلان المطابقة للمنصة والقيمة والعنصر من الخادم.
//   5) ربط الجلسة بالمستخدم والمنصة عبر custom_data موقّع بـHMAC (لا يقبله
//      العميل ولا يمكن تغيير هوية المستفيد أو منصته بعد بدء الإعلان).
//
// لا أسرار في هذا الملف: السر يأتي من بيئة الدالة وحدها.

/** القيمة الثابتة للمكافأة: 5 عملات مجانية إلى free_balance فقط. */
export const AD_REWARD_AMOUNT = 5;

/** عنصر المكافأة كما يُضبط في وحدة الإعلان. */
export const AD_REWARD_ITEM = "coins";

/** المنصتان المدعومتان، ولكل واحدة وحدة إعلان مستقلة في إعدادات الخادم. */
export const AD_REWARD_PLATFORMS = ["android", "ios"] as const;
export type AdRewardPlatform = (typeof AD_REWARD_PLATFORMS)[number];

/**
 * وحدات إعلان اختبارية موثقة من Google (ليست إنتاجية، ولا تمنح SSV:
 * إشعارات SSV لا تُرسل للإعلانات الاختبارية، بل للإنتاجية فقط).
 * تبقى للتوثيق والاختبارات فقط؛ الخادم يقرأ وحدات الإنتاج من البيئة.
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
export const AD_REWARD_ITEM_ENV = "AD_REWARD_ITEM";

/**
 * مفتاح الإيقاف الخادمي: مستقل تماماً عن `VITE_AD_REWARDS_ENABLED` (مفتاح
 * العميل الذي يُخفي الزر). لا جلسة ولا منح إلا إذا كانت قيمته "true" حرفياً،
 * وغيابه أو أي قيمة أخرى يعني تعطيلاً كاملاً (fail-closed).
 */
export const AD_REWARD_SERVER_ENABLED_ENV = "AD_REWARD_SERVER_ENABLED";

/** وحدة إعلان المكافأة لكل منصة (مستقلة، ولا تُشتق من وحدة الأخرى). */
export const AD_REWARD_AD_UNIT_ANDROID_ENV = "AD_REWARD_AD_UNIT_ID_ANDROID";
export const AD_REWARD_AD_UNIT_IOS_ENV = "AD_REWARD_AD_UNIT_ID_IOS";

/**
 * وحدة `timestamp` في إشعار SSV: milliseconds (ms) حصراً، كما تصفها وثائق
 * Google الرسمية (Android وiOS وFlutter وUnity). المثال المنشور
 * `1507770365237823` يبدو متعارضاً مع الوصف عند قراءته ميلي ثانية، لكنه لا
 * يثبت وحدة أخرى، ولا تُستنتج الوحدة من عدد الخانات. لذلك لا تُقبل إلا `ms`،
 * وأي قيمة أخرى أو غياب الإعداد = لا تحقق (fail-closed).
 */
export const AD_REWARD_TIMESTAMP_UNIT_ENV = "AD_REWARD_TIMESTAMP_UNIT";
export type AdRewardTimestampUnit = "ms";

/** صلاحية الحدث: ساعة واحدة، وهامش مستقبلي دقيقة واحدة. */
export const AD_REWARD_MAX_AGE_MS = 60 * 60 * 1000;
export const AD_REWARD_FUTURE_SKEW_MS = 60 * 1000;

/**
 * مهلة جلب مفاتيح AdMob لكل محاولة: 1700ms. أقل بكثير من مهلة Supabase
 * (150 ثانية)، فلا يبقى إشعار SSV معلّقاً منتظراً خادم المفاتيح.
 */
export const AD_REWARD_KEYS_TIMEOUT_MS = 1700;

/** مهلة نداء `aani_ad_reward_grant` البعيد (RPC واحد): 3000ms. */
export const AD_REWARD_GRANT_TIMEOUT_MS = 3000;

/**
 * مهلة التحقق من توقيع Google (استيراد المفتاح + `crypto.subtle.verify`).
 * Web Crypto لا يقبل إلغاءً، لكن هذه المهلة تمنع أن ينتظر الطلب أبداً.
 */
export const AD_REWARD_SIGNATURE_TIMEOUT_MS = 1500;

/** مهلة تقييم الإشعار (الزمن + HMAC لـcustom_data + مطابقة الوحدة). */
export const AD_REWARD_VERIFY_TIMEOUT_MS = 1500;

/**
 * السقف الصارم للطلب كله: أي مسار (جلب مفاتيح، تشفير، تقييم، RPC) لا
 * يتجاوزه، فتُعاد استجابة 500 مؤقتة قبل مهلة Supabase (150 ثانية) بكثير.
 */
export const AD_REWARD_REQUEST_DEADLINE_MS = 8000;

export type AdRewardTimeoutOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; code: "timeout" | "failed" };

/**
 * ينفّذ وعداً بمهلة صريحة: عند بلوغها يُلغى الطلب (`AbortSignal`) وتُعاد
 * `timeout` فوراً، فلا انتظار لمهلة Supabase. أي خطأ آخر يعود `failed`.
 * لا رفض غير معالَج يخرج من هنا (المحاولة تُحوِّل خطأها إلى نتيجة).
 *
 * `parent` (اختياري): إشارة إلغاء أعلى (مهلة الطلب الشاملة). عند إلغائها
 * تُحسم النتيجة `timeout` **فوراً** (لا انتظار للمهلة الداخلية)، ويُلغى العمل
 * حيث يدعم الإلغاء (fetch). العمل الذي لا يدعم الإلغاء (Web Crypto) قد يستمر
 * بعد الإلغاء، لذلك لا يُعتبر انتهاؤه دليلاً على أي منح، وعلى المستدعي فحص
 * `signal.aborted` قبل الانتقال إلى مرحلة تالية.
 */
export async function runWithAdRewardTimeout<T>(input: {
  timeoutMs: number;
  run: (signal: AbortSignal) => Promise<T>;
  parent?: AbortSignal;
}): Promise<AdRewardTimeoutOutcome<T>> {
  const controller = new AbortController();
  let settle: ((outcome: AdRewardTimeoutOutcome<T>) => void) | undefined;
  const deadline = new Promise<AdRewardTimeoutOutcome<T>>((resolve) => {
    settle = resolve;
  });
  const onParentAbort = () => {
    // إلغاء الأب يُنهي الانتظار فوراً، ولو كان العمل الداخلي لا يقبل الإلغاء.
    controller.abort();
    settle?.({ ok: false, code: "timeout" });
  };
  if (input.parent) {
    if (input.parent.aborted) onParentAbort();
    else {
      input.parent.addEventListener("abort", onParentAbort, { once: true });
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (!controller.signal.aborted) {
    timer = setTimeout(() => {
      controller.abort();
      settle?.({ ok: false, code: "timeout" });
    }, input.timeoutMs);
  }
  const attempt = (async (): Promise<AdRewardTimeoutOutcome<T>> => {
    try {
      return { ok: true, value: await input.run(controller.signal) };
    } catch {
      return {
        ok: false,
        code: controller.signal.aborted ? "timeout" : "failed",
      };
    }
  })();
  try {
    return await Promise.race([attempt, deadline]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    input.parent?.removeEventListener("abort", onParentAbort);
  }
}

export type AdRewardConfiguration = {
  adUnitByPlatform: Record<AdRewardPlatform, string>;
  rewardAmount: number;
  rewardItem: string;
  sessionSecret: string;
  timestampUnit: AdRewardTimestampUnit;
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
  | "server_disabled"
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
    platform: AdRewardPlatform;
    adUnitId: string;
    rewardAmount: number;
    rewardItem: string;
  }
  | { ok: false; code: AdRewardRejectionCode };

export type AdRewardSessionToken = {
  sessionId: string;
  userId: string;
  platform: AdRewardPlatform;
};

/** المفتاح الخادمي: true فقط بقيمة "true" حرفية؛ أي شيء آخر تعطيل. */
export function readAdRewardServerEnabled(
  env: (name: string) => string | undefined,
): boolean {
  return (env(AD_REWARD_SERVER_ENABLED_ENV) ?? "").trim().toLowerCase() ===
    "true";
}

/** الوحدة المعتمدة `ms` وحدها؛ غيرها أو غيابها → null (فلا تحقق ولا منح). */
export function readAdRewardTimestampUnit(
  env: (name: string) => string | undefined,
): AdRewardTimestampUnit | null {
  const raw = (env(AD_REWARD_TIMESTAMP_UNIT_ENV) ?? "").trim().toLowerCase();
  // `us` مرفوضة صراحةً كأي قيمة أخرى: ms هي الوحدة المعتمدة وحدها.
  return raw === "ms" ? "ms" : null;
}

/** إعدادات الخادم: تُقرأ من البيئة، ولا تُشتق من العميل. */
export function readAdRewardConfiguration(
  env: (name: string) => string | undefined,
): AdRewardConfiguration | null {
  const androidUnit = (env(AD_REWARD_AD_UNIT_ANDROID_ENV) ?? "").trim();
  const iosUnit = (env(AD_REWARD_AD_UNIT_IOS_ENV) ?? "").trim();
  const sessionSecret = (env(AD_REWARD_SECRET_ENV) ?? "").trim();
  const rewardItem = (env(AD_REWARD_ITEM_ENV) ?? AD_REWARD_ITEM).trim();
  const timestampUnit = readAdRewardTimestampUnit(env);
  // fail-closed: بلا وحدة إعلان لكل منصة أو بلا سر جلسة أو بلا وحدة زمن
  // معتمدة (`ms`) لا يوجد مسار منح.
  if (!androidUnit || !iosUnit || !sessionSecret) return null;
  if (!rewardItem || !timestampUnit) return null;
  return {
    adUnitByPlatform: { android: androidUnit, ios: iosUnit },
    rewardAmount: AD_REWARD_AMOUNT,
    rewardItem,
    sessionSecret,
    timestampUnit,
  };
}

/** وحدة الإعلان المتوقعة لمنصة بعينها من إعدادات الخادم. */
export function readAdRewardAdUnitForPlatform(
  configuration: AdRewardConfiguration,
  platform: AdRewardPlatform,
): string {
  return configuration.adUnitByPlatform[platform];
}

/**
 * المنصة من ترويسة الطلب (User-Agent) لا من جسم يرسله العميل.
 * غير محسومة (لا iOS ولا Android، أو الاثنان معاً) → null فلا جلسة.
 */
export function detectAdRewardPlatform(
  userAgent: string | null | undefined,
): AdRewardPlatform | null {
  const value = (userAgent ?? "").toLowerCase();
  if (!value) return null;
  const ios = value.includes("iphone") || value.includes("ipad") ||
    value.includes("ipod");
  const android = value.includes("android");
  if (ios === android) return null;
  return ios ? "ios" : "android";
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

/**
 * يقرأ `timestamp` بوحدة milliseconds المعتمدة (ms) كما هي: لا تحويل ولا
 * استنتاج من عدد الخانات. ثم يتحقق من النافذة: العمر الأقصى والهامش المستقبلي
 * دون تغيير. غير الرقمي أو غير الصحيح أو القيمة خارج النافذة = رفض.
 */
export function parseAdRewardTimestamp(input: {
  raw: string;
  now: number;
}): { ms: number } | { code: AdRewardRejectionCode } {
  const raw = input.raw.trim();
  // أرقام فقط. الطول حارس شكلي (10 خانات ثانية … 19 خانة)، وليس استنتاجاً
  // للوحدة: القيمة نفسها تُفسَّر ميلي ثانية دائماً.
  if (!/^[0-9]{10,19}$/.test(raw)) return { code: "callback_malformed" };
  const ms = Number(raw);
  if (!Number.isSafeInteger(ms) || ms <= 0) {
    return { code: "callback_malformed" };
  }
  if (input.now - ms > AD_REWARD_MAX_AGE_MS) return { code: "callback_stale" };
  if (ms - input.now > AD_REWARD_FUTURE_SKEW_MS) {
    return { code: "callback_future" };
  }
  return { ms };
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
 * payload = {"sid": sessionId, "uid": userId, "plat": "android"|"ios", "exp": ms}
 */
export async function signAdRewardCustomData(input: {
  sessionId: string;
  userId: string;
  platform: AdRewardPlatform;
  expiresAtMs: number;
  secret: string;
}): Promise<string> {
  const payload = JSON.stringify({
    sid: input.sessionId,
    uid: input.userId,
    plat: input.platform,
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

/**
 * يتحقق من custom_data ويستخرج الجلسة والمستخدم والمنصة؛
 * null عند أي تلاعب أو منصة غير معروفة.
 */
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
  let payload: { sid?: unknown; uid?: unknown; plat?: unknown; exp?: unknown };
  try {
    payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return null;
  }
  const sessionId = typeof payload.sid === "string" ? payload.sid : "";
  const userId = typeof payload.uid === "string" ? payload.uid : "";
  const expiresAt = typeof payload.exp === "number" ? payload.exp : 0;
  const platform = payload.plat;
  if (!sessionId || !userId) return null;
  if (!Number.isFinite(expiresAt) || expiresAt <= input.now) return null;
  if (platform !== "android" && platform !== "ios") return null;
  return { sessionId, userId, platform };
}

/**
 * قرار الإشعار: التوقيع يُتحقق خارج هذا القرار (يحتاج المفتاح العام)،
 * وهذا يتحقق من الحدث نفسه: الزمن، والقيمة، والعنصر، ثم الربط الموقّع
 * بالجلسة والمستخدم والمنصة، ثم مطابقة الوحدة لوحدة تلك المنصة.
 */
export async function evaluateAdRewardCallback(input: {
  params: AdRewardCallbackParams;
  configuration: AdRewardConfiguration;
  now: number;
}): Promise<AdRewardDecision> {
  const { params, configuration, now } = input;

  if (!params.transactionId.trim()) return { ok: false, code: "transaction_invalid" };
  if (!params.userId.trim()) return { ok: false, code: "user_missing" };

  const timestamp = parseAdRewardTimestamp({
    raw: params.timestamp,
    now,
  });
  if ("code" in timestamp) return { ok: false, code: timestamp.code };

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
  // الوحدة تُقارن بوحدة المنصة المثبتة في الجلسة الموقّعة، لا بأي وحدة أخرى.
  if (params.adUnit.trim() !== readAdRewardAdUnitForPlatform(configuration, token.platform)) {
    return { ok: false, code: "ad_unit_unapproved" };
  }

  return {
    ok: true,
    userId: token.userId,
    sessionId: token.sessionId,
    transactionId: params.transactionId.trim(),
    platform: token.platform,
    adUnitId: readAdRewardAdUnitForPlatform(configuration, token.platform),
    rewardAmount: configuration.rewardAmount,
    rewardItem: configuration.rewardItem,
  };
}
