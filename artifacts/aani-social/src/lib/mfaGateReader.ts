/**
 * قارئ بوابة MFA من Supabase — منطق خالص بلا React وبلا عميل مستورد.
 *
 * يربط نتيجة قراءات Supabase بهوية الحساب المطلوبة (userId) قبل أن تُبنى
 * الحالة:
 *   1) جلسة Supabase قبل القراءات وبعدها يجب أن تكون لهوية userId نفسها:
 *      تبديل الجلسة أثناء الطلب يجعل القراءات غير قابلة للإثبات → unavailable.
 *   2) نتيجة getUser يجب أن تحمل مستخدماً موجوداً و`user.id === userId`:
 *      غياب المستخدم أو مستخدم حساب آخر = unavailable (لا allowed من بيانات غيره).
 *   3) أي فشل قراءة (أو إلغاء الطلب) = unavailable (fail-closed)، لا allowed.
 *   4) اتساق القراءات: aal2 بلا عامل مؤكد في listFactors = قراءات مختلطة → unavailable.
 *
 * حارس الجيل والهوية وunmount في mfaGateController، وsignal هنا يوقف العمل
 * الزائد فقط ولا يعوّض الجيل.
 */
import type { AssuranceLevel, MfaFactor } from './accountMfa';
import {
  MFA_GATE_UNAVAILABLE_MESSAGE,
  type MfaGateEvaluation,
  type MfaGateFetch,
} from './mfaGateController';

type AuthReply<T> = { data: T | null; error: unknown };
type SessionData = { session: { user: { id: string } } | null };
type UserData = { user: { id: string; app_metadata?: unknown } | null };
type LevelData = { currentLevel?: unknown };
type FactorsData = { all?: unknown };

/**
 * الشكل الأدنى من عميل Supabase الذي تحتاجه البوابة. عميل Supabase الحقيقي
 * يطابقه بنيوياً، وأي عميل بديل في الاختبارات يبني قراءاته كما يشاء.
 */
export type MfaGateAuthClient = {
  auth: {
    getSession: () => Promise<AuthReply<SessionData>>;
    getUser: () => Promise<AuthReply<UserData>>;
    mfa: {
      getAuthenticatorAssuranceLevel: () => Promise<AuthReply<LevelData>>;
      listFactors: () => Promise<AuthReply<FactorsData>>;
    };
  };
};

function unavailable(): MfaGateEvaluation {
  return { ok: false, message: MFA_GATE_UNAVAILABLE_MESSAGE };
}

function mapFactors(data: unknown): MfaFactor[] {
  const all = (data as { all?: unknown } | null)?.all;
  if (!Array.isArray(all)) return [];
  const factors: MfaFactor[] = [];
  for (const item of all) {
    if (!item || typeof item !== 'object') continue;
    const record = item as {
      id?: unknown;
      factor_type?: unknown;
      status?: unknown;
      friendly_name?: unknown;
      created_at?: unknown;
    };
    if (typeof record.id !== 'string' || !record.id) continue;
    factors.push({
      id: record.id,
      factorType: typeof record.factor_type === 'string' ? record.factor_type : '',
      status: record.status === 'verified' ? 'verified' : 'unverified',
      friendlyName: typeof record.friendly_name === 'string' && record.friendly_name
        ? record.friendly_name
        : 'تطبيق المصادقة',
      createdAt: typeof record.created_at === 'string' ? record.created_at : '',
    });
  }
  return factors;
}

/** قراءة حالة MFA من Supabase لهوية محددة (بلا قرار — القرار في resolveMfaGate). */
export async function fetchSupabaseMfaGate(
  client: MfaGateAuthClient,
  userId: string,
  signal: AbortSignal,
): Promise<MfaGateEvaluation> {
  try {
    // الجلسة قبل القراءات: يجب أن تكون جلسة الحساب المطلوب نفسه.
    const before = await client.auth.getSession();
    if (signal.aborted || before.error) return unavailable();
    const beforeId = before.data?.session?.user?.id;
    if (!beforeId || beforeId !== userId) return unavailable();

    const [levelResult, factorsResult, userResult] = await Promise.all([
      client.auth.mfa.getAuthenticatorAssuranceLevel(),
      client.auth.mfa.listFactors(),
      client.auth.getUser(),
    ]);
    // أُلغيت العملية (تبدّل حساب أو خروج أو unmount): لا قرار من بيانات قد تكون
    // لحساب آخر (الحرس النهائي في الجيل، والإلغاء يوقف العمل الزائد هنا).
    if (signal.aborted) return unavailable();
    if (levelResult.error || factorsResult.error || userResult.error) return unavailable();

    // المستخدم المسترجع يجب أن يوجد وأن يكون هوية الحساب المطلوبة.
    const user = userResult.data?.user;
    if (!user || user.id !== userId) return unavailable();

    // الجلسة بعد القراءات: تبديل الجلسة أثناء الطلب يعني قراءات غير متحقق منها.
    const after = await client.auth.getSession();
    if (signal.aborted || after.error) return unavailable();
    const afterId = after.data?.session?.user?.id;
    if (!afterId || afterId !== userId) return unavailable();

    const current = levelResult.data?.currentLevel;
    const level: AssuranceLevel = current === 'aal2' ? 'aal2' : current === 'aal1' ? 'aal1' : 'unknown';
    const appMetadata = user.app_metadata as { mfa_enabled?: unknown } | undefined;
    const enabled = appMetadata?.mfa_enabled === true;
    const factors = mapFactors(factorsResult.data);

    // aal2 لا توجد بلا عامل مؤكد: بلا تطابق بين القراءات لا تُمنح allowed.
    if (level === 'aal2' && !factors.some(factor => factor.status === 'verified')) {
      return unavailable();
    }

    return { ok: true, enabled, level, factors };
  } catch {
    return unavailable();
  }
}

/** يبني قارئ البوابة: بلا إعداد Supabase يبقى السلوك السابق (allowed بلا شبكة). */
export function createSupabaseMfaGateFetcher(
  client: MfaGateAuthClient,
  isConfigured: () => boolean = () => true,
): MfaGateFetch {
  return (userId, signal) => {
    if (!isConfigured()) {
      return Promise.resolve({ ok: true, enabled: false, level: 'unknown', factors: [] });
    }
    return fetchSupabaseMfaGate(client, userId, signal);
  };
}
