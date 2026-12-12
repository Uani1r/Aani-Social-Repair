import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';

import { adRewardPhaseLabel, createAdRewardPressController } from '@/lib/adRewardUi';
import { earnAdReward, warmUpAdReward, type AdRewardPhase } from '@/lib/adRewards';
import { refreshWalletBalance } from '@/lib/walletBalanceLive';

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
 * مؤكَّد بعد تحقق SSV. والنص أثناء الانتظار يصف المرحلة الحقيقية (موافقة،
 * جلسة، تحميل، عرض، تحقق) لا نجاحاً ولا قيمة.
 *
 * - تجهيز آمن عند التركيب: الموافقة والتهيئة وحدها (بوّاباتهما المشتركة)، بلا
 *   جلسة مكافأة مسبقة، فيكون أول ضغط أسرع ولا تُحتجز الجلسة المفتوحة الواحدة.
 * - بعد النجاح المؤكَّد يُقرأ الرصيد الحقيقي من `user_wallets` عبر المخزن
 *   المشترك، فيُحدَّث في كل موضع يُستخدم فيه هذا الزر (لا callback محلي).
 */
export default function EarnFreeAdButton({ currentUserId }: EarnFreeAdButtonProps) {
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<AdRewardPhase | null>(null);
  const controller = useMemo(
    () =>
      createAdRewardPressController({
        earn: async () => {
          if (Capacitor.isNativePlatform()) {
            return earnAdReward({
              userId: currentUserId,
              onPhase: (next: AdRewardPhase) => setPhase(next),
            });
          }
          const { earnWebAdReward } = await import('@/lib/ads/webRewarded');
          return earnWebAdReward();
        },
      }),
    [currentUserId],
  );

  // تجهيز آمن عند التركيب (أجهزة فقط): موافقة وتهيئة، بلا جلسة مكافأة مسبقة.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void warmUpAdReward();
  }, []);

  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        setPhase(null);
        try {
          const result = await controller.press();
          if (!result) return;
          if (result.tone === 'success') toast.success(result.message);
          else if (result.tone === 'error') toast.error(result.message);
          else toast.info(result.message);
          // الرصيد يُحدَّث بالنتيجة المؤكَّدة وحدها: لا قيمة محلية ولا نجاح وهمي.
          if (typeof result.reward === 'number') {
            await refreshWalletBalance();
          }
        } finally {
          setBusy(false);
          setPhase(null);
        }
      }}
      className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#3A3A3E] bg-[#1A1A1E] px-4 py-3.5 text-sm font-bold text-[#22C55E] transition hover:bg-[#222226] disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span aria-hidden="true">🎬</span>
      <span>{busy ? adRewardPhaseLabel(phase) : 'اكسب مجاناً'}</span>
    </button>
  );
}
