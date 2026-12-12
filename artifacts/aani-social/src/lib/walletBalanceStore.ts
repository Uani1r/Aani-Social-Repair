/**
 * مخزن رصيد المحفظة — مصدر واحد لعرض الرصيد في كل موضع، نقي بلا شبكة.
 *
 * - الرصيد الحقيقي من `user_wallets` (free + legacy + paid = balance) عبر قارئ
 *   يُحقن، فلا يقرأ هذا الملف قاعدة ولا يكتب فيها.
 * - `snapshot()` آخر قراءة **ناجحة**؛ `null` قبلها. فشل القراءة لا يجعل الرصيد
 *   صفراً: يبقى `null` (أو آخر قيمة ناجحة) فلا يُعرض رقم وهمي.
 * - `refresh()` واحد في المرة: كل الطلبات المتزامنة تتشارك قراءة واحدة، فلا
 *   قراءات مكررة عند فتح النافذة ومنح المكافأة معاً.
 * - **جيل الحساب**: `reset()` (أو تبديل المستخدم عبر `setUser`) يرفع الجيل،
 *   فقراءة بدأت قبله لا تكتب `snapshot` ولا تمسح `pending` الخاص بالقراءة
 *   الأحدث، ولو وصلت نتيجتها متأخرة. فلا يظهر رصيد حساب سابق في حساب جديد.
 * - الرصيد يُحدَّث بعد تأكيد المكافأة من الخادم وحده (قراءة جديدة)، لا بقيمة
 *   يحسبها العميل.
 */
import type { WalletBalances } from './walletBalances';

export type WalletBalanceReader = () => Promise<WalletBalances | null>;

export type WalletBalanceRefresh =
  | { ok: true; wallet: WalletBalances }
  /**
   * فشل القراءة: الرصيد المعروض يبقى ما كان (أو null)، ولا يصير صفراً.
   * `stale` تعني قراءة بدأت قبل `reset`/تبديل الحساب فأُلغيت نتيجتها.
   */
  | { ok: false; wallet: WalletBalances | null; stale?: true };

export interface WalletBalanceStore {
  /** آخر رصيد مقروء بنجاح، أو null قبل أي قراءة ناجحة. */
  snapshot(): WalletBalances | null;
  /** يُشترك في تغيّر الرصيد المقروء؛ يعيد دالة إلغاء الاشتراك. */
  subscribe(listener: () => void): () => void;
  /** قراءة واحدة مشتركة لكل الطلبات المتزامنة؛ الفشل لا يمسّ المعروض. */
  refresh(): Promise<WalletBalanceRefresh>;
  /** يُفرّغ الرصيد المعروض ويرفع الجيل (تبديل الحساب أو اختبار) بلا قراءة. */
  reset(): void;
}

/** طلب قراءة واحد مع رمزه: رمز الطلب يمنع `finally` قديماً من مسح طلب أحدث. */
type WalletBalanceRequest = {
  token: object;
  promise: Promise<WalletBalanceRefresh>;
};

/** مخزن ربطه بحساب واحد: الهوية تُضبط قبل أي قراءة، وتغيُّرها يُلغي القديم. */
export interface WalletBalanceLive {
  /** المخزن نفسه: مرجعه ثابت لكل المستمعين. */
  store: WalletBalanceStore;
  /** يربط المخزن بالمستخدم الحالي؛ تغيّر الحساب يُفرّغ المعروض ويرفع الجيل. */
  setUser(userId: string): void;
  /** يربط المستخدم (إن مُرّر) ثم يقرأ: الهوية قبل أي قراءة، ولو لم تُفتح نافذة. */
  refresh(userId?: string): Promise<WalletBalanceRefresh>;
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
  let pending: WalletBalanceRequest | null = null;
  /** جيل الحساب: كل `reset` يرفعه، فقراءة بدأت قبله تخصّ حساباً سابقاً. */
  let generation = 0;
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
      // قراءة جارية للجيل الحالي: كل الطلبات المتزامنة تتشاركها.
      if (pending) return pending.promise;
      // الجيل يُقرأ قبل بدء القراءة: تبديل الحساب أثناءها يُبطل نتيجتها.
      const startedAt = generation;
      const token = {};
      const promise = (async (): Promise<WalletBalanceRefresh> => {
        let wallet: WalletBalances | null = null;
        try {
          wallet = await read();
        } catch {
          wallet = null;
        }
        // قراءة بدأت قبل reset/تبديل الحساب: لا snapshot ولا pending يمسّان.
        if (startedAt !== generation) {
          return { ok: false, wallet: snapshot, stale: true };
        }
        // فشل القراءة: لا صفر ولا مسّ بالرصيد المعروض.
        if (!wallet) return { ok: false, wallet: snapshot };
        const changed = !sameWalletBalances(snapshot, wallet);
        snapshot = wallet;
        if (changed) notify();
        return { ok: true, wallet };
      })().finally(() => {
        // finally لقراءة قديمة لا يمسح مرجع طلب أحدث بدأ بعد تبديل الحساب.
        if (pending?.token === token) pending = null;
      });
      pending = { token, promise };
      return promise;
    },
    reset() {
      const had = snapshot !== null;
      // جيل جديد: كل قراءة سابقة أُلغيت نتيجتها، وطلبُها المعلّق لا يُشارَك.
      generation += 1;
      snapshot = null;
      pending = null;
      if (had) notify();
    },
  };
}

/**
 * مخزن حيّ مربوط بمستخدم واحد: `refresh(userId)` يربط الهوية **قبل** القراءة.
 *
 * السبب: زر «اكسب مجاناً» يُستخدم في أكثر من موضع (نافذة وسم الشعبية،
 * الإعدادات)، وكان تحديث الرصيد يعتمد على نافذة ربطت المستخدم سابقاً. هنا
 * الربط جزء من القراءة نفسها، فحساب المستخدم الحالي يُحدَّث ولو لم تُفتح نافذة.
 *
 * - معرّف فارغ (تسجيل الخروج أو أثناء تبديل الجلسة) يعني **لا حساب**: يُمسح
 *   المعروض، ويُرفع الجيل فتُسقط قراءة الحساب السابق، ولا تبدأ قراءة بلا هوية.
 */
export function createWalletBalanceLive(
  readUser: (userId: string) => Promise<WalletBalances | null>,
): WalletBalanceLive {
  let currentUserId = '';
  const store = createWalletBalanceStore(async () => {
    // الهوية تُقرأ لحظة القراءة، ونتيجة أي جيل سابق يُسقطها المخزن.
    const userId = currentUserId;
    if (!userId) return null;
    return readUser(userId);
  });

  const setUser = (userId: string): void => {
    const next = typeof userId === 'string' ? userId.trim() : '';
    if (next === currentUserId) return;
    currentUserId = next;
    // تبديل الحساب أو الخروج: جيل جديد يُفرّغ المعروض ويُسقط قراءة الحساب السابق.
    store.reset();
  };

  return {
    store,
    setUser,
    refresh(userId?: string) {
      // الربط قبل القراءة: لا يعتمد الرصيد على نافذة ربطته سابقاً، والمُمرَّر
      // الفارغ يُفرّغ المعروض (لا يبقى رصيد حساب خرج).
      if (typeof userId === 'string') setUser(userId);
      // لا قراءة بلا هوية مستخدم صحيحة: لا طلب ولا قيمة، والمعروض يبقى فارغاً.
      if (!currentUserId) {
        return Promise.resolve({ ok: false, wallet: store.snapshot() });
      }
      return store.refresh();
    },
  };
}
