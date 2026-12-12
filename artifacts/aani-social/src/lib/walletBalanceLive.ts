/**
 * مخزن رصيد المحفظة الحيّ — القارئ الحقيقي من Supabase وحده (`user_wallets`).
 *
 * - قارئ واحد مشترك: كل موضع يعرض الرصيد (نافذة وسم الشعبية وغيره) يقرأ من
 *   هذا المخزن، فلا قراءة لكل موضع ولا قيمة محلية.
 * - `setWalletBalanceUser` يربط المخزن بالمستخدم الحالي، وتبديل الحساب يُفرّغ
 *   الرصيد المعروض فوراً (لا رصيد حساب آخر يُعرض لحساب جديد).
 * - `refreshWalletBalance` قراءة واحدة مشتركة، تُستدعى عند فتح النافذة وبعد
 *   تأكيد المكافأة الخادمي من أي موضع يُستخدم فيه زر «اكسب مجاناً».
 */
import { fetchMyWalletBalancesForDisplay } from '@/lib/gifts';

import {
  createWalletBalanceStore,
  type WalletBalanceRefresh,
  type WalletBalanceStore,
} from './walletBalanceStore';

let currentUserId = '';

const store = createWalletBalanceStore(async () => {
  if (!currentUserId) return null;
  return fetchMyWalletBalancesForDisplay(currentUserId);
});

/** المخزن المشترك نفسه: مرجعه ثابت لكل المستمعين. */
export const walletBalanceStore: WalletBalanceStore = store;

/** يربط المخزن بالمستخدم الحالي؛ تغيّر الحساب يُفرّغ الرصيد المعروض. */
export function setWalletBalanceUser(userId: string): void {
  const next = typeof userId === 'string' ? userId.trim() : '';
  if (next === currentUserId) return;
  currentUserId = next;
  store.reset();
}

/** قراءة رصيد واحدة مشتركة؛ فشلها لا يعرض صفراً ولا يمسّ المعروض. */
export function refreshWalletBalance(): Promise<WalletBalanceRefresh> {
  return store.refresh();
}
