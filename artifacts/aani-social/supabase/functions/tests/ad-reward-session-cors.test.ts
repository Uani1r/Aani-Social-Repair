// اختبار سافاري على iPhone: preflight كما يرسله المتصفح فعلاً — بلا شبكة ولا أسرار.
//
// يثبت:
//   1. طلب OPTIONS يُرَدّ 204 قبل أي مصادقة وقبل أي نداء خادمي (لا جلسة ولا شبكة).
//   2. `Access-Control-Allow-Headers` يسمّي كل ترويسة يطلبها supabase-js في
//      `Access-Control-Request-Headers`: authorization، apikey، content-type،
//      x-client-info، x-aani-ad-platform — والمطابقة بلا حساسية لحالة الأحرف.
//   3. `Access-Control-Allow-Methods` تسمح بـPOST وOPTIONS، والرد يحمل Origin.
//   4. الردود العادية (401 و405) تحمل `Access-Control-Allow-Origin` أيضاً.

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  AD_REWARD_PLATFORM_HEADER,
  AD_REWARD_TEST_AD_UNIT_WEB,
} from "../_shared/adRewards.ts";
import { createAdRewardSessionHandler } from "../ad-reward-session/index.ts";

const SUPABASE_URL = "https://test.supabase.local";

const SAFARI_IPHONE_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";

/** الترويسات التي يطلبها نداء supabase-js فعلياً من هذه الدالة. */
const SUPABASE_JS_PREFLIGHT_HEADERS = [
  "authorization",
  "apikey",
  "content-type",
  "x-client-info",
  AD_REWARD_PLATFORM_HEADER,
];

function deps(calls: string[] = []) {
  const env: Record<string, string> = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY: "test-anon-key",
    AD_REWARD_SERVER_ENABLED: "true",
    AD_REWARD_SESSION_SECRET: "test-session-secret-with-enough-length-0123456789",
    AD_REWARD_ITEM: "coins",
    AD_REWARD_TIMESTAMP_UNIT: "ms",
    AD_REWARD_AD_UNIT_ID_WEB: AD_REWARD_TEST_AD_UNIT_WEB,
    AD_REWARD_AD_UNIT_ID_ANDROID: AD_REWARD_TEST_AD_UNIT_WEB,
    AD_REWARD_AD_UNIT_ID_IOS: AD_REWARD_TEST_AD_UNIT_WEB,
  };
  const fetchImpl = ((input: RequestInfo | URL) => {
    calls.push(String(input));
    return Promise.resolve(new Response("{}", { status: 500 }));
  }) as unknown as typeof fetch;
  return {
    fetchImpl,
    env: (name: string) => env[name],
  };
}

/** preflight متصفح حقيقي: Origin وطريقة مطلوبة وترويسات مطلوبة. */
function preflightRequest(requestedHeaders: string[]): Request {
  return new Request(`${SUPABASE_URL}/functions/v1/ad-reward-session`, {
    method: "OPTIONS",
    headers: new Headers({
      "user-agent": SAFARI_IPHONE_USER_AGENT,
      origin: "https://aani-social.test",
      "access-control-request-method": "POST",
      "access-control-request-headers": requestedHeaders.join(", "),
    }),
  });
}

function request(method: string, bearer = false): Request {
  const headers = new Headers({
    "user-agent": SAFARI_IPHONE_USER_AGENT,
    [AD_REWARD_PLATFORM_HEADER]: "web",
    origin: "https://aani-social.test",
  });
  if (bearer) headers.set("authorization", "Bearer test-token");
  return new Request(`${SUPABASE_URL}/functions/v1/ad-reward-session`, {
    method,
    headers,
  });
}

/**
 * أسماء الترويسات في ترويسة الرد، مفصولة بفواصل وبلا حساسية لحالة الأحرف:
 * `Authorization` و`authorization` اسم واحد، فلا يكفي فحص وجود نص الترويسة.
 */
function listedNames(response: Response, header: string): Set<string> {
  const raw = response.headers.get(header) ?? "";
  return new Set(
    raw
      .split(",")
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name.length > 0),
  );
}

Deno.test("سفاري: preflight OPTIONS يُرَدّ 204 قبل المصادقة وبلا أي نداء خادمي", async () => {
  const calls: string[] = [];
  const handler = createAdRewardSessionHandler(deps(calls));
  const response = await handler(preflightRequest(SUPABASE_JS_PREFLIGHT_HEADERS));

  assertEquals(response.status, 204);
  assertEquals(response.headers.get("access-control-allow-origin"), "*");

  const methods = listedNames(response, "access-control-allow-methods");
  assert(methods.has("post"), "الطريقة POST غير مسموحة في preflight");
  assert(methods.has("options"), "الطريقة OPTIONS غير مسموحة في preflight");

  const allowed = listedNames(response, "access-control-allow-headers");
  for (const name of SUPABASE_JS_PREFLIGHT_HEADERS) {
    assert(
      allowed.has(name),
      `الترويسة المطلوبة ${name} غير مسموحة في preflight`,
    );
  }

  // بلا مصادقة وبلا أي نداء: preflight لا ينشئ جلسة ولا يتحقق من رمز.
  assertEquals(calls.length, 0, "preflight أجرى نداءً خادمياً");
  assertEquals(await response.text(), "", "preflight أرجع جسماً");
});

Deno.test("سفاري: الترويسات تُطابَق بالاسم بلا حساسية لحالة الأحرف", async () => {
  const calls: string[] = [];
  const handler = createAdRewardSessionHandler(deps(calls));
  // المتصفح يرسل الأسماء كما يشاء: المطابقة بالاسم لا بالنص الحرفي.
  const requested = [
    "Authorization",
    "APIKEY",
    "Content-Type",
    "X-Client-Info",
    "X-Aani-Ad-Platform",
  ];
  const response = await handler(preflightRequest(requested));

  assertEquals(response.status, 204);
  const allowed = listedNames(response, "access-control-allow-headers");
  for (const name of requested) {
    assert(
      allowed.has(name.toLowerCase()),
      `الترويسة ${name} غير مسموحة في preflight`,
    );
  }

  // القائمة هي الترويسات المطلوبة وحدها: لا ترويسة زائدة تُسمح بلا استخدام.
  const expected = SUPABASE_JS_PREFLIGHT_HEADERS
    .map((name) => name.toLowerCase())
    .sort();
  assertEquals([...allowed].sort(), expected);
  assertEquals(calls.length, 0, "preflight أجرى نداءً خادمياً");
});

Deno.test("سفاري: بلا رمز 401، وكل رد يحمل ترويسة CORS", async () => {
  const calls: string[] = [];
  const handler = createAdRewardSessionHandler(deps(calls));
  const response = await handler(request("POST"));
  assertEquals(response.status, 401);
  assertEquals(response.headers.get("access-control-allow-origin"), "*");
  assertEquals(calls.length, 0, "تحقق بلا رمز أجرى نداءً خادمياً");
});

Deno.test("طريقة غير POST: 405 بلا مصادقة ولا نداء", async () => {
  const calls: string[] = [];
  const handler = createAdRewardSessionHandler(deps(calls));
  const response = await handler(request("GET", true));
  assertEquals(response.status, 405);
  assertEquals(response.headers.get("access-control-allow-origin"), "*");
  assertEquals(calls.length, 0);
});
