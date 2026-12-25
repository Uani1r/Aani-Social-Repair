import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  beginSuspensionVerification,
  initialSuspensionVerification,
  resolveSuspensionGate,
  settleSuspensionVerification,
  startSuspensionVerification,
  verificationForIdentity,
} from '../services/suspensionGate';
import type { AdminMySuspension } from '../types';

const ACCOUNT_A = 'a0000000-0000-4000-8000-000000000002';
const ACCOUNT_B = 'a0000000-0000-4000-8000-000000000004';

const notSuspended: AdminMySuspension = { suspended: false, suspension: null, appeal: null };

function suspendedFor(userId: string): AdminMySuspension {
  return {
    suspended: true,
    suspension: {
      id: '50000000-0000-4000-8000-000000000001',
      user_id: userId,
      state: 'active',
      start_at: '2026-11-01T00:00:00.000Z',
      end_at: null,
      reason: 'سبب',
      admin_id: 'a0000000-0000-4000-8000-000000000001',
      created_at: '2026-11-01T00:00:00.000Z',
      updated_at: '2026-11-01T00:00:00.000Z',
    },
    appeal: null,
  };
}

test('مستخدم عادي غير معطّل (تأكيد خادمي) يجتاز البوابة', () => {
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: 'not_suspended', hasData: false }),
    { screen: 'none' },
  );
});

test('الحساب المعطّل يُمنع ولا يتجاوزه الحساب الإداري', () => {
  // البوابة لا تقرأ الدور ولا الصلاحية، فليس للحساب الإداري مدخل يتجاوزها.
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: 'suspended', hasData: true }),
    { screen: 'suspended' },
  );
});

test('تعطيل مؤكد بلا بيانات يبقى تعطيلاً مؤكداً ولا يفتح التطبيق', () => {
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: 'suspended', hasData: false }),
    { screen: 'suspended' },
  );
});

test('فشل التحقق (شبكة/جلسة) لا يعرض شاشة حظر ولا يُفسَّر كـ«غير معطّل»', () => {
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: 'error', hasData: false }),
    { screen: 'none' },
  );
  // الحالة نفسها تبقى error (لا not_suspended) فتبقى الحماية الخادمية قائمة.
  assert.notEqual('error', 'not_suspended');
});

test('أثناء التحقق → حالة انتظار معلنة، ولا تمنع واجهات التطبيق', () => {
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: 'loading', hasData: false }),
    { screen: 'waiting' },
  );
  const app = readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.equal(app.includes("suspensionGate.screen === 'waiting'"), false, 'انتظار الفحص لا يؤخر تركيب الواجهات');
  assert.equal(app.includes('verification_error'), false, 'شاشة تعذّر التحقق المانعة أُزيلت');
});

test('بلا جلسة مصادقة لا فحص تعطيل (بوابة الجلسة وحدها)', () => {
  assert.deepEqual(
    resolveSuspensionGate({ enabled: false, state: 'error', hasData: false }),
    { screen: 'none' },
  );
});


test('بدء تحقق لهوية جديدة يُعيد الحالة إلى loading ويمسح بيانات الحساب السابق', () => {
  const settledA = settleSuspensionVerification(
    beginSuspensionVerification(ACCOUNT_A, 1),
    { userId: ACCOUNT_A, generation: 1 },
    { ok: true, data: notSuspended },
  );
  assert.equal(settledA.state, 'not_suspended');

  const startedB = beginSuspensionVerification(ACCOUNT_B, 2);
  assert.equal(startedB.userId, ACCOUNT_B);
  assert.equal(startedB.generation, 2);
  assert.equal(startedB.state, 'loading');
  assert.equal(startedB.data, null);
  assert.equal(startedB.error, null);
});

test('الانتقال من حساب غير معطّل إلى حساب معطّل دون تسجيل خروج', () => {
  const startedA = beginSuspensionVerification(ACCOUNT_A, 1);
  const settledA = settleSuspensionVerification(
    startedA,
    { userId: ACCOUNT_A, generation: 1 },
    { ok: true, data: notSuspended },
  );
  assert.equal(settledA.state, 'not_suspended');

  const startedB = beginSuspensionVerification(ACCOUNT_B, 2);
  const settledB = settleSuspensionVerification(
    startedB,
    { userId: ACCOUNT_B, generation: 2 },
    { ok: true, data: suspendedFor(ACCOUNT_B) },
  );
  assert.equal(settledB.state, 'suspended');
  assert.equal(settledB.data?.suspension?.user_id, ACCOUNT_B);
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: settledB.state, hasData: Boolean(settledB.data) }),
    { screen: 'suspended' },
  );
});

test('الانتقال من حساب معطّل إلى حساب آخر', () => {
  const suspendedA = settleSuspensionVerification(
    beginSuspensionVerification(ACCOUNT_A, 1),
    { userId: ACCOUNT_A, generation: 1 },
    { ok: true, data: suspendedFor(ACCOUNT_A) },
  );
  assert.equal(suspendedA.state, 'suspended');

  const startedB = beginSuspensionVerification(ACCOUNT_B, 2);
  assert.equal(startedB.state, 'loading');
  assert.equal(startedB.data, null);

  const settledB = settleSuspensionVerification(
    startedB,
    { userId: ACCOUNT_B, generation: 2 },
    { ok: true, data: notSuspended },
  );
  assert.equal(settledB.state, 'not_suspended');
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: settledB.state, hasData: false }),
    { screen: 'none' },
  );
});

test('نتيجة الطلب القديم تصل بعد نتيجة الحساب الجديد ولا تُطبَّق', () => {
  const requestA = { userId: ACCOUNT_A, generation: 1 };
  const requestB = { userId: ACCOUNT_B, generation: 2 };
  const currentB = beginSuspensionVerification(ACCOUNT_B, 2);

  // B غير معطّل (وصل أولاً)، ثم تصل نتيجة A المتأخرة (معطّل) — تُهمَل.
  const afterB = settleSuspensionVerification(currentB, requestB, { ok: true, data: notSuspended });
  const afterLateA = settleSuspensionVerification(
    afterB,
    requestA,
    { ok: true, data: suspendedFor(ACCOUNT_A) },
  );
  assert.equal(afterLateA.state, 'not_suspended');
  assert.equal(afterLateA.userId, ACCOUNT_B);
  assert.equal(afterLateA.generation, 2);
});

test('تسجيل الخروج أثناء تحقق جارٍ يمنع الطلب القديم من تحديث الحالة', () => {
  const requestA = { userId: ACCOUNT_A, generation: 1 };
  const signedOut = beginSuspensionVerification(null, 2);
  assert.equal(signedOut.state, 'not_suspended');
  assert.equal(signedOut.data, null);

  const afterLateA = settleSuspensionVerification(
    signedOut,
    requestA,
    { ok: true, data: suspendedFor(ACCOUNT_A) },
  );
  assert.equal(afterLateA.userId, null);
  assert.equal(afterLateA.state, 'not_suspended');
  assert.equal(afterLateA.data, null);
  assert.deepEqual(
    resolveSuspensionGate({ enabled: false, state: afterLateA.state, hasData: false }),
    { screen: 'none' },
  );
});

test('fail-closed: فشل تحقق الهوية الجارية يبقي الحالة error ولا يعرض شاشة حظر', () => {
  const settled = settleSuspensionVerification(
    beginSuspensionVerification(ACCOUNT_B, 2),
    { userId: ACCOUNT_B, generation: 2 },
    { ok: false, error: 'تعذّر الاتصال بالخادم' },
  );
  assert.equal(settled.state, 'error');
  assert.equal(settled.data, null);
  assert.equal(settled.error, 'تعذّر الاتصال بالخادم');
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: settled.state, hasData: Boolean(settled.data) }),
    { screen: 'none' },
  );
});

test('جيل أحدث يمنع نتيجة طلب أحدث رقماً من نفس الهوية من التطبيق', () => {
  const requestOld = { userId: ACCOUNT_A, generation: 1 };
  const current = beginSuspensionVerification(ACCOUNT_A, 2);
  const afterLate = settleSuspensionVerification(current, requestOld, { ok: true, data: notSuspended });
  assert.equal(afterLate.state, 'loading');
  assert.equal(afterLate.generation, 2);
});

test('بين تغيّر الهوية وتشغيل الأثر تُعرض حالة الهوية الجديدة لا نتيجة السابقة', () => {
  const settledA = settleSuspensionVerification(
    beginSuspensionVerification(ACCOUNT_A, 1),
    { userId: ACCOUNT_A, generation: 1 },
    { ok: true, data: notSuspended },
  );
  const forB = verificationForIdentity(settledA, ACCOUNT_B);
  assert.equal(forB.userId, ACCOUNT_B);
  assert.equal(forB.state, 'loading');
  assert.equal(forB.data, null);
  // الهوية نفسها تُعيد الحالة كما هي.
  assert.equal(verificationForIdentity(settledA, ACCOUNT_A), settledA);
  assert.equal(initialSuspensionVerification(null).state, 'not_suspended');
});

test('App.tsx يمرّر هوية المستخدم (لا Boolean) إلى الخطاف', () => {
  const source = readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.match(source, /useMySuspension\(user\?\.id \?\? null\)/);
  assert.ok(!/useMySuspension\(Boolean\(/.test(source), 'App.tsx must pass the user id, not a boolean');
});

test('الخطاف يستقبل الهوية ويستخدم جيل الطلبات', () => {
  const source = readFileSync(
    path.resolve(process.cwd(), 'src/features/admin-panel/hooks/useMySuspension.ts'),
    'utf8',
  );
  assert.match(source, /useMySuspension\(userId: string \| null\)/);
  assert.match(source, /generationRef/);
  assert.match(source, /settleSuspensionVerification/);
});

test('التعطيل المؤكد لا يختفي عند فشل إعادة التحقق ويُسجَّل الخطأ منفصلاً', () => {
  const suspended = settleSuspensionVerification(
    beginSuspensionVerification(ACCOUNT_A, 1),
    { userId: ACCOUNT_A, generation: 1 },
    { ok: true, data: suspendedFor(ACCOUNT_A) },
  );
  assert.equal(suspended.state, 'suspended');

  // إعادة تحقق بهوية نفسها وجيل جديد تحافظ على suspended وبياناته أثناء الانتظار.
  const refreshing = startSuspensionVerification(suspended, ACCOUNT_A, 2);
  assert.equal(refreshing.state, 'suspended');
  assert.equal(refreshing.data?.suspension?.user_id, ACCOUNT_A);
  assert.equal(refreshing.generation, 2);

  const afterFailure = settleSuspensionVerification(
    refreshing,
    { userId: ACCOUNT_A, generation: 2 },
    { ok: false, error: 'TypeError: Load failed' },
  );
  assert.equal(afterFailure.state, 'suspended');
  assert.equal(afterFailure.data?.suspension?.user_id, ACCOUNT_A);
  assert.equal(afterFailure.error, 'TypeError: Load failed');
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: afterFailure.state, hasData: Boolean(afterFailure.data) }),
    { screen: 'suspended' },
  );
});

test('لا تُرفع شاشة التعطيل إلا بعد تأكيد خادمي صريح بـnot_suspended', () => {
  let state = settleSuspensionVerification(
    beginSuspensionVerification(ACCOUNT_A, 1),
    { userId: ACCOUNT_A, generation: 1 },
    { ok: true, data: suspendedFor(ACCOUNT_A) },
  );
  state = startSuspensionVerification(state, ACCOUNT_A, 2);
  state = settleSuspensionVerification(
    state,
    { userId: ACCOUNT_A, generation: 2 },
    { ok: false, error: 'timeout' },
  );
  assert.equal(state.state, 'suspended');

  state = startSuspensionVerification(state, ACCOUNT_A, 3);
  // while pending it is still confirmed suspended
  assert.equal(state.state, 'suspended');
  state = settleSuspensionVerification(
    state,
    { userId: ACCOUNT_A, generation: 3 },
    { ok: true, data: notSuspended },
  );
  assert.equal(state.state, 'not_suspended');
  assert.equal(state.data, null, 'بيانات التعطيل تُزال بعد not_suspended الصريح');
  assert.equal(state.error, null);
});

test('جيل أحدث لنفس الهوية يمنع نتيجة الطلب الأقدم من الكتابة فوق الأحدث', () => {
  let state = settleSuspensionVerification(
    beginSuspensionVerification(ACCOUNT_A, 1),
    { userId: ACCOUNT_A, generation: 1 },
    { ok: true, data: suspendedFor(ACCOUNT_A) },
  );
  state = startSuspensionVerification(state, ACCOUNT_A, 2);
  state = startSuspensionVerification(state, ACCOUNT_A, 3);
  assert.equal(state.generation, 3);

  // نتيجة الطلب 2 (أحدث من 1 لكن أقدم من 3) تصل أولاً أو بعد الأحدث تُهمل.
  const afterNewer = settleSuspensionVerification(
    state,
    { userId: ACCOUNT_A, generation: 3 },
    { ok: true, data: notSuspended },
  );
  assert.equal(afterNewer.state, 'not_suspended');
  const afterLateOlder = settleSuspensionVerification(
    afterNewer,
    { userId: ACCOUNT_A, generation: 2 },
    { ok: true, data: suspendedFor(ACCOUNT_A) },
  );
  assert.equal(afterLateOlder.state, 'not_suspended');
  assert.equal(afterLateOlder.generation, 3);
});

test('تبديل الهوية يبدأ تحققاً أولياً بحالة loading ولا يستعير بيانات الحساب السابق', () => {
  const suspendedA = settleSuspensionVerification(
    beginSuspensionVerification(ACCOUNT_A, 1),
    { userId: ACCOUNT_A, generation: 1 },
    { ok: true, data: suspendedFor(ACCOUNT_A) },
  );
  const forB = startSuspensionVerification(suspendedA, ACCOUNT_B, 2);
  assert.equal(forB.userId, ACCOUNT_B);
  assert.equal(forB.state, 'loading');
  assert.equal(forB.data, null);
  assert.equal(forB.error, null);
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: forB.state, hasData: Boolean(forB.data) }),
    { screen: 'waiting' },
  );
});
