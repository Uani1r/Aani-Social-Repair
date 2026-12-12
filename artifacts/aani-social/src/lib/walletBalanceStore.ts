/**
 * مخزن رصيد المحفظة — مصدر واحد لعرض الرصيد في كل موضع، نقي بلا شبكة.
 *
 * - الرصيد الحقيقي من `user_wallets` (free + legacy + paid = balance) عبر قارئ
 *   يُحقن، فلا يقرأ هذا الملف قاعدة ولا يكتب فيها.
 * - `snapshot()` آخر قراءة **ناجحة**؛ `null` قبلها. فشل القراءة لا يجعل الرصيد
 *   صفراً: يبقى `null` (أو آخر قيمة ناجحة) فلا يُعرض رقم وهمي.
 * - `refresh()` واحد في المرة: كل الطلبات المتزامنة تتشارك قراءة واحدة، فلا
 *   قراءات مكررة عند فتح النافذة ومنح المكافأة معاً.
 * - الرصيد يُحدَّث بعد تأكيد المكافأة من الخادم وحده (قراءة جديدة)، لا بقيمة
 *   يحسبها العميل.
 */
import type { WalletBalances } from './walletBalances';

export type WalletBalanceReader = () => Promise<WalletBalances | null>;

export type WalletBalanceRefresh =
  | { ok: true; wallet: WalletBalances }
  /** فشل القراءة: الرصيد المعروض يبقى ما كان (أو null)، ولا يصير صفراً. */
  | { ok: false; wallet: WalletBalances | null };

export interface WalletBalanceStore {
  /** آخر رصيد مقروء بنجاح، أو null قبل أي قراءة ناجحة. */
  snapshot(): WalletBalances | null;
  /** يُشترك في تغيّر الرصيد المقروء؛ يعيد دالة إلغاء الاشتراك. */
  subscribe(listener: () => void): () => void;
  /** قراءة واحدة مشتركة لكل الطلبات المتزامنة؛ الفشل لا يمسّ المعروض. */
  refresh(): Promise<WalletBalanceRefresh>;
  /** يُفرّغ الرصيد المعروض (تبديل الحساب أو اختبار) بلا قراءة. */
  reset(): void;
}

/** هل الرصدان متطابقان؟ (لا إبلاغ عند قراءة مطابقة). */
export function sameWalletBalances(
  left: WalletBalances | null,
  right: WalletBalances | null,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return left.free_balance === right.free_balance
    && left.legacy_balance === right.legacy_balance
    && left.paid_balance === right.paid_balance
    && left.balance === right.balance;
}

/**
 * نص الرصيد المعروض بجانب زر الشحن: الإجمالي الحقيقي، أو «—» قبل القراءة
 * وبعد فشلها. لا يُعرض «0» إلا إذا كان الرصيد الحقيقي صفراً فعلاً.
 */
export function walletBalanceLabel(wallet: WalletBalances | null): string {
  if (!wallet) return '—';
  return wallet.balance.toLocaleString('en-US');
}

/** تفصيل المصادر (مجاني/قديم/مدفوع) لعنوان الرصيد، أو '' قبل القراءة. */
export function walletBalanceBreakdown(wallet: WalletBalances | null): string {
  if (!wallet) return '';
  const amount = (value: number) => value.toLocaleString('en-US');
  return `مجاني ${amount(wallet.free_balance)} · قديم ${amount(wallet.legacy_balance)} · مدفوع ${amount(wallet.paid_balance)}`;
}

export function createWalletBalanceStore(
  read: WalletBalanceReader,
): WalletBalanceStore {
  let snapshot: WalletBalances | null = null;
  let pending: Promise<WalletBalanceRefresh> | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // فشل مستمع لا يمنع بقية المستمعين من قراءة الرصيد الجديد.
      }
    }
  };

  return {
    snapshot() {
      return snapshot;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh() {
      // قراءة جارية: كل الطلبات المتزامنة تتشاركها (لا قراءتان للرصيد نفسه).
      if (pending) return pending;
      pending = (async (): Promise<WalletBalanceRefresh> => {
        let wallet: WalletBalances | null = null;
        try {
          wallet = await read();
        } catch {
          wallet = null;
        }
        // فشل القراءة: لا صفر ولا مسّ بالرصيد المعروض.
        if (!wallet) return { ok: false, wallet: snapshot };
        const changed = !sameWalletBalances(snapshot, wallet);
        snapshot = wallet;
        if (changed) notify();
        return { ok: true, wallet };
      })().finally(() => {
        pending = null;
      });
      return pending;
    },
    reset() {
      const had = snapshot !== null;
      snapshot = null;
      pending = null;
      if (had) notify();
    },
  };
}
