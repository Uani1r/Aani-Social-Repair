/**
 * ربط مكافأة الويب بجلسة الخادم وSSV — القرار كله خادمي.
 *
 * - الجلسة تُنشأ من `ad-reward-session` قبل أي عرض، ومعرّفها الموقّع
 *   (`custom_data`) يُمرَّر إلى طلب GAM؛ SSV في الخادم يتحقق منه.
 * - `rewardedSlotGranted` حدث متصفح لا دليل استحقاق: لا يُمنح شيء من العميل.
 * - النجاح يُعرض فقط بعد قراءة صف مطالبة `granted` بقيمة 5 (RLS لصاحبه).
 * - الإغلاق دون مكافأة والمهلة وفشل الشبكة والجلسة المنتهية: لا منح.
 * - لا يمسّ Wallet ولا سياسة المكافأة ولا ترتيب الأرصدة: المنح في
 *   `ad-reward-ssv` بعد تحقق التوقيع فقط.
 */

import {
  AD_REWARD_SESSION_FUNCTION,
  adRewardPlatformHeaders,
  interpretAdRewardClaim,
  parseAdRewardSession,
  waitForConfirmedReward,
  type AdRewardOutcome,
  type AdRewardSession,
} from '@/lib/adRewardRules';
import { isWebRewardedConfigured, showWebRewarded } from './providerWeb';
import { supabase, supabaseConfigured } from '@/lib/supabase';

/**
 * مفتاح المكافأة من بيئة البناء — يُقرأ دفاعياً لأن `import.meta.env` غير
 * موجود في تشغيل Node (الاختبارات)، فيصير المفتاح مغلقاً بدل أن يرمي.
 */
function readWebRewardEnabled(): boolean {
  try {
    const env = (import.meta as { env?: Record<string, unknown> }).env;
    return env?.VITE_AD_REWARDS_ENABLED === 'true';
  } catch {
    return false;
  }
}

/** إشارة الويب مكتملة فقط بمفتاح المكافأة العادي (لا وحدة تطبيق هنا). */
export const WEB_REWARD_ENABLED = readWebRewardEnabled();

/**
 * نتيجة أحداث GAM كما تصل من المزوّد. `granted` منح المتصفح وحده، ولا يُعدّ
 * دليل استحقاق: المكافأة تُقرأ من صف المطالبة الخادمي بعدها.
 */
export type WebRewardedShowResult =
  | { status: 'granted' }
  | { status: 'closed' }
  | { status: 'none'; reason: string };

export interface WebRewardedShowInput {
  /** `custom_data` الموقّع من الجلسة الخادمية: SSV يتحقق منه ويمنح. */
  customData: string;
  /** قرار الواجهة عند `rewardedSlotReady`؛ true → عرض الإعلان. */
  onReady: () => boolean;
  signal?: AbortSignal;
}

export interface WebRewardDeps {
  /** مفتاح المكافأة (خادمي/عميل) — تعطيله يعيد `disabled`. */
  enabled: boolean;
  /** وحدة مكافأة الويب مضبوطة (شبكة + وحدة)؛ غيابها يعيد `unavailable`. */
  available: boolean;
  /** إنشاء جلسة الخادم — يجب أن يسبق أي عرض. */
  createSession: () => Promise<AdRewardSession | null>;
  /** عرض إعلان GAM المكافأة (out-of-page REWARDED) بالجلسة الموقّعة. */
  showRewarded: (input: WebRewardedShowInput) => Promise<WebRewardedShowResult>;
  /** قراءة صف المطالبة الخادمي لهذه الجلسة (RLS لصاحبها). */
  readClaim: (sessionId: string) => Promise<AdRewardOutcome>;
  wait: (ms: number) => Promise<void>;
  attempts?: number;
  intervalMs?: number;
  /** إلغاء المسار (مغادرة الشاشة): لا عرض ولا منح. */
  signal?: AbortSignal;
}

/**
 * مسار مكافأة الويب: جلسة خادم ← عرض GAM ← انتظار تأكيد SSV.
 *
 * الجلسة أولاً (fail-closed): بلا جلسة لا عرض، وبلا صف مطالبة مؤكَّد لا نجاح.
 * حدث المنح في المتصفح لا يُنشئ مطالبة ولا يزيد شيئاً؛ والقراءة المتكررة
 * تنتهي بـ`pending` (بلا منح) إن لم يصل تأكيد الخادم في المهلة.
 */
export async function earnWebReward(deps: WebRewardDeps): Promise<AdRewardOutcome> {
  if (!deps.enabled) return { kind: 'disabled' };
  if (!deps.available) return { kind: 'unavailable' };
  // إلغاء قبل الجلسة: لا طلب خادم ولا عرض.
  if (deps.signal?.aborted) return { kind: 'dismissed' };

  // الجلسة قبل أي عرض: بلا جلسة موقّعة لا SSV ولا منح.
  const session = await deps.createSession();
  if (!session) return { kind: 'unavailable' };
  // إلغاء بين الجلسة والعرض: لا إعلان، والحجز يُحرَّر في الخادم بانتهائه.
  if (deps.signal?.aborted) return { kind: 'dismissed' };

  const shown = await deps.showRewarded({
    // الجلسة الموقّعة وحدها تُمرَّر: SSV في الخادم يتحقق منها ويقرر المنح.
    customData: session.customData,
    // لا عرض إن أُلغي المسار بين الجلسة وجهوزية الإعلان.
    onReady: () => deps.signal?.aborted !== true,
    signal: deps.signal,
  });
  if (shown.status === 'none') {
    // إلغاء المستخدم ليس فشلاً، وأي سبب آخر (شبكة/مهلة/لا مخزون) فشل بلا منح.
    return shown.reason === 'cancelled'
      ? { kind: 'dismissed' }
      : { kind: 'failed' };
  }
  // إغلاق دون منح في المتصفح: الإغلاق ليس دليلاً على عدم الاستحقاق.
  // `rewardedSlotClosed` قد يصل قبل `rewardedSlotGranted` أو قبل تأكيد SSV في
  // الخادم، فلا يُحكم بـdismissed قبل تحقق محدود من صف المطالبة (بمهلة ومحاولات
  // محدودة، ويحترم الإلغاء). لا منح محلي في أي حال: النجاح يبقى من الصف.
  if (shown.status === 'closed') {
    if (deps.signal?.aborted) return { kind: 'dismissed' };
    const aborted = () => deps.signal?.aborted === true;
    const outcome = await waitForConfirmedReward({
      // إلغاء المسار يوقف الانتظار: لا قراءة شبكة بعد مغادرة الشاشة.
      read: async () => (aborted() ? { kind: 'pending' } : deps.readClaim(session.sessionId)),
      wait: async (ms) => {
        if (aborted()) return;
        await deps.wait(ms);
      },
      attempts: deps.attempts ?? 14,
      intervalMs: deps.intervalMs ?? 1500,
    });
    // إلغاء صار بعد إغلاق الإعلان: لا نجاح ولا منح، والنتيجة بلا تأكيد.
    if (aborted() && outcome.kind !== 'success') return { kind: 'dismissed' };
    // بلا صف مؤكَّد بعد المحاولات: `pending` (لا منح) وليس dismissal نهائياً.
    return outcome;
  }

  // حدث `rewardedSlotGranted` ليس دليلاً: النجاح من صف المطالبة وحده.
  return waitForConfirmedReward({
    read: () => deps.readClaim(session.sessionId),
    wait: deps.wait,
    attempts: deps.attempts ?? 14,
    intervalMs: deps.intervalMs ?? 1500,
  });
}

/** جلسة مكافأة ويب من الخادم (بلا user_id من العميل، وبمنصة web صريحة). */
export async function createWebRewardSession(): Promise<AdRewardSession | null> {
  if (!supabaseConfigured) return null;
  // Safari على iPhone يحمل User-Agent يشبه تطبيق iOS، فالمنصة تُرسل صريحة:
  // المتصفح يعلن web، والخادم يرفض أي تعارض مع الترويسة.
  const headers = adRewardPlatformHeaders('web');
  if (!headers) return null;
  try {
    const { data, error } = await supabase.functions.invoke(
      AD_REWARD_SESSION_FUNCTION,
      { body: {}, headers },
    );
    if (error) return null;
    return parseAdRewardSession(data);
  } catch {
    return null;
  }
}

/** قراءة صف المطالبة لهذه الجلسة (RLS: صاحب الصف وحده). */
export async function readWebRewardClaim(
  sessionId: string,
): Promise<AdRewardOutcome> {
  if (!supabaseConfigured) return { kind: 'pending' };
  try {
    const { data, error } = await supabase
      .from('aani_ad_reward_claims')
      .select('status, reward_amount')
      .eq('session_id', sessionId)
      .maybeSingle();
    if (error) return { kind: 'pending' };
    return interpretAdRewardClaim(data);
  } catch {
    return { kind: 'pending' };
  }
}

/** المسار الإنتاجي للويب: نفس القواعد بلا تكرار منطق. */
export function earnWebAdReward(signal?: AbortSignal): Promise<AdRewardOutcome> {
  const configured = isWebRewardedConfigured();
  return earnWebReward({
    enabled: WEB_REWARD_ENABLED,
    available: configured,
    createSession: createWebRewardSession,
    showRewarded: (input) =>
      showWebRewarded({
        onReady: input.onReady,
        customData: input.customData,
        signal: input.signal,
      }),
    readClaim: readWebRewardClaim,
    wait: (ms) =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
      }),
    signal,
  });
}
