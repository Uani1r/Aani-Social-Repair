import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { createAdRewardPressController } from '@/lib/adRewardUi';
import { earnAdReward } from '@/lib/adRewards';

type EarnFreeAdButtonProps = {
  /** معرّف المستخدم الحالي: الهوية من الجلسة هنا، لا من رد الإعلان. */
  currentUserId: string;
};

/**
 * مدخل «اكسب مجاناً» في الإعدادات (خارج واجهة الشعبية والهدايا).
 *
 * - لا يمنح أي عملات ولا يعرض نجاحاً بنفسه: النجاح يأتي من `earnAdReward`
 *   فقط بعد تأكيد خادمي (`aani_ad_reward_claims`).
 * - ضغطة واحدة أثناء التنفيذ تُقفل الزر ويمنعها المتحكم أيضاً، فلا إعلان ثانٍ
 *   ولا طلب مكافأة متزامن.
 * - رسائل عربية للحالات: التحميل، النجاح، الإلغاء، الفشل، وعدم التوفّر.
 */
export default function EarnFreeAdButton({ currentUserId }: EarnFreeAdButtonProps) {
  const [busy, setBusy] = useState(false);
  const controller = useMemo(
    () =>
      createAdRewardPressController({
        earn: () => earnAdReward({ userId: currentUserId }),
      }),
    [currentUserId],
  );

  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const result = await controller.press();
          if (!result) return;
          if (result.tone === 'success') toast.success(result.message);
          else if (result.tone === 'error') toast.error(result.message);
          else toast.info(result.message);
        } finally {
          setBusy(false);
        }
      }}
      className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#3A3A3E] bg-[#1A1A1E] px-4 py-3.5 text-sm font-bold text-[#22C55E] transition hover:bg-[#222226] disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span aria-hidden="true">🎬</span>
      <span>{busy ? 'جارٍ تجهيز الإعلان…' : 'اكسب مجاناً'}</span>
    </button>
  );
}
