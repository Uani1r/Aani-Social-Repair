// اختبار تعارض إنشاء جلسة المكافأة المتزامن — بلا شبكة وبلا قاعدة بيانات.
//
// يثبت:
//   1. طلبان متزامنان للمستخدم نفسه: تعارض «جلسة مفتوحة واحدة» (409) لا يُفشل
//      الطلب — تُعاد المحاولة مرة واحدة فتُعاد الجلسة التي أنشأها الفائز، فلا
//      جلسة ثانية ولا تجاوز لقيد الجلسة المفتوحة.
//   2. جلسة مفتوحة صالحة قائمة: تُعاد من أول نداء (duplicate) بلا إنشاء جديد.
//   3. تعارض مستمر: استجابة 409 قابلة لإعادة المحاولة بلا كشف أي تفصيل داخلي
//      من قاعدة البيانات.
//   4. طلبان لمستخدمين مختلفين: كل مستخدم يحصل على جلسته، ولا تداخل بينهما.
//   5. التحقق من الهوية يبقى قبل أي نداء جلسة: رمز غائب → 401 بلا نداء RPC.
//
// كل النداءات عبر fetch وهمي؛ لا يتصل الاختبار بأي خدمة.

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  AD_REWARD_PLATFORM_HEADER,
  AD_REWARD_TEST_AD_UNIT_WEB,
} from "../_shared/adRewards.ts";
import { createAdRewardSessionHandler } from "../ad-reward-session/index.ts";

const SUPABASE_URL = "https://test.supabase.local";
const ANON_KEY = "test-anon-key";
const SESSION_SECRET = "test-session-secret-with-enough-length-0123456789";

function deps(env: Record<string, string | undefined> = {}) {
  const values: Record<string, string> = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY: ANON_KEY,
    AD_REWARD_SERVER_ENABLED: "true",
    AD_REWARD_SESSION_SECRET: SESSION_SECRET,
    AD_REWARD_ITEM: "coins",
    // وحدة الزمن معتمدة `ms` وحدها؛ غيابها يجعل الإعدادات غير صالحة (fail-closed)
    // فلا جلسة إطلاقاً، وهو سبب فشل هذا الاختبار قبل إضافتها.
    AD_REWARD_TIMESTAMP_UNIT: "ms",
    AD_REWARD_AD_UNIT_ID_WEB: AD_REWARD_TEST_AD_UNIT_WEB,
    AD_REWARD_AD_UNIT_ID_ANDROID: AD_REWARD_TEST_AD_UNIT_WEB,
    AD_REWARD_AD_UNIT_ID_IOS: AD_REWARD_TEST_AD_UNIT_WEB,
    ...env,
  };
  return (name: string) => values[name];
}

function webRequest(userId: string | null): Request {
  const headers = new Headers({
    "user-agent": "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15",
    [AD_REWARD_PLATFORM_HEADER]: "web",
    "content-type": "application/json",
  });
  if (userId) headers.set("authorization", `Bearer token-${userId}`);
  return new Request(`${SUPABASE_URL}/functions/v1/ad-reward-session`, {
    method: "POST",
    headers,
    body: "{}",
  });
}

type CreateCall = { userId: string; platform: string };

/**
 * fetch وهمي: يوثّق المستخدم من الرمز، ويُنشئ جلسة واحدة لكل مستخدم.
 * `conflicts` عدد التعارضات المتتالية (409) قبل النجاح، لتمثيل سباق الإدراج.
 */
function createFakeFetch(conflicts: number) {
  const createCalls: CreateCall[] = [];
  const sessions = new Map<string, string>();
  let seq = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.endsWith("/auth/v1/user")) {
      const bearer = new Headers(init?.headers).get("authorization") ?? "";
      const userId = bearer.replace(/^Bearer token-/, "");
      if (!userId || userId === bearer) {
        return new Response("{}", { status: 401 });
      }
      return new Response(JSON.stringify({ id: userId }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/rpc/aani_ad_reward_create_session")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        p_platform?: string;
      };
      const bearer = new Headers(init?.headers).get("authorization") ?? "";
      const userId = bearer.replace(/^Bearer token-/, "");
      createCalls.push({ userId, platform: String(body.p_platform) });
      if (createCalls.length <= conflicts) {
        // تعارض مؤشر «جلسة مفتوحة واحدة»: PostgREST يعيده 409 مع 23505.
        return new Response(JSON.stringify({ code: "23505" }), { status: 409 });
      }
      const existing = sessions.get(userId);
      if (existing) {
        return new Response(JSON.stringify({
          ok: true,
          duplicate: true,
          session_id: existing,
          platform: body.p_platform,
          expires_at: new Date(Date.now() + 600_000).toISOString(),
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      seq += 1;
      const sessionId = `session-${seq}`;
      sessions.set(userId, sessionId);
      return new Response(JSON.stringify({
        ok: true,
        duplicate: false,
        session_id: sessionId,
        platform: body.p_platform,
        expires_at: new Date(Date.now() + 600_000).toISOString(),
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  return { fetchImpl, createCalls };
}

Deno.test("طلب متزامن للمستخدم نفسه: تعارض الإدراج يعيد الجلسة نفسها", async () => {
  // تعارض واحد: أول طالب يصطدم، ثم يعيد المحاولة ويجد جلسة الفائز.
  const fake = createFakeFetch(1);
  const handler = createAdRewardSessionHandler({
    fetchImpl: fake.fetchImpl,
    env: deps(),
  });

  const [first, second] = await Promise.all([
    handler(webRequest("user-a")),
    handler(webRequest("user-a")),
  ]);
  assertEquals(first.status, 200, "الطلب الأول لم ينجح بعد التعارض");
  assertEquals(second.status, 200, "الطلب الثاني لم ينجح");
  const firstBody = await first.json() as { session_id?: string; platform?: string };
  const secondBody = await second.json() as { session_id?: string; platform?: string };
  assertEquals(firstBody.platform, "web");
  assertEquals(
    firstBody.session_id,
    secondBody.session_id,
    "طلبان متزامنان أنشآ جلستين مختلفتين",
  );
  assert(fake.createCalls.length <= 3, "محاولات إدراج أكثر من المسموح");
  for (const call of fake.createCalls) {
    assertEquals(call.platform, "web");
  }
});

Deno.test("جلسة مفتوحة قائمة: تُعاد بلا إنشاء جديد وبلا تعارض", async () => {
  const fake = createFakeFetch(0);
  const handler = createAdRewardSessionHandler({
    fetchImpl: fake.fetchImpl,
    env: deps(),
  });
  const first = await handler(webRequest("user-b"));
  assertEquals(first.status, 200);
  const second = await handler(webRequest("user-b"));
  assertEquals(second.status, 200);
  const firstBody = await first.json() as { session_id?: string };
  const secondBody = await second.json() as { session_id?: string };
  assertEquals(firstBody.session_id, secondBody.session_id);
  assertEquals(fake.createCalls.length, 2, "نداء إدراج واحد لكل طلب فقط");
});

Deno.test("تعارض مستمر: 409 قابل لإعادة المحاولة بلا كشف تفاصيل داخلية", async () => {
  const fake = createFakeFetch(100);
  const handler = createAdRewardSessionHandler({
    fetchImpl: fake.fetchImpl,
    env: deps(),
  });
  const response = await handler(webRequest("user-c"));
  assertEquals(response.status, 409, "تعارض مستمر يجب أن يعيد 409");
  const text = await response.text();
  const body = JSON.parse(text) as { ok?: boolean; code?: string };
  assertEquals(body.ok, false);
  assertEquals(body.code, "session_conflict");
  assert(!text.includes("23505"), "تسريب رمز قاعدة البيانات إلى العميل");
  assert(!text.includes("aani_ad_reward_sessions"), "تسريب اسم جدول إلى العميل");
});

Deno.test("مستخدمان مختلفان: جلسة مستقلة لكل واحد بلا تداخل", async () => {
  const fake = createFakeFetch(0);
  const handler = createAdRewardSessionHandler({
    fetchImpl: fake.fetchImpl,
    env: deps(),
  });
  const [a, b] = await Promise.all([
    handler(webRequest("user-d")),
    handler(webRequest("user-e")),
  ]);
  assertEquals(a.status, 200);
  assertEquals(b.status, 200);
  const aBody = await a.json() as { session_id?: string };
  const bBody = await b.json() as { session_id?: string };
  assert(aBody.session_id && bBody.session_id);
  assert(
    aBody.session_id !== bBody.session_id,
    "مستخدمان مختلفان حصلا على الجلسة نفسها",
  );
});

Deno.test("بلا رمز: 401 قبل أي نداء إنشاء جلسة", async () => {
  const fake = createFakeFetch(0);
  const handler = createAdRewardSessionHandler({
    fetchImpl: fake.fetchImpl,
    env: deps(),
  });
  const response = await handler(webRequest(null));
  assertEquals(response.status, 401);
  assertEquals(fake.createCalls.length, 0, "نداء جلسة بلا هوية");
});
