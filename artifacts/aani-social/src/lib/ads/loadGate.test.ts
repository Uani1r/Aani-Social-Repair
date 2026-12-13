/**
 * الحدّ الزمني الشامل لطلب الإعلان — نقي بلا انتظار حقيقي.
 *
 * يثبت:
 *  1. يبدأ مرة واحدة (نداء ثانٍ لا يمدّده) وينتهي مرة واحدة.
 *  2. `clear` قبل الانتهاء يمنع `onExpire`، وانتهاء بعد `clear` لا يقع.
 *  3. خطأ `onExpire` لا يرمي من المؤقت.
 *  4. الافتراضي 20 ثانية، والمدخل غير الصالح يُسقط إلى الافتراضي.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { AD_REQUEST_DEADLINE_MS, createAdDeadline, type AdDeadlineTimer } from './loadGate';

/** مؤقت يدوي: يسجّل المهلة ولا ينفّذها إلا عند الطلب. */
function manualTimer() {
  const pending = new Map<number, { run: () => void; ms: number }>();
  let seq = 0;
  const timer: AdDeadlineTimer = {
    set(run, ms) {
      seq += 1;
      pending.set(seq, { run, ms });
      return seq;
    },
    clear(handle) {
      pending.delete(handle as number);
    },
  };
  const fireAll = () => {
    const queued = [...pending.values()];
    pending.clear();
    for (const entry of queued) entry.run();
  };
  return {
    timer,
    fireAll,
    count: () => pending.size,
    delay: () => [...pending.values()][0]?.ms ?? 0,
  };
}

test('الحدّ الشامل: يبدأ مرة وينتهي مرة، والبدء بعده لا يُعيد العدّ', () => {
  const timers = manualTimer();
  let expired = 0;
  const deadline = createAdDeadline({
    ms: 500,
    onExpire: () => {
      expired += 1;
    },
    timer: timers.timer,
  });
  assert.equal(deadline.running(), false, 'عدّ قبل البدء');
  deadline.start();
  deadline.start();
  assert.equal(timers.count(), 1, 'مؤقتان لحدّ واحد');
  assert.equal(deadline.running(), true, 'العدّ لم يبدأ');
  assert.equal(timers.delay(), 500, 'المهلة المضبوطة');
  timers.fireAll();
  assert.equal(expired, 1, 'الانتهاء لم يقع مرة واحدة');
  assert.equal(deadline.expired(), true);
  assert.equal(deadline.running(), false);
  // بدء بعد الانتهاء: لا عدّ ثانٍ ولا انتهاء ثانٍ.
  deadline.start();
  assert.equal(timers.count(), 0, 'أُعيد العدّ بعد الانتهاء');
  assert.equal(expired, 1, 'انتهاء مكرر');
});

test('clear قبل الانتهاء يمنع onExpire ولا انتهاء بعده', () => {
  const timers = manualTimer();
  let expired = 0;
  const deadline = createAdDeadline({
    onExpire: () => {
      expired += 1;
    },
    timer: timers.timer,
  });
  deadline.start();
  assert.equal(timers.count(), 1);
  deadline.clear();
  assert.equal(timers.count(), 0, 'المؤقت لم يُلغَ');
  assert.equal(deadline.running(), false);
  timers.fireAll();
  assert.equal(expired, 0, 'انتهاء بعد clear');
  assert.equal(deadline.expired(), false);
});

test('خطأ onExpire لا يرمي من المؤقت، والحدّ يبقى منتهياً', () => {
  const timers = manualTimer();
  const deadline = createAdDeadline({
    onExpire: () => {
      throw new Error('expire');
    },
    timer: timers.timer,
  });
  deadline.start();
  assert.doesNotThrow(() => timers.fireAll());
  assert.equal(deadline.expired(), true);
});

test('الافتراضي 20 ثانية والمدخل غير الصالح يُسقط إليه', () => {
  assert.equal(AD_REQUEST_DEADLINE_MS, 20_000);
  const timers = manualTimer();
  const deadline = createAdDeadline({
    ms: Number.NaN,
    onExpire: () => undefined,
    timer: timers.timer,
  });
  deadline.start();
  assert.equal(timers.delay(), AD_REQUEST_DEADLINE_MS, 'المهلة الافتراضية لم تُطبق');
});
