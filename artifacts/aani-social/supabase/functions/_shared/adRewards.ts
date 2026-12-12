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

/**
 * تطبيع اسم عنصر المكافأة قبل المقارنة — بلا تخفيف للتحقق.
 *
 * سبب جذري لعدم المنح: AdMob يرسل `reward_item` كما ضُبط في وحدة الإعلان،
 * ووصل في الإشعار الفعلي `Coins` بينما قيمة `AD_REWARD_ITEM` الافتراضية
 * `coins`. المقارنة الحساسة لحالة الأحرف كانت ترفض إشعاراً صحيحاً التوقيع
 * والهوية برمز `reward_item_mismatch` وتُعيد 200، فلا يصل الطلب إلى
 * `aani_ad_reward_grant` أبداً ولا تُمنح العملات.
 *
 * التطبيع يزيل الفراغات الطرفية وحالة الأحرف فقط (`toLowerCase` على ASCII فلا
 * يغيّر حرفاً عربياً)، والقيمة نفسها تبقى شرطاً: أي اسم آخر (`gems`) يُرفض كما
 * كان. ولا يمسّ التحقق من التوقيع ولا `custom_data` ولا الهوية ولا وحدة الإعلان
 * ولا المبلغ ولا الطابع الزمني.
 */
export function normalizeAdRewardItem(value: string): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

/** المنصات المدعومة، ولكل واحدة وحدة إعلان مستقلة في إعدادات الخادم. */
export const AD_REWARD_PLATFORMS = ["android", "ios", "web"] as const;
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
/**
 * وحدة مكافأة الويب للاختبارات فقط (GAM: out-of-page REWARDED).
 * ليست وحدة إعلان حقيقية ولا تُستخدم في الإنتاج: الخادم يقرأ وحدة الويب من
 * `AD_REWARD_AD_UNIT_ID_WEB`، وغيابها يعني لا جلسة ولا منح على الويب.
 */
export const AD_REWARD_TEST_AD_UNIT_WEB = "test-only-web-rewarded-unit";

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
 * وحدة مكافأة الويب (Google Ad Manager: out-of-page REWARDED).
 * اختيارية: غيابها يعني لا جلسة مكافأة على الويب (بلا كسر لمنصتي التطبيق).
 */
export const AD_REWARD_AD_UNIT_WEB_ENV = "AD_REWARD_AD_UNIT_ID_WEB";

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
 * سطر سجل آمن لمراحل الانتظار: اسم المرحلة والنتيجة والمدة فقط.
 * لا معرّفات ولا `user_id` ولا `custom_data` ولا تواقيع ولا `key_id` ولا أسرار
 * ولا URL — فلا يُسجَّل أي شيء حساس عند تشخيص التعليق.
 */
export function formatAdRewardLogLine(input: {
  stage: string;
  outcome: string;
  elapsedMs: number;
}): string {
  const elapsed = Number.isFinite(input.elapsedMs)
    ? Math.max(0, Math.round(input.elapsedMs))
    : 0;
  return `[ad-reward] stage=${input.stage} outcome=${input.outcome} elapsed_ms=${elapsed}`;
}

/**
 * سطر تشخيص آمن لرمز الرفض — بلا أي محتوى حساس.
 *
 * الغرض: معرفة أي تحقق رفض الإشعار من السجل وحده (كان السجل يثبت نجاح
 * `keys`/`signature`/`evaluate` ثم لا يذكر سبب توقف المنح). السطر يحمل اسم
 * المرحلة ورمز الرفض فقط: لا `user_id` ولا `custom_data` ولا توقيع ولا `key_id`
 * ولا سر ولا وحدة إعلان ولا معرّف جلسة أو معاملة.
 */
export function formatAdRewardRejectionLine(input: {
  stage: string;
  code: string;
}): string {
  return `[ad-reward] stage=${input.stage} outcome=rejected code=${input.code}`;
}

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
 *
 * `stage`/`log` (اختياريان): تسجيل آمن للمرحلة ونتيجتها ومدتها ليُعرف بدليل
 * أين يتوقف المسار، بلا أي محتوى حساس.
 */
export async function runWithAdRewardTimeout<T>(input: {
  timeoutMs: number;
  run: (signal: AbortSignal) => Promise<T>;
  parent?: AbortSignal;
  stage?: string;
  log?: (line: string) => void;
}): Promise<AdRewardTimeoutOutcome<T>> {
  const startedAt = Date.now();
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
    const outcome = await Promise.race([attempt, deadline]);
    if (input.stage && input.log) {
      input.log(formatAdRewardLogLine({
        stage: input.stage,
        outcome: outcome.ok ? "ok" : outcome.code,
        elapsedMs: Date.now() - startedAt,
      }));
    }
    return outcome;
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
  /** وحدة الإعلان التي وُقّعت مع الجلسة: SSV يقارنها بوحدة الإشعار. */
  adUnitId: string;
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
  // وحدة الويب اختيارية: لا تكسر مسار التطبيق عند غيابها، وبلا وحدة ويب
  // يُرفض طلب جلسة الويب (لا مكافأة على الويب بلا وحدة GAM).
  const webUnit = (env(AD_REWARD_AD_UNIT_WEB_ENV) ?? "").trim();
  const sessionSecret = (env(AD_REWARD_SECRET_ENV) ?? "").trim();
  const rewardItem = (env(AD_REWARD_ITEM_ENV) ?? AD_REWARD_ITEM).trim();
  const timestampUnit = readAdRewardTimestampUnit(env);
  // fail-closed: بلا وحدة إعلان لكل منصة أو بلا سر جلسة أو بلا وحدة زمن
  // معتمدة (`ms`) لا يوجد مسار منح.
  if (!androidUnit || !iosUnit || !sessionSecret) return null;
  if (!rewardItem || !timestampUnit) return null;
  return {
    adUnitByPlatform: { android: androidUnit, ios: iosUnit, web: webUnit },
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
 * المنصة المعلنة من العميل في ترويسة صريحة.
 *
 * السبب الجذري: الـUser-Agent وحده لا يميّز Safari على iPhone عن تطبيق iOS
 * الأصلي، ولا Chrome على Android عن تطبيق Android الأصلي؛ فكان المتصفح يُعامل
 * كتطبيق (وحدة AdMob) أو العكس. لذلك يعلن العميل منصته (من
 * `Capacitor.getPlatform()`: ios/android/web)، والخادم يتحقق من توافقها مع
 * ترويسة الطلب ويرفض أي تعارض أو غياب. الوحدة والقيمة والعنصر والهوية تبقى
 * من إعدادات الخادم ورمز الجلسة وحده، ولا يختارها العميل.
 */
export const AD_REWARD_PLATFORM_HEADER = "x-aani-ad-platform";

export type AdRewardPlatformResolution =
  | { ok: true; platform: AdRewardPlatform }
  | {
    ok: false;
    code: "platform_unresolved" | "platform_invalid" | "platform_conflict";
  };

/** صنف ترويسة الطلب: لا يميّز المتصفح من التطبيق على المنصتين. */
export function readAdRewardUaClass(
  userAgent: string | null | undefined,
): "empty" | "ios" | "android" | "ambiguous" | "desktop" {
  const value = (userAgent ?? "").toLowerCase();
  if (!value.trim()) return "empty";
  const ios = value.includes("iphone") || value.includes("ipad") ||
    value.includes("ipod");
  const android = value.includes("android");
  if (ios && android) return "ambiguous";
  if (ios) return "ios";
  if (android) return "android";
  return "desktop";
}

/**
 * قرار المنصة: الإشارة الصريحة تفصل المتصفح من التطبيق، ثم تُقارن بترويسة
 * الطلب فلا تُقبل منصة تخالفها:
 *
 * - `ios` تُقبل فقط بترويسة iPhone/iPad/iPod.
 * - `android` تُقبل فقط بترويسة Android.
 * - `web` متصفح: ترويسة iOS أو Android أو حاسوب كلها متصفحات.
 * - ترويسة فارغة أو تحمل المنصتين معاً أو إشارة غائبة/غير معروفة → رفض.
 */
export function resolveAdRewardPlatform(input: {
  userAgent: string | null | undefined;
  declared: string | null | undefined;
}): AdRewardPlatformResolution {
  const ua = readAdRewardUaClass(input.userAgent);
  if (ua === "empty") return { ok: false, code: "platform_unresolved" };
  if (ua === "ambiguous") return { ok: false, code: "platform_conflict" };
  const declared = (input.declared ?? "").trim().toLowerCase();
  if (declared !== "android" && declared !== "ios" && declared !== "web") {
    return { ok: false, code: "platform_invalid" };
  }
  if (declared === "ios") {
    return ua === "ios"
      ? { ok: true, platform: "ios" }
      : { ok: false, code: "platform_conflict" };
  }
  if (declared === "android") {
    return ua === "android"
      ? { ok: true, platform: "android" }
      : { ok: false, code: "platform_conflict" };
  }
  return { ok: true, platform: "web" };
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
 * payload = {"sid": sessionId, "uid": userId, "plat": "android"|"ios"|"web",
 *            "unit": adUnitId, "exp": ms}
 */
export async function signAdRewardCustomData(input: {
  sessionId: string;
  userId: string;
  platform: AdRewardPlatform;
  adUnitId: string;
  expiresAtMs: number;
  secret: string;
}): Promise<string> {
  const payload = JSON.stringify({
    sid: input.sessionId,
    uid: input.userId,
    plat: input.platform,
    unit: input.adUnitId,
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
  let payload: {
    sid?: unknown;
    uid?: unknown;
    plat?: unknown;
    unit?: unknown;
    exp?: unknown;
  };
  try {
    payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return null;
  }
  const sessionId = typeof payload.sid === "string" ? payload.sid : "";
  const userId = typeof payload.uid === "string" ? payload.uid : "";
  const expiresAt = typeof payload.exp === "number" ? payload.exp : 0;
  const platform = payload.plat;
  const adUnitId = typeof payload.unit === "string" ? payload.unit.trim() : "";
  if (!sessionId || !userId) return null;
  if (!Number.isFinite(expiresAt) || expiresAt <= input.now) return null;
  if (platform !== "android" && platform !== "ios" && platform !== "web") return null;
  // الوحدة موقّعة مع الجلسة: لا تُقبل جلسة بلا وحدة (وإلا صار تغييرها ممكناً).
  if (!adUnitId) return null;
  return { sessionId, userId, platform, adUnitId };
}

/**
 * هل وحدة الإشعار هي وحدة الجلسة الموقّعة؟
 *
 * AdMob يرسل في بعض إشعارات SSV **الجزء الرقمي** من معرّف الوحدة
 * (`8116788307`) بدل المعرّف الكامل المخزن في الجلسة
 * (`ca-app-pub-9250862386959827/8116788307`)، فترفضه المقارنة الحرفية برمز
 * `ad_unit_unapproved` ولا يصل الطلب إلى المنح. يُقبل الرقمي **فقط** إذا كان
 * أرقاماً فقط وطابق الجزء الأخير من معرّف الجلسة الموقّعة نفسه؛ وأي وحدة
 * أخرى (كاملة مختلفة، أو رقمي لوحدة أخرى، أو وحدة بلا شرطة مائلة) تُرفض.
 *
 * ولا يُخفَّف فحص `token.adUnitId === expectedAdUnit` أبداً: وحدة الجلسة
 * الموقّعة تبقى مطابقة لإعدادات الخادم شرطاً كاملاً.
 */
export function adUnitMatchesSession(input: {
  adUnit: string;
  sessionAdUnitId: string;
}): boolean {
  const adUnit = input.adUnit.trim();
  const sessionAdUnit = input.sessionAdUnitId.trim();
  if (!adUnit || !sessionAdUnit) return false;
  if (adUnit === sessionAdUnit) return true;
  const slash = sessionAdUnit.lastIndexOf("/");
  if (slash < 0) return false;
  const segment = sessionAdUnit.slice(slash + 1);
  return /^[0-9]+$/.test(adUnit) && adUnit === segment;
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
  if (normalizeAdRewardItem(params.rewardItem) !==
    normalizeAdRewardItem(configuration.rewardItem)) {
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
  // وبلا وحدة مضبوطة لهذه المنصة (مكافأة ويب قبل ضبط وحدة GAM) لا قرار ولا
  // منح: الرفض fail-closed بلا أي تعديل رصيد.
  const expectedAdUnit = readAdRewardAdUnitForPlatform(configuration, token.platform);
  if (!expectedAdUnit) return { ok: false, code: "configuration_missing" };
  // الوحدة الموقّعة والوحدة المضبوطة: مطابقة كاملة وصارمة، وإلا لا منح.
  if (token.adUnitId !== expectedAdUnit) {
    return { ok: false, code: "ad_unit_unapproved" };
  }
  // وحدة الإشعار: المعرّف الكامل، أو الجزء الرقمي منه الذي يطابق الجزء الأخير
  // من وحدة الجلسة الموقّعة (AdMob يرسل 8116788307 بدل المعرّف الكامل).
  // أي وحدة أخرى تُرفض، والفحصان السابقان لم يُخفَّفا.
  if (!adUnitMatchesSession({
    adUnit: params.adUnit,
    sessionAdUnitId: token.adUnitId,
  })) {
    return { ok: false, code: "ad_unit_unapproved" };
  }

  return {
    ok: true,
    userId: token.userId,
    sessionId: token.sessionId,
    transactionId: params.transactionId.trim(),
    platform: token.platform,
    adUnitId: expectedAdUnit,
    rewardAmount: configuration.rewardAmount,
    rewardItem: configuration.rewardItem,
  };
}

// ---------------------------------------------------------------------------
// مسار إشعار AdMob SSV
// ---------------------------------------------------------------------------
//
// سبب جذري مُصلَح: كان هذا المسار كله داخل `ad-reward-ssv/index.ts` بلا
// `Deno.serve` إطلاقاً، فلا مستمع HTTP في العامل. لذلك لم تكن أي مهلة في هذا
// الملف تُنفَّذ أصلاً: الطلب ينتظر في العامل حتى مهلة Supabase (نحو 150 ثانية)
// ثم يعود 546 (`WallClockTime` + `WORKER_RESOURCE_LIMIT`). نُقل المنطق هنا
// (مثل بقية الدوال في المستودع) وبقي `index.ts` نقطة `Deno.serve` وحدها.
//
// كل مرحلة انتظار محدودة بمهلة صريحة، وقابلة للإلغاء حيث يدعم الإلغاء (fetch)،
// وفوقها سقف صارم للطلب كله، وتُسجَّل المرحلة والنتيجة والمدة فقط بلا أي
// محتوى حساس. ولا منح إلا بعد نجاح التحقق كاملاً، والتكرار محمي بالقاعدة.

export type AdRewardGrantInput = {
  sessionId: string;
  userId: string;
  transactionId: string;
  adUnitId: string;
  rewardAmount: number;
  rewardItem: string;
};

export type AdRewardGrantResult = {
  ok: boolean;
  duplicate: boolean;
  status?: string;
  balance?: number;
  free_balance?: number;
  ledger_id?: string;
};

export type AdRewardGrantRepository = {
  grant(input: AdRewardGrantInput): Promise<AdRewardGrantResult>;
};

export type AdRewardSsvDeps = {
  fetchImpl: typeof fetch;
  env: (name: string) => string | undefined;
  now?: () => number;
  keysUrl?: string;
  repository?: AdRewardGrantRepository;
  /** مهلة جلب المفاتيح (افتراضياً `AD_REWARD_KEYS_TIMEOUT_MS`). */
  keysTimeoutMs?: number;
  /** مهلة نداء RPC للمنح (افتراضياً `AD_REWARD_GRANT_TIMEOUT_MS`). */
  grantTimeoutMs?: number;
  /** مهلة التحقق من التوقيع (افتراضياً `AD_REWARD_SIGNATURE_TIMEOUT_MS`). */
  signatureTimeoutMs?: number;
  /** مهلة تقييم الإشعار/HMAC (افتراضياً `AD_REWARD_VERIFY_TIMEOUT_MS`). */
  verifyTimeoutMs?: number;
  /** السقف الصارم للطلب كله (افتراضياً `AD_REWARD_REQUEST_DEADLINE_MS`). */
  deadlineMs?: number;
  /** سجل آمن للمراحل (افتراضياً `console.log`؛ لا محتوى حساس). */
  log?: (line: string) => void;
  /** للاختبار: استبدال خطوة التحقق من التوقيع. */
  verifySignature?: typeof verifyAdRewardSignature;
  /** للاختبار: استبدال خطوة تقييم الإشعار (الزمن وHMAC). */
  evaluate?: typeof evaluateAdRewardCallback;
};

export const AD_REWARD_SSV_FUNCTION = "ad-reward-ssv";

const AD_REWARD_KEYS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
let adRewardKeysCache: {
  url: string;
  json: string;
  fetchedAt: number;
} | null = null;

function adRewardJsonResponse(
  body: Record<string, unknown>,
  status: number,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/**
 * مستودع المنح: نداء RPC واحد بمفتاح الخدمة، لا نداء من العميل.
 *
 * انتهاء مهلة النداء (أو مهلة الطلب) يُلغي الجلب إن أمكن، لكنه **لا يُثبت**
 * أن القاعدة لم تُنفّذ المنح: الاستجابة قد تضيع بعد التنفيذ. لذلك لا يُعلن
 * نجاح هنا، وإعادة Google المحاولة بنفس `transaction_id` تصطدم بالقيود
 * الفريدة فتكون `duplicate` بلا منح ثانٍ.
 */
function createAdRewardSsvGrantRepository(
  deps: AdRewardSsvDeps,
  parent: AbortSignal,
  log?: (line: string) => void,
): AdRewardGrantRepository | null {
  const supabaseUrl = deps.env("SUPABASE_URL")?.replace(/\/+$/, "");
  const serviceRoleKey = deps.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return null;

  return {
    grant: async (input) => {
      const outcome = await runWithAdRewardTimeout({
        timeoutMs: deps.grantTimeoutMs ?? AD_REWARD_GRANT_TIMEOUT_MS,
        parent,
        stage: "grant",
        log,
        run: async (signal) => {
          const response = await deps.fetchImpl(
            `${supabaseUrl}/rest/v1/rpc/aani_ad_reward_grant`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                apikey: serviceRoleKey,
                Authorization: `Bearer ${serviceRoleKey}`,
              },
              body: JSON.stringify({
                p_session_id: input.sessionId,
                p_provider_transaction_id: input.transactionId,
                p_ad_unit_id: input.adUnitId,
                p_reward_amount: input.rewardAmount,
                p_reward_item: input.rewardItem,
              }),
              signal,
            },
          );
          if (!response.ok) {
            throw new Error(`ad_reward_grant_failed:${response.status}`);
          }
          const payload = await response.json() as AdRewardGrantResult | null;
          if (!payload || payload.ok !== true) {
            throw new Error("ad_reward_grant_rejected");
          }
          return payload;
        },
      });
      if (!outcome.ok) {
        throw new Error(`ad_reward_grant_${outcome.code}`);
      }
      return outcome.value;
    },
  };
}

/** قراءة المفاتيح من الذاكرة أو من خادم AdMob؛ `force` لتحديث إجباري واحد. */
async function readAdRewardVerifierKeys(
  deps: AdRewardSsvDeps,
  now: number,
  force: boolean,
  parent: AbortSignal,
  log?: (line: string) => void,
): Promise<string | null> {
  const url = deps.keysUrl ?? ADMOB_VERIFIER_KEYS_URL;
  if (
    !force && adRewardKeysCache && adRewardKeysCache.url === url &&
    now - adRewardKeysCache.fetchedAt < AD_REWARD_KEYS_MAX_AGE_MS
  ) {
    return adRewardKeysCache.json;
  }
  try {
    // المهلة تغطي الجلب **وقراءة الجسم** معاً (response.text)، فالتعليق في
    // أي منهما ينتهي عندها، ويُلغى الجلب عبر الإشارة.
    const outcome = await runWithAdRewardTimeout({
      timeoutMs: deps.keysTimeoutMs ?? AD_REWARD_KEYS_TIMEOUT_MS,
      parent,
      stage: force ? "keys_refresh" : "keys",
      log,
      run: async (signal) => {
        const response = await deps.fetchImpl(url, {
          headers: { "Cache-Control": "no-store" },
          signal,
        });
        if (!response.ok) return null;
        return await response.text();
      },
    });
    if (!outcome.ok || !outcome.value) return null;
    adRewardKeysCache = { url, json: outcome.value, fetchedAt: now };
    return outcome.value;
  } catch {
    return null;
  }
}

/**
 * مسار الطلب كاملاً. يُستدعى دائماً داخل سقف زمني شامل، وإشارة الإلغاء
 * الخاصة به تُمرَّر إلى كل نداء يدعم الإلغاء.
 */
async function handleAdRewardSsvRequest(
  deps: AdRewardSsvDeps,
  request: Request,
  signal: AbortSignal,
): Promise<Response> {
  const log = deps.log;
  /**
   * رفض آمن برمز واحد، وبتشخيص آمن في السجل.
   *
   * بعض حالات الرفض تُعيد 200 لإيقاف إعادة إرسال الإشعار من Google، فلا يُعدّ
   * HTTP 200 من SSV وحده دليلاً على منح (الاستجابة تحمل `ok:false` والرمز).
   * ويُسجَّل رمز الرفض وحده — بلا `user_id` ولا `custom_data` ولا توقيع ولا سر —
   * لأن السجل كان يثبت نجاح المراحل ولا يذكر سبب توقف المنح.
   */
  const rejectWithCode = (code: string, stage = "evaluate"): Response => {
    log?.(formatAdRewardRejectionLine({ stage, code }));
    return adRewardJsonResponse({ ok: false, code }, 200);
  };
  // إشعار AdMob SSV يأتي بـGET؛ غيره لا يُقبل.
  if (request.method !== "GET") {
    return adRewardJsonResponse({ ok: false, code: "method_not_allowed" }, 405);
  }

  // إلغاء الطلب (السقف الشامل) يُنهى المسار فوراً عند أي نقطة: العمل الذي
  // لا يقبل الإلغاء (Web Crypto/HMAC) قد ينتهي متأخراً، فلا يجوز أن يتابع
  // إلى مرحلة تالية — وخصوصاً إلى منح المكافأة.
  const aborted = (): Response =>
    adRewardJsonResponse({ ok: false, code: "deadline_exceeded" }, 500);
  if (signal.aborted) return aborted();

  // المفتاح الخادمي قبل أي تحقق: 200 ليتوقف الإرسال المتكرر بلا منح.
  if (!readAdRewardServerEnabled(deps.env)) {
    return adRewardJsonResponse({ ok: false, code: "server_disabled" }, 200);
  }

  const configuration: AdRewardConfiguration | null = readAdRewardConfiguration(
    deps.env,
  );
  if (!configuration) {
    // fail-closed: بلا إعدادات خادمية لا منح، ولا يُعدّ هذا رفضاً نهائياً.
    return adRewardJsonResponse({ ok: false, code: "configuration_missing" }, 503);
  }

  const url = new URL(request.url);
  const parsed = parseAdRewardQuery(url.search);
  if (!parsed) {
    return rejectWithCode("callback_malformed", "callback");
  }

  const now = (deps.now ?? Date.now)();
  if (signal.aborted) return aborted();
  let keysJson = await readAdRewardVerifierKeys(deps, now, false, signal, log);
  if (signal.aborted) return aborted();
  if (!keysJson) {
    // تعذر خادم المفاتيح: خطأ مؤقت، فلا منح ولا رفض نهائي.
    return adRewardJsonResponse({ ok: false, code: "keys_unavailable" }, 500);
  }

  let publicKeyBase64 = readVerifierKey(keysJson, parsed.params.keyId);
  if (!publicKeyBase64) {
    // key_id مجهول: تحديث إجباري واحد فقط ثم محاولة ثانية.
    keysJson = await readAdRewardVerifierKeys(deps, now, true, signal, log);
    if (!keysJson) {
      return adRewardJsonResponse({ ok: false, code: "keys_unavailable" }, 500);
    }
    publicKeyBase64 = readVerifierKey(keysJson, parsed.params.keyId);
    if (!publicKeyBase64) {
      // بعد تحديث ناجح ما زال المفتاح مجهولاً: رفض آمن نهائي.
      return rejectWithCode("key_unknown", "signature");
    }
  }

  if (signal.aborted) return aborted();
  // التحقق من التوقيع تحت مهلة مستقلة: تعليق Web Crypto لا يمنح شيئاً.
  const verifySignature = deps.verifySignature ?? verifyAdRewardSignature;
  const signature = await runWithAdRewardTimeout({
    timeoutMs: deps.signatureTimeoutMs ?? AD_REWARD_SIGNATURE_TIMEOUT_MS,
    parent: signal,
    stage: "signature",
    log,
    run: () =>
      verifySignature({
        publicKeyBase64,
        content: parsed.content,
        signature: parsed.params.signature,
      }),
  });
  if (!signature.ok) {
    return adRewardJsonResponse({
      ok: false,
      code: signature.code === "timeout"
        ? "verification_timeout"
        : "verification_failed",
    }, 500);
  }
  if (!signature.value) {
    return rejectWithCode("signature_invalid", "signature");
  }
  // اكتمال Web Crypto بعد إلغاء الطلب لا يُتابع إلى تقييم أو منح.
  if (signal.aborted) return aborted();

  // بعد توقيع صحيح: إشعار بلا user_id أو بلا custom_data ليس مكافأة حقيقية
  // (مثل طلب تحقق من لوحة AdMob) → 200 سريع بلا منح وبلا نداء RPC.
  if (!parsed.params.userId.trim()) {
    return rejectWithCode("user_missing");
  }
  if (!parsed.params.customData.trim()) {
    return rejectWithCode("custom_data_invalid");
  }

  // تقييم الإشعار (الزمن، القيمة، العنصر، HMAC لـcustom_data) تحت مهلة
  // مستقلة أيضاً: تعليق التحقق من HMAC لا يمنح شيئاً.
  const evaluate = deps.evaluate ?? evaluateAdRewardCallback;
  const evaluation = await runWithAdRewardTimeout({
    timeoutMs: deps.verifyTimeoutMs ?? AD_REWARD_VERIFY_TIMEOUT_MS,
    parent: signal,
    stage: "evaluate",
    log,
    run: () => evaluate({ params: parsed.params, configuration, now }),
  });
  if (!evaluation.ok) {
    return adRewardJsonResponse({
      ok: false,
      code: evaluation.code === "timeout"
        ? "verification_timeout"
        : "verification_failed",
    }, 500);
  }
  const decision = evaluation.value;
  if (!decision.ok) {
    // رمز رفض التقييم وحده في السجل: سبب توقف المنح (عنصر/مبلغ/وحدة/هوية/
    // توقيع/زمن) بلا أي بيانات شخصية أو سرية.
    return rejectWithCode(decision.code);
  }

  // فحص صريح قبل أي انتقال إلى مرحلة المنح: اكتمال HMAC بعد إلغاء الطلب
  // لا يُتابع إلى RPC ولا يُنشئ مستودع منح.
  if (signal.aborted) return aborted();

  const repository = deps.repository ??
    createAdRewardSsvGrantRepository(deps, signal, log);
  if (!repository) {
    return adRewardJsonResponse({ ok: false, code: "grant_unavailable" }, 503);
  }

  // الفحص الأخير قبل النداء نفسه: لا منح بعد إلغاء الطلب بأي حال.
  if (signal.aborted) return aborted();

  try {
    const result = await repository.grant({
      sessionId: decision.sessionId,
      userId: decision.userId,
      transactionId: decision.transactionId,
      adUnitId: decision.adUnitId,
      rewardAmount: decision.rewardAmount,
      rewardItem: decision.rewardItem,
    });
    return adRewardJsonResponse(
      {
        ok: true,
        duplicate: result.duplicate === true,
        granted: result.duplicate !== true,
        status: result.status ?? "granted",
        balance: result.balance ?? null,
        free_balance: result.free_balance ?? null,
      },
      200,
    );
  } catch {
    // فشل قاعدة البيانات أو انتهاء مهلة النداء: لا إعلان نجاح هنا (قد يكون
    // المنح نُفّذ وضاعت الاستجابة، والتكرار يمنعه القيد الفريد). خطأ مؤقت.
    return adRewardJsonResponse({ ok: false, code: "grant_failed" }, 500);
  }
}

export function createAdRewardSsvHandler(
  deps: AdRewardSsvDeps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    // سقف صارم للطلب كله: أي تعليق (مفاتيح، JSON، Web Crypto، HMAC، RPC)
    // ينتهي هنا باستجابة 500 سريعة، لا عند مهلة Supabase البالغة 150 ثانية.
    // الإلغاء يُمرَّر إلى النداءات التي تدعمه (fetch) عبر `signal`.
    const outcome = await runWithAdRewardTimeout({
      timeoutMs: deps.deadlineMs ?? AD_REWARD_REQUEST_DEADLINE_MS,
      stage: "request",
      log: deps.log,
      run: (signal) => handleAdRewardSsvRequest(deps, request, signal),
    });
    if (outcome.ok) return outcome.value;
    return adRewardJsonResponse({
      ok: false,
      code: outcome.code === "timeout" ? "deadline_exceeded" : "deadline_failed",
    }, 500);
  };
}
