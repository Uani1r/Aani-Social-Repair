// اختبارات مسار مكافأة الإعلان — بلا شبكة حقيقية ولا أسرار ولا قاعدة بيانات.
//
// يثبت: SSV صحيح يمنح مرة واحدة، وتوقيع خاطئ أو حدث قديم/مستقبلي أو قيمة/
// عنصر مخالف أو custom_data متلاعب به أو هوية غير مطابقة → رفض بلا أي منح؛
// والتكرار لا يمنح ثانياً؛ وخطأ القاعدة يُرجع الخطأ المؤقت؛ وبلا إعدادات لا
// منح. ويثبت كذلك: مفتاح الإيقاف الخادمي المغلق، وثلاث منصات مستقلة
// (android/ios/web) واختيار وحدتها من إعدادات الخادم، وتمييز المتصفح عن
// التطبيق بإشارة منصة صريحة تُقارن بترويسة الطلب (Safari على iPhone ليس
// تطبيق iOS)، وربط المنصة والوحدة والجلسة في custom_data الموقّع،
// ووحدة الزمن milliseconds (ms) حصراً بلا تحويل ولا استنتاج من عدد الخانات،
// وتحديث المفاتيح مرة واحدة عند key_id مجهول. لا شبكة: كل النداءات عبر fetch
// وهمي.

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  AD_REWARD_ITEM,
  adUnitMatchesSession,
  AD_REWARD_PLATFORM_HEADER,
  AD_REWARD_TEST_AD_UNIT_ANDROID,
  AD_REWARD_TEST_AD_UNIT_IOS,
  AD_REWARD_TEST_AD_UNIT_WEB,
  evaluateAdRewardCallback,
  parseAdRewardQuery,
  parseAdRewardTimestamp,
  readAdRewardConfiguration,
  readAdRewardServerEnabled,
  readAdRewardTimestampUnit,
  resolveAdRewardPlatform,
  signAdRewardCustomData,
  verifyAdRewardCustomData,
  verifyAdRewardSignature,
  type AdRewardDecision,
} from "../_shared/adRewards.ts";
import {
  AD_REWARD_SESSION_LISTENER_AT_IMPORT,
  AD_REWARD_SESSION_UNAUTHORIZED,
  createAdRewardSessionHandler,
  createAdRewardSessionServeHandler,
  isAdRewardSessionListenerStarted,
  serveAdRewardSession,
} from "../ad-reward-session/index.ts";
import {
  AD_REWARD_SSV_FUNCTION,
  createAdRewardSsvHandler,
  type AdRewardGrantInput,
  type AdRewardGrantRepository,
} from "../_shared/adRewards.ts";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const ANDROID_UNIT = AD_REWARD_TEST_AD_UNIT_ANDROID;
const IOS_UNIT = AD_REWARD_TEST_AD_UNIT_IOS;
const WEB_UNIT = AD_REWARD_TEST_AD_UNIT_WEB;
const SECRET = "test-only-session-secret";
const KEY_ID = "1234567890";
const KEYS_URL = "https://keys.test/admob-verifier-keys.json";
const SSV_URL = "https://example.test/functions/v1/ad-reward-ssv";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";
const IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";

const keyPair = await crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" },
  true,
  ["sign", "verify"],
) as CryptoKeyPair;

const spki = new Uint8Array(await crypto.subtle.exportKey("spki", keyPair.publicKey));

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** DER لتحويل توقيع Web Crypto (r||s) إلى الشكل الذي ترسله Google. */
function rawToDer(raw: Uint8Array): Uint8Array {
  const integer = (bytes: Uint8Array): number[] => {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
    let value = Array.from(bytes.subarray(start));
    if ((value[0] & 0x80) !== 0) value = [0, ...value];
    return [0x02, value.length, ...value];
  };
  const r = integer(raw.subarray(0, 32));
  const s = integer(raw.subarray(32));
  return new Uint8Array([0x30, r.length + s.length, ...r, ...s]);
}

const keysJson = JSON.stringify({
  keys: [{ keyId: Number(KEY_ID), base64: toBase64(spki) }],
});

function env(overrides: Record<string, string | undefined> = {}) {
  const values: Record<string, string | undefined> = {
    AD_REWARD_SERVER_ENABLED: "true",
    AD_REWARD_AD_UNIT_ID_ANDROID: ANDROID_UNIT,
    AD_REWARD_AD_UNIT_ID_IOS: IOS_UNIT,
    AD_REWARD_AD_UNIT_ID_WEB: WEB_UNIT,
    AD_REWARD_ITEM: AD_REWARD_ITEM,
    AD_REWARD_SESSION_SECRET: SECRET,
    AD_REWARD_TIMESTAMP_UNIT: "ms",
    SUPABASE_URL: "https://db.test",
    SUPABASE_ANON_KEY: "anon-test-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
    ...overrides,
  };
  return (name: string) => values[name];
}

const keysFetch = (async () => new Response(keysJson, { status: 200 })) as unknown as typeof fetch;

/**
 * fetch يجيب على `/auth/v1/user` بهوية صالحة، ويعدّ نداءات القاعدة (RPC) فقط.
 * بهذا تُختبر أخطاء المنصة بعد التحقق الفعلي من الرمز.
 */
function sessionAuthFetch(rpc?: () => Response) {
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    calls.push(url);
    return rpc ? rpc() : new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

type Recorder = { repository: AdRewardGrantRepository; calls: AdRewardGrantInput[] };

function recorder(result?: Record<string, unknown>): Recorder {
  const calls: AdRewardGrantInput[] = [];
  const repository: AdRewardGrantRepository = {
    grant: async (input) => {
      calls.push(input);
      if (result) return result as never;
      return {
        ok: true,
        duplicate: false,
        status: "granted",
        balance: 105,
        free_balance: 5,
      };
    },
  };
  return { repository, calls };
}

type UrlOverrides = {
  content?: string;
  customData?: string;
  userId?: string;
  adUnit?: string;
  rewardAmount?: string;
  rewardItem?: string;
  transactionId?: string;
  timestamp?: string;
  platform?: "android" | "ios" | "web";
};

async function buildUrl(overrides: UrlOverrides = {}): Promise<string> {
  const now = Date.now();
  const platform = overrides.platform ?? "android";
  // الوحدة تُحسب قبل التوقيع: الجلسة تُوقَّع بالوحدة التي سيقارنها SSV.
  const unit = overrides.adUnit ??
    (platform === "ios"
      ? IOS_UNIT
      : platform === "web"
      ? WEB_UNIT
      : ANDROID_UNIT);
  const customData = overrides.customData ?? await signAdRewardCustomData({
    sessionId: SESSION_ID,
    userId: USER_ID,
    platform,
    adUnitId: unit,
    expiresAtMs: now + 5 * 60 * 1000,
    secret: SECRET,
  });
  const content = overrides.content ??
    [
      "ad_network=5450213213286189855",
      `ad_unit=${unit}`,
      `custom_data=${customData}`,
      `reward_amount=${overrides.rewardAmount ?? "5"}`,
      `reward_item=${overrides.rewardItem ?? AD_REWARD_ITEM}`,
      `timestamp=${overrides.timestamp ?? String(now)}`,
      `transaction_id=${overrides.transactionId ?? "18fa792de1bca816048293fc71035638"}`,
      `user_id=${overrides.userId ?? USER_ID}`,
    ].join("&");

  const raw = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    keyPair.privateKey,
    new TextEncoder().encode(content),
  ));
  const signature = toBase64Url(rawToDer(raw));
  return `${SSV_URL}?${content}&signature=${signature}&key_id=${KEY_ID}`;
}

function sameOptions(overrides: Record<string, string | undefined> = {}) {
  return {
    fetchImpl: keysFetch,
    env: env(overrides),
    keysUrl: KEYS_URL,
    now: () => Date.now(),
  };
}

// ---------------------------------------------------------------------------
// 1) المسار السعيد، والمنح مرة واحدة
// ---------------------------------------------------------------------------

Deno.test("SSV صحيح: يمنح مرة واحدة مع 5 عملات مجانية لمنصة الإعلان", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.ok, true);
  assertEquals(body.granted, true);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].userId, USER_ID);
  assertEquals(calls[0].rewardAmount, 5);
  assertEquals(calls[0].rewardItem, AD_REWARD_ITEM);
  assertEquals(calls[0].adUnitId, ANDROID_UNIT);
});

Deno.test("التكرار: نفس المعاملة لا تمنح ثانياً", async () => {
  const { repository, calls } = recorder({ ok: true, duplicate: true, status: "granted" });
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.duplicate, true);
  assertEquals(body.granted, false);
  assertEquals(calls.length, 1);
});

Deno.test("فشل قاعدة البيانات: خطأ مؤقت 500 بلا نجاح", async () => {
  const repository: AdRewardGrantRepository = {
    grant: async () => {
      throw new Error("db_down");
    },
  };
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "grant_failed");
});

// ---------------------------------------------------------------------------
// 2) مفتاح الإيقاف الخادمي (fail-closed)
// ---------------------------------------------------------------------------

Deno.test("مفتاح الإيقاف غائب: لا جلسة ولا منح", async () => {
  const { repository, calls } = recorder();
  const ssv = createAdRewardSsvHandler({
    ...sameOptions({ AD_REWARD_SERVER_ENABLED: undefined }),
    repository,
  });
  const response = await ssv(new Request(await buildUrl()));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "server_disabled");
  assertEquals(calls.length, 0);

  const session = createAdRewardSessionHandler({
    // رمز صالح مُتحقَّق منه أولاً، ثم مفتاح الإيقاف المغلق ⇒ 503.
    fetchImpl: sessionAuthFetch().fetchImpl,
    env: env({ AD_REWARD_SERVER_ENABLED: "false" }),
  });
  const sessionResponse = await session(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: { authorization: "Bearer user-token", "user-agent": ANDROID_UA },
  }));
  assertEquals(sessionResponse.status, 503);
});

Deno.test("مفتاح الإيقاف: true الحرفية فقط تُفعّل", () => {
  assertEquals(readAdRewardServerEnabled(env()), true);
  assertEquals(readAdRewardServerEnabled(env({ AD_REWARD_SERVER_ENABLED: "TRUE" })), true);
  assertEquals(readAdRewardServerEnabled(env({ AD_REWARD_SERVER_ENABLED: "1" })), false);
  assertEquals(readAdRewardServerEnabled(env({ AD_REWARD_SERVER_ENABLED: "yes" })), false);
  assertEquals(readAdRewardServerEnabled(env({ AD_REWARD_SERVER_ENABLED: undefined })), false);
  // مفتاح العميل لا يُقرأ خادمياً إطلاقاً.
  assertEquals(
    readAdRewardServerEnabled(env({
      AD_REWARD_SERVER_ENABLED: undefined,
      VITE_AD_REWARDS_ENABLED: "true",
    })),
    false,
  );
});

// ---------------------------------------------------------------------------
// 3) وحدات الإعلان المستقلة لكل منصة والاختيار من الترويسة
// ---------------------------------------------------------------------------

Deno.test("المنصة: Safari على iPhone وChrome على Android كلاهما متصفح (web)", () => {
  // ترويسة iPhone وحدها لا تعني تطبيق iOS، وترويسة Android لا تعني تطبيق
  // Android: الإشارة الصريحة من العميل هي التي تفصل المتصفح من التطبيق.
  assertEquals(
    resolveAdRewardPlatform({ userAgent: IOS_UA, declared: "web" }),
    { ok: true, platform: "web" },
  );
  assertEquals(
    resolveAdRewardPlatform({ userAgent: ANDROID_UA, declared: "web" }),
    { ok: true, platform: "web" },
  );
  assertEquals(
    resolveAdRewardPlatform({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      declared: "web",
    }),
    { ok: true, platform: "web" },
  );
});

Deno.test("المنصة: تطبيق Capacitor يُعلن ios أو android صريحاً", () => {
  assertEquals(
    resolveAdRewardPlatform({ userAgent: IOS_UA, declared: "ios" }),
    { ok: true, platform: "ios" },
  );
  assertEquals(
    resolveAdRewardPlatform({ userAgent: ANDROID_UA, declared: "android" }),
    { ok: true, platform: "android" },
  );
});

Deno.test("المنصة: ترويسة فارغة أو متعارضة أو إشارة غائبة/مزوّرة → رفض", () => {
  // User-Agent فارغ أو غائب: لا منصة ولا جلسة.
  assertEquals(
    resolveAdRewardPlatform({ userAgent: null, declared: "web" }),
    { ok: false, code: "platform_unresolved" },
  );
  assertEquals(
    resolveAdRewardPlatform({ userAgent: "   ", declared: "ios" }),
    { ok: false, code: "platform_unresolved" },
  );
  // ترويسة تحمل المنصتين معاً: غير محسومة.
  assertEquals(
    resolveAdRewardPlatform({
      userAgent: `${IOS_UA} Android 15`,
      declared: "web",
    }),
    { ok: false, code: "platform_conflict" },
  );
  // تزوير المنصة: ios بترويسة Android، وandroid بترويسة iPhone.
  assertEquals(
    resolveAdRewardPlatform({ userAgent: ANDROID_UA, declared: "ios" }),
    { ok: false, code: "platform_conflict" },
  );
  assertEquals(
    resolveAdRewardPlatform({ userAgent: IOS_UA, declared: "android" }),
    { ok: false, code: "platform_conflict" },
  );
  // بلا إشارة أو بإشارة غير معروفة: لا جلسة.
  assertEquals(
    resolveAdRewardPlatform({ userAgent: IOS_UA, declared: null }),
    { ok: false, code: "platform_invalid" },
  );
  assertEquals(
    resolveAdRewardPlatform({ userAgent: IOS_UA, declared: "linux" }),
    { ok: false, code: "platform_invalid" },
  );
});

Deno.test("جلسة Android تحصل على وحدة Android في نداء RPC والتوقيع", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    bodies.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(
      JSON.stringify({
        ok: true,
        session_id: SESSION_ID,
        expires_at: new Date(Date.now() + 600000).toISOString(),
      }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;

  const handler = createAdRewardSessionHandler({ fetchImpl, env: env() });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: {
      authorization: "Bearer user-token",
      "user-agent": ANDROID_UA,
      [AD_REWARD_PLATFORM_HEADER]: "android",
    },
  }));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.platform, "android");
  assertEquals(body.ad_unit_id, ANDROID_UNIT);
  assertEquals(bodies[0].p_platform, "android");
  assertEquals(bodies[0].p_ad_unit_id, ANDROID_UNIT);

  const parsed = await verifyAdRewardCustomData({
    customData: body.custom_data,
    secret: SECRET,
    now: Date.now(),
  });
  assert(parsed);
  assertEquals(parsed?.platform, "android");
  assertEquals(parsed?.adUnitId, ANDROID_UNIT);
});

Deno.test("جلسة iOS تحصل على وحدة iOS لا وحدة Android", async () => {
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    const body = JSON.parse(String(init?.body ?? "{}"));
    assertEquals(body.p_ad_unit_id, IOS_UNIT);
    return new Response(
      JSON.stringify({
        ok: true,
        session_id: SESSION_ID,
        expires_at: new Date(Date.now() + 600000).toISOString(),
      }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;

  const handler = createAdRewardSessionHandler({ fetchImpl, env: env() });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: {
      authorization: "Bearer user-token",
      "user-agent": IOS_UA,
      [AD_REWARD_PLATFORM_HEADER]: "ios",
    },
  }));
  const body = await response.json();
  assertEquals(response.status, 200);
  assertEquals(body.platform, "ios");
  assertEquals(body.ad_unit_id, IOS_UNIT);
});

Deno.test("متصفح بلا وحدة ويب: لا جلسة (503) بلا نداء قاعدة", async () => {
  const { fetchImpl, calls } = sessionAuthFetch();
  // وحدة الويب اختيارية في الإعدادات، وبلا وحدة لا جلسة ويب ولا مكافأة.
  const handler = createAdRewardSessionHandler({
    fetchImpl,
    env: env({ AD_REWARD_AD_UNIT_ID_WEB: undefined }),
  });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: {
      authorization: "Bearer user-token",
      "user-agent": "Mozilla/5.0",
      [AD_REWARD_PLATFORM_HEADER]: "web",
    },
  }));
  assertEquals(response.status, 503);
  // التحقق من الرمز حدث، ولا نداء قاعدة ولا جلسة بلا وحدة.
  assertEquals(calls.length, 0);
});

Deno.test("منصة غير محسومة (iOS وAndroid معاً): لا جلسة (503) بلا نداء قاعدة", async () => {
  const { fetchImpl, calls } = sessionAuthFetch();
  const handler = createAdRewardSessionHandler({ fetchImpl, env: env() });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: {
      authorization: "Bearer user-token",
      "user-agent": `${IOS_UA} Android 15`,
      [AD_REWARD_PLATFORM_HEADER]: "ios",
    },
  }));
  assertEquals(response.status, 503);
  assertEquals(calls.length, 0);
});

Deno.test("بلا إشارة منصة أو بتزوير منصة: لا جلسة (503) بلا نداء قاعدة", async () => {
  const cases: Array<{ ua: string; declared?: string }> = [
    // عميل قديم بلا ترويسة المنصة: لا تُحسم منصة Safari/التطبيق.
    { ua: IOS_UA },
    { ua: ANDROID_UA },
    // تزوير: تطبيق iOS يُعلن android، وتطبيق Android يُعلن ios، ومتصفح يُعلن ios.
    { ua: IOS_UA, declared: "android" },
    { ua: ANDROID_UA, declared: "ios" },
    { ua: "Mozilla/5.0 (Windows NT 10.0)", declared: "ios" },
    // إشارة غير معروفة أو فارغة أو مكررة (الترويسة المكررة تُدمج بـ", ").
    { ua: IOS_UA, declared: "unknown" },
    { ua: ANDROID_UA, declared: "" },
    { ua: IOS_UA, declared: "ios, ios" },
    { ua: ANDROID_UA, declared: "web, android" },
  ];

  for (const item of cases) {
    const { fetchImpl, calls } = sessionAuthFetch();
    const handler = createAdRewardSessionHandler({ fetchImpl, env: env() });
    const headers: Record<string, string> = {
      authorization: "Bearer user-token",
      "user-agent": item.ua,
    };
    if (item.declared !== undefined) {
      headers[AD_REWARD_PLATFORM_HEADER] = item.declared;
    }
    const response = await handler(new Request("https://example.test/ad-reward-session", {
      method: "POST",
      headers,
    }));
    assertEquals(response.status, 503, JSON.stringify(item));
    const body = await response.json();
    assertEquals(body.ok, false, JSON.stringify(item));
    assert(
      body.code === "platform_invalid" || body.code === "platform_conflict",
      JSON.stringify(item),
    );
    // لا نداء قاعدة ولا جلسة بلا منصة موثوقة.
    assertEquals(calls.length, 0, JSON.stringify(item));
  }
});

Deno.test("جلسة ويب: وحدة الويب تمرَّر للخادم وتُوقَّع بمنصة web", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    bodies.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(
      JSON.stringify({
        ok: true,
        session_id: SESSION_ID,
        expires_at: new Date(Date.now() + 600000).toISOString(),
      }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;

  const handler = createAdRewardSessionHandler({ fetchImpl, env: env() });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: {
      authorization: "Bearer user-token",
      "user-agent": "Mozilla/5.0",
      [AD_REWARD_PLATFORM_HEADER]: "web",
    },
  }));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.platform, "web");
  assertEquals(body.ad_unit_id, WEB_UNIT);
  assertEquals(bodies[0].p_platform, "web");
  assertEquals(bodies[0].p_ad_unit_id, WEB_UNIT);

  // التوقيع يحمل منصة web ووحدة الويب، وSSV يتحقق منهما لا من جسم العميل.
  const parsed = await verifyAdRewardCustomData({
    customData: body.custom_data,
    secret: SECRET,
    now: Date.now(),
  });
  assert(parsed);
  assertEquals(parsed?.platform, "web");
  assertEquals(parsed?.adUnitId, WEB_UNIT);
});

Deno.test("وحدة منصة أخرى: رفض بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const url = await buildUrl({ platform: "android", adUnit: IOS_UNIT });
  const response = await handler(new Request(url));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "ad_unit_unapproved");
  assertEquals(calls.length, 0);
});

Deno.test("بلا إعداد وحدة لمنصة: fail-closed (503) بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({
    ...sameOptions({ AD_REWARD_AD_UNIT_ID_IOS: undefined }),
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 503);
  assertEquals((await response.json()).code, "configuration_missing");
  assertEquals(calls.length, 0);
});

Deno.test("SSV لجلسة ويب: منح واحد بـ5 عملات لوحدة الويب", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(new Request(await buildUrl({ platform: "web" })));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.ok, true);
  assertEquals(body.granted, true);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].userId, USER_ID);
  assertEquals(calls[0].adUnitId, WEB_UNIT);
  assertEquals(calls[0].rewardAmount, 5);
  assertEquals(calls[0].rewardItem, AD_REWARD_ITEM);
});

// ---------------------------------------------------------------------------
// 3-ب) وحدة الإشعار: المعرّف الكامل أو جزؤه الرقمي المطابق لوحدة الجلسة
// ---------------------------------------------------------------------------
//
// AdMob يرسل أحياناً `ad_unit=8116788307` بينما الجلسة تحفظ المعرّف الكامل
// `ca-app-pub-9250862386959827/8116788307`، فترفضه المقارنة الحرفية برمز
// `ad_unit_unapproved` ولا يصل الطلب إلى المنح. يُقبل الرقمي إذا طابق الجزء
// الأخير من وحدة الجلسة الموقّعة، وأي وحدة أخرى تُرفض، وتبقى مطابقة
// `token.adUnitId === expectedAdUnit` كاملة وصارمة.

const PRODUCTION_ANDROID_UNIT = "ca-app-pub-9250862386959827/8116788307";
const PRODUCTION_ANDROID_NUMERIC = "8116788307";

Deno.test("adUnitMatchesSession: المعرّف الكامل أو الجزء الرقمي المطابق فقط", () => {
  const full = PRODUCTION_ANDROID_UNIT;
  // المعرّف الكامل كما هو.
  assertEquals(adUnitMatchesSession({ adUnit: full, sessionAdUnitId: full }), true);
  // الجزء الرقمي الذي يطابق آخر جزء من وحدة الجلسة (بلا فراغات).
  assertEquals(
    adUnitMatchesSession({ adUnit: PRODUCTION_ANDROID_NUMERIC, sessionAdUnitId: full }),
    true,
  );
  assertEquals(
    adUnitMatchesSession({ adUnit: ` ${PRODUCTION_ANDROID_NUMERIC} `, sessionAdUnitId: full }),
    true,
  );
  // وحدة مختلفة: معرّف كامل آخر أو رقمي آخر.
  assertEquals(
    adUnitMatchesSession({
      adUnit: "ca-app-pub-9250862386959827/8116788308",
      sessionAdUnitId: full,
    }),
    false,
  );
  assertEquals(
    adUnitMatchesSession({ adUnit: "8116788308", sessionAdUnitId: full }),
    false,
  );
  // وحدة بلا شرطة مائلة (وحدة ويب): لا جزء رقمي يُقبل منها.
  assertEquals(
    adUnitMatchesSession({ adUnit: PRODUCTION_ANDROID_NUMERIC, sessionAdUnitId: WEB_UNIT }),
    false,
  );
  // مفتاح فارغ من أي جهة: لا مطابقة.
  assertEquals(adUnitMatchesSession({ adUnit: "", sessionAdUnitId: full }), false);
  assertEquals(adUnitMatchesSession({ adUnit: PRODUCTION_ANDROID_NUMERIC, sessionAdUnitId: "" }), false);
});

/** إشعار لوحدة جلسة كاملة موقّعة، ووحدة إشعار منفصلة كما يرسلها AdMob. */
async function buildSplitUnitUrl(input: {
  sessionUnit: string;
  callbackUnit: string;
}): Promise<string> {
  const now = Date.now();
  const customData = await signAdRewardCustomData({
    sessionId: SESSION_ID,
    userId: USER_ID,
    platform: "android",
    adUnitId: input.sessionUnit,
    expiresAtMs: now + 5 * 60 * 1000,
    secret: SECRET,
  });
  const content = [
    "ad_network=5450213213286189855",
    `ad_unit=${input.callbackUnit}`,
    `custom_data=${customData}`,
    "reward_amount=5",
    `reward_item=${AD_REWARD_ITEM}`,
    `timestamp=${now}`,
    "transaction_id=18fa792de1bca816048293fc71035638",
    `user_id=${USER_ID}`,
  ].join("&");
  return buildUrl({ content });
}

Deno.test("الجزء الرقمي للوحدة في الإشعار: يصل إلى المنح بالمعرّف الكامل", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({
    ...sameOptions({ AD_REWARD_AD_UNIT_ID_ANDROID: PRODUCTION_ANDROID_UNIT }),
    repository,
  });
  const response = await handler(new Request(await buildSplitUnitUrl({
    sessionUnit: PRODUCTION_ANDROID_UNIT,
    callbackUnit: PRODUCTION_ANDROID_NUMERIC,
  })));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.ok, true);
  assertEquals(body.granted, true);
  // المنح بالمعرّف الكامل من الخادم، لا بالجزء الرقمي الذي وصل.
  assertEquals(calls.length, 1);
  assertEquals(calls[0].adUnitId, PRODUCTION_ANDROID_UNIT);
  assertEquals(calls[0].rewardAmount, 5);
  assertEquals(calls[0].rewardItem, AD_REWARD_ITEM);
});

Deno.test("المعرّف الكامل للوحدة في الإشعار: يصل إلى المنح كما كان", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({
    ...sameOptions({ AD_REWARD_AD_UNIT_ID_ANDROID: PRODUCTION_ANDROID_UNIT }),
    repository,
  });
  const response = await handler(new Request(await buildSplitUnitUrl({
    sessionUnit: PRODUCTION_ANDROID_UNIT,
    callbackUnit: PRODUCTION_ANDROID_UNIT,
  })));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).granted, true);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].adUnitId, PRODUCTION_ANDROID_UNIT);
});

Deno.test("الجزء الرقمي لوحدة أخرى: رفض بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({
    ...sameOptions({ AD_REWARD_AD_UNIT_ID_ANDROID: PRODUCTION_ANDROID_UNIT }),
    repository,
  });
  const response = await handler(new Request(await buildSplitUnitUrl({
    sessionUnit: PRODUCTION_ANDROID_UNIT,
    callbackUnit: "8116788308",
  })));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "ad_unit_unapproved");
  assertEquals(calls.length, 0);
});

Deno.test("SSV لجلسة ويب بوحدة تطبيق: رفض بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(
    new Request(await buildUrl({ platform: "web", adUnit: ANDROID_UNIT })),
  );
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "ad_unit_unapproved");
  assertEquals(calls.length, 0);
});

Deno.test("SSV بجلسة وُقّعت لوحدة غير وحدة الخادم: رفض بلا منح", async () => {
  const { repository, calls } = recorder();
  // الوحدة في توقيع الجلسة (والإشعار) وحدة اختبارية، والمضبوطة في الخادم
  // مختلفة: الوحدة الموقّعة لا تُقبل إلا إن طابقت إعدادات الخادم.
  const handler = createAdRewardSsvHandler({
    ...sameOptions({ AD_REWARD_AD_UNIT_ID_WEB: "ca-test-web-configured" }),
    repository,
  });
  const response = await handler(new Request(await buildUrl({ platform: "web" })));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "ad_unit_unapproved");
  assertEquals(calls.length, 0);
});

Deno.test("SSV لجلسة ويب بلا وحدة ويب مضبوطة: رفض بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({
    ...sameOptions({ AD_REWARD_AD_UNIT_ID_WEB: undefined }),
    repository,
  });
  const response = await handler(new Request(await buildUrl({ platform: "web" })));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "configuration_missing");
  assertEquals(calls.length, 0);
});

// ---------------------------------------------------------------------------
// 4) وحدة الزمن: milliseconds (ms) حصراً، بلا تحويل ولا استنتاج من الخانات
// ---------------------------------------------------------------------------

Deno.test("timestamp بوحدة ms: مقبول داخل النافذة", () => {
  const now = Date.now();
  assertEquals(parseAdRewardTimestamp({ raw: String(now), now }), { ms: now });
  assertEquals(readAdRewardTimestampUnit(env()), "ms");
  assertEquals(
    readAdRewardTimestampUnit(env({ AD_REWARD_TIMESTAMP_UNIT: " MS " })),
    "ms",
  );
});

Deno.test("timestamp بوحدة us: مرفوض (لا مسار ميكروثانية)", async () => {
  const now = Date.now();
  // قيمة بوحدة الميكروثانية تُفسَّر ms فتخرج عن الهامش المستقبلي.
  assertEquals(
    parseAdRewardTimestamp({ raw: String(now * 1000), now }),
    { code: "callback_future" },
  );
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(
    new Request(await buildUrl({ timestamp: String(now * 1000) })),
  );
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "callback_future");
  assertEquals(calls.length, 0);
  // وإعداد `us` نفسه مرفوض: لا وحدة زمن معتمدة ولا إعدادات.
  assertEquals(
    readAdRewardTimestampUnit(env({ AD_REWARD_TIMESTAMP_UNIT: "us" })),
    null,
  );
  assertEquals(
    readAdRewardConfiguration(env({ AD_REWARD_TIMESTAMP_UNIT: "us" })),
    null,
  );
});

Deno.test("timestamp: إعداد مفقود أو غير صحيح → لا إعدادات ولا منح", async () => {
  for (const unit of [undefined, "us", "seconds", "s", "", " ms/us "]) {
    const { repository, calls } = recorder();
    const handler = createAdRewardSsvHandler({
      ...sameOptions({ AD_REWARD_TIMESTAMP_UNIT: unit }),
      repository,
    });
    const response = await handler(new Request(await buildUrl()));
    assertEquals(response.status, 503);
    assertEquals((await response.json()).code, "configuration_missing");
    assertEquals(calls.length, 0);
  }
});

Deno.test("timestamp مفقود أو غير رقمي: رفض بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  for (const raw of ["", "not-a-number", "1507770365237823x", "-1507770365237"]) {
    const response = await handler(new Request(await buildUrl({ timestamp: raw })));
    assertEquals(response.status, 200);
    assertEquals((await response.json()).code, "callback_malformed");
  }
  assertEquals(calls.length, 0);
});

Deno.test("timestamp قديم خارج النافذة: رفض بلا منح", () => {
  const now = Date.now();
  assertEquals(
    parseAdRewardTimestamp({ raw: String(now - 61 * 60 * 1000), now }),
    { code: "callback_stale" },
  );
  assertEquals(
    parseAdRewardTimestamp({ raw: String(now - 2 * 60 * 60 * 1000), now }),
    { code: "callback_stale" },
  );
});

Deno.test("timestamp مستقبلي خارج هامش السماح: رفض بلا منح", () => {
  const now = Date.now();
  assertEquals(
    parseAdRewardTimestamp({ raw: String(now + 2 * 60 * 1000), now }),
    { code: "callback_future" },
  );
});

Deno.test("حدود النافذة: الطرفان مقبولان، وميلي ثانية واحدة خارجهما مرفوضة", () => {
  // زمن ثابت: الحدود تُختبر بلا ساعة متحركة.
  const now = 1_800_000_000_000;
  const oldest = now - 60 * 60 * 1000;
  assertEquals(parseAdRewardTimestamp({ raw: String(oldest), now }), { ms: oldest });
  assertEquals(
    parseAdRewardTimestamp({ raw: String(oldest - 1), now }),
    { code: "callback_stale" },
  );
  const newest = now + 60 * 1000;
  assertEquals(parseAdRewardTimestamp({ raw: String(newest), now }), { ms: newest });
  assertEquals(
    parseAdRewardTimestamp({ raw: String(newest + 1), now }),
    { code: "callback_future" },
  );
});

// ---------------------------------------------------------------------------
// 5) التوقيع والمفاتيح وتحديثها مرة واحدة
// ---------------------------------------------------------------------------

Deno.test("توقيع خاطئ: رفض بلا أي منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const url = (await buildUrl()).replace(/signature=[^&]+/, "signature=AAAA");
  const response = await handler(new Request(url));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "signature_invalid");
  assertEquals(calls.length, 0);
});

Deno.test("key_id مجهول ثم تحديث ناجح: تحقق ومنح", async () => {
  let fetches = 0;
  const fetchImpl = (async () => {
    fetches += 1;
    // الجلب الأول يخص مفاتيح قديمة لا تحوي المفتاح، والثاني يخص المحدّث.
    if (fetches === 1) {
      return new Response(JSON.stringify({
        keys: [{ keyId: 999, base64: toBase64(spki) }],
      }), { status: 200 });
    }
    return new Response(keysJson, { status: 200 });
  }) as unknown as typeof fetch;

  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({
    fetchImpl,
    env: env(),
    keysUrl: `${KEYS_URL}?refresh`,
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).granted, true);
  assertEquals(calls.length, 1);
  assertEquals(fetches, 2);
});

Deno.test("key_id مجهول بعد تحديث واحد: رفض آمن بلا منح", async () => {
  let fetches = 0;
  const fetchImpl = (async () => {
    fetches += 1;
    return new Response(JSON.stringify({
      keys: [{ keyId: 999, base64: toBase64(spki) }],
    }), { status: 200 });
  }) as unknown as typeof fetch;

  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({
    fetchImpl,
    env: env(),
    keysUrl: `${KEYS_URL}?unknown`,
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "key_unknown");
  assertEquals(calls.length, 0);
  assertEquals(fetches <= 2, true);
});

Deno.test("فشل جلب المفاتيح عند التحديث: خطأ مؤقت 500 بلا منح", async () => {
  const fetchImpl = (async () =>
    new Response("down", { status: 503 })) as unknown as typeof fetch;
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({
    fetchImpl,
    env: env(),
    keysUrl: `${KEYS_URL}?down`,
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals(calls.length, 0);
});

// ---------------------------------------------------------------------------
// 8) مهل صريحة (جلب المفاتيح وRPC)، وطلب تحقق بلا user_id/custom_data
// ---------------------------------------------------------------------------

Deno.test("مهلة جلب المفاتيح: 500 سريع بلا منح", async () => {
  // جلب لا ينتهي أبداً: المهلة الصريحة وحدها هي التي تُنهيه.
  const fetchImpl =
    (async () => new Promise<Response>(() => {})) as unknown as typeof fetch;
  const { repository, calls } = recorder();
  const started = Date.now();
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    fetchImpl,
    keysUrl: `${KEYS_URL}?timeout`,
    keysTimeoutMs: 20,
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "keys_unavailable");
  assertEquals(calls.length, 0);
  assert(Date.now() - started < 1000, "المهلة لا تنتظر مهلة Supabase");
});

Deno.test("مهلة نداء RPC المنح: 500 مؤقت بلا منح", async () => {
  const rpcCalls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    if (String(input).startsWith(KEYS_URL)) {
      return new Response(keysJson, { status: 200 });
    }
    // نداء RPC لا ينتهي: المهلة الصريحة تُنهيه بلا أي منح.
    rpcCalls.push(String(input));
    return new Promise<Response>(() => {});
  }) as unknown as typeof fetch;
  const handler = createAdRewardSsvHandler({
    fetchImpl,
    env: env(),
    keysUrl: `${KEYS_URL}?rpc-timeout`,
    grantTimeoutMs: 20,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "grant_failed");
  assertEquals(rpcCalls.length, 1);
  assert(rpcCalls[0].includes("/rpc/aani_ad_reward_grant"));
});

Deno.test("طلب تحقق من لوحة AdMob: توقيع صحيح بلا user_id/custom_data → 200 بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });

  const withoutBoth = await handler(
    new Request(await buildUrl({ userId: "", customData: "" })),
  );
  assertEquals(withoutBoth.status, 200);
  assertEquals((await withoutBoth.json()).code, "user_missing");

  const withoutCustomData = await handler(
    new Request(await buildUrl({ customData: "" })),
  );
  assertEquals(withoutCustomData.status, 200);
  assertEquals((await withoutCustomData.json()).code, "custom_data_invalid");

  // ولا نداء RPC ولا منح في الحالتين.
  assertEquals(calls.length, 0);
});

Deno.test("الطلبات الاختبارية أو غير الصالحة: لا منح مطلقاً", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const cases: UrlOverrides[] = [
    { userId: "" },
    { customData: "" },
    { userId: "test_user_123", customData: "test_session_001" },
    { transactionId: "" },
    { adUnit: IOS_UNIT },
    { rewardAmount: "4" },
  ];
  for (const overrides of cases) {
    const response = await handler(new Request(await buildUrl(overrides)));
    assertEquals(response.status, 200);
    const body = await response.json();
    assertEquals(body.granted, undefined);
    assertEquals(body.ok, false);
  }
  assertEquals(calls.length, 0);
});

Deno.test("إشعار صحيح وموقّع: منح واحد بقيمة 5 وحركة free_balance كما هي", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).granted, true);
  assertEquals(calls.length, 1);
  assertEquals(calls[0].rewardAmount, 5);
  assertEquals(calls[0].rewardItem, AD_REWARD_ITEM);
  assertEquals(calls[0].userId, USER_ID);
  assertEquals(calls[0].transactionId, "18fa792de1bca816048293fc71035638");
});

// ---------------------------------------------------------------------------
// 9) السقف الزمني الشامل للطلب، ومهل كل عملية غير متزامنة
// ---------------------------------------------------------------------------

Deno.test("تعليق جلب المفاتيح: السقف الشامل ينهي الطلب بسرعة بلا منح", async () => {
  const fetchImpl =
    (async () => new Promise<Response>(() => {})) as unknown as typeof fetch;
  const { repository, calls } = recorder();
  const started = Date.now();
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    fetchImpl,
    keysUrl: `${KEYS_URL}?hard-deadline`,
    keysTimeoutMs: 60_000,
    deadlineMs: 40,
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "deadline_exceeded");
  assertEquals(calls.length, 0);
  assert(Date.now() - started < 1000, "لا انتظار حتى مهلة Supabase");
});

Deno.test("تعليق قراءة جسم استجابة المفاتيح (JSON) لا يعلق الطلب", async () => {
  const fetchImpl =
    (async () =>
      ({
        ok: true,
        text: () => new Promise<string>(() => {}),
      }) as unknown as Response) as unknown as typeof fetch;
  const { repository, calls } = recorder();
  const started = Date.now();
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    fetchImpl,
    keysUrl: `${KEYS_URL}?body-hang`,
    keysTimeoutMs: 20,
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "keys_unavailable");
  assertEquals(calls.length, 0);
  assert(Date.now() - started < 1000);
});

Deno.test("تعليق التحقق من التوقيع: مهلة مستقلة، بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    signatureTimeoutMs: 20,
    verifySignature: () => new Promise<never>(() => {}),
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "verification_timeout");
  assertEquals(calls.length, 0);
});

Deno.test("تعليق التحقق من التوقيع: السقف الشامل ينهي الطلب بلا منح", async () => {
  const { repository, calls } = recorder();
  const started = Date.now();
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    deadlineMs: 40,
    signatureTimeoutMs: 60_000,
    verifySignature: () => new Promise<never>(() => {}),
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "deadline_exceeded");
  assertEquals(calls.length, 0);
  assert(Date.now() - started < 1000);
});

Deno.test("تعليق التحقق من custom_data/HMAC: مهلة مستقلة بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    evaluate: () => new Promise<never>(() => {}),
    verifyTimeoutMs: 20,
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "verification_timeout");
  assertEquals(calls.length, 0);
});

Deno.test("تعليق منح المكافأة (RPC): استجابة مؤقتة آمنة بلا إعلان نجاح", async () => {
  const rpcCalls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    if (String(input).startsWith(KEYS_URL)) {
      return new Response(keysJson, { status: 200 });
    }
    rpcCalls.push(String(input));
    return new Promise<Response>(() => {});
  }) as unknown as typeof fetch;
  const started = Date.now();
  const handler = createAdRewardSsvHandler({
    fetchImpl,
    env: env(),
    keysUrl: `${KEYS_URL}?rpc-hang`,
    grantTimeoutMs: 60_000,
    deadlineMs: 40,
  });
  const response = await handler(new Request(await buildUrl()));
  const body = await response.json();
  assertEquals(response.status, 500);
  assertEquals(body.code, "deadline_exceeded");
  assertEquals(body.granted, undefined, "لا إعلان منح بعد انتهاء المهلة");
  assertEquals(body.ok, false);
  assertEquals(rpcCalls.length, 1);
  assert(Date.now() - started < 1000);
});

Deno.test("انتهاء المهلة أثناء المنح: لا رسالة نجاح ولا تكرار مسموح به", async () => {
  // مستودع لا ينتهي: الطلب يُقطع بالسقف الشامل بلا نجاح مزعوم.
  const repository: AdRewardGrantRepository = {
    grant: () => new Promise<never>(() => {}),
  };
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    deadlineMs: 40,
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  const body = await response.json();
  assertEquals(response.status, 500);
  assertEquals(body.granted, undefined);
  assertEquals(body.ok, false);
});

Deno.test("إعادة إرسال المعاملة بنفس المعرّف: duplicate بلا منح ثانٍ", async () => {
  const { repository, calls } = recorder({
    ok: true,
    duplicate: true,
    status: "granted",
  });
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const url = await buildUrl();
  const response = await handler(new Request(url));
  const body = await response.json();
  assertEquals(response.status, 200);
  assertEquals(body.duplicate, true);
  assertEquals(body.granted, false);
  assertEquals(calls.length, 1);
});

Deno.test("إلغاء الطلب قبل انتهاء مهلة التحقق: اكتمال التحقق بعده لا يمنح", async () => {
  let releaseVerify!: (valid: boolean) => void;
  const pendingVerify = new Promise<boolean>((resolve) => {
    releaseVerify = resolve;
  });
  let verifyCalls = 0;
  const { repository, calls } = recorder();
  const started = Date.now();
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    deadlineMs: 40, // إلغاء الطلب (السقف الشامل) أولاً
    signatureTimeoutMs: 60_000, // المهلة الداخلية أطول بكثير
    verifySignature: () => {
      verifyCalls += 1;
      return pendingVerify;
    },
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "deadline_exceeded");
  assertEquals(verifyCalls, 1);
  assertEquals(calls.length, 0, "لا منح قبل اكتمال التحقق");
  assert(Date.now() - started < 1000, "الإلغاء لا ينتظر المهلة الداخلية");

  // الآن يكتمل التحقق بنجاح بعد إلغاء الطلب: لا انتقال إلى المنح.
  releaseVerify(true);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assertEquals(calls.length, 0, "اكتمال WebCrypto بعد الإلغاء لا يمنح");
});

Deno.test("إلغاء الطلب أثناء تقييم HMAC: اكتماله بعده لا يمنح", async () => {
  let releaseEvaluate!: (decision: AdRewardDecision) => void;
  const pendingEvaluate = new Promise<AdRewardDecision>((resolve) => {
    releaseEvaluate = resolve;
  });
  let evaluateCalls = 0;
  const { repository, calls } = recorder();
  const started = Date.now();
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    deadlineMs: 40, // إلغاء الطلب أولاً
    verifyTimeoutMs: 60_000, // مهلة التقييم الداخلية أطول بكثير
    evaluate: () => {
      evaluateCalls += 1;
      return pendingEvaluate;
    },
    repository,
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "deadline_exceeded");
  assertEquals(evaluateCalls, 1);
  assertEquals(calls.length, 0);
  assert(Date.now() - started < 1000);

  // تقييم HMAC يكتمل بعد الإلغاء: لا انتقال إلى المنح.
  releaseEvaluate({
    ok: true,
    userId: USER_ID,
    sessionId: SESSION_ID,
    transactionId: "tx-after-abort",
    platform: "android",
    adUnitId: ANDROID_UNIT,
    rewardAmount: 5,
    rewardItem: AD_REWARD_ITEM,
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assertEquals(calls.length, 0, "اكتمال HMAC بعد الإلغاء لا يمنح");
});


// ---------------------------------------------------------------------------
// 6) الربط بالجلسة والمستخدم، والقرار النقي
// ---------------------------------------------------------------------------

Deno.test("custom_data متلاعب به أو منصة مجهولة: رفض بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  // التوقيع صحيح على المحتوى كما هو، لكن custom_data نفسه غير صالح.
  const response = await handler(new Request(await buildUrl({
    customData: "v1.eyJzaWQiOiJ4In0.AAAA",
  })));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "custom_data_invalid");
  assertEquals(calls.length, 0);
});

Deno.test("هوية غير مطابقة بين الإشعار وcustom_data: رفض بلا منح", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(new Request(await buildUrl({ userId: OTHER_USER_ID })));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "custom_data_user_mismatch");
  assertEquals(calls.length, 0);
});

Deno.test("قيمة المكافأة أو العنصر المخالف: رفض بلا منح (لا منح 4 أو 6)", async () => {
  const configuration = readAdRewardConfiguration(env());
  assert(configuration);
  for (const amount of ["4", "6", "5.5", "x"]) {
    const parsed = parseAdRewardQuery(new URL(await buildUrl({ rewardAmount: amount })).search);
    assert(parsed);
    const decision = await evaluateAdRewardCallback({
      params: parsed.params,
      configuration,
      now: Date.now(),
    });
    assertEquals(decision.ok, false);
    if (!decision.ok) assertEquals(decision.code, "reward_amount_mismatch");
  }
  const parsed = parseAdRewardQuery(new URL(await buildUrl({ rewardItem: "gems" })).search);
  assert(parsed);
  const decision = await evaluateAdRewardCallback({
    params: parsed.params,
    configuration,
    now: Date.now(),
  });
  assertEquals(decision.ok, false);
  if (!decision.ok) assertEquals(decision.code, "reward_item_mismatch");
});

// ---------------------------------------------------------------------------
// 7) حدود الطلب والجلسة
// ---------------------------------------------------------------------------

Deno.test("طلب غير GET على SSV: 405 بلا معالجة", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(new Request(SSV_URL, { method: "POST" }));
  assertEquals(response.status, 405);
  assertEquals(calls.length, 0);
});

Deno.test("إشعار ناقص: رفض بلا منح", async () => {
  const { repository } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(new Request(`${SSV_URL}?ad_unit=1&key_id=${KEY_ID}`));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "callback_malformed");
});

Deno.test("جلسة بلا رمز مستخدم: 401 بلا نداء قاعدة", async () => {
  let called = false;
  const fetchImpl = (async () => {
    called = true;
    return new Response("{}", { status: 200 });
  }) as unknown as typeof fetch;
  const handler = createAdRewardSessionHandler({ fetchImpl, env: env() });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: { "user-agent": ANDROID_UA },
  }));
  assertEquals(response.status, 401);
  assertEquals(called, false);
});

Deno.test("جلسة بلا رمز مستخدم: 401 بلا منصة ولا وحدة في الرد", async () => {
  const fetchImpl = keysFetch;
  const handler = createAdRewardSessionHandler({ fetchImpl, env: env() });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: {
      // منصة صحيحة وترويسة صحيحة: الرد يبقى 401 بلا أي كشف.
      "user-agent": IOS_UA,
      [AD_REWARD_PLATFORM_HEADER]: "web",
    },
  }));
  assertEquals(response.status, 401);
  const body = await response.json();
  assertEquals(body.ok, false);
  // لا منصة ولا وحدة إعلان ولا توقيع جلسة في رد غير المسجّل.
  assertEquals("platform" in body, false);
  assertEquals("ad_unit_id" in body, false);
  assertEquals("custom_data" in body, false);
  assertEquals("session_id" in body, false);
});

Deno.test("رمز غير صالح مع ترويسة منصة غير صالحة: 401 بلا كشف المنصة", async () => {
  let authCalls = 0;
  const fetchImpl = (async (input: string | URL | Request) => {
    if (String(input).endsWith("/auth/v1/user")) {
      authCalls += 1;
      return new Response("{}", { status: 401 });
    }
    throw new Error("لا نداء قاعدة بعد رمز غير صالح");
  }) as unknown as typeof fetch;

  const handler = createAdRewardSessionHandler({ fetchImpl, env: env() });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: {
      // الرمز غير صالح وترويسة المنصة غير صالحة معاً: الصلاحية أولاً.
      authorization: "Bearer expired-token",
      "user-agent": IOS_UA,
      [AD_REWARD_PLATFORM_HEADER]: "linux",
    },
  }));
  assertEquals(response.status, 401);
  const body = await response.json();
  assertEquals(body.error, AD_REWARD_SESSION_UNAUTHORIZED);
  // لا رمز منصة ولا وحدة ولا جلسة في رد الرمز غير الصالح.
  assertEquals("code" in body, false, "ظهر رمز منصة في رد 401");
  assertEquals("platform" in body, false);
  assertEquals("ad_unit_id" in body, false);
  assertEquals(authCalls, 1, "لم يُتحقق من الرمز مرة واحدة");
});

Deno.test("رمز مفقود مع خادم معطل: 401 قبل فحص المفتاح الخادمي", async () => {
  let called = false;
  const handler = createAdRewardSessionHandler({
    fetchImpl: (async () => {
      called = true;
      return new Response("{}");
    }) as unknown as typeof fetch,
    env: env({ AD_REWARD_SERVER_ENABLED: "false" }),
  });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: { "user-agent": IOS_UA },
  }));
  assertEquals(response.status, 401);
  assertEquals(called, false, "نُودي الخادم قبل إثبات الهوية");
});

Deno.test("رمز غير صالح مع إعدادات ناقصة: 401 بلا كشف الإعدادات", async () => {
  let called = false;
  const handler = createAdRewardSessionHandler({
    fetchImpl: (async () => {
      called = true;
      return new Response("{}", { status: 401 });
    }) as unknown as typeof fetch,
    env: env({ SUPABASE_URL: undefined }),
  });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: {
      authorization: "Bearer expired-token",
      "user-agent": IOS_UA,
      [AD_REWARD_PLATFORM_HEADER]: "ios",
    },
  }));
  assertEquals(response.status, 401);
  assertEquals(called, false, "نُودي عنوان غير موجود");
  const body = await response.json();
  assertEquals(body.error, AD_REWARD_SESSION_UNAUTHORIZED);
});

Deno.test("رمز صالح مع منصة غير صالحة: 503 بعد إثبات الهوية", async () => {
  const { fetchImpl, calls } = sessionAuthFetch();
  const handler = createAdRewardSessionHandler({ fetchImpl, env: env() });
  const response = await handler(new Request("https://example.test/ad-reward-session", {
    method: "POST",
    headers: {
      authorization: "Bearer valid-token",
      "user-agent": IOS_UA,
      [AD_REWARD_PLATFORM_HEADER]: "linux",
    },
  }));
  assertEquals(response.status, 503);
  const body = await response.json();
  assertEquals(body.code, "platform_invalid");
  assertEquals(calls.length, 0, "أُنشئت جلسة بمنصة غير صالحة");
});

Deno.test("استدعاء العميل وحده لا يمنح: بلا custom_data لا قرار", async () => {
  const configuration = readAdRewardConfiguration(env());
  assert(configuration);
  const parsed = parseAdRewardQuery(new URL(await buildUrl()).search);
  assert(parsed);
  const decision = await evaluateAdRewardCallback({
    params: { ...parsed.params, customData: "" },
    configuration,
    now: Date.now(),
  });
  assertEquals(decision.ok, false);
  if (!decision.ok) assertEquals(decision.code, "custom_data_invalid");
});

Deno.test("التحقق المباشر من التوقيع يعمل للمفتاح الصحيح", async () => {
  const parsed = parseAdRewardQuery(new URL(await buildUrl()).search);
  assert(parsed);
  assertEquals(
    await verifyAdRewardSignature({
      publicKeyBase64: toBase64(spki),
      content: parsed.content,
      signature: parsed.params.signature,
    }),
    true,
  );
});

// ---------------------------------------------------------------------------
// 10) سبب التعليق الجذري: نقطة Deno بلا مستمع، وتسجيل آمن للمرحلة
// ---------------------------------------------------------------------------

Deno.test("نقطة الدنو تسجّل Deno.serve والمنطق في _shared (سبب 150 ثانية)", async () => {
  const entry = await Deno.readTextFile(
    new URL("../ad-reward-ssv/index.ts", import.meta.url),
  );
  const shared = await Deno.readTextFile(
    new URL("../_shared/adRewards.ts", import.meta.url),
  );
  // بلا Deno.serve لا مستمع HTTP، فينتظر الطلب حتى مهلة العامل ثم 546.
  assert(entry.includes("Deno.serve("), "نقطة الدنو يجب أن تسجّل Deno.serve");
  assert(entry.includes("createAdRewardSsvHandler("), "تسجيل معالج SSV");
  assertEquals(
    entry.includes("verifyAdRewardSignature"),
    false,
    "المنطق في _shared لا في نقطة الدنو",
  );
  assert(
    shared.includes("export function createAdRewardSsvHandler("),
    "المعالج في الوحدة المشتركة ليُختبر بلا شبكة",
  );
  assertEquals(AD_REWARD_SSV_FUNCTION, "ad-reward-ssv");
});

Deno.test("سجل آمن: المرحلة والنتيجة والمدة فقط بلا محتوى حساس", async () => {
  const lines: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    if (String(input).startsWith(KEYS_URL)) {
      return new Response(keysJson, { status: 200 });
    }
    return new Response(JSON.stringify({
      ok: true,
      duplicate: false,
      status: "granted",
      balance: 105,
      free_balance: 5,
    }), { status: 200 });
  }) as unknown as typeof fetch;
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    fetchImpl,
    keysUrl: `${KEYS_URL}?log-safe`,
    log: (line) => lines.push(line),
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 200);
  assert(lines.length >= 1, "لا بد من سطر لكل مرحلة انتظار");

  const stages = ["keys", "signature", "evaluate", "grant", "request"];
  for (const line of lines) {
    assert(
      /^\[ad-reward\] stage=(keys|keys_refresh|signature|evaluate|grant|request) outcome=(ok|timeout|failed) elapsed_ms=\d+$/
        .test(line),
      `سطر غير مطابق: ${line}`,
    );
    for (const forbidden of [
      USER_ID,
      SESSION_ID,
      OTHER_USER_ID,
      SECRET,
      KEY_ID,
      KEYS_URL,
      SSV_URL,
      "custom_data=",
      "signature=",
      "user_id=",
      "transaction_id=",
    ]) {
      assertEquals(
        line.includes(forbidden),
        false,
        `تسريب محتوى حساس في السجل: ${line}`,
      );
    }
  }
  for (const stage of stages) {
    assert(
      lines.some((line) => line.includes(`stage=${stage} `)),
      `المرحلة ${stage} غير مسجلة`,
    );
  }
});

Deno.test("السجل يحدّد المرحلة التي توقف عندها الطلب", async () => {
  const lines: string[] = [];
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    deadlineMs: 40,
    keysTimeoutMs: 60_000,
    fetchImpl: (async () =>
      new Promise<Response>(() => {})) as unknown as typeof fetch,
    keysUrl: `${KEYS_URL}?log-timeout`,
    repository: recorder().repository,
    log: (line) => lines.push(line),
  });
  const response = await handler(new Request(await buildUrl()));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "deadline_exceeded");
  assert(
    lines.some((line) => line.includes("stage=keys outcome=timeout")),
    "مرحلة جلب المفاتيح هي التي علّقت",
  );
  assert(
    lines.some((line) => line.includes("stage=request outcome=timeout")),
    "والسقف الشامل هو الذي أنهى الطلب",
  );
});

// ---------------------------------------------------------------------------
// 11) نقطة Deno لإنشاء الجلسة: مستمع HTTP مربوط بالمعالج نفسه
// ---------------------------------------------------------------------------

const SESSION_URL = "https://example.test/ad-reward-session";

function sessionRequest(headers: Record<string, string>): Request {
  return new Request(SESSION_URL, { method: "POST", headers });
}

Deno.test("serveAdRewardSession يسجّل مستمعاً واحداً بالمعالج الصحيح (بلا منفذ)", async () => {
  const registered: Array<(request: Request) => Promise<Response>> = [];
  const handler = serveAdRewardSession({
    fetchImpl: keysFetch,
    env: env(),
    // اعتماد وهمي لـDeno.serve: يلتقط المعالج بلا فتح منفذ ولا شبكة.
    serve: (listener) => {
      registered.push(listener);
    },
  });
  // التسجيل حدث فعلاً: مرة واحدة، وبالمعالج نفسه المُعاد من الدالة.
  assertEquals(registered.length, 1, "تسجيل واحد لكل استدعاء");
  assertEquals(registered[0], handler, "نفس المعالج في المستمع والمُعاد");
  assertEquals(isAdRewardSessionListenerStarted(), true);

  // المعالج المسجّل يستجيب فعلاً للطلبات المتوقعة.
  assertEquals((await registered[0](new Request(SESSION_URL))).status, 405);
  const noToken = await registered[0](
    sessionRequest({ "user-agent": ANDROID_UA }),
  );
  assertEquals(noToken.status, 401);
  assertEquals((await noToken.json()).error, AD_REWARD_SESSION_UNAUTHORIZED);

  // استدعاء ثانٍ يسجّل مستمعاً ثانياً (واحد لكل استدعاء، وبمعالج جديد).
  serveAdRewardSession({
    fetchImpl: keysFetch,
    env: env(),
    serve: (listener) => registered.push(listener),
  });
  assertEquals(registered.length, 2);
  assertEquals(registered[1] === handler, false, "معالج جديد لكل تسجيل");
});

Deno.test("استيراد الوحدة في الاختبار لا يسجّل مستمعاً ولا يحجز منفذاً", async () => {
  // الحالة مقروءة لحظة تحميل الوحدة (قبل أي serveAdRewardSession)، فلا تتأثر
  // باستدعاءات الاختبارات السابقة: لو سجّل الاستيراد مستمعاً لكانت true.
  assertEquals(AD_REWARD_SESSION_LISTENER_AT_IMPORT, false);
  // والاختبارات تعمل بـ--allow-read وحدها: أي Deno.serve حقيقي عند الاستيراد
  // كان سيرمي PermissionDenied قبل الوصول إلى هنا.
  const net = await Deno.permissions.query({ name: "net" });
  assertEquals(net.state === "granted", false, "بلا صلاحية شبكة في الاختبار");

  // والتسجيل الإنتاجي محروس: نداء `Deno.serve` واحد داخل الحارس.
  const entry = await Deno.readTextFile(
    new URL("../ad-reward-session/index.ts", import.meta.url),
  );
  assertEquals(
    entry.split("Deno.serve(").length - 1,
    1,
    "نداء Deno.serve واحد فقط في الملف",
  );
  assert(entry.includes("if (import.meta.main) {"), "حارس التسجيل الإنتاجي");
  assert(
    entry.includes("serveAdRewardSession({"),
    "الحارس يستدعي دالة التسجيل نفسها",
  );
});

Deno.test("المستمع يستدعي المعالج الصحيح: نفس الاستجابة ونفس الرفض", async () => {
  const served = createAdRewardSessionServeHandler({
    fetchImpl: keysFetch,
    env: env(),
  });
  const plain = createAdRewardSessionHandler({
    fetchImpl: keysFetch,
    env: env(),
  });

  const noToken = sessionRequest({ "user-agent": ANDROID_UA });
  const servedResponse = await served(noToken.clone());
  const plainResponse = await plain(noToken.clone());
  assertEquals(servedResponse.status, 401);
  assertEquals(servedResponse.status, plainResponse.status);
  assertEquals(await servedResponse.text(), await plainResponse.text());
  assertEquals(
    (await (await served(sessionRequest({ "user-agent": ANDROID_UA }))).json()).error,
    AD_REWARD_SESSION_UNAUTHORIZED,
  );

  // غير POST يُرفض كما هو (405) بلا أي معالجة.
  const notPost = await served(new Request(SESSION_URL));
  assertEquals(notPost.status, 405);
});

Deno.test("أخطاء الجلسة: 405 و401 و503 و403 بلا جلسة ولا صلاحيات مغيّرة", async () => {
  // إعدادات اتصال ناقصة مع رمز موجود: لا يمكن التحقق ⇒ 401 (لا كشف إعدادات).
  const missing = createAdRewardSessionServeHandler({
    fetchImpl: keysFetch,
    env: env({ SUPABASE_URL: undefined }),
  });
  const missingResponse = await missing(
    sessionRequest({
      authorization: "Bearer token",
      "user-agent": ANDROID_UA,
      [AD_REWARD_PLATFORM_HEADER]: "android",
    }),
  );
  assertEquals(missingResponse.status, 401);

  // المفتاح الخادمي معطّل مع رمز صالح مُتحقَّق منه → 503 بلا أي نداء قاعدة.
  const off = createAdRewardSessionServeHandler({
    fetchImpl: sessionAuthFetch().fetchImpl,
    env: env({ AD_REWARD_SERVER_ENABLED: "false" }),
  });
  const offResponse = await off(
    sessionRequest({
      authorization: "Bearer token",
      "user-agent": ANDROID_UA,
      [AD_REWARD_PLATFORM_HEADER]: "android",
    }),
  );
  assertEquals(offResponse.status, 503);

  // رمز غير صالح → 401.
  const unauthorizedFetch =
    (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
  const unauthorized = createAdRewardSessionServeHandler({
    fetchImpl: unauthorizedFetch,
    env: env(),
  });
  const unauthorizedResponse = await unauthorized(
    sessionRequest({
      authorization: "Bearer token",
      "user-agent": ANDROID_UA,
      [AD_REWARD_PLATFORM_HEADER]: "android",
    }),
  );
  assertEquals(unauthorizedResponse.status, 401);

  // حساب موقوف (403 من الدالة) → 403 بلا جلسة.
  const forbiddenFetch = (async (input: string | URL | Request) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    return new Response("{}", { status: 403 });
  }) as unknown as typeof fetch;
  const forbidden = createAdRewardSessionServeHandler({
    fetchImpl: forbiddenFetch,
    env: env(),
  });
  const forbiddenResponse = await forbidden(
    sessionRequest({
      authorization: "Bearer token",
      "user-agent": ANDROID_UA,
      [AD_REWARD_PLATFORM_HEADER]: "android",
    }),
  );
  assertEquals(forbiddenResponse.status, 403);

  // فشل مؤقت (500) أو جلسة بلا معرّف أو خطأ غير معالَج → 503.
  const temporaryFetch = (async (input: string | URL | Request) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    return new Response("{}", { status: 500 });
  }) as unknown as typeof fetch;
  const temporary = createAdRewardSessionServeHandler({
    fetchImpl: temporaryFetch,
    env: env(),
  });
  assertEquals(
    (await temporary(
      sessionRequest({
      authorization: "Bearer token",
      "user-agent": ANDROID_UA,
      [AD_REWARD_PLATFORM_HEADER]: "android",
    }),
    )).status,
    503,
  );

  const emptySessionFetch = (async (input: string | URL | Request) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as unknown as typeof fetch;
  const emptySession = createAdRewardSessionServeHandler({
    fetchImpl: emptySessionFetch,
    env: env(),
  });
  assertEquals(
    (await emptySession(
      sessionRequest({
      authorization: "Bearer token",
      "user-agent": ANDROID_UA,
      [AD_REWARD_PLATFORM_HEADER]: "android",
    }),
    )).status,
    503,
  );

  // فشل شبكة عند التحقق من الرمز: لا إثبات هوية ⇒ 401 (لا جلسة ولا كشف).
  const throwingFetch = (async () => {
    throw new Error("network_down");
  }) as unknown as typeof fetch;
  const throwing = createAdRewardSessionServeHandler({
    fetchImpl: throwingFetch,
    env: env(),
  });
  assertEquals(
    (await throwing(
      sessionRequest({
      authorization: "Bearer token",
      "user-agent": ANDROID_UA,
      [AD_REWARD_PLATFORM_HEADER]: "android",
    }),
    )).status,
    401,
  );

  // فشل شبكة عند إنشاء الجلسة (بعد تحقق الرمز): 503.
  const rpcThrowingFetch = (async (input: string | URL | Request) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    throw new Error("network_down");
  }) as unknown as typeof fetch;
  const rpcThrowing = createAdRewardSessionServeHandler({
    fetchImpl: rpcThrowingFetch,
    env: env(),
  });
  assertEquals(
    (await rpcThrowing(
      sessionRequest({
        authorization: "Bearer token",
        "user-agent": ANDROID_UA,
        [AD_REWARD_PLATFORM_HEADER]: "android",
      }),
    )).status,
    503,
  );
});

Deno.test("نجاح الجلسة كما هو: نفس الحقول، 5 عملات معلنة، بلا منح ولا رصيد", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    if (String(input).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    bodies.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(
      JSON.stringify({
        ok: true,
        session_id: SESSION_ID,
        expires_at: new Date(Date.now() + 600000).toISOString(),
      }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;
  const handler = createAdRewardSessionServeHandler({ fetchImpl, env: env() });
  const response = await handler(
    sessionRequest({
      authorization: "Bearer token",
      "user-agent": IOS_UA,
      [AD_REWARD_PLATFORM_HEADER]: "ios",
    }),
  );
  const body = await response.json();
  assertEquals(response.status, 200);
  assertEquals(Object.keys(body).sort(), [
    "ad_unit_id",
    "custom_data",
    "expires_at",
    "ok",
    "platform",
    "reward_amount",
    "reward_item",
    "session_id",
  ]);
  assertEquals(body.platform, "ios");
  assertEquals(body.ad_unit_id, IOS_UNIT);
  assertEquals(body.reward_amount, 5);
  assertEquals(body.reward_item, AD_REWARD_ITEM);
  // لا منح ولا رصيد في استجابة الجلسة: ذلك يبقى لمسار SSV وحده.
  assertEquals("balance" in body, false);
  assertEquals("free_balance" in body, false);
  assertEquals("granted" in body, false);
  assertEquals(bodies[0].p_platform, "ios");
  assertEquals(bodies[0].p_ad_unit_id, IOS_UNIT);
});


// ---------------------------------------------------------------------------
// 12) عنصر المكافأة: قيمة AdMob «Coins» مع الإعداد «coins»، والانتقال إلى المنح
// ---------------------------------------------------------------------------
//
// سبب جذري لعدم المنح: إشعار AdMob الفعلي يحمل `reward_item=Coins` بينما
// `AD_REWARD_ITEM` الافتراضي `coins`، وكانت المقارنة حساسة لحالة الأحرف، فيُرفض
// الإشعار الصحيح بالتوقيع والهوية برمز `reward_item_mismatch` ويُعاد 200، فلا
// تصل المرحلة إلى `aani_ad_reward_grant` أبداً. هذه الاختبارات تثبت أن الحالة
// الواحدة لا تمنع المنح، وأن أي اسم آخر ما زال يُرفض كما كان.

Deno.test("عنصر Coins من AdMob مع الإعداد coins: يصل إلى المنح بقيمة 5", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const response = await handler(new Request(await buildUrl({ rewardItem: "Coins" })));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.ok, true);
  assertEquals(body.granted, true);
  assertEquals(body.free_balance, 5);
  // المنح بالقيمة المعتمدة من الخادم لا بالحالة التي وصلت.
  assertEquals(calls.length, 1);
  assertEquals(calls[0].rewardItem, AD_REWARD_ITEM);
  assertEquals(calls[0].rewardAmount, 5);
  assertEquals(calls[0].adUnitId, ANDROID_UNIT);
});

Deno.test("عنصر مكافأة آخر ما زال يُرفض بلا منح (fail-closed)", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  for (const rewardItem of ["gems", "Coins2", "", "coin"]) {
    const response = await handler(new Request(await buildUrl({ rewardItem })));
    // 200 لإيقاف إعادة إرسال الإشعار، ومعها رفض صريح بلا منح.
    assertEquals(response.status, 200);
    const body = await response.json();
    assertEquals(body.ok, false);
    assertEquals(body.code, "reward_item_mismatch");
  }
  assertEquals(calls.length, 0);
});

Deno.test("التحقق الناجح ينتقل فعلاً إلى aani_ad_reward_grant", async () => {
  const lines: string[] = [];
  const rpcCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith(KEYS_URL)) {
      return new Response(keysJson, { status: 200 });
    }
    rpcCalls.push({
      url,
      body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {},
    });
    return new Response(JSON.stringify({
      ok: true,
      duplicate: false,
      status: "granted",
      balance: 105,
      free_balance: 5,
    }), { status: 200 });
  }) as unknown as typeof fetch;
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    fetchImpl,
    keysUrl: `${KEYS_URL}?grant-stage`,
    log: (line) => lines.push(line),
  });
  const response = await handler(new Request(await buildUrl({ rewardItem: "Coins" })));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.ok, true);
  assertEquals(body.granted, true);
  // نداء RPC واحد فقط، بوسائط الخادم المعتمدة (5 عملات وعنصر coins).
  assertEquals(rpcCalls.length, 1);
  assertEquals(rpcCalls[0].url.endsWith("/rest/v1/rpc/aani_ad_reward_grant"), true);
  assertEquals(rpcCalls[0].body.p_reward_amount, 5);
  assertEquals(rpcCalls[0].body.p_reward_item, AD_REWARD_ITEM);
  assertEquals(rpcCalls[0].body.p_ad_unit_id, ANDROID_UNIT);
  assertEquals(rpcCalls[0].body.p_session_id, SESSION_ID);
  // مرحلة المنح مسجّلة: المسار لم يتوقف قبلها.
  assert(
    lines.some((line) => line.includes("stage=grant outcome=ok")),
    "مرحلة grant غير مسجلة",
  );
});

Deno.test("رفض التقييم يُسجَّل برمزه وحده بلا محتوى حساس", async () => {
  const lines: string[] = [];
  const handler = createAdRewardSsvHandler({
    ...sameOptions(),
    repository: recorder().repository,
    log: (line) => lines.push(line),
  });
  const response = await handler(new Request(await buildUrl({ rewardItem: "gems" })));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "reward_item_mismatch");
  // سطر تشخيص رفض واحد على الأقل، وفي صيغته الآمنة وحدها.
  const rejection = lines.filter((line) => line.includes("outcome=rejected"));
  assert(rejection.length >= 1, "لا سطر رفض في السجل");
  for (const line of rejection) {
    assert(
      /^\[ad-reward\] stage=[a-z_]+ outcome=rejected code=[a-z_]+$/.test(line),
      `سطر رفض غير مطابق: ${line}`,
    );
    assertEquals(line.includes("code=reward_item_mismatch"), true);
    for (const forbidden of [
      USER_ID,
      SESSION_ID,
      SECRET,
      KEY_ID,
      "custom_data=",
      "signature=",
      "user_id=",
      "transaction_id=",
      "ad_unit=",
    ]) {
      assertEquals(
        line.includes(forbidden),
        false,
        `تسريب محتوى حساس في سطر الرفض: ${line}`,
      );
    }
  }
});

Deno.test("توقيع مغيّر: 200 مع رفض صريح بلا منح ولا انتقال إلى RPC", async () => {
  const { repository, calls } = recorder();
  const handler = createAdRewardSsvHandler({ ...sameOptions(), repository });
  const signed = await buildUrl();
  // تغيير custom_data بعد التوقيع يُبطل التوقيع (لا يُعاد توقيع المحتوى).
  const tampered = signed.replace(/custom_data=[^&]+/, "custom_data=v1.tampered.value");
  const response = await handler(new Request(tampered));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.ok, false);
  assertEquals(body.code, "signature_invalid");
  assertEquals(calls.length, 0);
});
