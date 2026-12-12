import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AD_REWARD_AMOUNT,
  interpretAdRewardClaim,
  type AdRewardOutcome,
} from './adRewardRules';
import {
  AD_REWARD_PHASE_LABELS,
  adRewardPhaseLabel,
  createAdRewardPressController,
} from './adRewardUi';

function pendingGate() {
  let release!: (outcome: AdRewardOutcome) => void;
  const promise = new Promise<AdRewardOutcome>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** كل النتائج التي لا تمنح شيئاً (لا نجاح ولا قيمة مكافأة). */
const NON_SUCCESS_OUTCOMES: AdRewardOutcome[] = [
  { kind: 'pending' },
  { kind: 'dismissed' },
  { kind: 'failed' },
  { kind: 'unavailable' },
  { kind: 'disabled' },
  { kind: 'consent' },
  { kind: 'unauthenticated' },
  // صف غير مؤكَّد أو بقيمة مختلفة ليس نجاحاً.
  interpretAdRewardClaim({ status: 'pending', reward_amount: AD_REWARD_AMOUNT }),
  interpretAdRewardClaim({ status: 'granted', reward_amount: AD_REWARD_AMOUNT - 1 }),
];

test('الضغط يبدأ نداءً واحداً لمكافأة الإعلان', async () => {
  let calls = 0;
  const controller = createAdRewardPressController({
    earn: async () => {
      calls += 1;
      return { kind: 'success', reward: AD_REWARD_AMOUNT };
    },
  });

  const result = await controller.press();
  assert.equal(calls, 1);
  assert.equal(result?.tone, 'success');
  assert.equal(result?.reward, AD_REWARD_AMOUNT);
});

test('الضغط المتكرر أثناء التنفيذ لا يبدأ إعلاناً ثانياً', async () => {
  const gate = pendingGate();
  let calls = 0;
  const controller = createAdRewardPressController({
    earn: () => {
      calls += 1;
      return gate.promise;
    },
  });

  const first = controller.press();
  assert.equal(controller.isRunning(), true);
  assert.equal(await controller.press(), null, 'الضغط الثاني يُهمل');
  assert.equal(calls, 1, 'نداء واحد فقط للمكافأة');

  gate.release({ kind: 'success', reward: AD_REWARD_AMOUNT });
  await first;
  assert.equal(controller.isRunning(), false, 'القفل يُحرَّر بعد الانتهاء');

  // بعد الانتهاء يُسمح بضغط جديد (لا قفل دائم).
  const again = createAdRewardPressController({
    earn: async () => ({ kind: 'success', reward: AD_REWARD_AMOUNT }),
  });
  assert.ok(await again.press());
});

test('النجاح يُعرض فقط بعد تأكيد خادمي بقيمة 5', async () => {
  const claim = interpretAdRewardClaim({
    status: 'granted',
    reward_amount: AD_REWARD_AMOUNT,
  });
  const controller = createAdRewardPressController({ earn: async () => claim });

  const result = await controller.press();
  assert.equal(result?.tone, 'success');
  assert.equal(result?.reward, AD_REWARD_AMOUNT);
  assert.ok(result?.message.includes('تأكيد الخادم'));
});

test('إلغاء الإعلان أو عدم اكتمال المشاهدة: بلا مكافأة', async () => {
  const controller = createAdRewardPressController({
    earn: async () => ({ kind: 'dismissed' }),
  });

  const result = await controller.press();
  assert.equal(result?.reward, null);
  assert.notEqual(result?.tone, 'success');
  assert.ok(result?.message.includes('لم تُضف'));
});

test('فشل التحقق الخادمي: بلا مكافأة', async () => {
  for (const outcome of [
    { kind: 'pending' },
    { kind: 'failed' },
    interpretAdRewardClaim({ status: 'pending', reward_amount: AD_REWARD_AMOUNT }),
    interpretAdRewardClaim({ status: 'granted', reward_amount: AD_REWARD_AMOUNT - 1 }),
  ] as AdRewardOutcome[]) {
    const controller = createAdRewardPressController({ earn: async () => outcome });
    const result = await controller.press();
    assert.equal(result?.reward, null);
    assert.notEqual(result?.tone, 'success');
  }
});

test('عدم توفر AdMob أو عدم دعم المنصة: بلا مكافأة وبلا نجاح', async () => {
  for (const kind of ['unavailable', 'disabled'] as const) {
    const controller = createAdRewardPressController({
      earn: async () => ({ kind }),
    });
    const result = await controller.press();
    assert.equal(result?.reward, null);
    assert.equal(result?.tone, 'info');
    assert.notEqual(result?.tone, 'success');
  }
});

test('فشل الشبكة أو انتهاء المهلة: بلا مكافأة', async () => {
  const failed = createAdRewardPressController({
    earn: async () => ({ kind: 'failed' }),
  });
  const failedResult = await failed.press();
  assert.equal(failedResult?.reward, null);
  assert.equal(failedResult?.tone, 'error');

  // خطأ غير معالَج داخل المسار (مهلة/شبكة) لا يُسقط الواجهة ولا يمنح.
  const thrown = createAdRewardPressController({
    earn: async () => {
      throw new Error('timeout');
    },
  });
  const thrownResult = await thrown.press();
  assert.equal(thrownResult?.reward, null);
  assert.equal(thrownResult?.tone, 'error');
  assert.equal(thrown.isRunning(), false, 'القفل يُحرَّر بعد الخطأ');
});

test('لا نص نجاح ولا منح من العميل في أي نتيجة غير مؤكدة', async () => {
  for (const outcome of NON_SUCCESS_OUTCOMES) {
    const controller = createAdRewardPressController({ earn: async () => outcome });
    const result = await controller.press();
    assert.ok(result);
    assert.notEqual(result?.tone, 'success', `نبرة خاطئة لـ${outcome.kind}`);
    assert.equal(result?.reward, null, `منح خاطئ لـ${outcome.kind}`);
  }
});


test('كل مرحلة انتظار لها نصها، ولا نص نجاح قبل التأكيد', () => {
  // المراحل الخمس: موافقة، جلسة، تحميل، عرض، تحقق.
  assert.deepEqual(
    Object.keys(AD_REWARD_PHASE_LABELS).sort(),
    ['consent', 'loading', 'session', 'showing', 'verifying'],
  );
  for (const phase of ['consent', 'session', 'loading', 'showing', 'verifying'] as const) {
    const label = adRewardPhaseLabel(phase);
    assert.ok(label.length > 0, `لا نص للمرحلة ${phase}`);
    // لا نص نجاح ولا قيمة مكافأة في مرحلة انتظار.
    assert.equal(/عملات|حصلت/.test(label), false, `نص نجاح في المرحلة ${phase}`);
  }
  // قبل أول مرحلة: نص تجهيز عام بلا ادعاء تقدم.
  assert.equal(adRewardPhaseLabel(null), 'جارٍ تجهيز الإعلان…');
  assert.equal(adRewardPhaseLabel(undefined), 'جارٍ تجهيز الإعلان…');
});
