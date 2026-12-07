import assert from 'node:assert/strict';
import test from 'node:test';

import {
  WALLET_DEDUCTION_ORDER,
  allocateWalletDeduction,
  walletTotal,
  type WalletBalanceSource,
  type WalletBalances,
} from './walletBalances';

/** كائن أرصدة متطابق: balance = free + legacy + paid. */
function wallet(free: number, legacy: number, paid: number): WalletBalances {
  return {
    free_balance: free,
    legacy_balance: legacy,
    paid_balance: paid,
    balance: free + legacy + paid,
  };
}

function assertOriginalUnchanged(original: WalletBalances, before: WalletBalances): void {
  assert.deepEqual(original, before, 'الدوال لا تعدّل كائن الأرصدة الأصلي');
}

test('خصم كامل السعر من المجاني عندما يكفي', () => {
  const original = wallet(100, 50, 25);
  const before = { ...original };
  const result = allocateWalletDeduction(original, 40);

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.deducted, { free_balance: 40, legacy_balance: 0, paid_balance: 0 });
  assert.equal(result.total_deducted, 40);
  assert.deepEqual(result.wallet, { free_balance: 60, legacy_balance: 50, paid_balance: 25, balance: 135 });
  assertOriginalUnchanged(original, before);
});

test('استهلاك المجاني ثم القديم ثم المدفوع عند الحاجة', () => {
  const original = wallet(10, 20, 30);
  const before = { ...original };
  const result = allocateWalletDeduction(original, 45);

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.deducted, { free_balance: 10, legacy_balance: 20, paid_balance: 15 });
  assert.equal(result.total_deducted, 45);
  assert.deepEqual(result.wallet, { free_balance: 0, legacy_balance: 0, paid_balance: 15, balance: 15 });
  assertOriginalUnchanged(original, before);
});

test('الخصم من القديم والمدفوع عندما يكون المجاني صفراً', () => {
  const original = wallet(0, 15, 20);
  const before = { ...original };
  const result = allocateWalletDeduction(original, 25);

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.deducted, { free_balance: 0, legacy_balance: 15, paid_balance: 10 });
  assert.deepEqual(result.wallet, { free_balance: 0, legacy_balance: 0, paid_balance: 10, balance: 10 });
  assertOriginalUnchanged(original, before);
});

test('الخصم من المدفوع وحده عندما يكون المصدران الآخران صفراً', () => {
  const original = wallet(0, 0, 20);
  const before = { ...original };
  const result = allocateWalletDeduction(original, 15);

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.deducted, { free_balance: 0, legacy_balance: 0, paid_balance: 15 });
  assert.deepEqual(result.wallet, { free_balance: 0, legacy_balance: 0, paid_balance: 5, balance: 5 });
  assertOriginalUnchanged(original, before);
});

test('رفض عدم كفاية مجموع الأرصدة دون تغيير المدخلات', () => {
  const original = wallet(5, 5, 5);
  const before = { ...original };
  const result = allocateWalletDeduction(original, 16);

  assert.deepEqual(result, { ok: false, error: 'insufficient_balance' });
  assertOriginalUnchanged(original, before);
});

test('رفض الأرصدة السالبة', () => {
  const negativeFree: WalletBalances = { free_balance: -1, legacy_balance: 10, paid_balance: 10, balance: 19 };
  assert.deepEqual(walletTotal(negativeFree), { ok: false, error: 'negative_balance' });
  assert.deepEqual(allocateWalletDeduction(negativeFree, 5), { ok: false, error: 'negative_balance' });

  const negativeLegacy: WalletBalances = { free_balance: 10, legacy_balance: -5, paid_balance: 10, balance: 15 };
  assert.deepEqual(walletTotal(negativeLegacy), { ok: false, error: 'negative_balance' });

  const negativePaid: WalletBalances = { free_balance: 10, legacy_balance: 10, paid_balance: -2, balance: 18 };
  assert.deepEqual(walletTotal(negativePaid), { ok: false, error: 'negative_balance' });

  const negativeBalance: WalletBalances = { free_balance: 0, legacy_balance: 0, paid_balance: 0, balance: -1 };
  assert.deepEqual(walletTotal(negativeBalance), { ok: false, error: 'negative_balance' });
});

test('رفض القيم العشرية: العملة وحدات صحيحة', () => {
  for (const value of [1.5, 0.25, 10.0001]) {
    const decimalSource: WalletBalances = {
      free_balance: value,
      legacy_balance: 10,
      paid_balance: 10,
      balance: value + 20,
    };
    assert.deepEqual(walletTotal(decimalSource), { ok: false, error: 'fractional_balance' });
    assert.deepEqual(
      allocateWalletDeduction(decimalSource, 5),
      { ok: false, error: 'fractional_balance' },
    );
  }

  const valid = wallet(100, 0, 0);
  assert.deepEqual(allocateWalletDeduction(valid, 2.5), { ok: false, error: 'invalid_price' });
});

test('رفض عدم تطابق الإجمالي بدل تصحيحه بالتخمين', () => {
  const mismatch: WalletBalances = { free_balance: 10, legacy_balance: 10, paid_balance: 10, balance: 31 };
  assert.deepEqual(walletTotal(mismatch), { ok: false, error: 'balance_mismatch' });
  assert.deepEqual(allocateWalletDeduction(mismatch, 5), { ok: false, error: 'balance_mismatch' });

  const validTotal = walletTotal(wallet(10, 10, 10));
  assert.deepEqual(validTotal, { ok: true, total: 30 });
});

test('الحساب لا يعدّل كائن الأرصدة الأصلي', () => {
  const original = Object.freeze(wallet(50, 30, 20));
  const before = { ...original };

  const total = walletTotal(original);
  const result = allocateWalletDeduction(original, 70);

  assert.deepEqual(total, { ok: true, total: 100 });
  assert.equal(result.ok, true);
  assertOriginalUnchanged(original, before);
  assert.equal(Object.isFrozen(original), true);
});

test('كل نتيجة ناجحة تحقق معادلة الإجمالي بعد الخصم', () => {
  const cases: Array<{ wallet: WalletBalances; price: number }> = [
    { wallet: wallet(100, 0, 0), price: 1 },
    { wallet: wallet(100, 0, 0), price: 100 },
    { wallet: wallet(10, 20, 30), price: 45 },
    { wallet: wallet(0, 15, 20), price: 25 },
    { wallet: wallet(0, 0, 20), price: 15 },
    { wallet: wallet(7, 0, 3), price: 7 },
    { wallet: wallet(0, 7, 3), price: 9 },
    { wallet: wallet(3, 3, 3), price: 9 },
    { wallet: wallet(0, 0, 0), price: 0 },
  ];

  for (const entry of cases) {
    const result = allocateWalletDeduction(entry.wallet, entry.price);
    if (entry.price <= 0) {
      assert.deepEqual(result, { ok: false, error: 'invalid_price' }, `سعر غير صالح: ${entry.price}`);
      continue;
    }
    assert.equal(result.ok, true, `متوقع نجاح الخصم ${entry.price}`);
    if (!result.ok) continue;

    const remaining =
      result.wallet.free_balance + result.wallet.legacy_balance + result.wallet.paid_balance;
    assert.equal(remaining, result.wallet.balance, 'إجمالي الأرصدة المتبقية يطابق balance');

    const deductedTotal =
      result.deducted.free_balance + result.deducted.legacy_balance + result.deducted.paid_balance;
    assert.equal(deductedTotal, result.total_deducted, 'مقدار الخصم من المصادر يطابق الإجمالي');
    assert.equal(deductedTotal, entry.price, 'الخصم الكلي يساوي السعر');
    assert.equal(
      result.wallet.balance,
      entry.wallet.balance - entry.price,
      'الرصيد الجديد = الرصيد القديم - السعر',
    );
  }
});

test('ترتيب الخصم ثابت ومعلن: المجاني ثم القديم ثم المدفوع', () => {
  assert.deepEqual(WALLET_DEDUCTION_ORDER, ['free_balance', 'legacy_balance', 'paid_balance']);
});

test('رفض الأرصدة غير الصحيحة والسعر غير الصالح', () => {
  const invalidCases: unknown[] = [null, undefined, {}, [], 'wallet', 5];
  for (const value of invalidCases) {
    assert.deepEqual(
      walletTotal(value as WalletBalances | null | undefined),
      { ok: false, error: 'invalid_balance' },
    );
  }

  const nonNumeric: WalletBalances = {
    free_balance: Number.NaN,
    legacy_balance: 0,
    paid_balance: 0,
    balance: 0,
  };
  assert.deepEqual(walletTotal(nonNumeric), { ok: false, error: 'invalid_balance' });

  const infinite: WalletBalances = {
    free_balance: Number.POSITIVE_INFINITY,
    legacy_balance: 0,
    paid_balance: 0,
    balance: Number.POSITIVE_INFINITY,
  };
  assert.deepEqual(walletTotal(infinite), { ok: false, error: 'invalid_balance' });

  const valid = wallet(100, 50, 25);
  for (const price of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, '10', null, undefined]) {
    assert.deepEqual(
      allocateWalletDeduction(valid, price),
      { ok: false, error: 'invalid_price' },
      `سعر غير صالح: ${String(price)}`,
    );
  }
});


test('رفض الأعداد الأكبر من MAX_SAFE_INTEGER في الأرصدة والإجمالي والسعر', () => {
  const unsafe = Number.MAX_SAFE_INTEGER + 1;

  // أي مصدر أكبر من MAX_SAFE_INTEGER غير آمن ويُرفض.
  for (const source of ['free_balance', 'legacy_balance', 'paid_balance'] as const) {
    const walletWithUnsafeSource: WalletBalances = {
      free_balance: source === 'free_balance' ? unsafe : 0,
      legacy_balance: source === 'legacy_balance' ? unsafe : 0,
      paid_balance: source === 'paid_balance' ? unsafe : 0,
      balance: unsafe,
    };
    assert.deepEqual(
      walletTotal(walletWithUnsafeSource),
      { ok: false, error: 'invalid_balance' },
      `مصدر غير آمن: ${source}`,
    );
  }

  // الإجمالي المخزّن أكبر من MAX_SAFE_INTEGER يُرفض كذلك.
  const unsafeTotal: WalletBalances = {
    free_balance: Number.MAX_SAFE_INTEGER,
    legacy_balance: 0,
    paid_balance: 0,
    balance: unsafe,
  };
  assert.deepEqual(walletTotal(unsafeTotal), { ok: false, error: 'invalid_balance' });

  // مجموع المصادر يتجاوز MAX_SAFE_INTEGER والإجمالي غير آمن: يُرفض.
  const unsafeSum: WalletBalances = {
    free_balance: Number.MAX_SAFE_INTEGER,
    legacy_balance: 1,
    paid_balance: 0,
    balance: unsafe,
  };
  assert.deepEqual(walletTotal(unsafeSum), { ok: false, error: 'invalid_balance' });

  // السعر الأكبر من MAX_SAFE_INTEGER غير صالح.
  const valid = wallet(100, 50, 25);
  assert.deepEqual(allocateWalletDeduction(valid, unsafe), { ok: false, error: 'invalid_price' });
  assert.deepEqual(allocateWalletDeduction(valid, Number.MAX_SAFE_INTEGER + 42), {
    ok: false,
    error: 'invalid_price',
  });
});

test('ترتيب الخصم مجمّد ولا يمكن تغييره', () => {
  assert.equal(Object.isFrozen(WALLET_DEDUCTION_ORDER), true);

  const mutable = WALLET_DEDUCTION_ORDER as WalletBalanceSource[];
  assert.throws(() => {
    mutable[0] = 'paid_balance';
  }, TypeError);
  assert.throws(() => {
    mutable.push('free_balance');
  }, TypeError);
  assert.deepEqual(WALLET_DEDUCTION_ORDER, ['free_balance', 'legacy_balance', 'paid_balance']);
});
