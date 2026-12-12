/**
 * اختبار مخزن رصيد المحفظة — نقي بلا شبكة ولا قاعدة.
 *
 * يثبت:
 *  1. لا رقم وهمي قبل القراءة: «—» لا صفر.
 *  2. الإجمالي الحقيقي (free + legacy + paid) وتفصيل المصادر.
 *  3. فشل القراءة لا يجعل الرصيد صفراً ولا يمسّ المعروض.
 *  4. قراءة واحدة يشترك فيها الطلبات المتزامنة (فتح النافذة + منح المكافأة).
 *  5. التحديث بعد منح 5 عملات يُبلَّغ عنه مرة واحدة.
 *  6. إعادة القراءة المطابقة لا تُبلّغ شيئاً.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import type { WalletBalances } from './walletBalances';
import {
  createWalletBalanceStore,
  sameWalletBalances,
  walletBalanceBreakdown,
  walletBalanceLabel,
} from './walletBalanceStore';

const wallet = (free: number, legacy = 0, paid = 0): WalletBalances => ({
  free_balance: free,
  legacy_balance: legacy,
  paid_balance: paid,
  balance: free + legacy + paid,
});

test('قبل القراءة: «—» لا صفر وهمي', async () => {
  let reads = 0;
  const store = createWalletBalanceStore(async () => {
    reads += 1;
    return wallet(10);
  });
  assert.equal(store.snapshot(), null);
  assert.equal(walletBalanceLabel(store.snapshot()), '—');
  assert.equal(walletBalanceBreakdown(store.snapshot()), '');
  // لا قراءة تلقائية عند الإنشاء: القراءة عند الطلب وحده.
  assert.equal(reads, 0);
  assert.equal(walletBalanceLabel(null), '—');
});

test('القراءة الناجحة تعرض الإجمالي وتفصيل المصادر', async () => {
  const store = createWalletBalanceStore(async () => wallet(5, 2, 3));
  const result = await store.refresh();
  assert.equal(result.ok, true);
  assert.equal(walletBalanceLabel(store.snapshot()), '10');
  const breakdown = walletBalanceBreakdown(store.snapshot());
  assert.equal(breakdown.includes('مجاني 5'), true);
  assert.equal(breakdown.includes('قديم 2'), true);
  assert.equal(breakdown.includes('مدفوع 3'), true);
});

test('فشل القراءة لا يجعل الرصيد صفراً ولا يمسّ المعروض', async () => {
  let next: WalletBalances | null = wallet(10);
  let fail = false;
  const store = createWalletBalanceStore(async () => {
    if (fail) throw new Error('network down');
    return next;
  });
  await store.refresh();
  assert.equal(walletBalanceLabel(store.snapshot()), '10');

  // فشل صريح (null): يبقى المعروض 10 ولا يصير 0.
  next = null;
  const failed = await store.refresh();
  assert.equal(failed.ok, false);
  assert.equal(failed.wallet?.balance, 10);
  assert.equal(walletBalanceLabel(store.snapshot()), '10');

  // استثناء من القارئ: نفس الشيء.
  fail = true;
  const thrown = await store.refresh();
  assert.equal(thrown.ok, false);
  assert.equal(walletBalanceLabel(store.snapshot()), '10');
});

test('بلا قراءة ناجحة والفشل: يبقى null ولا 0', async () => {
  const store = createWalletBalanceStore(async () => null);
  const result = await store.refresh();
  assert.equal(result.ok, false);
  assert.equal(store.snapshot(), null);
  assert.equal(walletBalanceLabel(store.snapshot()), '—');
});

test('قراءة واحدة مشتركة لكل الطلبات المتزامنة', async () => {
  let reads = 0;
  let resolve!: (value: WalletBalances | null) => void;
  const store = createWalletBalanceStore(() => {
    reads += 1;
    return new Promise<WalletBalances | null>((settle) => {
      resolve = settle;
    });
  });
  const first = store.refresh();
  const second = store.refresh();
  assert.equal(reads, 1, 'قراءتان متزامنتان');
  resolve(wallet(7));
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(walletBalanceLabel(store.snapshot()), '7');
  // بعد اكتمال القراءة: طلب جديد يقرأ من جديد.
  void store.refresh();
  assert.equal(reads, 2);
});

test('التحديث بعد منح 5 عملات يُبلَّغ عنه مرة واحدة', async () => {
  let next = wallet(10);
  const store = createWalletBalanceStore(async () => next);
  let notifications = 0;
  const unsubscribe = store.subscribe(() => {
    notifications += 1;
  });
  await store.refresh();
  assert.equal(walletBalanceLabel(store.snapshot()), '10');

  // منح 5 إلى free_balance من الخادم: القراءة التالية تُظهر 15.
  next = wallet(15);
  await store.refresh();
  assert.equal(walletBalanceLabel(store.snapshot()), '15');
  assert.equal(notifications, 2, 'إبلاغ لكل تغيّر مقروء');

  // قراءة مطابقة: لا إبلاغ زائد.
  await store.refresh();
  assert.equal(notifications, 2);
  unsubscribe();
  next = wallet(20);
  await store.refresh();
  assert.equal(notifications, 2, 'إبلاغ بعد إلغاء الاشتراك');
});

test('reset يفرغ المعروض ويُبلّغ، والمقارنة تفرّق الرصيدين', async () => {
  const store = createWalletBalanceStore(async () => wallet(5));
  let notifications = 0;
  store.subscribe(() => {
    notifications += 1;
  });
  await store.refresh();
  store.reset();
  assert.equal(store.snapshot(), null);
  assert.equal(walletBalanceLabel(store.snapshot()), '—');
  assert.equal(notifications, 2);

  assert.equal(sameWalletBalances(null, wallet(5)), false);
  assert.equal(sameWalletBalances(wallet(5), wallet(5)), true);
  assert.equal(sameWalletBalances(wallet(5), wallet(6)), false);
  assert.equal(
    sameWalletBalances(
      { free_balance: 5, legacy_balance: 0, paid_balance: 0, balance: 5 },
      { free_balance: 0, legacy_balance: 5, paid_balance: 0, balance: 5 },
    ),
    false,
    'المصادر مختلفة والإجمالي واحد',
  );
});
