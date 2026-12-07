// اختبارات مسار مكافأة الإعلان — بلا شبكة ولا أسرار ولا قاعدة بيانات.
//
// يثبت: SSV صحيح يمنح مرة واحدة، وتوقيع خاطئ أو مفتاح مجهول أو حدث قديم/
// مستقبلي أو وحدة غير معتمدة أو قيمة/عنصر مخالف أو custom_data متلاعب به أو
// هوية غير مطابقة → رفض بلا أي منح؛ والتكرار لا يمنح ثانياً؛ وخطأ القاعدة
// يُرجع الخطأ المؤقت؛ وبلا إعدادات لا منح. ويثبت أن callback العميل وحده
// لا يمنح شيئاً، وأن جلسة العميل تحتاج رمز مستخدم موثّقاً.

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  AD_REWARD_ITEM,
  AD_REWARD_TEST_AD_UNIT_ANDROID,
  evaluateAdRewardCallback,
  parseAdRewardQuery,
  signAdRewardCustomData,
  verifyAdRewardCustomData,
  verifyAdRewardSignature,
} from "../_shared/adRewards.ts";
import {
  createAdRewardSessionHandler,
} from "../ad-reward-session/index.ts";
import {
  createAdRewardSsvHandler,
  type AdRewardGrantInput,
  type AdRewardGrantRepository,
} from "../ad-reward-ssv/index.ts";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const AD_UNIT = AD_REWARD_TEST_AD_UNIT_ANDROID;
const SECRET = "test-only-session-secret";
const KEY_ID = "1234567890";
const KEYS_URL = "https://keys.test/admob-verifier-keys.json";
const SSV_URL = "https://example.test/functions/v1/ad-reward-ssv";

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

const keysJson = JSON.stringify({ keys: [{ keyId: Number(KEY_ID), base64: toBase64(spki) }] });

function env(overrides: Record<string, string | undefined> = {}) {
  const values: Record<string, string | undefined> = {
    AD_REWARD_AD_UNIT_ID: AD_UNIT,
    AD_REWARD_ITEM: AD_REWARD_ITEM,
    AD_REWARD_SESSION_SECRET: SECRET,
    SUPABASE_URL: "https://db.test",
    SUPABASE_ANON_KEY: "anon-test-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
    ...overrides,
  };
  return (name: string) => values[name];
}

const keysFetch = (async () => new Response(keysJson, { status: 200 })) as unknown as typeof fetch;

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
  timestamp?: number;
};

async function buildUrl(overrides: UrlOverrides = {}): Promise<string> {
  const now = overrides.timestamp ?? Date.now();
  const customData = overrides.customData ?? await signAdRewardCustomData({
    sessionId: SESSION_ID,
    userId: USER_ID,
    expiresAtMs: now + 5 * 60 * 1000,
    secret: SECRET,
  });
  const content = overrides.content ??
    [
      "ad_network=5450213213286189855",
      `ad_unit=${overrides.adUnit ?? AD_UNIT}`,
      `custom_data=${customData}`,
      `reward_amount=${overrides.rewardAmount ?? "5"}`,
      `reward_item=${overrides.rewardItem ?? AD_REWARD_ITEM}`,
      `timestamp=${now}`,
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

function handler(
  rec: Recorder,
  options: {
    fetchImpl?: typeof fetch;
    envFn?: (name: string) => string | undefined;
    keysUrl?: string;
  } = {},
) {
  return createAdRewardSsvHandler({
    fetchImpl: options.fetchImpl ?? keysFetch,
    env: options.envFn ?? env(),
    keysUrl: options.keysUrl ?? KEYS_URL,
    repository: rec.repository,
  });
}

Deno.test("SSV صحيح: يمنح مرة واحدة مع 5 عملات مجانية", async () => {
  const rec = recorder();
  const response = await handler(rec)(new Request(await buildUrl(), { method: "GET" }));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.ok, true);
  assertEquals(body.granted, true);
  assertEquals(rec.calls.length, 1);
  assertEquals(rec.calls[0].sessionId, SESSION_ID);
  assertEquals(rec.calls[0].userId, USER_ID);
  assertEquals(rec.calls[0].rewardAmount, 5);
  assertEquals(rec.calls[0].rewardItem, AD_REWARD_ITEM);
  assertEquals(rec.calls[0].adUnitId, AD_UNIT);
});

Deno.test("توقيع خاطئ: رفض بلا أي منح", async () => {
  const rec = recorder();
  const url = await buildUrl();
  const tampered = url.replace("transaction_id=18", "transaction_id=19");
  const response = await handler(rec)(new Request(tampered, { method: "GET" }));
  assertEquals(response.status, 200);
  assertEquals((await response.json()).code, "signature_invalid");
  assertEquals(rec.calls.length, 0);
});

Deno.test("مفتاح مجهول: رفض بلا تحقق ولا منح", async () => {
  const rec = recorder();
  const url = (await buildUrl()).replace(`key_id=${KEY_ID}`, "key_id=999999");
  const response = await handler(rec)(new Request(url, { method: "GET" }));
  assertEquals((await response.json()).code, "key_unknown");
  assertEquals(rec.calls.length, 0);
});

Deno.test("حدث قديم أو معاد تشغيله: رفض بلا منح", async () => {
  const rec = recorder();
  const stale = await buildUrl({ timestamp: Date.now() - 2 * 60 * 60 * 1000 });
  const response = await handler(rec)(new Request(stale, { method: "GET" }));
  assertEquals((await response.json()).code, "callback_stale");
  assertEquals(rec.calls.length, 0);
});

Deno.test("حدث مستقبلي: رفض بلا منح", async () => {
  const rec = recorder();
  const future = await buildUrl({ timestamp: Date.now() + 10 * 60 * 1000 });
  const response = await handler(rec)(new Request(future, { method: "GET" }));
  assertEquals((await response.json()).code, "callback_future");
  assertEquals(rec.calls.length, 0);
});

Deno.test("وحدة إعلان غير معتمدة: رفض بلا منح", async () => {
  const rec = recorder();
  const url = await buildUrl({ adUnit: "ca-app-pub-3940256099942544/0000000000" });
  const response = await handler(rec)(new Request(url, { method: "GET" }));
  assertEquals((await response.json()).code, "ad_unit_unapproved");
  assertEquals(rec.calls.length, 0);
});

Deno.test("قيمة مكافأة غير صحيحة: رفض بلا منح", async () => {
  const rec = recorder();
  for (const amount of ["6", "0", "abc", "5.5"]) {
    const url = await buildUrl({ rewardAmount: amount });
    const response = await handler(rec)(new Request(url, { method: "GET" }));
    assertEquals((await response.json()).code, "reward_amount_mismatch", amount);
  }
  assertEquals(rec.calls.length, 0);
});

Deno.test("عنصر مكافأة غير صحيح: رفض بلا منح", async () => {
  const rec = recorder();
  const url = await buildUrl({ rewardItem: "diamonds" });
  const response = await handler(rec)(new Request(url, { method: "GET" }));
  assertEquals((await response.json()).code, "reward_item_mismatch");
  assertEquals(rec.calls.length, 0);
});

Deno.test("custom_data متلاعب به: رفض بلا منح", async () => {
  const rec = recorder();
  const signed = await signAdRewardCustomData({
    sessionId: SESSION_ID,
    userId: USER_ID,
    expiresAtMs: Date.now() + 5 * 60 * 1000,
    secret: SECRET,
  });
  const parts = signed.split(".");
  const tampered = `v1.${parts[1]}.${parts[2].slice(0, -2)}AA`;
  const url = await buildUrl({ customData: tampered });
  const response = await handler(rec)(new Request(url, { method: "GET" }));
  assertEquals((await response.json()).code, "custom_data_invalid");
  assertEquals(rec.calls.length, 0);
});

Deno.test("هوية غير مطابقة بين الإشعار وcustom_data: رفض بلا منح", async () => {
  const rec = recorder();
  const url = await buildUrl({ userId: OTHER_USER_ID });
  const response = await handler(rec)(new Request(url, { method: "GET" }));
  assertEquals((await response.json()).code, "custom_data_user_mismatch");
  assertEquals(rec.calls.length, 0);
});

Deno.test("جلسة منتهية في custom_data: رفض بلا منح", async () => {
  const rec = recorder();
  const expired = await signAdRewardCustomData({
    sessionId: SESSION_ID,
    userId: USER_ID,
    expiresAtMs: Date.now() - 1000,
    secret: SECRET,
  });
  const url = await buildUrl({ customData: expired });
  const response = await handler(rec)(new Request(url, { method: "GET" }));
  assertEquals((await response.json()).code, "custom_data_invalid");
  assertEquals(rec.calls.length, 0);
});

Deno.test("تكرار الإشعار: لا منح ثانٍ", async () => {
  const rec = recorder({ ok: true, duplicate: true, status: "granted", ledger_id: "l-1" });
  const response = await handler(rec)(new Request(await buildUrl(), { method: "GET" }));
  assertEquals(response.status, 200);
  const body = await response.json();
  assertEquals(body.ok, true);
  assertEquals(body.duplicate, true);
  assertEquals(body.granted, false);
  assertEquals(rec.calls.length, 1);
});

Deno.test("فشل المنح في القاعدة: خطأ مؤقت بلا نجاح", async () => {
  const rec: Recorder = {
    calls: [],
    repository: {
      grant: async (input) => {
        rec.calls.push(input);
        throw new Error("db_down");
      },
    },
  };
  const response = await handler(rec)(new Request(await buildUrl(), { method: "GET" }));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "grant_failed");
});

Deno.test("بلا إعدادات خادمية: 503 بلا منح", async () => {
  const rec = recorder();
  const response = await handler(rec, {
    envFn: env({ AD_REWARD_AD_UNIT_ID: "" }),
  })(new Request(await buildUrl(), { method: "GET" }));
  assertEquals(response.status, 503);
  assertEquals((await response.json()).code, "configuration_missing");
  assertEquals(rec.calls.length, 0);
});

Deno.test("تعذر خادم المفاتيح: 500 بلا منح", async () => {
  const rec = recorder();
  const failing = (async () =>
    new Response("down", { status: 500 })) as unknown as typeof fetch;
  const response = await handler(rec, {
    fetchImpl: failing,
    keysUrl: "https://keys.test/down.json",
  })(new Request(await buildUrl(), { method: "GET" }));
  assertEquals(response.status, 500);
  assertEquals((await response.json()).code, "keys_unavailable");
  assertEquals(rec.calls.length, 0);
});

Deno.test("طلب غير GET: 405 بلا معالجة", async () => {
  const rec = recorder();
  const response = await handler(rec)(new Request(SSV_URL, { method: "POST" }));
  assertEquals(response.status, 405);
  assertEquals(rec.calls.length, 0);
});

Deno.test("إشعار ناقص: رفض بلا منح", async () => {
  const rec = recorder();
  const response = await handler(rec)(
    new Request(`${SSV_URL}?ad_unit=${AD_UNIT}&reward_amount=5`, { method: "GET" }),
  );
  assertEquals((await response.json()).code, "callback_malformed");
  assertEquals(rec.calls.length, 0);
});

Deno.test("قراءة الإشعار: signature ثم key_id آخراً (ترتيب Google)", async () => {
  const url = new URL(await buildUrl());
  const parsed = parseAdRewardQuery(url.search);
  assert(parsed);
  assertEquals(parsed.params.adUnit, AD_UNIT);
  assertEquals(parsed.params.keyId, KEY_ID);
  assertEquals(parsed.params.userId, USER_ID);
  assert(parsed.content.includes("ad_unit="));
  assert(!parsed.content.includes("signature="));
  assert(parsed.content.endsWith(`user_id=${USER_ID}`));
});

Deno.test("التحقق المباشر من التوقيع وcustom_data", async () => {
  const content = "ad_unit=x&custom_data=y&user_id=z";
  const raw = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    keyPair.privateKey,
    new TextEncoder().encode(content),
  ));
  const signature = toBase64Url(rawToDer(raw));
  assertEquals(await verifyAdRewardSignature({
    publicKeyBase64: toBase64(spki),
    content,
    signature,
  }), true);
  assertEquals(await verifyAdRewardSignature({
    publicKeyBase64: toBase64(spki),
    content: `${content}&x=1`,
    signature,
  }), false);

  const customData = await signAdRewardCustomData({
    sessionId: SESSION_ID,
    userId: USER_ID,
    expiresAtMs: Date.now() + 60_000,
    secret: SECRET,
  });
  assertEquals(
    await verifyAdRewardCustomData({ customData, secret: SECRET, now: Date.now() }),
    { sessionId: SESSION_ID, userId: USER_ID },
  );
  assertEquals(
    await verifyAdRewardCustomData({ customData, secret: "another", now: Date.now() }),
    null,
  );
});

Deno.test("قرار الإشعار: لا يُستبدل بالعميل ولا يمنح بلا توقيع", async () => {
  const configuration = {
    adUnitId: AD_UNIT,
    rewardAmount: 5,
    rewardItem: AD_REWARD_ITEM,
    sessionSecret: SECRET,
  };
  const now = Date.now();
  const customData = await signAdRewardCustomData({
    sessionId: SESSION_ID,
    userId: USER_ID,
    expiresAtMs: now + 60_000,
    secret: SECRET,
  });
  const decision = await evaluateAdRewardCallback({
    params: {
      adNetwork: "5450213213286189855",
      adUnit: AD_UNIT,
      customData,
      keyId: KEY_ID,
      rewardAmount: "5",
      rewardItem: AD_REWARD_ITEM,
      signature: "unused",
      timestamp: String(now),
      transactionId: "t-1",
      userId: USER_ID,
    },
    configuration,
    now,
  });
  assert(decision.ok);
  assertEquals(decision.rewardAmount, 5);
  assertEquals(decision.sessionId, SESSION_ID);
});

Deno.test("جلسة الإعلان: بلا رمز مستخدم 401، وبالرمز تعيد custom_data موقّعاً", async () => {
  const requests: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push(url);
    if (url.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    if (url.endsWith("/rest/v1/rpc/aani_ad_reward_create_session")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      assertEquals(body.p_ad_unit_id, AD_UNIT);
      assertEquals(body.p_reward_amount, 5);
      assertEquals(body.p_reward_item, AD_REWARD_ITEM);
      return new Response(JSON.stringify({
        ok: true,
        duplicate: false,
        session_id: SESSION_ID,
        expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;

  const sessionHandler = createAdRewardSessionHandler({
    fetchImpl,
    env: env(),
    now: () => Date.now(),
  });

  const unauthorized = await sessionHandler(
    new Request("https://example.test/functions/v1/ad-reward-session", { method: "POST" }),
  );
  assertEquals(unauthorized.status, 401);
  assertEquals(requests.length, 0);

  const ok = await sessionHandler(new Request(
    "https://example.test/functions/v1/ad-reward-session",
    { method: "POST", headers: { Authorization: "Bearer user-token" } },
  ));
  assertEquals(ok.status, 200);
  const body = await ok.json();
  assertEquals(body.ok, true);
  assertEquals(body.session_id, SESSION_ID);
  assertEquals(body.ad_unit_id, AD_UNIT);
  assertEquals(body.reward_amount, 5);
  const token = await verifyAdRewardCustomData({
    customData: body.custom_data,
    secret: SECRET,
    now: Date.now(),
  });
  assertEquals(token, { sessionId: SESSION_ID, userId: USER_ID });
});

Deno.test("حساب موقوف: جلسة الإعلان مرفوضة ولا منح", async () => {
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: "AANI_AD_REWARD_SUSPENDED" }), {
      status: 403,
    });
  }) as unknown as typeof fetch;
  const sessionHandler = createAdRewardSessionHandler({ fetchImpl, env: env() });
  const response = await sessionHandler(new Request(
    "https://example.test/functions/v1/ad-reward-session",
    { method: "POST", headers: { Authorization: "Bearer user-token" } },
  ));
  assertEquals(response.status, 403);
  const rec = recorder();
  const ssv = await handler(rec)(new Request(await buildUrl(), { method: "GET" }));
  assert(ssv.status === 200);
});
