/**
 * رصيد المحفظة الحقيقي في الواجهة — من المخزن المشترك وحده.
 *
 * - قراءة واحدة عند التركيب وعند تبديل الحساب: لا قراءة عند كل رسم.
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
    if (!currentUserId) return;
    setWalletBalanceUser(currentUserId);
    void refreshWalletBalance();
  }, [currentUserId]);

  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
