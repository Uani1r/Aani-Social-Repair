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
//      (3000ms)؛ تعليق القاعدة = 500 مؤقت بلا إعلان نجاح.
//
// المهل: كل عملية غير متزامنة تحت مهلة صريحة (جلب المفاتيح، التحقق من
// التوقيع، تقييم الإشعار، نداء RPC)، **وفوقها سقف صارم للطلب كله**
// (`AD_REWARD_REQUEST_DEADLINE_MS`): عند بلوغه يُلغى ما يدعم الإلغاء
// (fetch) وتُعاد استجابة 500 فوراً — لا انتظار لمهلة Supabase (150 ثانية)
// ولا لخطأ 546. انتهاء مهلة أثناء المنح لا يعني أن RPC لم ينفّذ: التكرار
// محمي بقيود `provider_transaction_id`/`session_id` الفريدة في القاعدة،
// والمنح لا يحدث أبداً في العميل.
//
// الاستجابات: 200 للإشعار المؤكد أو المرفوض نهائياً (لا إعادة محاولة عبثية)،
// و500/503 عند خطأ مؤقت (Google يعيد المحاولة). لا أسرار ولا مفاتيح تُطبع،
// ولا تُعاد أي تفاصيل داخلية للعميل.

import {
  ADMOB_VERIFIER_KEYS_URL,
  AD_REWARD_GRANT_TIMEOUT_MS,
  AD_REWARD_KEYS_TIMEOUT_MS,
  AD_REWARD_REQUEST_DEADLINE_MS,
  AD_REWARD_SIGNATURE_TIMEOUT_MS,
  AD_REWARD_VERIFY_TIMEOUT_MS,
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
  /** مهلة التحقق من التوقيع (افتراضياً `AD_REWARD_SIGNATURE_TIMEOUT_MS`). */
  signatureTimeoutMs?: number;
  /** مهلة تقييم الإشعار/HMAC (افتراضياً `AD_REWARD_VERIFY_TIMEOUT_MS`). */
  verifyTimeoutMs?: number;
  /** السقف الصارم للطلب كله (افتراضياً `AD_REWARD_REQUEST_DEADLINE_MS`). */
  deadlineMs?: number;
  /** للاختبار: استبدال خطوة التحقق من التوقيع. */
  verifySignature?: typeof verifyAdRewardSignature;
  /** للاختبار: استبدال خطوة تقييم الإشعار (الزمن وHMAC). */
  evaluate?: typeof evaluateAdRewardCallback;
};

const KEYS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
let keysCache: { url: string; json: string; fetchedAt: number } | null = null;

function jsonResponse(body: Record<string, unknown>, status: number): Response {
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
function createGrantRepository(
  deps: Deps,
  parent: AbortSignal,
): AdRewardGrantRepository | null {
  const supabaseUrl = deps.env("SUPABASE_URL")?.replace(/\/+$/, "");
  const serviceRoleKey = deps.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return null;

  return {
    grant: async (input) => {
      const outcome = await runWithAdRewardTimeout({
        timeoutMs: deps.grantTimeoutMs ?? AD_REWARD_GRANT_TIMEOUT_MS,
        parent,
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
  parent: AbortSignal,
): Promise<string | null> {
  const url = deps.keysUrl ?? ADMOB_VERIFIER_KEYS_URL;
  if (
    !force && keysCache && keysCache.url === url &&
    now - keysCache.fetchedAt < KEYS_MAX_AGE_MS
  ) {
    return keysCache.json;
  }
  try {
    // المهلة تغطي الجلب **وقراءة الجسم** معاً (response.text)، فالتعليق في
    // أي منهما ينتهي عندها، ويُلغى الجلب عبر الإشارة.
    const outcome = await runWithAdRewardTimeout({
      timeoutMs: deps.keysTimeoutMs ?? AD_REWARD_KEYS_TIMEOUT_MS,
      parent,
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

/**
 * مسار الطلب كاملاً. يُستدعى دائماً داخل سقف زمني شامل، وإشارة الإلغاء
 * الخاصة به تُمرَّر إلى كل نداء يدعم الإلغاء.
 */
async function handleSsvRequest(
  deps: Deps,
  request: Request,
  signal: AbortSignal,
): Promise<Response> {
  // إشعار AdMob SSV يأتي بـGET؛ غيره لا يُقبل.
  if (request.method !== "GET") {
    return jsonResponse({ ok: false, code: "method_not_allowed" }, 405);
  }

  // إلغاء الطلب (السقف الشامل) يُنهى المسار فوراً عند أي نقطة: العمل الذي
  // لا يقبل الإلغاء (Web Crypto/HMAC) قد ينتهي متأخراً، فلا يجوز أن يتابع
  // إلى مرحلة تالية — وخصوصاً إلى منح المكافأة.
  const aborted = (): Response =>
    jsonResponse({ ok: false, code: "deadline_exceeded" }, 500);
  if (signal.aborted) return aborted();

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
  if (signal.aborted) return aborted();
  let keysJson = await readKeys(deps, now, false, signal);
  if (signal.aborted) return aborted();
  if (!keysJson) {
    // تعذر خادم المفاتيح: خطأ مؤقت، فلا منح ولا رفض نهائي.
    return jsonResponse({ ok: false, code: "keys_unavailable" }, 500);
  }

  let publicKeyBase64 = readVerifierKey(keysJson, parsed.params.keyId);
  if (!publicKeyBase64) {
    // key_id مجهول: تحديث إجباري واحد فقط ثم محاولة ثانية.
    keysJson = await readKeys(deps, now, true, signal);
    if (!keysJson) {
      return jsonResponse({ ok: false, code: "keys_unavailable" }, 500);
    }
    publicKeyBase64 = readVerifierKey(keysJson, parsed.params.keyId);
    if (!publicKeyBase64) {
      // بعد تحديث ناجح ما زال المفتاح مجهولاً: رفض آمن نهائي.
      return jsonResponse({ ok: false, code: "key_unknown" }, 200);
    }
  }

  if (signal.aborted) return aborted();
  // التحقق من التوقيع تحت مهلة مستقلة: تعليق Web Crypto لا يمنح شيئاً.
  const verifySignature = deps.verifySignature ?? verifyAdRewardSignature;
  const signature = await runWithAdRewardTimeout({
    timeoutMs: deps.signatureTimeoutMs ?? AD_REWARD_SIGNATURE_TIMEOUT_MS,
    parent: signal,
    run: () =>
      verifySignature({
        publicKeyBase64,
        content: parsed.content,
        signature: parsed.params.signature,
      }),
  });
  if (!signature.ok) {
    return jsonResponse({
      ok: false,
      code: signature.code === "timeout"
        ? "verification_timeout"
        : "verification_failed",
    }, 500);
  }
  if (!signature.value) {
    return jsonResponse({ ok: false, code: "signature_invalid" }, 200);
  }
  // اكتمال Web Crypto بعد إلغاء الطلب لا يُتابع إلى تقييم أو منح.
  if (signal.aborted) return aborted();

  // بعد توقيع صحيح: إشعار بلا user_id أو بلا custom_data ليس مكافأة حقيقية
  // (مثل طلب تحقق من لوحة AdMob) → 200 سريع بلا منح وبلا نداء RPC.
  if (!parsed.params.userId.trim()) {
    return jsonResponse({ ok: false, code: "user_missing" }, 200);
  }
  if (!parsed.params.customData.trim()) {
    return jsonResponse({ ok: false, code: "custom_data_invalid" }, 200);
  }

  // تقييم الإشعار (الزمن، القيمة، العنصر، HMAC لـcustom_data) تحت مهلة
  // مستقلة أيضاً: تعليق التحقق من HMAC لا يمنح شيئاً.
  const evaluate = deps.evaluate ?? evaluateAdRewardCallback;
  const evaluation = await runWithAdRewardTimeout({
    timeoutMs: deps.verifyTimeoutMs ?? AD_REWARD_VERIFY_TIMEOUT_MS,
    parent: signal,
    run: () => evaluate({ params: parsed.params, configuration, now }),
  });
  if (!evaluation.ok) {
    return jsonResponse({
      ok: false,
      code: evaluation.code === "timeout"
        ? "verification_timeout"
        : "verification_failed",
    }, 500);
  }
  const decision = evaluation.value;
  if (!decision.ok) {
    return jsonResponse({ ok: false, code: decision.code }, 200);
  }

  // فحص صريح قبل أي انتقال إلى مرحلة المنح: اكتمال HMAC بعد إلغاء الطلب
  // لا يُتابع إلى RPC ولا يُنشئ مستودع منح.
  if (signal.aborted) return aborted();

  const repository = deps.repository ?? createGrantRepository(deps, signal);
  if (!repository) {
    return jsonResponse({ ok: false, code: "grant_unavailable" }, 503);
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
    // فشل قاعدة البيانات أو انتهاء مهلة النداء: لا إعلان نجاح هنا (قد يكون
    // المنح نُفّذ وضاعت الاستجابة، والتكرار يمنعه القيد الفريد). خطأ مؤقت.
    return jsonResponse({ ok: false, code: "grant_failed" }, 500);
  }
}

export function createAdRewardSsvHandler(
  deps: Deps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    // سقف صارم للطلب كله: أي تعليق (مفاتيح، JSON، Web Crypto، HMAC، RPC)
    // ينتهي هنا باستجابة 500 سريعة، لا عند مهلة Supabase البالغة 150 ثانية.
    // الإلغاء يُمرَّر إلى النداءات التي تدعمه (fetch) عبر `signal`.
    const outcome = await runWithAdRewardTimeout({
      timeoutMs: deps.deadlineMs ?? AD_REWARD_REQUEST_DEADLINE_MS,
      run: (signal) => handleSsvRequest(deps, request, signal),
    });
    if (outcome.ok) return outcome.value;
    return jsonResponse({
      ok: false,
      code: outcome.code === "timeout" ? "deadline_exceeded" : "deadline_failed",
    }, 500);
  };
}
