// إنشاء جلسة إعلان مكافأة موقّعة — بجلسة المستخدم فقط.
//
// - الهوية من رمز الجلسة الموثّق (`/auth/v1/user`)، ولا user_id من الجسم.
// - وحدة الإعلان والقيمة والعنصر من إعدادات الخادم وحدها، لا من العميل.
// - الجلسة تُنشأ بدالة قاعدة البيانات بصاحب الجلسة نفسه، ثم تُوقّع
//   custom_data بـHMAC-SHA256 (السر في بيئة الدالة وحدها).
// - لا عملات هنا ولا نجاح: الجلسة تسمح بطلب إعلان، والمنح يبقى في
//   `ad-reward-ssv` بعد تحقق SSV فقط.

import {
  readAdRewardConfiguration,
  signAdRewardCustomData,
} from "../_shared/adRewards.ts";

export const AD_REWARD_SESSION_FUNCTION = "ad-reward-session";

export const AD_REWARD_SESSION_UNAUTHORIZED =
  "يجب تسجيل الدخول للمشاركة.";
export const AD_REWARD_SESSION_UNAVAILABLE =
  "خدمة الإعلان غير متوفرة حالياً.";

type Deps = {
  fetchImpl: typeof fetch;
  env: (name: string) => string | undefined;
  now?: () => number;
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function requireBearerToken(authorization: string | null): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match && match[1] ? match[1] : null;
}

export function createAdRewardSessionHandler(
  deps: Deps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAVAILABLE }, 405);
    }

    const supabaseUrl = deps.env("SUPABASE_URL")?.replace(/\/+$/, "");
    const anonKey = deps.env("SUPABASE_ANON_KEY");
    const configuration = readAdRewardConfiguration(deps.env);
    if (!supabaseUrl || !anonKey || !configuration) {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAVAILABLE }, 503);
    }

    const accessToken = requireBearerToken(request.headers.get("authorization"));
    if (!accessToken) {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAUTHORIZED }, 401);
    }

    try {
      // الهوية من الرمز نفسه: لا تُقبل من الجسم.
      const userResponse = await deps.fetchImpl(`${supabaseUrl}/auth/v1/user`, {
        headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
      });
      if (!userResponse.ok) {
        return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAUTHORIZED }, 401);
      }
      const sessionUser = await userResponse.json() as { id?: unknown };
      const userId = typeof sessionUser?.id === "string" ? sessionUser.id : "";
      if (!userId) {
        return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAUTHORIZED }, 401);
      }

      // الجلسة تُنشأ بصلاحية المستخدم نفسه (RLS وauth.uid في الدالة).
      const createResponse = await deps.fetchImpl(
        `${supabaseUrl}/rest/v1/rpc/aani_ad_reward_create_session`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: anonKey,
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            p_ad_unit_id: configuration.adUnitId,
            p_reward_amount: configuration.rewardAmount,
            p_reward_item: configuration.rewardItem,
          }),
        },
      );
      if (!createResponse.ok) {
        // 403 من الدالة = حساب موقوف أو ممنوع: لا جلسة ولا منح.
        const forbidden = createResponse.status === 403 || createResponse.status === 401;
        return jsonResponse(
          { ok: false, error: AD_REWARD_SESSION_UNAVAILABLE },
          forbidden ? 403 : 503,
        );
      }

      const created = await createResponse.json() as {
        ok?: unknown;
        session_id?: unknown;
        expires_at?: unknown;
        reward_amount?: unknown;
        reward_item?: unknown;
      } | null;
      const sessionId = typeof created?.session_id === "string" ? created.session_id : "";
      if (!sessionId) {
        return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAVAILABLE }, 503);
      }

      const expiresAtMs = typeof created?.expires_at === "string"
        ? Date.parse(created.expires_at)
        : Number.NaN;
      const now = (deps.now ?? Date.now)();
      const customData = await signAdRewardCustomData({
        sessionId,
        userId,
        expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : now + 10 * 60 * 1000,
        secret: configuration.sessionSecret,
      });

      return jsonResponse(
        {
          ok: true,
          session_id: sessionId,
          ad_unit_id: configuration.adUnitId,
          reward_amount: configuration.rewardAmount,
          reward_item: configuration.rewardItem,
          custom_data: customData,
          expires_at: created?.expires_at ?? null,
        },
        200,
      );
    } catch {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAVAILABLE }, 503);
    }
  };
}
