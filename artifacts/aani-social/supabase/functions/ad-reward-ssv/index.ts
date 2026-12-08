// استقبال إشعار AdMob SSV — نقطة نهاية خارجية (بلا JWT مستخدم).
//
// الخطوات بالترتيب (لا منح قبل اكتمالها جميعاً):
//   0) مفتاح الإيقاف الخادمي: معطّل → لا تحقق ولا منح (200 لوقف الإعادة).
//   1) الطلب GET فقط، ومعلمات إشعار SSV الرسمية.
//   2) الإعدادات من بيئة الدالة وحدها (وحدتا المنصتين والقيمة والعنصر
//      والسر ووحدة الزمن): بلا إعدادات → 503، ولا منح.
//   3) التوقيع ECDSA بالمفتاح العام المطابق لـkey_id من خادم مفاتيح AdMob
//      (مخزّن مؤقتاً أقل من 24 ساعة). key_id مجهول → تحديث إجباري واحد
//      للمفاتيح ثم محاولة ثانية فقط؛ فشل الجلب أو مهلة صريحة (1700ms لكل
//      محاولة) → 500 سريع بلا منح ليعيد Google المحاولة.
//   4) الحدث زمنياً بوحدة timestamp المعلنة، ثم القيمة والعنصر.
//   5) custom_data موقّع بـHMAC: يربط الجلسة بالمستخدم والمنصة.
//   6) user_id في الإشعار يجب أن يطابق المستخدم في custom_data، ووحدة
//      الإعلان يجب أن تطابق وحدة منصة الجلسة نفسها. إشعار بتوقيع صحيح بلا
//      user_id أو بلا custom_data → 200 سريع بلا منح وبلا نداء RPC.
//   7) aani_ad_reward_grant (service_role وحده) يمنح مرة واحدة، بمهلة صريحة
//      (5000ms)؛ تعليق القاعدة = 500 مؤقت بلا منح.
//
// الاستجابات: 200 للإشعار المؤكد أو المرفوض نهائياً (لا إعادة محاولة عبثية)،
// و500/503 عند خطأ مؤقت (Google يعيد المحاولة). لا أسرار ولا مفاتيح تُطبع،
// ولا تُعاد أي تفاصيل داخلية للعميل.

import {
  ADMOB_VERIFIER_KEYS_URL,
  AD_REWARD_GRANT_TIMEOUT_MS,
  AD_REWARD_KEYS_TIMEOUT_MS,
  evaluateAdRewardCallback,
  parseAdRewardQuery,
  readAdRewardConfiguration,
  readAdRewardServerEnabled,
  readVerifierKey,
  runWithAdRewardTimeout,
  verifyAdRewardSignature,
  type AdRewardConfiguration,
} from "../_shared/adRewards.ts";

export const AD_REWARD_SSV_FUNCTION = "ad-reward-ssv";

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

type Deps = {
  fetchImpl: typeof fetch;
  env: (name: string) => string | undefined;
  now?: () => number;
  keysUrl?: string;
  repository?: AdRewardGrantRepository;
  /** مهلة جلب المفاتيح (افتراضياً `AD_REWARD_KEYS_TIMEOUT_MS`). */
  keysTimeoutMs?: number;
  /** مهلة نداء RPC للمنح (افتراضياً `AD_REWARD_GRANT_TIMEOUT_MS`). */
  grantTimeoutMs?: number;
};

const KEYS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
let keysCache: { url: string; json: string; fetchedAt: number } | null = null;

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** مستودع المنح: نداء RPC واحد بمفتاح الخدمة، لا نداء من العميل. */
function createGrantRepository(deps: Deps): AdRewardGrantRepository | null {
  const supabaseUrl = deps.env("SUPABASE_URL")?.replace(/\/+$/, "");
  const serviceRoleKey = deps.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return null;

  return {
    grant: async (input) => {
      // مهلة صريحة على نداء RPC: تعليق القاعدة لا يعلّق إشعار SSV،
      // والنتيجة خطأ مؤقت (500) بلا منح ليُعيد Google المحاولة.
      const outcome = await runWithAdRewardTimeout({
        timeoutMs: deps.grantTimeoutMs ?? AD_REWARD_GRANT_TIMEOUT_MS,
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
async function readKeys(
  deps: Deps,
  now: number,
  force: boolean,
): Promise<string | null> {
  const url = deps.keysUrl ?? ADMOB_VERIFIER_KEYS_URL;
  if (
    !force && keysCache && keysCache.url === url &&
    now - keysCache.fetchedAt < KEYS_MAX_AGE_MS
  ) {
    return keysCache.json;
  }
  try {
    // مهلة صريحة على جلب المفاتيح: تعليق خادم AdMob لا يترك الإشعار
    // منتظراً حتى مهلة Supabase (150 ثانية).
    const outcome = await runWithAdRewardTimeout({
      timeoutMs: deps.keysTimeoutMs ?? AD_REWARD_KEYS_TIMEOUT_MS,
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
    keysCache = { url, json: outcome.value, fetchedAt: now };
    return outcome.value;
  } catch {
    return null;
  }
}

export function createAdRewardSsvHandler(
  deps: Deps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    // إشعار AdMob SSV يأتي بـGET؛ غيره لا يُقبل.
    if (request.method !== "GET") {
      return jsonResponse({ ok: false, code: "method_not_allowed" }, 405);
    }

    // المفتاح الخادمي قبل أي تحقق: 200 ليتوقف الإرسال المتكرر بلا منح.
    if (!readAdRewardServerEnabled(deps.env)) {
      return jsonResponse({ ok: false, code: "server_disabled" }, 200);
    }

    const configuration: AdRewardConfiguration | null = readAdRewardConfiguration(
      deps.env,
    );
    if (!configuration) {
      // fail-closed: بلا إعدادات خادمية لا منح، ولا يُعدّ هذا رفضاً نهائياً.
      return jsonResponse({ ok: false, code: "configuration_missing" }, 503);
    }

    const url = new URL(request.url);
    const parsed = parseAdRewardQuery(url.search);
    if (!parsed) {
      return jsonResponse({ ok: false, code: "callback_malformed" }, 200);
    }

    const now = (deps.now ?? Date.now)();
    let keysJson = await readKeys(deps, now, false);
    if (!keysJson) {
      // تعذر خادم المفاتيح: خطأ مؤقت، فلا منح ولا رفض نهائي.
      return jsonResponse({ ok: false, code: "keys_unavailable" }, 500);
    }

    let publicKeyBase64 = readVerifierKey(keysJson, parsed.params.keyId);
    if (!publicKeyBase64) {
      // key_id مجهول: تحديث إجباري واحد فقط ثم محاولة ثانية.
      keysJson = await readKeys(deps, now, true);
      if (!keysJson) {
        return jsonResponse({ ok: false, code: "keys_unavailable" }, 500);
      }
      publicKeyBase64 = readVerifierKey(keysJson, parsed.params.keyId);
      if (!publicKeyBase64) {
        // بعد تحديث ناجح ما زال المفتاح مجهولاً: رفض آمن نهائي.
        return jsonResponse({ ok: false, code: "key_unknown" }, 200);
      }
    }

    const signatureValid = await verifyAdRewardSignature({
      publicKeyBase64,
      content: parsed.content,
      signature: parsed.params.signature,
    });
    if (!signatureValid) {
      return jsonResponse({ ok: false, code: "signature_invalid" }, 200);
    }

    // بعد توقيع صحيح: إشعار بلا user_id أو بلا custom_data ليس مكافأة حقيقية
    // (مثل طلب تحقق من لوحة AdMob) → 200 سريع بلا منح وبلا نداء RPC.
    if (!parsed.params.userId.trim()) {
      return jsonResponse({ ok: false, code: "user_missing" }, 200);
    }
    if (!parsed.params.customData.trim()) {
      return jsonResponse({ ok: false, code: "custom_data_invalid" }, 200);
    }

    const decision = await evaluateAdRewardCallback({
      params: parsed.params,
      configuration,
      now,
    });
    if (!decision.ok) {
      return jsonResponse({ ok: false, code: decision.code }, 200);
    }

    const repository = deps.repository ?? createGrantRepository(deps);
    if (!repository) {
      return jsonResponse({ ok: false, code: "grant_unavailable" }, 503);
    }

    try {
      const result = await repository.grant({
        sessionId: decision.sessionId,
        userId: decision.userId,
        transactionId: decision.transactionId,
        adUnitId: decision.adUnitId,
        rewardAmount: decision.rewardAmount,
        rewardItem: decision.rewardItem,
      });
      return jsonResponse(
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
      // فشل قاعدة البيانات (لا سجل رصيد ولا حركة): خطأ مؤقت، والإشعار يُعاد.
      return jsonResponse({ ok: false, code: "grant_failed" }, 500);
    }
  };
}
