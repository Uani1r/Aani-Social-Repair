/**
 * رصيد المحفظة الحقيقي في الواجهة — من المخزن المشترك وحده.
 *
 * - قراءة واحدة عند التركيب وعند تبديل الحساب: لا قراءة عند كل رسم.
 * - الهوية تُربط قبل القراءة نفسها (`refreshWalletBalance(currentUserId)`)،
 *   فتغيُّر الحساب يُفرّغ المعروض ولا تُقبل نتيجة حساب سابق.
 * - معرّف فارغ (تسجيل الخروج أو أثناء تبديل الجلسة) يمسح المخزن ويُبطل
 *   قراءات الحساب السابق، فلا يبقى رصيد حساب خرج ظاهراً.
 * - لا قيمة محلية ولا صفر عند الفشل: المخزن يُبقي آخر رصيد ناجح أو null.
 * - التحديث بعد تأكيد المكافأة يقع من زر «اكسب مجاناً» نفسه (أي موضع)، فيصل
 *   إلى كل مستمع لهذا الخطّاف بلا نافذة تُغلق وتُفتح.
 */
import { useEffect, useSyncExternalStore } from 'react';

import type { WalletBalances } from '@/lib/walletBalances';
import { refreshWalletBalance, setWalletBalanceUser, walletBalanceStore } from '@/lib/walletBalanceLive';

const subscribe = (listener: () => void) => walletBalanceStore.subscribe(listener);
const snapshot = (): WalletBalances | null => walletBalanceStore.snapshot();
const serverSnapshot = (): WalletBalances | null => null;

export function useWalletBalance(currentUserId: string): WalletBalances | null {
  useEffect(() => {
    // الخروج أو تبديل الجلسة: لا هوية = لا رصيد معروض ولا قراءة.
    if (!currentUserId) {
      setWalletBalanceUser('');
      return;
    }
    void refreshWalletBalance(currentUserId);
  }, [currentUserId]);

  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
