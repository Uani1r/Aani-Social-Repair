/**
 * أعداد المتابعين في صفحة الملف الشخصي: ربط النتيجة بمعرّف الحساب الذي بدأ
 * الطلب، وسباق الطلبات بين حسابين مختلفين، وعدم تحويل الفشل إلى أصفار.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createFollowCountsGate } from './profileFollowCounts';

const PROFILE = readFileSync(new URL('./ProfilePage.tsx', import.meta.url), 'utf8');

const ACCOUNT_A = 'a1000000-0000-4000-8000-000000000001';
const ACCOUNT_B = 'a1000000-0000-4000-8000-000000000002';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => { resolve = res; });
  return { promise, resolve };
};

test('سباق الطلبات: نتيجة الحساب الأقدم لا تُطبَّق على الحساب الأحدث', async () => {
  const gate = createFollowCountsGate();
  const gateA = deferred<unknown>();
  const gateB = deferred<unknown>();

  // كما في ProfilePage.tsx: بدء الطلب يربطه بمعرّف الحساب، والنتيجة تُقبل بالبوابة.
  const load = async (userId: string, pending: Promise<unknown>) => {
    const owner = gate.begin(userId);
    const data = await pending;
    return gate.accept(owner, data);
  };

  const requestA = load(ACCOUNT_A, gateA.promise);
  const requestB = load(ACCOUNT_B, gateB.promise);

  // الحساب B (الأحدث) يصل أولاً فيُطبَّق.
  gateB.resolve({ followers_count: 3, following_count: 7 });
  const resultB = await requestB;
  assert.deepEqual(resultB, { followers_count: 3, following_count: 7 });

  // ثم يصل رد الحساب A المتأخر: يُرفض ولا يستبدل أعداد B.
  gateA.resolve({ followers_count: 99, following_count: 99 });
  const resultA = await requestA;
  assert.equal(resultA, null, 'نتيجة الحساب الأقدم يجب ألا تُطبَّق');
});

test('سباق الطلبات: الطلب الأحدث وحده يملك الحالة بعد بدئه', async () => {
  const gate = createFollowCountsGate();
  const ownerA = gate.begin(ACCOUNT_A);
  assert.equal(gate.isCurrent(ownerA), true);
  const ownerB = gate.begin(ACCOUNT_B);
  assert.equal(gate.isCurrent(ownerA), false);
  assert.equal(gate.isCurrent(ownerB), true);
  assert.equal(gate.accept(ownerA, { followers_count: 5, following_count: 5 }), null);
  assert.deepEqual(
    gate.accept(ownerB, { followers_count: 1, following_count: 2 }),
    { followers_count: 1, following_count: 2 },
  );
});

test('الفشل والقيم غير الصالحة تُرفض ولا تتحول إلى أصفار', () => {
  const gate = createFollowCountsGate();
  const owner = gate.begin(ACCOUNT_A);
  // فشل RPC: data = null أو خطأ
  assert.equal(gate.accept(owner, null), null);
  assert.equal(gate.accept(owner, undefined), null);
  // أشكال غير صالحة: لا أصفار مفترضة
  assert.equal(gate.accept(owner, {}), null);
  assert.equal(gate.accept(owner, []), null);
  assert.equal(gate.accept(owner, 'nope'), null);
  assert.equal(gate.accept(owner, { followers_count: '3', following_count: 4 }), null);
  assert.equal(gate.accept(owner, { followers_count: 3, following_count: null }), null);
  assert.equal(gate.accept(owner, { followers_count: 3 }), null);
  assert.equal(gate.accept(owner, { followers_count: Number.NaN, following_count: 4 }), null);
  // القيمة الصحيحة وحدها تُقبل، والصفر الحقيقي من الخادم يُقبل كصفر (لا كفشل).
  assert.deepEqual(
    gate.accept(owner, { followers_count: 0, following_count: 0 }),
    { followers_count: 0, following_count: 0 },
  );
});

test('بوابة غير مبدوءة لا تقبل أي نتيجة', () => {
  const gate = createFollowCountsGate();
  assert.equal(gate.isCurrent(null), false);
  assert.equal(gate.accept(null, { followers_count: 1, following_count: 1 }), null);
  assert.equal(gate.accept(ACCOUNT_A, { followers_count: 1, following_count: 1 }), null);
});

test('ProfilePage.tsx يستدعي aani_profile_follow_counts عبر البوابة ويربطها بـactiveUserId', () => {
  assert.match(PROFILE, /import \{ createFollowCountsGate, type ProfileFollowCounts \} from '\.\/profileFollowCounts';/);
  assert.match(PROFILE, /const countsGate = followCountsGateRef\.current;/);
  assert.match(PROFILE, /const countsOwner = countsGate\.begin\(activeUserId\);/);
  assert.match(PROFILE, /supabase\.rpc\('aani_profile_follow_counts', \{ p_user_id: activeUserId \}\)/);
  assert.match(PROFILE, /counts = countsGate\.accept\(countsOwner, countsData\)/);
  assert.match(PROFILE, /if \(counts && countsGate\.isCurrent\(countsOwner\)\) \{/);
  assert.match(PROFILE, /setFollowers\(counts\.followers_count\);/);
  assert.match(PROFILE, /setFollowing\(counts\.following_count\);/);
  // لا عرض لأعداد حساب سابق عند تبديل الحساب، ولا تحويل الفشل إلى أصفار.
  assert.match(PROFILE, /setFollowers\(0\);\s*\n\s*setFollowing\(0\);/);
  assert.doesNotMatch(PROFILE, /setFollowers\(fCount \|\| 0\)/);
  assert.doesNotMatch(PROFILE, /setFollowers\(counts\?\.followers_count \?\? 0\)/);
});
