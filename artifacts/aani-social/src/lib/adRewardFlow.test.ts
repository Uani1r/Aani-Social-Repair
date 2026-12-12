/**
 * اختبار مسار «اكسب مجاناً» من المحاولة الأولى — نقي بلا جهاز ولا شبكة.
 *
 * يثبت:
 *  1. المحاولة الأولى: الموافقة ← الجلسة ← التحميل ← العرض ← التحقق، والنجاح
 *     بعد صف مطالبة مؤكَّد خادمياً وحده.
 *  2. فشل تحميل مؤكد قبل العرض: إعادة تحميل واحدة آمنة بالجلسة نفسها.
 *  3. فشل التحميل مرتين: لا عرض ولا جلسة ثانية ولا منح.
 *  4. بدء العرض فشل: لا إعادة عرض تلقائية ولا مطالبة.
 *  5. إغلاق الإعلان (مبلغ مختلف) ليس نجاحاً.
 *  6. انقطاع/تأخر SSV: pending بلا نجاح ولا منح.
 *  7. رفض الموافقة أو فشلها المؤقت: لا جلسة ولا عرض.
 *  8. رمز خطأ آمن من الجسر (لا رسالة عامة ولا نص خام).
 *  9. منح واحد لكل جلسة: تكرار الإبلاغ ليس مكافأة ثانية.
 * 10. انتظار أسرع في النافذة الأولى، والنتيجة غير المؤكدة pending.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AD_REWARD_AMOUNT,
  adRewardErrorCode,
  createAdRewardSettlementGate,
  describeAdRewardOutcome,
  runAdRewardFlow,
  shouldRetryAdRewardLoad,
  waitForConfirmedReward,
  type AdRewardFlowSession,
  type AdRewardFlowSteps,
  type AdRewardOutcome,
  type AdRewardPhase,
} from './adRewardRules';

const SESSION: AdRewardFlowSession = {
  sessionId: 'session-1',
  adUnitId: 'ca-app-pub-9250862386959827/8116788307',
  customData: 'v1.payload.signature',
  rewardAmount: AD_REWARD_AMOUNT,
};

function baseSteps(overrides: Partial<AdRewardFlowSteps> = {}) {
  const calls = { session: 0, prepare: 0, show: 0, claim: 0 };
  const phases: AdRewardPhase[] = [];
  const steps: AdRewardFlowSteps = {
    consent: async () => ({ read: 'granted' }),
    session: async () => {
      calls.session += 1;
      return { ok: true, session: SESSION };
    },
    prepare: async () => {
      calls.prepare += 1;
      return { ok: true };
    },
    show: async () => {
      calls.show += 1;
      return { ok: true, amount: AD_REWARD_AMOUNT };
    },
    readClaim: async () => {
      calls.claim += 1;
      return { kind: 'success', reward: AD_REWARD_AMOUNT };
    },
    onPhase: (phase) => {
      phases.push(phase);
    },
    ...overrides,
  };
  return { steps, calls, phases };
}

test('المحاولة الأولى: الترتيب، والنجاح بعد التأكيد الخادمي وحده', async () => {
  const { steps, calls, phases } = baseSteps();
  const outcome = await runAdRewardFlow(steps);
  assert.deepEqual(outcome, { kind: 'success', reward: AD_REWARD_AMOUNT });
  // مرحلة واحدة لكل خطوة، وجلسة واحدة وعرض واحد.
  assert.equal(calls.session, 1);
  assert.equal(calls.prepare, 1);
  assert.equal(calls.show, 1);
  assert.equal(calls.claim, 1);
  assert.deepEqual(phases, ['consent', 'session', 'loading', 'showing', 'verifying']);
});

test('فشل تحميل مؤكد ثم إعادة تحميل آمنة بالجلسة نفسها', async () => {
  let prepared = 0;
  const { steps, calls } = baseSteps({
    prepare: async () => {
      prepared += 1;
      return prepared === 1 ? { ok: false, code: 'ERROR_CODE_NO_FILL' } : { ok: true };
    },
  });
  const outcome = await runAdRewardFlow(steps);
  assert.deepEqual(outcome, { kind: 'success', reward: AD_REWARD_AMOUNT });
  // لا جلسة ثانية ولا مطالبة مكررة: إعادة التحميل بالجلسة نفسها.
  assert.equal(prepared, 2);
  assert.equal(calls.session, 1);
  assert.equal(calls.show, 1);
});

test('فشل التحميل مرتين: لا عرض ولا جلسة ثانية ولا منح', async () => {
  const { steps, calls } = baseSteps({
    prepare: async () => {
      calls.prepare += 1;
      return { ok: false, code: 'ERROR_CODE_NO_FILL' };
    },
  });
  const outcome = await runAdRewardFlow(steps);
  assert.equal(outcome.kind, 'failed');
  assert.equal(outcome.kind === 'failed' ? outcome.code : '', 'ERROR_CODE_NO_FILL');
  assert.equal(calls.prepare, 2, 'إعادة محاولة واحدة فقط');
  assert.equal(calls.session, 1);
  assert.equal(calls.show, 0);
  assert.equal(calls.claim, 0);
});

test('بدء العرض فشل: لا إعادة عرض تلقائية ولا مطالبة', async () => {
  const { steps, calls } = baseSteps({
    show: async () => {
      calls.show += 1;
      return { ok: false, code: 'ERROR_CODE_INTERNAL_ERROR' };
    },
  });
  const outcome = await runAdRewardFlow(steps);
  assert.equal(outcome.kind, 'failed');
  assert.equal(calls.show, 1, 'عرض واحد فقط');
  assert.equal(calls.claim, 0, 'لا مطالبة بلا عرض');
});

test('إغلاق الإعلان ليس نجاحاً ولا مطالبة', async () => {
  const { steps, calls } = baseSteps({
    show: async () => {
      calls.show += 1;
      return { ok: true, amount: AD_REWARD_AMOUNT - 1 };
    },
  });
  const outcome = await runAdRewardFlow(steps);
  assert.deepEqual(outcome, { kind: 'dismissed' });
  assert.equal(calls.claim, 0);
});

test('تأخر SSV أو انقطاع: pending بلا نجاح ولا منح ولا عرض ثانٍ', async () => {
  const { steps, calls } = baseSteps({
    readClaim: async () => {
      calls.claim += 1;
      return { kind: 'pending' };
    },
  });
  const outcome = await runAdRewardFlow(steps);
  assert.deepEqual(outcome, { kind: 'pending' });
  assert.equal(calls.show, 1);
  assert.equal(calls.claim, 1);
  const view = describeAdRewardOutcome(outcome);
  assert.equal(view.tone, 'info');
  assert.equal(view.message.includes('لم تُضف'), true);
});

test('رفض الموافقة أو فشلها المؤقت: لا جلسة ولا تحميل ولا عرض', async () => {
  for (const [read, expected] of [
    ['denied', 'consent'],
    ['failed', 'consent_retry'],
  ] as const) {
    const { steps, calls } = baseSteps({
      consent: async () => ({ read, diagnostic: 'UMP stage=decision' }),
    });
    const outcome = await runAdRewardFlow(steps);
    assert.equal(outcome.kind, expected);
    assert.equal(calls.session, 0);
    assert.equal(calls.prepare, 0);
    assert.equal(calls.show, 0);
  }
});

test('الجلسة غير متاحة: رمز آمن بلا تحميل ولا عرض', async () => {
  const { steps, calls } = baseSteps({
    session: async () => ({ ok: false, code: 'session_unavailable' }),
  });
  const outcome = await runAdRewardFlow(steps);
  assert.deepEqual(outcome, { kind: 'unavailable', code: 'session_unavailable' });
  assert.equal(calls.prepare, 0);
  assert.equal(calls.show, 0);
});

test('منح واحد لكل جلسة: تكرار الإبلاغ ليس مكافأة ثانية', async () => {
  const gate = createAdRewardSettlementGate();
  assert.equal(gate.claim(SESSION.sessionId), true);
  assert.equal(gate.claim(SESSION.sessionId), false, 'نفس الجلسة مرتين');
  assert.equal(gate.claim('session-2'), true, 'جلسة أخرى');

  const { steps } = baseSteps({ settle: (sessionId) => gate.claim(sessionId) });
  const outcome = await runAdRewardFlow(steps);
  assert.deepEqual(outcome, { kind: 'success', reward: AD_REWARD_AMOUNT, duplicate: true });
  const view = describeAdRewardOutcome(outcome);
  assert.equal(view.tone, 'info');
  assert.equal(view.message.includes('مسبقاً'), true);
});

test('shouldRetryAdRewardLoad: مرة واحدة قبل العرض فقط', () => {
  assert.equal(shouldRetryAdRewardLoad({ attempt: 0, shown: false }), true);
  assert.equal(shouldRetryAdRewardLoad({ attempt: 1, shown: false }), false);
  assert.equal(shouldRetryAdRewardLoad({ attempt: 0, shown: true }), false);
});

test('adRewardErrorCode: رمز آمن فقط بلا رسالة أو عنوان', () => {
  assert.equal(adRewardErrorCode(3), '3');
  assert.equal(adRewardErrorCode('ERROR_CODE_NO_FILL'), 'ERROR_CODE_NO_FILL');
  assert.equal(adRewardErrorCode({ code: 10 }), '10');
  assert.equal(adRewardErrorCode({ code: 'NO_FILL' }), 'NO_FILL');
  assert.equal(adRewardErrorCode({ errorCode: 7 }), '7');
  // غير الآمن يُرفض: عنوان، مسافات، أو جسم بلا رمز.
  assert.equal(adRewardErrorCode('https://ads.example/path?user=1'), '');
  assert.equal(adRewardErrorCode('a message with spaces'), '');
  assert.equal(adRewardErrorCode({ message: 'boom' }), '');
  assert.equal(adRewardErrorCode(null), '');
  assert.equal(adRewardErrorCode(Number.NaN), '');
});

test('رسالة الفشل تحمل رمزه الحقيقي لا رسالة عامة', () => {
  const view = describeAdRewardOutcome({ kind: 'failed', code: 'ERROR_CODE_NO_FILL' });
  assert.equal(view.tone, 'error');
  assert.equal(view.message.includes('ERROR_CODE_NO_FILL'), true);
  const plain = describeAdRewardOutcome({ kind: 'failed' });
  assert.equal(plain.message.includes('('), false);
});

test('انتظار التأكيد: نافذة أسرع ثم الفاصل المعتاد، وغير المؤكد pending', async () => {
  const waits: number[] = [];
  let reads = 0;
  const pending = await waitForConfirmedReward({
    read: async () => {
      reads += 1;
      return { kind: 'pending' } satisfies AdRewardOutcome;
    },
    wait: async (ms) => {
      waits.push(ms);
    },
    attempts: 4,
    intervalMs: 1000,
    fastAttempts: 2,
    fastIntervalMs: 100,
  });
  assert.deepEqual(pending, { kind: 'pending' });
  assert.equal(reads, 4);
  assert.deepEqual(waits, [100, 100, 1000]);

  // وصول التأكيد في القراءة الثانية: نجاح بلا انتظار بعده.
  const settledWaits: number[] = [];
  let attempt = 0;
  const success = await waitForConfirmedReward({
    read: async () => {
      attempt += 1;
      return attempt >= 2
        ? { kind: 'success', reward: AD_REWARD_AMOUNT }
        : { kind: 'pending' };
    },
    wait: async (ms) => {
      settledWaits.push(ms);
    },
    attempts: 4,
    intervalMs: 1000,
    fastAttempts: 2,
    fastIntervalMs: 100,
  });
  assert.deepEqual(success, { kind: 'success', reward: AD_REWARD_AMOUNT });
  assert.deepEqual(settledWaits, [100]);
});
