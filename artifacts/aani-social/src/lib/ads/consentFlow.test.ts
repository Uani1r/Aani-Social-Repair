/**
 * اختبار ترتيب الموافقة وتهيئة AdMob — نقي بلا SDK وبلا شبكة.
 *
 * الترتيب المفروض من `docs/consent.md` في `@capacitor-community/admob@8.5.1`:
 * معلومات الموافقة → النموذج عند توفره → إعادة القراءة → `canRequestAds` →
 * تهيئة واحدة → ATT على iOS وحده.
 *
 * يثبت:
 *  1. `requestConsentInfo` قبل التهيئة دائماً.
 *  2. النموذج وإعادة القراءة بعده قبل التهيئة.
 *  3. `canRequestAds === true` شرط للتهيئة والتحميل (fail-closed).
 *  4. فشل المعلومات أو النموذج أو إعادة القراءة يمنع التهيئة والإعلان.
 *  5. فشل التهيئة يمنع تحميل الإعلان.
 *  6. ATT على iOS وحده، وبحالة notDetermined وحدها، وبلا مطالبة ثانية إن
 *     عُرض نموذج UMP (رسائل IDFA تتولى المطالبة).
 *  7. فشل ATT لا يمنع الإعلان غير المخصص.
 *  8. التهيئة المشتركة تُنفَّذ مرة واحدة، وفشلها يسمح بمحاولة تالية.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createSharedInitializer,
  runAdConsentFlow,
  type AdConsentFlowSteps,
} from '@/lib/adRewardRules';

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

/** موضع الاستدعاء في السجل، أو -1 إن لم يقع. */
function at(calls: string[], name: string): number {
  return calls.indexOf(name);
}

test('الترتيب: معلومات ثم نموذج ثم إعادة قراءة ثم تهيئة', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls));

  assert.deepEqual(calls, [
    'requestConsentInfo',
    'showConsentForm',
    'getConsentInfo',
    'initialize',
  ]);
  assert.deepEqual(result, {
    canRequestAds: true,
    consentFormShown: true,
    trackingRequested: false,
    outcome: 'granted',
  });
});

test('معلومات الموافقة قبل التهيئة دائماً', async () => {
  const calls: string[] = [];
  await runAdConsentFlow(baseSteps(calls));

  assert.ok(at(calls, 'requestConsentInfo') >= 0, 'لم تُطلب معلومات الموافقة');
  assert.ok(
    at(calls, 'requestConsentInfo') < at(calls, 'initialize'),
    'سُبقت التهيئة لمعلومات الموافقة',
  );
});

test('النموذج وإعادة القراءة بعده قبل التهيئة', async () => {
  const calls: string[] = [];
  await runAdConsentFlow(baseSteps(calls));

  assert.ok(at(calls, 'showConsentForm') >= 0, 'لم يُعرض النموذج المتاح');
  assert.ok(
    at(calls, 'showConsentForm') < at(calls, 'initialize'),
    'سُبقت التهيئة لعرض النموذج',
  );
  assert.ok(
    at(calls, 'showConsentForm') < at(calls, 'getConsentInfo'),
    'لم تُعد قراءة الموافقة بعد النموذج',
  );
  assert.ok(
    at(calls, 'getConsentInfo') < at(calls, 'initialize'),
    'سُبقت التهيئة لإعادة قراءة الموافقة',
  );
});

test('بلا نموذج متاح: لا نموذج ولا إعادة قراءة، والتهيئة بعد الموافقة', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { canRequestAds: true, isConsentFormAvailable: false };
    },
  }));

  assert.equal(calls.includes('showConsentForm'), false, 'عُرض نموذج غير متاح');
  assert.equal(calls.includes('getConsentInfo'), false, 'قُرئت الحالة بلا نموذج');
  assert.ok(at(calls, 'requestConsentInfo') < at(calls, 'initialize'), 'التهيئة قبل الموافقة');
  // بلا نموذج UMP: ATT يُطلب بعد التهيئة وبحالة notDetermined.
  assert.ok(at(calls, 'initialize') < at(calls, 'trackingStatus'), 'ATT قبل التهيئة');
  assert.ok(
    at(calls, 'trackingStatus') < at(calls, 'requestTracking'),
    'طُلب ATT قبل قراءة حالته',
  );
  assert.equal(result.canRequestAds, true);
  assert.equal(result.consentFormShown, false);
  assert.equal(result.trackingRequested, true);
});

test('canRequestAds=false: لا تهيئة ولا ATT ولا إعلان (fail-closed)', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    getConsentInfo: async () => {
      calls.push('getConsentInfo');
      return { canRequestAds: false, isConsentFormAvailable: true };
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.consentFormShown, true);
  // رفض صريح أعلنته UMP: قرار محفوظ لا فشل مؤقت.
  assert.equal(result.outcome, 'denied');
  assert.equal(calls.includes('initialize'), false, 'تهيئة بلا موافقة');
  assert.equal(calls.includes('trackingStatus'), false, 'قُرئت ATT بعد رفض الموافقة');
  assert.equal(calls.includes('requestTracking'), false, 'طُلب ATT بعد رفض الموافقة');
});

test('فشل معلومات الموافقة: لا تهيئة ولا إعلان', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      throw new Error('consent');
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.consentFormShown, false);
  // فشل طلب المعلومات: فشل مؤقت، لا رفض محفوظ.
  assert.equal(result.outcome, 'failed');
  assert.deepEqual(calls, ['requestConsentInfo']);
});

test('فشل نموذج الموافقة: لا تهيئة ولا إعلان', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    showConsentForm: async () => {
      calls.push('showConsentForm');
      throw new Error('form');
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.consentFormShown, false);
  assert.equal(result.outcome, 'failed');
  assert.equal(calls.includes('initialize'), false, 'تهيئة بعد فشل النموذج');
  assert.equal(calls.includes('trackingStatus'), false);
});

test('فشل إعادة قراءة الموافقة بعد النموذج: لا تهيئة ولا إعلان', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    getConsentInfo: async () => {
      calls.push('getConsentInfo');
      throw new Error('reread');
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.outcome, 'failed');
  assert.deepEqual(calls, ['requestConsentInfo', 'showConsentForm', 'getConsentInfo']);
});

test('فشل التهيئة: لا تحميل إعلان', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    initialize: async () => {
      calls.push('initialize');
      throw new Error('init');
    },
  }));

  assert.equal(result.canRequestAds, false);
  // فشل التهيئة بعد موافقة صريحة: فشل مؤقت، لا رفض.
  assert.equal(result.outcome, 'failed');
  assert.equal(calls.includes('trackingStatus'), false, 'ATT بعد فشل التهيئة');
  assert.deepEqual(calls, [
    'requestConsentInfo',
    'showConsentForm',
    'getConsentInfo',
    'initialize',
  ]);
});

test('Android: لا ATT إطلاقاً', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, { platform: 'android' }));

  assert.equal(result.canRequestAds, true);
  assert.equal(result.trackingRequested, false);
  assert.equal(calls.includes('trackingStatus'), false);
  assert.equal(calls.includes('requestTracking'), false);
});

test('iOS بعد عرض نموذج UMP: لا مطالبة ATT ثانية', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls));

  // نموذج UMP عُرض (رسائل IDFA تتولى المطالبة) فلا مطالبة ثانية.
  assert.equal(result.consentFormShown, true);
  assert.equal(result.trackingRequested, false);
  assert.equal(calls.includes('trackingStatus'), false, 'قُرئت ATT بعد نموذج UMP');
  assert.equal(calls.includes('requestTracking'), false, 'طُلب ATT بعد نموذج UMP');
});

test('ATT على iOS: لا طلب عندما تكون الحالة غير notDetermined', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { canRequestAds: true, isConsentFormAvailable: false };
    },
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
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { canRequestAds: true, isConsentFormAvailable: false };
    },
    requestTracking: async () => {
      calls.push('requestTracking');
      throw new Error('att');
    },
  }));

  assert.equal(result.canRequestAds, true);
  assert.equal(result.trackingRequested, false);
});

test('التهيئة المشتركة: نداء واحد والنداءات المتزامنة تنتظره', async () => {
  let runs = 0;
  const initialize = createSharedInitializer(async () => {
    runs += 1;
  });

  await Promise.all([initialize(), initialize()]);
  await initialize();
  assert.equal(runs, 1, 'تهيئة متكررة أو متزامنة');
});

test('التهيئة المشتركة: فشلها يسمح بمحاولة تالية', async () => {
  let runs = 0;
  const initialize = createSharedInitializer(async () => {
    runs += 1;
    if (runs === 1) throw new Error('init');
  });

  await assert.rejects(() => initialize(), 'فشل التهيئة لم يُبلَّغ');
  await initialize();
  assert.equal(runs, 2, 'لم تُعد المحاولة بعد الفشل');
});


test('canRequestAds=false بلا نموذج متاح: فشل مؤقت لا رفض', async () => {
  // UMP يعلن عدم توفر النموذج ويرفض الطلب: لا دليل على رفض أعلنه المستخدم.
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { canRequestAds: false, isConsentFormAvailable: false };
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.consentFormShown, false);
  // لا نموذج عُرض: فشل مؤقت يُعاد، لا رفض يُحفظ في بوابة Android.
  assert.equal(result.outcome, 'failed');
  assert.equal(calls.includes('showConsentForm'), false, 'عُرض نموذج غير متاح');
  assert.equal(calls.includes('initialize'), false, 'تهيئة بلا موافقة');
  assert.deepEqual(calls, ['requestConsentInfo']);
});


test('Android بلا حاجة إلى نموذج (NOT_REQUIRED): لا يُمنع الإعلان وcanRequestAds=false', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    platform: 'android',
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      // منطقة لا تتطلب نموذج موافقة: الحالة NOT_REQUIRED، وcanRequestAds false.
      return { status: 'NOT_REQUIRED', canRequestAds: false, isConsentFormAvailable: false };
    },
  }));

  // غياب النموذج ليس رفضاً: لا نموذج ولا إعادة قراءة.
  assert.equal(calls.includes('showConsentForm'), false, 'عُرض نموذج لا تتطلبه المنطقة');
  assert.equal(calls.includes('getConsentInfo'), false, 'قُرئت الحالة بلا نموذج');
  // UMP تقول: لا موافقة مطلوبة، فيُكمل الطلب بعد التهيئة.
  assert.equal(result.canRequestAds, true);
  assert.equal(result.outcome, 'granted');
  assert.equal(calls.includes('initialize'), true, 'لا تهيئة بعد سماح UMP');
});

test('Android مطالب بالموافقة وفشل النموذج: فشل مؤقت لا رفض', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    platform: 'android',
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true };
    },
    showConsentForm: async () => {
      calls.push('showConsentForm');
      throw new Error('form load failed');
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.outcome, 'failed');
  assert.equal(calls.includes('initialize'), false, 'تهيئة قبل اكتمال الموافقة');
});

test('Android مطالب بالموافقة ورفض بعد النموذج: لا طلب إعلان', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    platform: 'android',
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true };
    },
    getConsentInfo: async () => {
      calls.push('getConsentInfo');
      return { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true };
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.outcome, 'denied');
  assert.equal(calls.includes('showConsentForm'), true, 'لم يُعرض النموذج المطلوب');
  assert.equal(calls.includes('initialize'), false, 'طلب إعلان بـcanRequestAds=false');
});

test('Android حالة موافقة غير محددة: فشل مؤقت يُعاد', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    platform: 'android',
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { status: 'UNKNOWN', canRequestAds: false, isConsentFormAvailable: false };
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.outcome, 'failed');
  assert.equal(calls.includes('initialize'), false, 'تهيئة بلا قرار موافقة');
});
