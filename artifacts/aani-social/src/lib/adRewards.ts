/**
 * عميل مكافأة الإعلان — يشغّل إعلان مكافأة أصلياً ويقرأ التأكيد من الخادم.
 *
 * - لا يمنح أي عملات: المنح في `aani_ad_reward_grant` (service_role) بعد
 *   تحقق SSV من Google فقط.
 * - الجلسة (custom_data الموقّع) تأتي من `ad-reward-session`، ولا يأتي
 *   user_id من العميل.
 * - نجاح الواجهة يُعرض فقط بعد قراءة صف مطالبة مؤكَّد بقيمة 5.
 * - إن لم تكن مكتبة AdMob الأصلية مثبّتة في المشروع (لا تبعية npm بعد)،
 *   فالمسار يعيد «غير متوفر» ولا يمنح شيئاً ولا يدّعي مشاهدة إعلان.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

import {
  AD_REWARD_AMOUNT,
  interpretAdRewardClaim,
  parseAdRewardSession,
  waitForConfirmedReward,
  type AdRewardOutcome,
} from '@/lib/adRewardRules';
import { supabase, supabaseConfigured } from '@/lib/supabase';

export const AD_REWARD_SESSION_FUNCTION = 'ad-reward-session';

/** مفتاح التشغيل: يبقى معطلاً ما لم يُفعَّل صراحةً في بيئة البناء. */
export const AD_REWARDS_ENABLED =
  import.meta.env.VITE_AD_REWARDS_ENABLED === 'true';

type RewardedAdOptions = {
  adId: string;
  ssv: { userId: string; customData: string };
};

type AdMobPlugin = {
  prepareRewardVideoAd(options: RewardedAdOptions): Promise<{ adUnitId: string }>;
  showRewardVideoAd(): Promise<{ amount: number; type: string }>;
};

/**
 * الجسر الأصلي الموافق لاسم وحدة AdMob في Capacitor 8.
 * ملاحظة صريحة: هذا تسجيل جسر فقط؛ الحزمة الأصلية `@capacitor-community/admob`
 * غير مثبّتة في package.json بعد (تحتاج `pnpm add` + `npx cap sync`)، لذلك
 * `Capacitor.isPluginAvailable('AdMob')` تعيد false ويُعرض «غير متوفر».
 */
const AdMob = registerPlugin<AdMobPlugin>('AdMob');

/** هل التكامل الأصلي متاح على هذا الجهاز فعلاً؟ */
export function isAdRewardAvailable(): boolean {
  if (!AD_REWARDS_ENABLED) return false;
  if (!Capacitor.isNativePlatform()) return false;
  try {
    return Capacitor.isPluginAvailable('AdMob');
  } catch {
    return false;
  }
}

async function requestSession(): Promise<ReturnType<typeof parseAdRewardSession>> {
  if (!supabaseConfigured) return null;
  try {
    const { data, error } = await supabase.functions.invoke(
      AD_REWARD_SESSION_FUNCTION,
      { body: {} },
    );
    if (error) return null;
    return parseAdRewardSession(data);
  } catch {
    return null;
  }
}

/** قراءة صف المطالبة لهذه الجلسة (RLS: صاحب الصف وحده). */
async function readClaim(sessionId: string): Promise<AdRewardOutcome> {
  if (!supabaseConfigured) return { kind: 'pending' };
  const { data, error } = await supabase
    .from('aani_ad_reward_claims')
    .select('status, reward_amount')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (error || !data) return { kind: 'pending' };
  return interpretAdRewardClaim(data);
}

const wait = (ms: number) => new Promise<void>((resolve) => {
  setTimeout(resolve, ms);
});

/**
 * المسار الكامل لزر «اكسب مجاناً».
 * لا يغيّر أي رصيد في العميل، ولا يعرض نجاحاً قبل تأكيد الخادم.
 */
export async function earnAdReward(input: {
  userId: string;
}): Promise<AdRewardOutcome> {
  if (!input.userId) return { kind: 'unauthenticated' };
  if (!AD_REWARDS_ENABLED) return { kind: 'disabled' };
  if (!isAdRewardAvailable()) return { kind: 'unavailable' };

  const session = await requestSession();
  if (!session) return { kind: 'unavailable' };

  try {
    await AdMob.prepareRewardVideoAd({
      adId: session.adUnitId,
      ssv: { userId: input.userId, customData: session.customData },
    });
    const reward = await AdMob.showRewardVideoAd();
    // callback العميل لا يمنح: يُقبل فقط كإشارة لمحاولة قراءة التأكيد.
    if (Number(reward?.amount) !== AD_REWARD_AMOUNT) {
      return { kind: 'dismissed' };
    }
  } catch {
    return { kind: 'failed' };
  }

  return await waitForConfirmedReward({
    read: () => readClaim(session.sessionId),
    wait,
    attempts: 14,
    intervalMs: 1500,
  });
}
