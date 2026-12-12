/**
 * اختبار دورة حياة إعلان وسم الشعبية — نقي بلا SDK ولا DOM.
 *
 * يثبت: عرضاً واحداً لكل فتح، ومنع التحميل المكرر، وفشل تحميل مخفياً بلا
 * إعادة، وإغلاقاً يفصل الموارد مرة واحدة ويمنع العرض بعده، وخلفية تُخفي
 * وعودة تستأنف مرة واحدة، وانتقالاً للخلفية أثناء التحميل لا يعرض إعلاناً
 * غير مرئي.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createPopularitySlotLifecycle,
  type PopularitySlotSteps,
} from './popularitySlot';

/**
 * خطوات وهمية: التحميل يُحسم يدوياً (`settle`/`fail`)، وكل نداء يُسجَّل،
 * فلا يعتمد الاختبار على SDK ولا على عنصر DOM.
 */
function setup(overrides: Partial<PopularitySlotSteps> = {}) {
  const calls = { load: 0, pause: 0, resume: 0, dispose: 0 };
  let settleLoad: (loaded: boolean) => void = () => undefined;
  let failLoad: (error: unknown) => void = () => undefined;
  const steps: PopularitySlotSteps = {
    load: () => {
      calls.load += 1;
      return new Promise<boolean>((resolve, reject) => {
        settleLoad = resolve;
        failLoad = reject;
      });
    },
    pause: async () => {
      calls.pause += 1;
      return true;
    },
    resume: () => {
      calls.resume += 1;
      return true;
    },
    dispose: async () => {
      calls.dispose += 1;
    },
    ...overrides,
  };
  return {
    calls,
    lifecycle: createPopularitySlotLifecycle(steps),
    settle: (loaded: boolean) => settleLoad(loaded),
    fail: (error: unknown) => failLoad(error),
  };
}

test('عرض الإعلان: تحميل واحد ثم عرض داخل النافذة', async () => {
  const { calls, lifecycle, settle } = setup();
  const outcome = lifecycle.start();
  assert.equal(calls.load, 1, 'التحميل لم يبدأ');
  settle(true);
  assert.equal(await outcome, 'shown');
  assert.equal(lifecycle.shown(), true);
  assert.equal(lifecycle.closed(), false);
  assert.equal(calls.dispose, 0, 'تنظيف قبل الإغلاق');
});

test('منع التحميل المكرر: النداء الثاني ينتظر النتيجة نفسها', async () => {
  const { calls, lifecycle, settle } = setup();
  const first = lifecycle.start();
  const second = lifecycle.start();
  assert.equal(first, second, 'وعدان لتحميل واحد');
  assert.equal(calls.load, 1);
  settle(true);
  assert.equal(await first, 'shown');
  // إعادة الرسم بعد العرض لا تطلب إعلاناً ثانياً.
  assert.equal(await lifecycle.start(), 'shown');
  assert.equal(calls.load, 1, 'تحميل مكرر بعد العرض');
});

test('فشل التحميل: لا إعلان في هذه الفتحة ولا إعادة تلقائية', async () => {
  const { calls, lifecycle, settle } = setup();
  const outcome = lifecycle.start();
  settle(false);
  assert.equal(await outcome, 'failed');
  assert.equal(lifecycle.shown(), false, 'إعلان معروض بعد فشل');
  assert.equal(await lifecycle.start(), 'failed');
  assert.equal(calls.load, 1, 'إعادة تحميل تلقائية بعد الفشل');
});

test('استثناء التحميل يُعامل كفشل بلا رمي', async () => {
  const { lifecycle, fail } = setup();
  const outcome = lifecycle.start();
  fail(new Error('bridge unavailable'));
  assert.equal(await outcome, 'failed');
});

test('الخلفية تُخفي والعودة تُظهر مرة واحدة لكل تحوّل', async () => {
  const { calls, lifecycle, settle } = setup();
  const outcome = lifecycle.start();
  settle(true);
  await outcome;
  lifecycle.background();
  // إخفاء واحد فقط: النداء المكرر بلا تحوّل لا يكرر الإخفاء.
  lifecycle.background();
  assert.equal(calls.pause, 1);
  assert.equal(lifecycle.shown(), false, 'إعلان ظاهر في الخلفية');
  lifecycle.foreground();
  assert.equal(calls.resume, 1);
  assert.equal(lifecycle.shown(), true);
  lifecycle.foreground();
  assert.equal(calls.resume, 1, 'استئناف مكرر بلا انتقال');
});

test('انتقال للخلفية أثناء التحميل: اكتماله لا يعرض إعلاناً مرئياً', async () => {
  const { calls, lifecycle, settle } = setup();
  const outcome = lifecycle.start();
  lifecycle.background();
  settle(true);
  assert.equal(await outcome, 'shown');
  assert.equal(lifecycle.shown(), false, 'عرض في الخلفية');
  assert.equal(calls.pause, 1);
  lifecycle.foreground();
  assert.equal(calls.resume, 1);
  assert.equal(lifecycle.shown(), true);
});

test('إغلاق النافذة أثناء التحميل: لا عرض بعده وتنظيف واحد', async () => {
  const { calls, lifecycle, settle } = setup();
  const outcome = lifecycle.start();
  const closing = lifecycle.close();
  settle(true);
  assert.equal(await outcome, 'dismissed');
  await closing;
  assert.equal(lifecycle.shown(), false, 'عرض بعد الإغلاق');
  assert.equal(lifecycle.closed(), true);
  assert.equal(calls.dispose, 1);
  // إغلاق ثانٍ لا يفصل مديراً آخر ولا يحرر مرجعاً إضافياً.
  await lifecycle.close();
  assert.equal(calls.dispose, 1, 'تنظيف مكرر');
});

test('لا استئناف بعد إغلاق النافذة', async () => {
  const { calls, lifecycle, settle } = setup();
  const outcome = lifecycle.start();
  settle(true);
  await outcome;
  await lifecycle.close();
  lifecycle.foreground();
  assert.equal(calls.resume, 0, 'استئناف بعد الإغلاق');
  assert.equal(lifecycle.shown(), false);
});

test('فشل الإخفاء لا يُعلن نجاح تنظيف ولا يمنع الإغلاق', async () => {
  let pauses = 0;
  let disposes = 0;
  let settleLoad: (loaded: boolean) => void = () => undefined;
  const lifecycle = createPopularitySlotLifecycle({
    load: () =>
      new Promise<boolean>((resolve) => {
        settleLoad = resolve;
      }),
    pause: async () => {
      pauses += 1;
      return false;
    },
    resume: () => true,
    dispose: async () => {
      disposes += 1;
    },
  });
  const outcome = lifecycle.start();
  settleLoad(true);
  await outcome;
  lifecycle.background();
  // فشل الإخفاء لا يعني إعلان ظهور: الإعلان لا يُعدّ مرئياً.
  assert.equal(pauses, 1);
  assert.equal(lifecycle.shown(), false);
  await lifecycle.close();
  assert.equal(disposes, 1);
});
