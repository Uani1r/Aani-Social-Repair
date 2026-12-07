import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AD_REWARD_AMOUNT,
  AD_REWARD_MESSAGES,
  canRequestAdsAfterConsent,
  describeAdRewardOutcome,
  interpretAdRewardClaim,
  isPrivacyOptionsRequired,
  parseAdRewardSession,
  shouldRequestTracking,
  shouldShowConsentForm,
  waitForConfirmedReward,
  type AdRewardOutcome,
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
  assert.equal(describeAdRewardOutcome({ kind: 'unavailable' }).message, AD_REWARD_MESSAGES.unavailable);
  assert.equal(describeAdRewardOutcome({ kind: 'failed' }).tone, 'error');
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
