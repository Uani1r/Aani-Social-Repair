import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';

import { adRewardPhaseLabel, createAdRewardPressController } from '@/lib/adRewardUi';
import { earnAdReward, warmUpAdReward, type AdRewardPhase } from '@/lib/adRewards';
import { refreshWalletBalance, setWalletBalanceUser } from '@/lib/walletBalanceLive';
import { useTranslation } from '@/i18n';

type EarnFreeAdButtonProps = {
  /** معرّف المستخدم الحالي: الهوية من الجلسة هنا، لا من رد الإعلان. */
  currentUserId: string;
  /** تنسيق ممرر (يُستخدم بدلاً من التنسيق الافتراضي عند الحاجة). */
  className?: string;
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
 * - تجهيز آمن عند التركيب: ربط الهوية أولاً، ثم الموافقة والتهيئة وحدها (بوّاباتهما
 *   المشتركة)، بلا جلسة مكافأة مسبقة، فيكون أول ضغط أسرع ولا تُحتجز الجلسة
 *   المفتوحة الواحدة.
 * - بعد النجاح المؤكَّد يُقرأ الرصيد الحقيقي من `user_wallets` عبر المخزن
 *   المشترك **بمعرّف المستخدم الحالي**، فيُحدَّث في كل موضع يُستخدم فيه هذا الزر
 *   (نافذة الشعبية والإعدادات) بلا callback محلي، ولو لم تُفتح نافذة الشعبية.
 */
export default function EarnFreeAdButton({ currentUserId, className }: EarnFreeAdButtonProps) {
  const { t } = useTranslation();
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

  useEffect(() => {
    // الهوية تُربط قبل أي قراءة رصيد، والفارغ (تسجيل الخروج) يمسح المعروض.
    setWalletBalanceUser(currentUserId);
    if (!currentUserId) return;
    // تجهيز آمن عند التركيب (أجهزة فقط): موافقة وتهيئة، بلا جلسة مكافأة مسبقة.
    if (!Capacitor.isNativePlatform()) return;
    void warmUpAdReward();
  }, [currentUserId]);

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
          // الرصيد يُحدَّث بالنتيجة المؤكَّدة وحدها، ولهذا المستخدم نفسه:
          // لا قيمة محلية ولا نجاح وهمي ولا رصيد حساب سابق.
          if (typeof result.reward === 'number') {
            await refreshWalletBalance(currentUserId);
          }
        } finally {
          setBusy(false);
          setPhase(null);
        }
      }}
      className={className ?? 'flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl border border-[#3A3A3E] bg-[#1A1A1E] px-3 py-3 text-[13px] font-bold text-[#22C55E] transition hover:bg-[#222226] disabled:cursor-not-allowed disabled:opacity-60'}
    >
      <span aria-hidden="true">🎬</span>
      <span className="whitespace-nowrap">{busy ? adRewardPhaseLabel(phase) : t('ui.earnFree')}</span>
    </button>
  );
}
