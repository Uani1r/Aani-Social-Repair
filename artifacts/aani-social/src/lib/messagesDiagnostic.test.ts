/*
 * اختبارات وحدة لمُلخِّص الأخطاء الآمن في سجل تشخيص فتح المحادثة.
 *
 * تثبت القيود الأمنية بلا متصفح وبلا شبكة:
 *   - الاسم والرمز مقيدان بقائمتي سماح، ولا نمط نصي عام للرموز،
 *   - قراءة خاصية ترمي (getter غير آمن) لا تُسقط السجل،
 *   - لا تُسجل رسالة الخطأ الخام ولا بيانات شخصية ولا رموز،
 *   - الاشتراك يُبلَّغ عند إضافة مدخل وعند المسح، ويُلغى بلا تسرب.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearDiagnosticLog,
  getDiagnosticLog,
  pushDiagnostic,
  safeErrorCode,
  safeErrorSummary,
  safeErrorType,
  safeHttpStatus,
  subscribeDiagnosticLog,
} from './messagesDiagnostic';

/** خاصية ترمي عند القراءة: يجب ألا ينهار السجل بسببها. */
function throwingProperty(target: object, key: string): void {
  Object.defineProperty(target, key, {
    configurable: true,
    get(): never {
      throw new Error('getter must not be read');
    },
  });
}

/** تشغيل وضع التشخيص في بيئة Node عبر نافذة بديلة، ثم استعادتها. */
function enterDiagnosticMode(): () => void {
  const globals = globalThis as unknown as { window?: unknown };
  const previous = globals.window;
  globals.window = { __aaniDiagnosticMode: true };
  return () => {
    globals.window = previous;
  };
}

test('safeErrorType: allowlisted error names only', () => {
  assert.equal(safeErrorType('Error'), 'Error');
  assert.equal(safeErrorType('TypeError'), 'TypeError');
  assert.equal(safeErrorType('AggregateError'), 'AggregateError');
  assert.equal(safeErrorType('aani-custom-name'), 'unknown');
  assert.equal(safeErrorType('user@example.test'), 'unknown');
  assert.equal(safeErrorType(42), 'unknown');
  assert.equal(safeErrorType(undefined), 'unknown');
});

test('safeErrorCode: allowlisted codes only, no loose text pattern', () => {
  assert.equal(safeErrorCode('PGRST116'), 'PGRST116');
  assert.equal(safeErrorCode('42501'), '42501');
  assert.equal(safeErrorCode('abc'), null);
  assert.equal(safeErrorCode('aani-test-code'), null);
  assert.equal(safeErrorCode('user@example.test'), null);
  assert.equal(safeErrorCode('PGRST116 '), null);
  assert.equal(safeErrorCode(42501), null);
  assert.equal(safeErrorCode(undefined), null);
});

test('safeHttpStatus: integers between 100 and 599 only', () => {
  assert.equal(safeHttpStatus(404), 404);
  assert.equal(safeHttpStatus(99), null);
  assert.equal(safeHttpStatus(600), null);
  assert.equal(safeHttpStatus(404.5), null);
  assert.equal(safeHttpStatus('404'), null);
});

test('safeErrorSummary: type, allowlisted code and http, never the message', () => {
  const error = new Error('user@example.test +966501234567 eyJhbGciOiJIUzI1NiJ9');
  Object.assign(error, { code: 'PGRST116', status: 404 });

  const summary = safeErrorSummary(error) ?? '';

  assert.equal(summary, 'type:Error | code:PGRST116 | http:404');
  assert.doesNotMatch(summary, /@/);
  assert.doesNotMatch(summary, /\+?\d[\d\s-]{7,}/);
  assert.doesNotMatch(summary, /eyJ/);
  assert.doesNotMatch(summary, /https?:\/\//);
  assert.doesNotMatch(summary, /Error: /);
});

test('safeErrorSummary: throwing getters never crash the log', () => {
  const error = new Error('render failed');
  throwingProperty(error, 'name');
  throwingProperty(error, 'code');
  throwingProperty(error, 'status');
  assert.equal(safeErrorSummary(error), 'type:unknown');

  const objectError: Record<string, unknown> = {};
  throwingProperty(objectError, 'code');
  throwingProperty(objectError, 'status');
  assert.equal(safeErrorSummary(objectError), 'type:unknown');
});

test('safeErrorSummary: null, undefined and primitives', () => {
  assert.equal(safeErrorSummary(null), null);
  assert.equal(safeErrorSummary(undefined), null);
  assert.equal(safeErrorSummary('secret message'), 'type:unknown');
  assert.equal(safeErrorSummary(42), 'type:unknown');
  assert.equal(safeErrorSummary(true), 'type:unknown');
});

/** ينتظر الإبلاغ المؤجل (microtask) قبل فحص عدد الإشعارات. */
function settle(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, 0);
  });
}

test('subscribers are notified on push and on clear, and stop after unsubscribe', async () => {
  const leaveDiagnosticMode = enterDiagnosticMode();
  let notifications = 0;
  const unsubscribe = subscribeDiagnosticLog(() => {
    notifications += 1;
  });

  pushDiagnostic('messages.render.error', 'error', new Error('render failed'));
  assert.equal(getDiagnosticLog().length, 1);
  assert.equal(getDiagnosticLog()[0].stack, null);
  await settle();
  assert.equal(notifications, 1);

  clearDiagnosticLog();
  assert.equal(getDiagnosticLog().length, 0);
  await settle();
  assert.equal(notifications, 2);

  unsubscribe();
  pushDiagnostic('messages.render.error', 'error', new Error('render failed'));
  await settle();
  assert.equal(notifications, 2);

  clearDiagnosticLog();
  await settle();
  leaveDiagnosticMode();
});

test('a throwing subscriber does not stop the other subscribers', async () => {
  const leaveDiagnosticMode = enterDiagnosticMode();
  let reached = 0;
  const unsubscribeThrowing = subscribeDiagnosticLog(() => {
    throw new Error('ui listener failed');
  });
  const unsubscribeCounting = subscribeDiagnosticLog(() => {
    reached += 1;
  });

  pushDiagnostic('messages.render.start', 'start');
  await settle();
  assert.equal(reached, 1);

  unsubscribeThrowing();
  unsubscribeCounting();
  clearDiagnosticLog();
  await settle();
  leaveDiagnosticMode();
});

test('nothing is recorded outside diagnostic mode', () => {
  clearDiagnosticLog();
  pushDiagnostic('messages.render.start', 'start');
  assert.equal(getDiagnosticLog().length, 0);
});
