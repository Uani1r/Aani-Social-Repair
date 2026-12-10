/**
 * اختبار ترتيب تهيئة AdMob والموافقة — نقي بلا SDK وبلا شبكة.
 *
 * يثبت:
 *  1. الترتيب: التهيئة → معلومات الموافقة → النموذج عند توفره → canRequestAds
 *     → ATT على iOS وحده وبحالة notDetermined وحدها.
 *  2. لا نموذج عندما لا تعلن UMP توفّره، ولا ATT إذا رفضت الموافقة.
 *  3. فشل التهيئة أو معلومات الموافقة أو النموذج أو قراءتها → لا إعلان.
 *  4. فشل ATT أو رفض التتبع لا يمنع الإعلان غير المخصص.
 *  5. لا ATT على Android، ولا طلب تتبع عندما تكون الحالة غير notDetermined.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { runAdConsentFlow, type AdConsentFlowSteps } from '@/lib/adRewardRules';

function baseSteps(
  calls: string[],
  overrides: Partial<AdConsentFlowSteps> = {},
): AdConsentFlowSteps {
  return {
    platform: 'ios',
    async initialize() {
      calls.push('initialize');
    },
    async requestConsentInfo() {
      calls.push('requestConsentInfo');
      return { canRequestAds: false, isConsentFormAvailable: true };
    },
    async showConsentForm() {
      calls.push('showConsentForm');
    },
    async getConsentInfo() {
      calls.push('getConsentInfo');
      return { canRequestAds: true, isConsentFormAvailable: true };
    },
    async trackingStatus() {
      calls.push('trackingStatus');
      return 'notDetermined';
    },
    async requestTracking() {
      calls.push('requestTracking');
    },
    ...overrides,
  };
}

test('الترتيب: تهيئة ثم موافقة ثم نموذج ثم canRequestAds ثم ATT', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls));

  assert.deepEqual(calls, [
    'initialize',
    'requestConsentInfo',
    'showConsentForm',
    'getConsentInfo',
    'trackingStatus',
    'requestTracking',
  ]);
  assert.deepEqual(result, {
    canRequestAds: true,
    consentFormShown: true,
    trackingRequested: true,
  });
});

test('بلا نموذج متاح: لا يُعرض النموذج ولا تُعاد قراءة الحالة', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { canRequestAds: true, isConsentFormAvailable: false };
    },
  }));

  assert.equal(calls.includes('showConsentForm'), false, 'عُرض نموذج غير متاح');
  assert.equal(calls.includes('getConsentInfo'), false, 'قُرئت الحالة بلا نموذج');
  assert.equal(result.canRequestAds, true);
  assert.equal(result.consentFormShown, false);
});

test('رفض الموافقة: لا إعلان ولا ATT (fail-closed)', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    getConsentInfo: async () => {
      calls.push('getConsentInfo');
      return { canRequestAds: false, isConsentFormAvailable: true };
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.consentFormShown, true);
  assert.equal(calls.includes('trackingStatus'), false, 'قُرئت ATT بعد رفض الموافقة');
  assert.equal(calls.includes('requestTracking'), false, 'طُلب ATT بعد رفض الموافقة');
});

test('فشل التهيئة: لا معلومات موافقة ولا إعلان', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    initialize: async () => {
      calls.push('initialize');
      throw new Error('init');
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.deepEqual(calls, ['initialize']);
});

test('فشل معلومات الموافقة أو النموذج أو قراءتها: لا إعلان', async () => {
  const infoCalls: string[] = [];
  const info = await runAdConsentFlow(baseSteps(infoCalls, {
    requestConsentInfo: async () => {
      infoCalls.push('requestConsentInfo');
      throw new Error('consent');
    },
  }));
  assert.equal(info.canRequestAds, false);
  assert.deepEqual(infoCalls, ['initialize', 'requestConsentInfo']);

  const formCalls: string[] = [];
  const form = await runAdConsentFlow(baseSteps(formCalls, {
    showConsentForm: async () => {
      formCalls.push('showConsentForm');
      throw new Error('form');
    },
  }));
  assert.equal(form.canRequestAds, false);
  assert.equal(form.consentFormShown, false);
  assert.equal(formCalls.includes('trackingStatus'), false);

  const rereadCalls: string[] = [];
  const reread = await runAdConsentFlow(baseSteps(rereadCalls, {
    getConsentInfo: async () => {
      rereadCalls.push('getConsentInfo');
      throw new Error('reread');
    },
  }));
  assert.equal(reread.canRequestAds, false);
});

test('Android: لا ATT إطلاقاً', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, { platform: 'android' }));

  assert.equal(result.canRequestAds, true);
  assert.equal(result.trackingRequested, false);
  assert.equal(calls.includes('trackingStatus'), false);
  assert.equal(calls.includes('requestTracking'), false);
});

test('ATT على iOS: لا طلب عندما تكون الحالة غير notDetermined', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    trackingStatus: async () => {
      calls.push('trackingStatus');
      return 'denied';
    },
  }));

  assert.equal(result.canRequestAds, true);
  assert.equal(result.trackingRequested, false);
  assert.equal(calls.includes('requestTracking'), false, 'طُلب ATT بعد الرفض');
});

test('فشل ATT لا يمنع الإعلان غير المخصص', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    requestTracking: async () => {
      calls.push('requestTracking');
      throw new Error('att');
    },
  }));

  assert.equal(result.canRequestAds, true);
  assert.equal(result.trackingRequested, false);
});

test('التهيئة قبل كل استدعاء موافقة', async () => {
  const calls: string[] = [];
  let initialized = false;
  const mark = (name: string) => `${name}:${initialized ? 'after-init' : 'before-init'}`;

  const result = await runAdConsentFlow({
    platform: 'ios',
    async initialize() {
      initialized = true;
      calls.push('initialize');
    },
    async requestConsentInfo() {
      calls.push(mark('requestConsentInfo'));
      return { canRequestAds: false, isConsentFormAvailable: true };
    },
    async showConsentForm() {
      calls.push(mark('showConsentForm'));
    },
    async getConsentInfo() {
      calls.push(mark('getConsentInfo'));
      return { canRequestAds: true, isConsentFormAvailable: true };
    },
    async trackingStatus() {
      calls.push(mark('trackingStatus'));
      return 'notDetermined';
    },
    async requestTracking() {
      calls.push(mark('requestTracking'));
    },
  });

  assert.equal(result.canRequestAds, true);
  assert.deepEqual(calls, [
    'initialize',
    'requestConsentInfo:after-init',
    'showConsentForm:after-init',
    'getConsentInfo:after-init',
    'trackingStatus:after-init',
    'requestTracking:after-init',
  ]);
});
