/**
 * منطق زر «اكسب مجاناً» في الإعدادات — نقي بلا شبكة وبلا قاعدة (قابل للاختبار).
 *
 * - الضغط يبدأ نداءً واحداً فقط؛ أي ضغط أثناء التنفيذ يُهمل، فلا إعلان ثانٍ ولا
 *   طلب مكافأة متزامن.
 * - لا نجاح محلي: لا تُعاد نبرة `success` ولا قيمة مكافأة إلا لنتيجة `success`
 *   التي لا يعيدها المسار إلا بعد تأكيد خادمي (`aani_ad_reward_claims`).
 * - إلغاء المشاهدة أو فشل التحقق أو فشل الشبكة/المهلة = `reward: null` بلا منح.
 */
import {
  AD_REWARD_MESSAGES,
  describeAdRewardOutcome,
  type AdRewardMessage,
  type AdRewardOutcome,
} from './adRewardRules';
import type { AdRewardPhase } from './adRewards';

/**
 * نص كل مرحلة انتظار في زر «اكسب مجاناً».
 *
 * المرحلة تصف الانتظار الحقيقي وحده (موافقة ← جلسة ← تحميل ← عرض ← تحقق)،
 * ولا تحمل نجاحاً ولا قيمة مكافأة: ذلك لا يأتي إلا بعد تأكيد خادمي.
 */
export const AD_REWARD_PHASE_LABELS: Record<AdRewardPhase, string> = {
  consent: 'جارٍ التحقق من موافقة الإعلانات…',
  session: 'جارٍ إنشاء جلسة المكافأة…',
  loading: 'جارٍ تحميل الإعلان…',
  showing: 'جارٍ عرض الإعلان…',
  verifying: 'جارٍ التحقق من المكافأة بعد المشاهدة…',
};

/** نص المرحلة، أو نص التجهيز العام قبل أول مرحلة (بلا ادعاء تقدم). */
export function adRewardPhaseLabel(phase: AdRewardPhase | null | undefined): string {
  if (!phase) return 'جارٍ تجهيز الإعلان…';
  return AD_REWARD_PHASE_LABELS[phase] ?? 'جارٍ تجهيز الإعلان…';
}

export type AdRewardPressResult = AdRewardMessage & {
  /** 5 فقط عند نتيجة `success` المؤكَّدة خادمياً؛ `null` في كل ما عداها. */
  reward: number | null;
};

/** `null` تعني أن الضغط أُهمل لأن العملية جارية (لا نتيجة ولا منح). */
export type AdRewardPress = () => Promise<AdRewardPressResult | null>;

export type AdRewardPressController = {
  press: AdRewardPress;
  isRunning: () => boolean;
};

export function createAdRewardPressController(input: {
  earn: () => Promise<AdRewardOutcome>;
}): AdRewardPressController {
  let running = false;

  const press: AdRewardPress = async () => {
    // نقرة أثناء التنفيذ: لا نداء ثانٍ ولا طلب مكافأة متزامن.
    if (running) return null;
    running = true;
    try {
      const outcome = await input.earn();
      const view = describeAdRewardOutcome(outcome);
      if (outcome.kind !== 'success') {
        return {
          message: view.message,
          tone: view.tone === 'success' ? 'error' : view.tone,
          reward: null,
        };
      }
      return { message: view.message, tone: 'success', reward: outcome.reward };
    } catch {
      // فشل شبكة أو مهلة غير معالَج داخل المسار: لا منح ولا نص نجاح.
      return {
        message: AD_REWARD_MESSAGES.failed,
        tone: 'error',
        reward: null,
      };
    } finally {
      running = false;
    }
  };

  return { press, isRunning: () => running };
}
