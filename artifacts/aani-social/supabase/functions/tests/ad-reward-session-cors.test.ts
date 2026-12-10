// اختبار سافاري على iPhone: ردّ preflight CORS وقبل المصادقة — بلا شبكة ولا أسرار.
//
// يثبت:
//   1. طلب OPTIONS يُرَدّ قبل أي مصادقة وقبل أي نداء خادمي (لا جلسة ولا شبكة).
//   2. الترويسات تسمح بالترويسة المخصّصة `x-aani-ad-platform` والـAuthorization
//      وPOST، وإلا يرفض السفاري الطلب قبل وصوله إلى المعالج.
//   3. الردود العادية تحمل `Access-Control-Allow-Origin` أيضاً.
//   4. طلب غير POST وغير OPTIONS يبقى 405، وبلا رمز يبقى 401.

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  AD_REWARD_PLATFORM_HEADER,
  AD_REWARD_TEST_AD_UNIT_WEB,
} from "../_shared/adRewards.ts";
import { createAdRewardSessionHandler } from "../ad-reward-session/index.ts";

const SUPABASE_URL = "https://test.supabase.local";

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

function request(method: string, bearer = false): Request {
  const headers = new Headers({
    "user-agent":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
    [AD_REWARD_PLATFORM_HEADER]: "web",
    origin: "https://aani-social.test",
  });
  if (bearer) headers.set("authorization", "Bearer test-token");
  return new Request(`${SUPABASE_URL}/functions/v1/ad-reward-session`, {
    method,
    headers,
  });
}

Deno.test("سفاري: preflight OPTIONS يُرَدّ قبل المصادقة وبلا أي نداء خادمي", async () => {
  const calls: string[] = [];
  const handler = createAdRewardSessionHandler(deps(calls));
  const response = await handler(request("OPTIONS"));

  assertEquals(response.status, 204);
  const headers = response.headers;
  const allowed = headers.get("access-control-allow-headers") ?? "";
  assert(allowed.includes("authorization"), "الترويسة لا تسمح بالـAuthorization");
  assert(
    allowed.includes(AD_REWARD_PLATFORM_HEADER),
    "الترويسة لا تسمح بترويسة المنصة المخصّصة",
  );
  assert(
    (headers.get("access-control-allow-methods") ?? "").includes("POST"),
    "الطريقة POST غير مسموحة في preflight",
  );
  assertEquals(headers.get("access-control-allow-origin"), "*");
  // بلا مصادقة وبلا أي نداء: preflight لا ينشئ جلسة ولا يتحقق من رمز.
  assertEquals(calls.length, 0, "preflight أجرى نداء خادمياً");
  assertEquals(await response.text(), "");
});

Deno.test("سفاري: بلا رمز 401، وكل رد يحمل ترويسة CORS", async () => {
  const calls: string[] = [];
  const handler = createAdRewardSessionHandler(deps(calls));
  const response = await handler(request("POST"));
  assertEquals(response.status, 401);
  assertEquals(response.headers.get("access-control-allow-origin"), "*");
  assertEquals(calls.length, 0, "تحقق بلا رمز أجرى نداء خادمياً");
});

Deno.test("طريقة غير POST: 405 بلا مصادقة ولا نداء", async () => {
  const calls: string[] = [];
  const handler = createAdRewardSessionHandler(deps(calls));
  const response = await handler(request("GET", true));
  assertEquals(response.status, 405);
  assertEquals(response.headers.get("access-control-allow-origin"), "*");
  assertEquals(calls.length, 0);
});
