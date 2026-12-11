import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AD_REWARD_AMOUNT,
  AD_REWARD_MESSAGES,
  adConsentDecision,
  canRequestAdsAfterConsent,
  consentDecision,
  consentOutcomeForAdReward,
  createSharedConsentGate,
  describeAdRewardOutcome,
  interpretAdRewardClaim,
  isPrivacyOptionsRequired,
  parseAdRewardSession,
  shouldRequestTracking,
  shouldShowConsentForm,
  shouldShowConsentFormFor,
  runAdConsentFlow,
  usesAndroidConsentGate,
  waitForConfirmedReward,
  type AdRewardOutcome,
  type ConsentRead,
} from './adRewardRules';

test('رسالة النجاح تُعرض فقط بقيمة 5 عملات مؤكدة', () => {
  const outcome = describeAdRewardOutcome({ kind: 'success', reward: AD_REWARD_AMOUNT });
  assert.equal(outcome.tone, 'success');
  assert.ok(outcome.message.includes('5'));
  assert.ok(outcome.message.includes('تأكيد الخادم'));
});

test('لا نص نجاح لأي نتيجة غير مؤكدة', () => {
  const outcomes: AdRewardOutcome[] = [
    { kind: 'pending' },
    { kind: 'unavailable' },
    { kind: 'disabled' },
    { kind: 'consent' },
    { kind: 'consent_retry' },
    { kind: 'failed' },
    { kind: 'dismissed' },
    { kind: 'unauthenticated' },
  ];
  for (const outcome of outcomes) {
    const view = describeAdRewardOutcome(outcome);
    assert.notEqual(view.tone, 'success', outcome.kind);
    assert.ok(view.message.length > 0, outcome.kind);
  }
  assert.equal(describeAdRewardOutcome({ kind: 'pending' }).message, AD_REWARD_MESSAGES.pending);
  assert.equal(describeAdRewardOutcome({ kind: 'disabled' }).message, AD_REWARD_MESSAGES.disabled);
  assert.equal(describeAdRewardOutcome({ kind: 'consent' }).message, AD_REWARD_MESSAGES.consent);
  assert.equal(
    describeAdRewardOutcome({ kind: 'consent_retry' }).message,
    AD_REWARD_MESSAGES.consentRetry,
  );
  assert.equal(describeAdRewardOutcome({ kind: 'unavailable' }).message, AD_REWARD_MESSAGES.unavailable);
  assert.equal(describeAdRewardOutcome({ kind: 'failed' }).tone, 'error');
});

test('الفشل المؤقت لا يُعرض برسالة رفض الموافقة', () => {
  // فشل قراءة UMP (معلومات/نموذج/تهيئة) ليس رفضاً: لا «اضبط خيارات
  // الخصوصية» ولا ادّعاء أن المستخدم لم يمنح الموافقة.
  const retry = describeAdRewardOutcome({ kind: 'consent_retry', diagnostic: 'UMP stage=request_info' });
  assert.equal(retry.message, `${AD_REWARD_MESSAGES.consentRetry} (UMP stage=request_info)`);
  assert.equal(retry.message.includes(AD_REWARD_MESSAGES.consent), false, 'ظهرت رسالة الرفض في فشل مؤقت');
  assert.equal(retry.message.includes('خيارات الخصوصية'), false, 'توجيه إلى خيارات الخصوصية بلا رفض');

  // والرفض الصريح وحده يحمل رسالة خيارات الخصوصية والتشخيص.
  const denied = describeAdRewardOutcome({ kind: 'consent', diagnostic: 'UMP stage=decision status=REQUIRED' });
  assert.equal(denied.message, `${AD_REWARD_MESSAGES.consent} (UMP stage=decision status=REQUIRED)`);
});

test('قراءة الموافقة تُترجم إلى نتيجة مكافأة بلا رفض مُلفَّق', () => {
  // منح يكمل الطلب؛ رفض صريح رسالة الخصوصية؛ فشل مؤقت رسالة إعادة المحاولة.
  assert.equal(consentOutcomeForAdReward('granted'), null);
  assert.deepEqual(consentOutcomeForAdReward('denied'), { kind: 'consent', diagnostic: '' });
  assert.deepEqual(consentOutcomeForAdReward('failed'), { kind: 'consent_retry', diagnostic: '' });
  assert.deepEqual(consentOutcomeForAdReward('failed', ' UMP stage=initialize '), {
    kind: 'consent_retry',
    diagnostic: 'UMP stage=initialize',
  });

  // منطقة لا تتطلب نموذجاً (NOT_REQUIRED) تصل إلى منح عبر المسار الحقيقي،
  // فلا تُنتج أي رسالة منع: يُكمل الطلب.
  const notRequired: ConsentRead = 'granted';
  assert.equal(consentOutcomeForAdReward(notRequired), null);
});

test('موافقة UMP: لا طلب إعلان إلا بـcanRequestAds صريحة', () => {
  assert.equal(canRequestAdsAfterConsent({ canRequestAds: true }), true);
  assert.equal(canRequestAdsAfterConsent({ canRequestAds: false }), false);
  assert.equal(canRequestAdsAfterConsent({}), false);
  assert.equal(canRequestAdsAfterConsent(null), false);
  assert.equal(canRequestAdsAfterConsent(undefined), false);
});

test('نموذج الموافقة يُعرض فقط عند توفره', () => {
  assert.equal(shouldShowConsentForm({ isConsentFormAvailable: true }), true);
  assert.equal(shouldShowConsentForm({ isConsentFormAvailable: false }), false);
  assert.equal(shouldShowConsentForm({}), false);
  assert.equal(shouldShowConsentForm(null), false);
});

test('خيارات الخصوصية مطلوبة فقط بحالة required', () => {
  assert.equal(isPrivacyOptionsRequired({ privacyOptionsRequirementStatus: 'required' }), true);
  assert.equal(isPrivacyOptionsRequired({ privacyOptionsRequirementStatus: 'notRequired' }), false);
  assert.equal(isPrivacyOptionsRequired({}), false);
});

test('ATT يُطلب فقط في notDetermined ولا يمنع الإعلان عند الرفض', () => {
  assert.equal(shouldRequestTracking('notDetermined'), true);
  assert.equal(shouldRequestTracking('denied'), false);
  assert.equal(shouldRequestTracking('restricted'), false);
  assert.equal(shouldRequestTracking('authorized'), false);
  assert.equal(shouldRequestTracking(''), false);
  assert.equal(shouldRequestTracking(undefined), false);
});

test('جلسة الإعلان: تُقبل فقط بحقولها الكاملة وقيمة 5', () => {
  const valid = {
    ok: true,
    session_id: 's-1',
    ad_unit_id: 'unit-1',
    custom_data: 'v1.payload.signature',
    reward_amount: 5,
  };
  assert.deepEqual(parseAdRewardSession(valid), {
    sessionId: 's-1',
    adUnitId: 'unit-1',
    customData: 'v1.payload.signature',
    rewardAmount: 5,
  });

  for (const broken of [
    null,
    undefined,
    'response',
    { ok: false },
    { ...valid, ok: false },
    { ...valid, session_id: '' },
    { ...valid, ad_unit_id: '' },
    { ...valid, custom_data: '' },
    { ...valid, reward_amount: 6 },
    { ...valid, reward_amount: '5' },
    { ...valid, reward_amount: undefined },
  ]) {
    assert.equal(parseAdRewardSession(broken), null, JSON.stringify(broken));
  }
});

test('قراءة المطالبة: ناجحة فقط بحالة granted وبقيمة 5', () => {
  assert.deepEqual(interpretAdRewardClaim(null), { kind: 'pending' });
  assert.deepEqual(interpretAdRewardClaim({ status: 'pending', reward_amount: 5 }), { kind: 'pending' });
  assert.deepEqual(interpretAdRewardClaim({ status: 'granted', reward_amount: 4 }), { kind: 'pending' });
  assert.deepEqual(interpretAdRewardClaim({ status: 'granted', reward_amount: 5 }), {
    kind: 'success',
    reward: 5,
  });
});

test('الانتظار: يقرأ حتى تأكيد الخادم ثم يتوقف', async () => {
  const reads: AdRewardOutcome[] = [
    { kind: 'pending' },
    { kind: 'pending' },
    { kind: 'success', reward: 5 },
  ];
  let index = 0;
  let waits = 0;
  const outcome = await waitForConfirmedReward({
    read: async () => reads[index++] ?? { kind: 'pending' },
    wait: async () => {
      waits += 1;
    },
    attempts: 5,
    intervalMs: 1,
  });
  assert.deepEqual(outcome, { kind: 'success', reward: 5 });
  assert.equal(index, 3);
  assert.equal(waits, 2);
});

test('الإعلان المغلق بلا صف مؤكد = pending بلا منح', async () => {
  let waits = 0;
  const outcome = await waitForConfirmedReward({
    read: async () => ({ kind: 'pending' }),
    wait: async () => {
      waits += 1;
    },
    attempts: 3,
    intervalMs: 1,
  });
  assert.deepEqual(outcome, { kind: 'pending' });
  assert.equal(waits, 2);
});

test('خطأ قراءة المطالبة لا يُحوَّل إلى نجاح', async () => {
  const outcome = await waitForConfirmedReward({
    read: async () => {
      throw new Error('network');
    },
    wait: async () => undefined,
    attempts: 1,
    intervalMs: 1,
  }).catch(() => ({ kind: 'failed' as const }));
  assert.notEqual(outcome.kind, 'success');
});


test('بوّابة الموافقة: قراءة واحدة مشتركة، والرفض الصريح يُحفظ حتى خيارات الخصوصية', async () => {
  // ردّان بالترتيب: رفض صريح أولاً ثم منح بعد أن يغيّر المستخدم خيارات الخصوصية.
  const answers: ConsentRead[] = ['denied', 'granted'];
  let runs = 0;
  const gate = createSharedConsentGate(async () => {
    const answer = answers[runs] ?? 'failed';
    runs += 1;
    return answer;
  });

  // نداءان متزامنان (Feed وReels مثلاً): قراءة UMP واحدة لا قراءتان.
  const [first, second] = await Promise.all([gate.ensure(), gate.ensure()]);
  assert.equal(runs, 1, 'نداءان متزامنان يفتحان قراءتين');
  assert.equal(first, false);
  assert.equal(second, false);

  // رفض صريح محفوظ: لا نموذج موافقة جديد على كل إعلان.
  assert.equal(await gate.ensure(), false);
  assert.equal(runs, 1, 'الرفض المحفوظ أعاد السؤال');

  // بعد نموذج خيارات الخصوصية: تُقرأ الموافقة من جديد وتُحترم المنح.
  gate.reset();
  assert.equal(await gate.ensure(), true);
  assert.equal(runs, 2);

  // المنح محفوظ أيضاً: لا سؤال ثالث قبل كل إعلان.
  assert.equal(await gate.ensure(), true);
  assert.equal(runs, 2);
});

test('فشل قراءة الموافقة ليس رفضاً محفوظاً', async () => {
  // فشل قراءة، فشل نموذج، فشل إعادة قراءة، ثم نجاح: كل فشل يعيد المحاولة.
  const answers: ConsentRead[] = ['failed', 'failed', 'failed', 'granted'];
  let runs = 0;
  const gate = createSharedConsentGate(async () => {
    const answer = answers[runs] ?? 'granted';
    runs += 1;
    return answer;
  });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.equal(await gate.ensure(), false);
    assert.equal(runs, attempt + 1, 'الفشل المؤقت مُنع من إعادة المحاولة');
  }
  assert.equal(await gate.ensure(), true);
  assert.equal(runs, 4);
});

test('reset أثناء قراءة معلّقة: النتيجة القديمة لا تُخزَّن بعدها', async () => {
  // القراءة القديمة تُكمل بالرفض بعد reset، والقراءة الجديدة تمنح.
  let runs = 0;
  const pendingReads: Array<(read: ConsentRead) => void> = [];
  const gate = createSharedConsentGate(() => {
    runs += 1;
    return new Promise<ConsentRead>((resolve) => {
      pendingReads.push(resolve);
    });
  });

  // 1) قراءة قديمة معلّقة.
  const stale = gate.ensure();
  assert.equal(runs, 1);

  // 2) reset أثناء تعليقها: يُبطل قرارها.
  gate.reset();

  // 3) إغلاق القراءة القديمة بالرفض بعد reset: لا تُخزَّن.
  pendingReads[0]?.('denied');
  assert.equal(await stale, false);
  assert.equal(runs, 1, 'القراءة القديمة لم تُكمل بعد');

  // 4) قراءة جديدة تمنح الموافقة: هي وحدها التي تُحفظ.
  const fresh = gate.ensure();
  assert.equal(runs, 2, 'القراءة الجديدة لم تبدأ');
  pendingReads[1]?.('granted');
  assert.equal(await fresh, true);

  // الرفض القديم لم يُخزَّن: المحاولة التالية تُقرأ من القرار الجديد (منح).
  assert.equal(await gate.ensure(), true);
  assert.equal(runs, 2, 'القرار القديم أُعيد تخزينه أو قُرئت الموافقة ثالثاً');
});

test('iOS والويب بلا تغيير: البوّابة لـAndroid وحده، والفشل يُحفظ كما كان', async () => {
  // Android وحده يقرأ ببوّابة الموافقة الجديدة.
  assert.equal(usesAndroidConsentGate('android'), true);
  assert.equal(usesAndroidConsentGate('ios'), false, 'تغيّر مسار iOS');
  assert.equal(usesAndroidConsentGate('web'), false, 'تغيّر مسار الويب');
  assert.equal(usesAndroidConsentGate(''), false);

  // سلوك iOS والويب السابق: وعد واحد يُحفظ حتى الفشل، وبلا إعادة محاولة.
  let runs = 0;
  const legacy = createSharedConsentGate(async () => {
    runs += 1;
    return 'failed';
  }, { keepFailureAsDenial: true });

  assert.equal(await legacy.ensure(), false);
  assert.equal(await legacy.ensure(), false);
  assert.equal(runs, 1, 'الفشل لم يُحفظ كما كان في iOS والويب');
});


test('canRequestAds=false بلا نموذج: فشل مؤقت لا تحفظه بوابة Android رفضاً', async () => {
  // قراءة تمرّ بترتيب UMP الحقيقي: لا نموذج متاح، و`canRequestAds` false.
  let consent = false;
  let reads = 0;
  const gate = createSharedConsentGate(async (): Promise<ConsentRead> => {
    reads += 1;
    const result = await runAdConsentFlow({
      platform: 'android',
      async initialize() {},
      async requestConsentInfo() {
        return { canRequestAds: consent, isConsentFormAvailable: false };
      },
      async showConsentForm() {
        throw new Error('نموذج موافقة غير متاح');
      },
      async trackingStatus() {
        return 'notDetermined';
      },
      async requestTracking() {},
    });
    return result.outcome;
  });

  // الطلب الأول: بلا نموذج = فشل مؤقت، فلا إعلان الآن.
  assert.equal(await gate.ensure(), false);

  // لم يُحفظ رفضاً: الطلب التالي يقرأ الموافقة من جديد فيحترم المنح.
  consent = true;
  assert.equal(await gate.ensure(), true);
  assert.equal(reads, 2, 'الفشل حُفظ رفضاً فلم تُقرأ الموافقة مرة ثانية');

  // والمنح محفوظ بعد ذلك: لا قراءة ثالثة.
  assert.equal(await gate.ensure(), true);
  assert.equal(reads, 2);
});


test('قرار موافقة Android: canRequestAds وحدها تسمح، والحالات الأربع مع false لا تسمح', () => {
  // الحالة وحدها ليست إذناً: `canRequestAds === true` هي الإذن الوحيد.
  for (const status of ['NOT_REQUIRED', 'OBTAINED', 'REQUIRED', 'UNKNOWN']) {
    assert.equal(
      adConsentDecision({ status, canRequestAds: true, isConsentFormAvailable: false }, false),
      'granted',
      `${status} مع canRequestAds=true يجب أن تسمح`,
    );
    assert.notEqual(
      adConsentDecision({ status, canRequestAds: false, isConsentFormAvailable: false }, false),
      'granted',
      `${status} مع canRequestAds=false لا يجوز أن تسمح`,
    );
  }

  // `false` لا يُحوَّل إلى `true`: ولا حتى بـ`NOT_REQUIRED` أو `OBTAINED`.
  assert.equal(adConsentDecision({ status: 'NOT_REQUIRED', canRequestAds: false }, false), 'failed');
  assert.equal(adConsentDecision({ status: 'OBTAINED', canRequestAds: false }, false), 'failed');
  assert.equal(adConsentDecision({ status: 'UNKNOWN', canRequestAds: false }, false), 'failed');
  assert.equal(adConsentDecision({ canRequestAds: false }, false), 'failed');
  assert.equal(adConsentDecision(null, false), 'failed');

  // نموذج مطلوب: لا منح قبل عرضه، والرفض لا يُعلَن قبل عرضه.
  assert.equal(
    adConsentDecision({ status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false }, false),
    'required',
  );
  assert.equal(
    adConsentDecision({ status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false }, true),
    'denied',
  );
  // نموذج مطلوب وغير متاح: فشل مؤقت يُعاد لا رفض.
  assert.equal(
    adConsentDecision({ status: 'REQUIRED', isConsentFormAvailable: false, canRequestAds: false }, false),
    'failed',
  );
});

test('نموذج الموافقة يُعرض عندما تطلبه UMP فقط', () => {
  // Android: `NOT_REQUIRED`/`OBTAINED` بلا إذن = فشل مؤقت، لا نموذج بلا سبب.
  assert.equal(
    shouldShowConsentFormFor('android', { status: 'NOT_REQUIRED', canRequestAds: false, isConsentFormAvailable: true }),
    false,
  );
  assert.equal(
    shouldShowConsentFormFor('android', { status: 'OBTAINED', canRequestAds: false, isConsentFormAvailable: true }),
    false,
  );
  // ويُعرض حين تطلبه UMP فعلاً.
  assert.equal(
    shouldShowConsentFormFor('android', { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true }),
    true,
  );
  // وبلا نموذج متاح لا يُعرض.
  assert.equal(
    shouldShowConsentFormFor('android', { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: false }),
    false,
  );
  // iOS والويب: كما كانا (توفّر النموذج وحده).
  assert.equal(
    shouldShowConsentFormFor('ios', { status: 'NOT_REQUIRED', canRequestAds: false, isConsentFormAvailable: true }),
    true,
  );
});

test('iOS والويب: canRequestAds وحدها، وحالة UMP لا تغيّر قرارهما', () => {
  assert.equal(consentDecision('ios', { status: 'NOT_REQUIRED', canRequestAds: false }, false), 'failed');
  assert.equal(consentDecision('web', { status: 'NOT_REQUIRED', canRequestAds: false }, false), 'failed');
  assert.equal(consentDecision('ios', { canRequestAds: true }, false), 'granted');
  assert.equal(consentDecision('ios', { canRequestAds: false }, true), 'denied');
});

test('بوّابة Android: NOT_REQUIRED بلا إذن لا تُحفظ منحاً، وبالإذن تُحفظ مرة واحدة', async () => {
  // حالة NOT_REQUIRED مع canRequestAds=false: لا إذن، فلا منح ولا رفض محفوظ.
  let consented = false;
  let reads = 0;
  const gate = createSharedConsentGate(async (): Promise<ConsentRead> => {
    reads += 1;
    const result = await runAdConsentFlow({
      platform: 'android',
      async initialize() {},
      async requestConsentInfo() {
        return { status: 'NOT_REQUIRED', canRequestAds: consented, isConsentFormAvailable: false };
      },
      async showConsentForm() {
        throw new Error('نموذج غير متاح في هذه المنطقة');
      },
      async trackingStatus() {
        return 'notDetermined';
      },
      async requestTracking() {},
    });
    return result.outcome;
  });

  // بلا إذن: لا طلب إعلان، ولا قرار محفوظ، فالطلب التالي يقرأ من جديد.
  assert.equal(await gate.ensure(), false);
  assert.equal(gate.snapshot(), null, 'حُفظ قرار بلا إذن');
  assert.equal(reads, 1);

  // بإذن UMP الصريح: منح يُحفظ فلا قراءة ثالثة.
  consented = true;
  assert.equal(await gate.ensure(), true);
  assert.equal(reads, 2);
  assert.equal(await gate.ensure(), true);
  assert.equal(reads, 2, 'أُعيدت قراءة UMP بعد منح لا يتغيّر');
  assert.equal(gate.snapshot(), 'granted');
});

test('بوّابة Android: snapshot يفرّق الرفض الصريح من الفشل المؤقت', async () => {
  // فشل مؤقت: لا قرار محفوظ، فالطلب التالي يقرأ من جديد.
  const failedGate = createSharedConsentGate(async (): Promise<ConsentRead> => 'failed');
  assert.equal(await failedGate.ensure(), false);
  assert.equal(failedGate.snapshot(), null, 'الفشل المؤقت حُفظ قراراً');

  // رفض صريح: يُحفظ فلا يُعاد السؤال، ويُعرض رفضاً لا فشلاً.
  const deniedGate = createSharedConsentGate(async (): Promise<ConsentRead> => 'denied');
  assert.equal(await deniedGate.ensure(), false);
  assert.equal(deniedGate.snapshot(), 'denied');

  // منح صريح: يُحفظ منحاً.
  const grantedGate = createSharedConsentGate(async (): Promise<ConsentRead> => 'granted');
  assert.equal(await grantedGate.ensure(), true);
  assert.equal(grantedGate.snapshot(), 'granted');

  // بعد خيارات الخصوصية: القرار يُمحى فلا يبقى رفض قديم.
  deniedGate.reset();
  assert.equal(deniedGate.snapshot(), null);
});
