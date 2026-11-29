import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveSuspensionGate } from '../services/suspensionGate';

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

test('تعطيل مؤكد بلا بيانات لا يفتح التطبيق ولا يعرض شاشة ناقصة', () => {
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: 'suspended', hasData: false }),
    { screen: 'verification_error' },
  );
});

test('فشل التحقق (شبكة/جلسة) → fail-closed بلا دخول', () => {
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: 'error', hasData: false }),
    { screen: 'verification_error' },
  );
});

test('أثناء التحقق → انتظار بلا دخول', () => {
  assert.deepEqual(
    resolveSuspensionGate({ enabled: true, state: 'loading', hasData: false }),
    { screen: 'waiting' },
  );
});

test('بلا جلسة مصادقة لا فحص تعطيل (بوابة الجلسة وحدها)', () => {
  assert.deepEqual(
    resolveSuspensionGate({ enabled: false, state: 'error', hasData: false }),
    { screen: 'none' },
  );
});
