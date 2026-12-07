/**
 * حساب أرصدة محفظة آني — وحدة نقية مستقلة (المرحلة 1).
 *
 * لا تقرأ ولا تكتب أي شيء، ولا تتصل بـSupabase أو Render أو أي خدمة: كل
 * الدوال هنا رياضيات على كائن الأرصدة تعيد نتيجة جديدة ولا تعدّل المدخلات.
 *
 * المصادر الثلاثة مرتبة ترتيباً إلزامياً عند الخصم:
 *   free_balance ثم legacy_balance ثم paid_balance.
 * والعملة وحدات صحيحة: لا كسور ولا قيم سالبة ولا NaN/Infinity.
 */

/** مصادر الأرصدة الثلاثة، بالترتيب الإلزامي للخصم. */
export type WalletBalanceSource = 'free_balance' | 'legacy_balance' | 'paid_balance';

/** ترتيب الخصم الإلزامي: المجاني ثم القديم ثم المدفوع (مجمّد وقت التشغيل). */
export const WALLET_DEDUCTION_ORDER: readonly WalletBalanceSource[] = Object.freeze([
  'free_balance',
  'legacy_balance',
  'paid_balance',
]);

/** كائن أرصدة المحفظة: المصادر الثلاثة والإجمالي المخزّن. */
export type WalletBalances = {
  readonly free_balance: number;
  readonly legacy_balance: number;
  readonly paid_balance: number;
  readonly balance: number;
};

/** أسباب الرفض الصريحة (لا تصحيح بالتخمين). */
export type WalletBalanceError =
  | 'invalid_balance'
  | 'negative_balance'
  | 'fractional_balance'
  | 'invalid_price'
  | 'balance_mismatch'
  | 'insufficient_balance';

export type WalletTotalResult =
  | { readonly ok: true; readonly total: number }
  | { readonly ok: false; readonly error: WalletBalanceError };

/** مقدار الخصم من كل مصدر والأرصدة المتبقية بعد الخصم. */
export type WalletDeduction = {
  readonly wallet: WalletBalances;
  readonly deducted: Readonly<Record<WalletBalanceSource, number>>;
  readonly total_deducted: number;
};

export type WalletDeductionResult =
  | ({ readonly ok: true } & WalletDeduction)
  | { readonly ok: false; readonly error: WalletBalanceError };

/** تحقق داخلي لقيمة رصيد واحدة: آمنة (safe integer) وغير سالبة. */
function validateAmount(value: unknown): WalletBalanceError | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'invalid_balance';
  // الكسور تُرفض وحدها؛ والأعداد الأكبر من MAX_SAFE_INTEGER غير آمنة.
  if (value % 1 !== 0) return 'fractional_balance';
  if (!Number.isSafeInteger(value)) return 'invalid_balance';
  if (value < 0) return 'negative_balance';
  return null;
}

/** تحقق داخلي لسعر الخصم: آمن (safe integer) وموجب (لا صفر ولا سالب). */
function validatePrice(value: unknown): WalletBalanceError | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'invalid_price';
  if (!Number.isSafeInteger(value)) return 'invalid_price';
  if (value <= 0) return 'invalid_price';
  return null;
}

/**
 * حساب إجمالي الأرصدة والتحقق من تطابقه مع `balance`.
 *
 * يُرفض أي مصدر سالب أو كسري أو غير رقمي، ويُرفض إجمالي مخزّن سالب أو كسري،
 * ويُرفض عدم التطابق (`balance ≠ free + legacy + paid`) بدل تصحيحه بالتخمين.
 * لا يعدّل كائن الأرصدة المدخل.
 */
export function walletTotal(wallet: WalletBalances | null | undefined): WalletTotalResult {
  if (!wallet || typeof wallet !== 'object') return { ok: false, error: 'invalid_balance' };

  const amounts: unknown[] = [
    wallet.free_balance,
    wallet.legacy_balance,
    wallet.paid_balance,
    wallet.balance,
  ];
  for (const value of amounts) {
    const error = validateAmount(value);
    if (error) return { ok: false, error };
  }

  const total =
    wallet.free_balance + wallet.legacy_balance + wallet.paid_balance;
  if (total !== wallet.balance) return { ok: false, error: 'balance_mismatch' };

  return { ok: true, total };
}

/**
 * توزيع خصم على الأرصدة بالترتيب الإلزامي:
 * free_balance ثم legacy_balance ثم paid_balance.
 *
 * يُرفض السعر غير الصالح (غير رقمي/كسر/صفر/سالب) وعدم كفاية مجموع الأرصدة،
 * ويُعاد كائن جديد بمقدار الخصم من كل مصدر والأرصدة المتبقية؛ المدخلات لا
 * تتغيّر إطلاقاً.
 */
export function allocateWalletDeduction(
  wallet: WalletBalances | null | undefined,
  price: unknown,
): WalletDeductionResult {
  if (!wallet || typeof wallet !== 'object') return { ok: false, error: 'invalid_balance' };
  const sourceWallet = wallet;

  // الإجمالي يُتحقق أولاً: لا خصم من كائن غير متطابق.
  const totalResult = walletTotal(sourceWallet);
  if (!totalResult.ok) return { ok: false, error: totalResult.error };

  const priceError = validatePrice(price);
  if (priceError) return { ok: false, error: priceError };

  const amount = price as number;
  if (amount > totalResult.total) return { ok: false, error: 'insufficient_balance' };

  let remaining = amount;
  const deducted: Record<WalletBalanceSource, number> = {
    free_balance: 0,
    legacy_balance: 0,
    paid_balance: 0,
  };
  for (const source of WALLET_DEDUCTION_ORDER) {
    if (remaining <= 0) break;
    const available = sourceWallet[source];
    const taken = Math.min(available, remaining);
    deducted[source] = taken;
    remaining -= taken;
  }

  return {
    ok: true,
    wallet: {
      free_balance: sourceWallet.free_balance - deducted.free_balance,
      legacy_balance: sourceWallet.legacy_balance - deducted.legacy_balance,
      paid_balance: sourceWallet.paid_balance - deducted.paid_balance,
      balance: totalResult.total - amount,
    },
    deducted,
    total_deducted: amount,
  };
}
