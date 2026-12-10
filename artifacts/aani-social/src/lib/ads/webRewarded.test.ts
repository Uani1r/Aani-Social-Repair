/**
 * اختبار ربط مكافأة الويب بالجلسة الخادمية وSSV — نقي بلا شبكة وبلا Capacitor.
 *
 * يثبت:
 *  1. المفتاح المغلق → `disabled` بلا جلسة وبلا عرض.
 *  2. وحدة المكافأة غير المضبوطة → `unavailable` بلا طلب جلسة.
 *  3. فشل الجلسة (شبكة/انتهاء/رد ناقص) → `unavailable` بلا عرض.
 *  4. الجلسة تُنشأ قبل العرض و`custom_data` الموقّع يُمرَّر إليه.
 *  5. النجاح فقط بعد صف مطالبة خادمي `granted` بقيمة 5.
 *  6. بلا تأكيد خادم → `pending` (قراءة متكررة بمهلة، ولا منح).
 *  7. إغلاق دون منح → تحقق خادمي محدود من المطالبة (لا dismissal فوري)،
 *     والنجاح إن تأكد الصف، و`pending` إن لم يتأكد، و`dismissed` عند الإلغاء.
 *  8. الإلغاء → `dismissed`، وفشل الشبكة/المهلة/لا مخزون → `failed`.
 *  9. تأكيد متأخر/مكرر → نجاح واحد بقيمة 5 وقراءات بلا تكرار المنح.
 * 10. الإلغاء قبل الجلسة أو بعدها وقبل العرض → لا عرض ولا منح.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  earnWebReward,
  type WebRewardDeps,
  type WebRewardedShowResult,
} from './webRewarded';
import {
  AD_REWARD_PLATFORM_HEADER,
  adRewardPlatformHeaders,
  interpretAdRewardClaim,
  type AdRewardOutcome,
  type AdRewardSession,
} from '@/lib/adRewardRules';

const session: AdRewardSession = {
  sessionId: 'session-1',
  adUnitId: 'unit-1',
  customData: 'signed-custom-data',
  rewardAmount: 5,
};

interface Harness {
  deps: WebRewardDeps;
  calls: string[];
  claimReads: () => number;
  showCalls: () => number;
}

/**
 * حزمة اختبار: التسجيل في الغلاف لا في التنفيذ الافتراضي، فالبديل الذي
 * يعيد نتيجة ثابتة (جلسة null، إغلاق، مطالبة معلّقة) يبقى مُسجَّلاً أيضاً.
 */
function createHarness(overrides: Partial<WebRewardDeps> = {}): Harness {
  const calls: string[] = [];
  let claimReads = 0;
  let showCalls = 0;

  const base: WebRewardDeps = {
    enabled: true,
    available: true,
    createSession: async () => session,
    showRewarded: async () => ({ status: 'granted' }),
    readClaim: async () => ({ kind: 'success', reward: 5 }),
    wait: async () => undefined,
    attempts: 3,
    intervalMs: 10,
  };
  const merged: WebRewardDeps = { ...base, ...overrides };

  const deps: WebRewardDeps = {
    ...merged,
    async createSession() {
      calls.push('session');
      return merged.createSession();
    },
    async showRewarded(input) {
      showCalls += 1;
      calls.push(`show:${input.customData}:${input.onReady() ? 'ready' : 'hold'}`);
      return merged.showRewarded(input);
    },
    async readClaim(sessionId) {
      claimReads += 1;
      calls.push(`claim:${sessionId}`);
      return merged.readClaim(sessionId);
    },
    async wait(ms) {
      calls.push(`wait:${ms}`);
      return merged.wait(ms);
    },
  };

  return {
    deps,
    calls,
    claimReads: () => claimReads,
    showCalls: () => showCalls,
  };
}

test('المفتاح المغلق يعيد disabled بلا جلسة ولا عرض', async () => {
  const harness = createHarness({ enabled: false });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'disabled' });
  assert.deepEqual(harness.calls, []);
});

test('غياب وحدة مكافأة الويب يعيد unavailable بلا طلب جلسة', async () => {
  const harness = createHarness({ available: false });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'unavailable' });
  assert.deepEqual(harness.calls, []);
});

test('فشل الجلسة الخادمية (شبكة/انتهاء/رد ناقص) يعيد unavailable بلا عرض', async () => {
  const harness = createHarness({ createSession: async () => null });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'unavailable' });
  assert.deepEqual(harness.calls, ['session']);
  assert.equal(harness.showCalls(), 0);
  assert.equal(harness.claimReads(), 0);
});

test('الجلسة تُنشأ قبل العرض وcustom_data الموقّع يُمرَّر إليه', async () => {
  const harness = createHarness();
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'success', reward: 5 });
  assert.deepEqual(harness.calls, [
    'session',
    'show:signed-custom-data:ready',
    'claim:session-1',
  ]);
  assert.equal(harness.showCalls(), 1);
});

test('بلا صف مطالبة مؤكَّد يبقى pending ولا يُمنح شيء', async () => {
  const harness = createHarness({
    readClaim: async () => ({ kind: 'pending' }),
  });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'pending' });
  // محاولات محدودة فقط: 3 قراءات وانتظاران.
  assert.equal(harness.claimReads(), 3);
  assert.deepEqual(harness.calls.slice(2), [
    'claim:session-1',
    'wait:10',
    'claim:session-1',
    'wait:10',
    'claim:session-1',
  ]);
});

test('إغلاق قبل المنح: تأكيد SSV اللاحق يعيد نجاحاً واحداً بقيمة 5', async () => {
  let reads = 0;
  const harness = createHarness({
    attempts: 3,
    // الإغلاق يسبق وصول المنح/تأكيد SSV: القراءة الأولى معلّقة، والثانية مؤكَّدة.
    readClaim: async () => {
      reads += 1;
      return reads < 2
        ? { kind: 'pending' }
        : interpretAdRewardClaim({ status: 'granted', reward_amount: 5 });
    },
    showRewarded: async (): Promise<WebRewardedShowResult> => ({ status: 'closed' }),
  });
  const outcome = await earnWebReward(harness.deps);
  // لا منح محلي: النجاح من صف المطالبة الخادمي بعد الإغلاق فقط.
  assert.deepEqual(outcome, { kind: 'success', reward: 5 });
  assert.equal(reads, 2, 'لم تُقرأ المطالبة حتى تأكيدها');
  assert.equal(harness.claimReads(), 2);
  assert.deepEqual(harness.calls, [
    'session',
    'show:signed-custom-data:ready',
    'claim:session-1',
    'wait:10',
    'claim:session-1',
  ]);
});

test('إغلاق بلا تأكيد بعد المحاولات: pending بلا منح ولا dismissal نهائي', async () => {
  const harness = createHarness({
    attempts: 3,
    readClaim: async () => ({ kind: 'pending' }),
    showRewarded: async (): Promise<WebRewardedShowResult> => ({ status: 'closed' }),
  });
  const outcome = await earnWebReward(harness.deps);
  // لم يصل تأكيد: لا عملات، والنتيجة عدم تأكيد لا إغلاق نهائي.
  assert.deepEqual(outcome, { kind: 'pending' });
  assert.equal(harness.claimReads(), 3, 'التحقق لم يُستنفد مرة واحدة');
});

test('إغلاق مع إلغاء قبل التحقق: dismissed بلا قراءة مطالبة', async () => {
  const controller = new AbortController();
  const harness = createHarness({
    signal: controller.signal,
    showRewarded: async (): Promise<WebRewardedShowResult> => {
      controller.abort();
      return { status: 'closed' };
    },
  });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'dismissed' });
  assert.equal(harness.claimReads(), 0, 'قُرئت المطالبة بعد الإلغاء');
});

test('الإلغاء dismissed، وفشل الشبكة أو المهلة أو غياب المخزون failed', async () => {
  const cases: Array<{ reason: string; expected: AdRewardOutcome }> = [
    { reason: 'cancelled', expected: { kind: 'dismissed' } },
    { reason: 'error', expected: { kind: 'failed' } },
    { reason: 'no_inventory', expected: { kind: 'failed' } },
    { reason: 'timeout', expected: { kind: 'failed' } },
  ];

  for (const item of cases) {
    const harness = createHarness({
      showRewarded: async () => ({ status: 'none', reason: item.reason }),
    });
    const outcome = await earnWebReward(harness.deps);
    assert.deepEqual(outcome, item.expected, item.reason);
    assert.equal(harness.claimReads(), 0, item.reason);
  }
});

test('تأكيد متأخر يُقرأ مرة أخيرة فقط ولا يُكرَّر المنح', async () => {
  let reads = 0;
  const harness = createHarness({
    readClaim: async () => {
      reads += 1;
      return reads >= 2
        ? { kind: 'success', reward: 5 }
        : { kind: 'pending' };
    },
  });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'success', reward: 5 });
  assert.equal(reads, 2);
  assert.equal(harness.showCalls(), 1);
  // قيمة المكافأة من صف الخادم فقط، ولا تُضاف ولا تُضاعف هنا.
  assert.equal('reward' in outcome ? outcome.reward : null, 5);
});

test('الإلغاء قبل الجلسة يعيد dismissed بلا جلسة ولا عرض', async () => {
  const controller = new AbortController();
  controller.abort();
  const harness = createHarness({ signal: controller.signal });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'dismissed' });
  assert.deepEqual(harness.calls, []);
});

test('الإلغاء بين الجلسة والعرض يمنع العرض', async () => {
  const controller = new AbortController();
  const harness = createHarness({
    signal: controller.signal,
    createSession: async () => {
      controller.abort();
      return session;
    },
  });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'dismissed' });
  assert.equal(harness.showCalls(), 0);
  assert.equal(harness.claimReads(), 0);
});

test('تكرار rewardedSlotGranted لا يضاعف المكافأة ولا يكرر قراءة المطالبة', async () => {
  let showCalls = 0;
  const harness = createHarness({
    showRewarded: async (input) => {
      showCalls += 1;
      // المتصفح يكرر حدث المنح: لا يزيد شيئاً هنا ولا يفتح مساراً ثانياً.
      input.onReady();
      input.onReady();
      return { status: 'granted' };
    },
  });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'success', reward: 5 });
  assert.equal(showCalls, 1, 'عُرض الإعلان أكثر من مرة');
  assert.equal(harness.claimReads(), 1, 'قُرئت المطالبة أكثر من مرة');
});

test('منح المتصفح لا يكفي: صف غير مؤكَّد أو بقيمة غير 5 لا يمنح', async () => {
  const rows: unknown[] = [
    null,
    { status: 'pending', reward_amount: 5 },
    { status: 'granted', reward_amount: 6 },
    { status: 'granted', reward_amount: 4 },
  ];

  for (const row of rows) {
    const harness = createHarness({
      attempts: 2,
      readClaim: async () => interpretAdRewardClaim(row),
    });
    const outcome = await earnWebReward(harness.deps);
    assert.deepEqual(outcome, { kind: 'pending' }, JSON.stringify(row));
  }

  // النجاح بصف `granted` بقيمة 5 بالضبط فقط.
  const confirmed = createHarness({
    readClaim: async () =>
      interpretAdRewardClaim({ status: 'granted', reward_amount: 5 }),
  });
  const outcome = await earnWebReward(confirmed.deps);
  assert.deepEqual(outcome, { kind: 'success', reward: 5 });
  assert.equal('reward' in outcome ? outcome.reward : null, 5);
});


test('الإلغاء بين الجلسة والجهوزية: onReady يرفض العرض ولا منح', async () => {
  const controller = new AbortController();
  const harness = createHarness({
    signal: controller.signal,
    showRewarded: async (input) => {
      // أُلغي المسار بعد إنشاء الجلسة وقبل جهوزية الإعلان.
      controller.abort();
      return input.onReady()
        ? { status: 'granted' }
        : { status: 'none', reason: 'cancelled' };
    },
  });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'dismissed' });
  assert.equal(harness.claimReads(), 0);
  // الجلسة أُنشئت مرة واحدة فقط، ولا عرض ثانٍ ولا مطالبة.
  assert.deepEqual(harness.calls.slice(0, 1), ['session']);
});


test('ترويسة المنصة: web وios وandroid فقط، وأي قيمة أخرى تُرفض', () => {
  // المتصفح يعلن web صريحاً لأن Safari على iPhone يشبه تطبيق iOS.
  assert.deepEqual(adRewardPlatformHeaders('web'), {
    [AD_REWARD_PLATFORM_HEADER]: 'web',
  });
  // التطبيقان يعلنان منصتهما من Capacitor.getPlatform().
  assert.deepEqual(adRewardPlatformHeaders(' IOS '), {
    [AD_REWARD_PLATFORM_HEADER]: 'ios',
  });
  assert.deepEqual(adRewardPlatformHeaders('android'), {
    [AD_REWARD_PLATFORM_HEADER]: 'android',
  });
  // منصة غير معروفة أو فارغة: لا ترويسة ولا طلب جلسة.
  assert.equal(adRewardPlatformHeaders(''), null);
  assert.equal(adRewardPlatformHeaders('   '), null);
  assert.equal(adRewardPlatformHeaders('linux'), null);
});


test('تأكيد في المحاولة الأخيرة بعد الإغلاق: نجاح واحد بقيمة 5', async () => {
  let reads = 0;
  const harness = createHarness({
    attempts: 3,
    readClaim: async () => {
      reads += 1;
      return reads < 3
        ? { kind: 'pending' }
        : interpretAdRewardClaim({ status: 'granted', reward_amount: 5 });
    },
    showRewarded: async (): Promise<WebRewardedShowResult> => ({ status: 'closed' }),
  });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'success', reward: 5 });
  assert.equal(reads, 3, 'التحقق لم يصل إلى المحاولة الأخيرة');
  // لا قراءة ولا انتظار بعد النجاح: المسار ينتهي عند أول صف مؤكَّد.
  assert.equal(harness.claimReads(), 3);
});

test('الإغلاق مع تكرار الأحداث: لا يفتح تحققاً ثانياً ولا يضاعف المكافأة', async () => {
  let showCalls = 0;
  let reads = 0;
  const harness = createHarness({
    attempts: 2,
    readClaim: async () => {
      reads += 1;
      return reads < 2
        ? { kind: 'pending' }
        : interpretAdRewardClaim({ status: 'granted', reward_amount: 5 });
    },
    showRewarded: async (input) => {
      showCalls += 1;
      // إغلاق مكرر ومنح مكرر بعد الإغلاق: نتيجة واحدة فقط.
      input.onReady();
      input.onReady();
      return { status: 'closed' };
    },
  });
  const outcome = await earnWebReward(harness.deps);
  assert.deepEqual(outcome, { kind: 'success', reward: 5 });
  assert.equal(showCalls, 1, 'عُرض الإعلان أكثر من مرة');
  assert.equal(reads, 2, 'فُتح تحقق ثانٍ أو تكررت القراءة');
});
