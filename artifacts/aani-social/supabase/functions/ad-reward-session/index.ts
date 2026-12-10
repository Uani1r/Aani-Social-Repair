// إنشاء جلسة إعلان مكافأة موقّعة — بجلسة المستخدم فقط.
//
// - نقطة Deno: `Deno.serve` في آخر الملف (كان غائباً فلا مستمع HTTP إطلاقاً،
//   فينتظر الطلب حتى مهلة Supabase ثم يفشل). Edge Runtime يحمّله كوحدة رئيسية
//   فيكون `import.meta.main` صحيحاً، ولا يُسجَّل المستمع عند الاستيراد للاختبار.
// - مفتاح إيقاف خادمي مستقل: بلا `AD_REWARD_SERVER_ENABLED=true` لا جلسة.
// - الهوية من رمز الجلسة الموثّق (`/auth/v1/user`)، ولا user_id من الجسم.
// - المنصة من ترويسة الطلب (User-Agent) لا من جسم يرسله العميل، ووحدات
//   الإعلان مستقلة لكل منصة، والقيمة والعنصر من إعدادات الخادم وحدها.
// - الجلسة تُنشأ بدالة قاعدة البيانات بصاحب الجلسة نفسه، ثم تُوقّع
//   custom_data بـHMAC-SHA256 (السر في بيئة الدالة وحدها) مع المنصة.
// - لا عملات هنا ولا نجاح: الجلسة تسمح بطلب إعلان، والمنح يبقى في
//   `ad-reward-ssv` بعد تحقق SSV فقط.

import {
  AD_REWARD_PLATFORM_HEADER,
  readAdRewardAdUnitForPlatform,
  readAdRewardConfiguration,
  readAdRewardServerEnabled,
  resolveAdRewardPlatform,
  signAdRewardCustomData,
} from "../_shared/adRewards.ts";

export const AD_REWARD_SESSION_FUNCTION = "ad-reward-session";

export const AD_REWARD_SESSION_UNAUTHORIZED =
  "يجب تسجيل الدخول للمشاركة.";
export const AD_REWARD_SESSION_UNAVAILABLE =
  "خدمة الإعلان غير متوفرة حالياً.";
export const AD_REWARD_SESSION_PLATFORM_UNRESOLVED =
  "خدمة الإعلان غير متوفرة الآن على هذا الجهاز.";

type Deps = {
  fetchImpl: typeof fetch;
  env: (name: string) => string | undefined;
  now?: () => number;
  /**
   * للاختبار فقط: بديل `Deno.serve` يلتقط المعالج بلا فتح منفذ ولا شبكة.
   * غيابه يعني `Deno.serve` في الإنتاج كما هو.
   */
  serve?: (handler: (request: Request) => Promise<Response>) => unknown;
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

/**
 * الترويسات التي يرسلها `supabase.functions.invoke` فعلياً، فتُذكر في
 * `Access-Control-Request-Headers` عند preflight:
 *
 * - `authorization` و`apikey`: مصادقة العميل (Bearer) ومفتاح anon.
 * - `content-type`: جسم POST من نوع JSON.
 * - `x-client-info`: يضيفها supabase-js على كل نداء دالة، وبلا السماح بها
 *   يُرفض preflight قبل وصول الطلب.
 * - `x-aani-ad-platform`: ترويسة المنصة المخصّصة (`web`/`android`/`ios`).
 *
 * لا ترويسة أخرى: القائمة ثابتة وواحدة، فلا يُسمح بما لا يُستخدم.
 */
const CORS_ALLOWED_HEADERS = [
  "authorization",
  "apikey",
  "content-type",
  "x-client-info",
  AD_REWARD_PLATFORM_HEADER,
].join(", ");

/**
 * ترويسات CORS لطلب السفاري على iPhone: ترويسة المنصة المخصّصة
 * (`x-aani-ad-platform`) وترويسة `x-client-info` والـAuthorization تُخرجان
 * الطلب عن «الطلب البسيط»، فيسبق كل نداء Safari عُرفُ OPTIONS (preflight).
 * بلا ردّ preflight صحيح يُرفض الطلب قبل وصوله إلى المعالج إطلاقاً، فلا جلسة
 * ولا إعلان في Safari.
 *
 * لا أسرار هنا: لا تُقرأ هوية المستخدم ولا تُنشأ جلسة في OPTIONS، ولا تُسمح
 * المصادر إلا بالترويسات المطلوبة وحدها.
 */
function corsPreflightResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": CORS_ALLOWED_HEADERS,
      "Access-Control-Max-Age": "600",
    },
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
    // preflight السفاري: ردّ قبل أي مصادقة وقبل أي نداء (لا جلسة هنا).
    if (request.method === "OPTIONS") return corsPreflightResponse();
    if (request.method !== "POST") {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAVAILABLE }, 405);
    }

    // الهوية أولاً: يُتحقق من صلاحية الرمز فعلياً قبل مفتاح التشغيل وأي خطأ
    // منصة. الرمز الغائب أو غير الصالح أو الذي يتعذّر التحقق منه = 401 دائماً
    // (لا كشف لحالة الخادم ولا للمنصة ولا للوحدة).
    const accessToken = requireBearerToken(request.headers.get("authorization"));
    if (!accessToken) {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAUTHORIZED }, 401);
    }

    // إعدادات الاتصال بالخادم: بلاها لا يمكن التحقق من الرمز، فالرد 401
    // (لا كشف لإعدادات الخادم ولا جلسة بلا هوية مثبتة).
    const supabaseUrl = deps.env("SUPABASE_URL")?.replace(/\/+$/, "");
    const anonKey = deps.env("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAUTHORIZED }, 401);
    }

    // التحقق الفعلي من الرمز: الهوية من الرمز نفسه لا من الجسم.
    let userId = "";
    try {
      const userResponse = await deps.fetchImpl(`${supabaseUrl}/auth/v1/user`, {
        headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
      });
      if (userResponse.ok) {
        const sessionUser = await userResponse.json() as { id?: unknown };
        userId = typeof sessionUser?.id === "string" ? sessionUser.id : "";
      }
    } catch {
      userId = "";
    }
    if (!userId) {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAUTHORIZED }, 401);
    }

    // بعد نجاح المصادقة فقط: مفتاح تشغيل الخادم، ثم إعدادات المكافأة.
    if (!readAdRewardServerEnabled(deps.env)) {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAVAILABLE }, 503);
    }
    const configuration = readAdRewardConfiguration(deps.env);
    if (!configuration) {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAVAILABLE }, 503);
    }

    // المنصة: إشارة صريحة من العميل (ios/android/web من Capacitor) تُقارن
    // بترويسة الطلب؛ التعارض أو الغياب أو الترويسة الفارغة → لا جلسة (بدل
    // وحدة منصة أخرى). لا يختار العميل الوحدة ولا القيمة ولا الهوية.
    const resolved = resolveAdRewardPlatform({
      userAgent: request.headers.get("user-agent"),
      declared: request.headers.get(AD_REWARD_PLATFORM_HEADER),
    });
    if (!resolved.ok) {
      return jsonResponse(
        {
          ok: false,
          error: AD_REWARD_SESSION_PLATFORM_UNRESOLVED,
          code: resolved.code,
        },
        503,
      );
    }
    const platform = resolved.platform;
    const adUnitId = readAdRewardAdUnitForPlatform(configuration, platform);
    // منصة بلا وحدة إعلان (مكافأة ويب قبل ضبط وحدة GAM) → لا جلسة ولا نداء.
    if (!adUnitId) {
      return jsonResponse({ ok: false, error: AD_REWARD_SESSION_UNAVAILABLE }, 503);
    }

    try {
      // الجلسة تُنشأ بصلاحية المستخدم نفسه (RLS وauth.uid في الدالة).
      const createOnce = () => deps.fetchImpl(
        `${supabaseUrl}/rest/v1/rpc/aani_ad_reward_create_session`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: anonKey,
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            p_platform: platform,
            p_ad_unit_id: adUnitId,
            p_reward_amount: configuration.rewardAmount,
            p_reward_item: configuration.rewardItem,
          }),
        },
      );

      /**
       * تعارض «جلسة مفتوحة واحدة لكل مستخدم»: الدالة تقرأ ثم تُدخل، والقراءة
       * والإدراج ليسا ذريين، فطلبان متزامنان للمستخدم نفسه قد يصطدمان على
       * فهرس `aani_ad_reward_sessions_open_uidx` (23505). المحاولة الثانية
       * تجد الجلسة التي أنشأها الفائز وتعيدها (`duplicate: true`)، فلا تُنشأ
       * جلسة ثانية ولا يُتجاوَز قيد الجلسة المفتوحة. الرمز يُفحص في جسم
       * الردّ فقط، ولا يُعاد أي تفصيل من قاعدة البيانات إلى العميل.
       */
      const isOpenSessionConflict = async (response: Response): Promise<boolean> => {
        if (response.status === 409) return true;
        if (response.status !== 500) return false;
        let detail = "";
        try {
          detail = await response.clone().text();
        } catch {
          return false;
        }
        return detail.includes("23505") || detail.includes("duplicate key");
      };

      let createResponse = await createOnce();
      if (await isOpenSessionConflict(createResponse)) {
        // محاولة واحدة فقط: الفائز أنشأ الجلسة، وهذه تجدها.
        createResponse = await createOnce();
        if (await isOpenSessionConflict(createResponse)) {
          // تعارض مستمر: استجابة قابلة لإعادة المحاولة بلا كشف داخلي.
          return jsonResponse(
            { ok: false, error: AD_REWARD_SESSION_UNAVAILABLE, code: "session_conflict" },
            409,
          );
        }
      }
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
        platform,
        adUnitId,
        expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : now + 10 * 60 * 1000,
        secret: configuration.sessionSecret,
      });

      return jsonResponse(
        {
          ok: true,
          session_id: sessionId,
          platform,
          ad_unit_id: adUnitId,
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

/**
 * المعالج الذي يسجّله مستمع HTTP — نفس `createAdRewardSessionHandler` تماماً.
 * وُجد كدالة مستقلة ليُتحقق من ربط المستمع بالمعالج نفسه بلا تشغيل منفذ.
 */
export function createAdRewardSessionServeHandler(deps: Deps) {
  return createAdRewardSessionHandler(deps);
}

/** هل سُجّل مستمع HTTP فعلاً؟ (يثبت أن الاستيراد وحده لا يسجّل). */
let adRewardSessionListenerStarted = false;

/**
 * حالة الاستيراد نفسها: تُقرأ لحظة تحميل الوحدة وقبل أي `serveAdRewardSession`،
 * فلا تتأثر باستدعاءات لاحقة في الاختبارات. `false` تعني أن الاستيراد وحده
 * لم يسجّل مستمعاً.
 */
export const AD_REWARD_SESSION_LISTENER_AT_IMPORT =
  adRewardSessionListenerStarted;

export function isAdRewardSessionListenerStarted(): boolean {
  return adRewardSessionListenerStarted;
}

/**
 * تسجيل مستمع HTTP لهذه الدالة (بلا JWT من المنصة: التوثيق داخل المعالج).
 *
 * سبب جذري كان يعطّل الدالة: لم يكن هنا `Deno.serve` إطلاقاً، فلا مستمع،
 * فينتظر الطلب في العامل حتى مهلة Supabase ثم يفشل. Edge Runtime يحمّل هذا
 * الملف كوحدة Deno الرئيسية (`load_main_es_module` في deno_core)، فـ
 * `import.meta.main` صحيح هناك ويُسجَّل المستمع. وعند استيراد الملف في
 * الاختبارات يكون خطأً، فلا يُشغَّل مستمع ولا يُحجز منفذ.
 *
 * `deps.serve` (اختياري، للاختبار فقط): بديل `Deno.serve` يلتقط المعالج بلا
 * فتح منفذ ولا اتصال شبكي، فيُتحقق من التسجيل الفعلي ومن استجابة المعالج
 * المسجّل. وفي الإنتاج يُستخدم `Deno.serve` نفسه بلا تغيير.
 *
 * لا سلوك جلسة يتغيّر هنا: نفس المعالج ونفس عقود الطلب والاستجابة والصلاحيات
 * (المفتاح الخادمي، الهوية من الرمز، المنصة من الترويسة، الوحدة والقيمة
 * والعنصر من الخادم، والتوقيع بـHMAC).
 */
export function serveAdRewardSession(
  deps: Deps,
): (request: Request) => Promise<Response> {
  const handler = createAdRewardSessionServeHandler(deps);
  adRewardSessionListenerStarted = true;
  const serve = deps.serve ?? ((listener: typeof handler) => Deno.serve(listener));
  serve(handler);
  return handler;
}

if (import.meta.main) {
  serveAdRewardSession({
    fetchImpl: fetch,
    env: (name: string) => Deno.env.get(name),
  });
}

