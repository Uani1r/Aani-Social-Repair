import { useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';

import { createAdRewardPressController } from '@/lib/adRewardUi';
import { earnAdReward } from '@/lib/adRewards';

type EarnFreeAdButtonProps = {
  /** معرّف المستخدم الحالي: الهوية من الجلسة هنا، لا من رد الإعلان. */
  currentUserId: string;
};

/**
 * يختار مسار المكافأة بحسب المنصة:
 *
 * - التطبيق (Android/iOS): `earnAdReward` كما هو (AdMob أصلي + SSV)، بلا تغيير.
 * - المتصفح: `earnWebAdReward` (جلسة خادمية ثم GAM Rewarded Web ثم SSV)،
 *   ويُستورد عند الطلب فقط حتى لا تُحمَّل مكتبة ويب داخل التطبيق.
 *
 * في الحالتين لا يمنح العميل شيئاً: النجاح لا يأتي إلا من صف مطالبة خادمي
 * مؤكَّد بعد تحقق SSV.
 */
export default function EarnFreeAdButton({ currentUserId }: EarnFreeAdButtonProps) {
  const [busy, setBusy] = useState(false);
  const controller = useMemo(
    () =>
      createAdRewardPressController({
        earn: async () => {
          if (Capacitor.isNativePlatform()) {
            return earnAdReward({ userId: currentUserId });
          }
          const { earnWebAdReward } = await import('@/lib/ads/webRewarded');
          return earnWebAdReward();
        },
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
