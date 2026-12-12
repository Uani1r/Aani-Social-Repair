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
  createWalletBalanceLive,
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

/** قارئ قراءاته معلّقة: كل قراءة تُحلّ يدوياً لاحقاً (اختبار وصولها متأخرة). */
function createDeferredReader() {
  const resolvers: Array<(value: WalletBalances | null) => void> = [];
  return {
    read: () => new Promise<WalletBalances | null>((resolve) => {
      resolvers.push(resolve);
    }),
    resolve(index: number, value: WalletBalances | null) {
      const settle = resolvers[index];
      if (settle) settle(value);
    },
    calls: () => resolvers.length,
  };
}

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


test('قراءة بدأت قبل تبديل الحساب لا تُظهر رصيد الحساب السابق', async () => {
  const reader = createDeferredReader();
  const store = createWalletBalanceStore(reader.read);
  let notifications = 0;
  store.subscribe(() => {
    notifications += 1;
  });

  // قراءة الحساب A معلّقة، ثم تبديل الحساب وبدء قراءة B.
  const previousAccount = store.refresh();
  store.reset();
  const currentAccount = store.refresh();
  assert.equal(reader.calls(), 2, 'قراءة B لم تبدأ');

  // نتيجة A تصل متأخرة: لا تُكتب في المعروض ولا تُبلَّغ.
  reader.resolve(0, wallet(99));
  const stale = await previousAccount;
  assert.equal(stale.ok, false);
  assert.equal(stale.ok === false ? stale.stale : undefined, true, 'نتيجة A لم تُلغَ');
  assert.equal(store.snapshot(), null, 'رصيد A ظهر بعد التبديل');
  assert.equal(notifications, 0, 'إبلاغ برصيد حساب سابق');

  // رصيد B وحده يُعرض، بإبلاغ واحد.
  reader.resolve(1, wallet(7));
  const fresh = await currentAccount;
  assert.equal(fresh.ok, true);
  assert.equal(walletBalanceLabel(store.snapshot()), '7');
  assert.equal(notifications, 1);
});

test('finally لقراءة قديمة لا يمسح طلب القراءة الأحدث', async () => {
  const reader = createDeferredReader();
  const store = createWalletBalanceStore(reader.read);

  const previousAccount = store.refresh();
  store.reset();
  const currentAccount = store.refresh();

  // انتهاء قراءة A القديمة يمرّ في finally بعد بدء طلب B.
  reader.resolve(0, wallet(99));
  const stale = await previousAccount;
  assert.equal(stale.ok, false);

  // الطلب الجديد يتشارك طلب B المعلّق، لا قراءة ثالثة.
  const shared = store.refresh();
  assert.equal(shared, currentAccount, 'طلب B نفسه');
  assert.equal(reader.calls(), 2, 'قراءة ثالثة بدأت');

  reader.resolve(1, wallet(3));
  await Promise.all([currentAccount, shared]);
  assert.equal(walletBalanceLabel(store.snapshot()), '3');
});

test('ربط الهوية يسبق القراءة: المستخدم الحالي يُقرأ ولو لم تُفتح نافذة', async () => {
  const reader = createDeferredReader();
  const asked: string[] = [];
  const live = createWalletBalanceLive((userId) => {
    asked.push(userId);
    return reader.read();
  });

  // زر «اكسب مجاناً» في الإعدادات: بلا `setUser` سابق من نافذة الشعبية.
  const request = live.refresh('user-b');
  assert.equal(asked.length, 1);
  assert.equal(asked[0], 'user-b', 'القراءة بلا هوية المستخدم الحالي');
  reader.resolve(0, wallet(5));
  const result = await request;
  assert.equal(result.ok, true);
  assert.equal(walletBalanceLabel(live.store.snapshot()), '5');
});

test('تبديل الحساب في المخزن الحيّ يُسقط نتيجة الحساب السابق', async () => {
  const reader = createDeferredReader();
  const asked: string[] = [];
  const live = createWalletBalanceLive((userId) => {
    asked.push(userId);
    return reader.read();
  });

  const previousAccount = live.refresh('user-a');
  const currentAccount = live.refresh('user-b');
  assert.equal(asked.length, 2, 'قراءة الحساب الجديد لم تبدأ');
  assert.equal(asked[1], 'user-b');
  assert.equal(live.store.snapshot(), null, 'المعروض لم يُفرّغ عند التبديل');

  // نتيجة A تصل بعد التبديل: لا تظهر في حساب B.
  reader.resolve(0, wallet(99));
  const stale = await previousAccount;
  assert.equal(stale.ok, false);
  assert.equal(stale.ok === false ? stale.stale : undefined, true);
  assert.equal(live.store.snapshot(), null, 'رصيد A ظهر في حساب B');

  reader.resolve(1, wallet(6));
  await currentAccount;
  assert.equal(walletBalanceLabel(live.store.snapshot()), '6');
});


test('تسجيل الخروج (معرّف فارغ) يمسح الرصيد ولا يبدأ قراءة', async () => {
  const reader = createDeferredReader();
  const asked: string[] = [];
  const live = createWalletBalanceLive((userId) => {
    asked.push(userId);
    return reader.read();
  });

  // رصيد A مقروء ومعروض.
  const first = live.refresh('user-a');
  reader.resolve(0, wallet(12));
  await first;
  assert.equal(walletBalanceLabel(live.store.snapshot()), '12');

  // قراءة A ثانية معلّقة، ثم تسجيل الخروج بمعرّف فارغ.
  const pendingRead = live.refresh('user-a');
  const signedOut = await live.refresh('');
  assert.equal(signedOut.ok, false);
  assert.equal(live.store.snapshot(), null, 'الرصيد لم يُمسح عند الخروج');
  assert.equal(asked.length, 2, 'قراءة بدأت بلا هوية');

  // نتيجة A تصل بعد الخروج: لا تعود إلى المعروض.
  reader.resolve(1, wallet(12));
  const stale = await pendingRead;
  assert.equal(stale.ok, false);
  assert.equal(stale.ok === false ? stale.stale : undefined, true, 'قراءة الخروج لم تُلغَ');
  assert.equal(live.store.snapshot(), null, 'رصيد A ظهر بعد الخروج');
});

test('A ثم معرّف فارغ ثم B: قراءة A المتأخرة لا تظهر في B', async () => {
  const reader = createDeferredReader();
  const asked: string[] = [];
  const live = createWalletBalanceLive((userId) => {
    asked.push(userId);
    return reader.read();
  });

  const readA = live.refresh('user-a');
  const signedOut = await live.refresh('');
  assert.equal(signedOut.ok, false);
  assert.equal(live.store.snapshot(), null);
  assert.equal(asked.length, 1, 'قراءة بعد الخروج');

  // حساب B بعد الخروج: قراءة واحدة جديدة.
  const readB = live.refresh('user-b');
  assert.equal(asked.length, 2, 'قراءة B لم تبدأ');
  assert.equal(asked[1], 'user-b');

  // نتيجة A المتأخرة لا تكتب في المعروض.
  reader.resolve(0, wallet(99));
  const staleA = await readA;
  assert.equal(staleA.ok, false);
  assert.equal(staleA.ok === false ? staleA.stale : undefined, true);
  assert.equal(live.store.snapshot(), null, 'رصيد A ظهر في B');

  // finally للقراءة القديمة لم يمسح طلب B: الطلب الجديد يتشاركه.
  const shared = live.refresh('user-b');
  assert.equal(shared, readB, 'طلب B نفسه');
  assert.equal(asked.length, 2, 'قراءة ثالثة بدأت');

  reader.resolve(1, wallet(4));
  await Promise.all([readB, shared]);
  assert.equal(walletBalanceLabel(live.store.snapshot()), '4');
});
