/**
 * مخزن رصيد المحفظة الحيّ — القارئ الحقيقي من Supabase وحده (`user_wallets`).
 *
 * - قارئ واحد مشترك: كل موضع يعرض الرصيد (نافذة وسم الشعبية والإعدادات) يقرأ
 *   من هذا المخزن، فلا قراءة لكل موضع ولا قيمة محلية.
 * - `setWalletBalanceUser` يربط المخزن بالمستخدم الحالي، وتبديل الحساب أو
 *   الخروج (معرّف فارغ) يُفرّغ الرصيد المعروض فوراً ويرفع جيل القراءة، فلا
 *   يبقى رصيد حساب سابق ظاهراً ولا تُقبل قراءته المتأخرة.
 * - `refreshWalletBalance(userId)` يربط الهوية **قبل** القراءة، ولا يبدأ قراءة
 *   بلا هوية: زر «اكسب مجاناً» في الإعدادات يُحدّث رصيد المستخدم الحالي ولو
 *   لم تُفتح نافذة الشعبية أبداً.
 */
import { fetchMyWalletBalancesForDisplay } from '@/lib/gifts';

import {
  createWalletBalanceLive,
  type WalletBalanceRefresh,
  type WalletBalanceStore,
} from './walletBalanceStore';

const live = createWalletBalanceLive((userId) =>
  fetchMyWalletBalancesForDisplay(userId),
);

/** المخزن المشترك نفسه: مرجعه ثابت لكل المستمعين. */
export const walletBalanceStore: WalletBalanceStore = live.store;

/** يربط المخزن بالمستخدم الحالي؛ تغيّر الحساب يُفرّغ الرصيد المعروض. */
export function setWalletBalanceUser(userId: string): void {
  live.setUser(userId);
}

/**
 * قراءة رصيد واحدة مشتركة، مربوطة بالمستخدم المُمرَّر قبلها (إن مُرّر):
 * فشلها لا يعرض صفراً ولا يمسّ المعروض، ونتيجة حساب سابق تُسقطها القراءة.
 */
export function refreshWalletBalance(userId?: string): Promise<WalletBalanceRefresh> {
  return live.refresh(userId);
}
