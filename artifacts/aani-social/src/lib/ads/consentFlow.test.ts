/**
 * اختبار ترتيب الموافقة وتهيئة AdMob — نقي بلا SDK وبلا شبكة.
 *
 * العقد الفعلي في `@capacitor-community/admob@8.5.1` (v8.5.1) على Android
 * (`AdConsentExecutor.java` و`src/consent/consent-definition.interface.ts`):
 *   - `requestConsentInfo()` يعيد `{ status, isConsentFormAvailable, canRequestAds,
 *     privacyOptionsRequirementStatus }`، و`status` واحدة من NOT_REQUIRED أو
 *     OBTAINED أو REQUIRED أو UNKNOWN.
 *   - `showConsentForm()` يعيد قيم UMP **بعد** النموذج، ويحمّل النموذج ويعرضه
 *     فقط عندما تطلبه UMP.
 *   - لا يوجد على الجسر `getConsentInfo` إطلاقاً، فطلب قراءة ثانية بعد النموذج
 *     يُرفض دائماً على Android (وهذا سبب فشل الموافقة الدائم قبل هذا الإصلاح).
 *
 * يثبت:
 *  1. `requestConsentInfo` قبل التهيئة دائماً.
 *  2. النموذج قبل التهيئة، وقيمه المُعادة هي قراءة ما بعده: لا قراءة ثانية.
 *  3. `canRequestAds === true` وحدها تسمح بطلب الإعلان: NOT_REQUIRED أو OBTAINED
 *     مع `false` فشل مؤقت لا منح ولا رفض، وREQUIRED لا تسمح قبل النموذج،
 *     وUNKNOWN أو قيم غائبة أو غير متوقعة = فشل مؤقت.
 *  4. فشل المعلومات أو النموذج أو التهيئة يمنع التهيئة والإعلان، ولا يُحفظ رفضاً.
 *  5. ATT على iOS وحده، وبحالة notDetermined، وبلا مطالبة ثانية إن عُرض نموذج.
 *  6. التشخيص يسمّي المرحلة والقيم الحقيقية بلا بيانات شخصية.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createAdInitializationLifecycle,
  createSharedConsentGate,
  createSharedInitializer,
  createSingleFlightOperation,
  describeAdConsentDiagnostic,
  readAdConsentDiagnostic,
  runAdConsentFlow,
  type AdConsentFlowSteps,
} from '@/lib/adRewardRules';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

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
      // عقد الجسر: النموذج يعيد حالة UMP بعده، وهي قراءة ما بعد النموذج.
      return { status: 'OBTAINED', canRequestAds: true, isConsentFormAvailable: true };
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

test('الترتيب: معلومات ثم نموذج (وقيمه بعده) ثم تهيئة', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls));

  // لا قراءة ثانية بعد النموذج: قيمه المُعادة هي القراءة (عقد الجسر).
  assert.deepEqual(calls, ['requestConsentInfo', 'showConsentForm', 'initialize']);
  assert.equal(result.canRequestAds, true);
  assert.equal(result.consentFormShown, true);
  assert.equal(result.trackingRequested, false);
  assert.equal(result.outcome, 'granted');
  assert.equal(result.diagnostic.stage, 'granted');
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

test('النموذج قبل التهيئة، وبلا قراءة ثانية بعده', async () => {
  const calls: string[] = [];
  await runAdConsentFlow(baseSteps(calls));

  assert.ok(at(calls, 'showConsentForm') >= 0, 'لم يُعرض النموذج المتاح');
  assert.ok(
    at(calls, 'showConsentForm') < at(calls, 'initialize'),
    'سُبقت التهيئة لعرض النموذج',
  );
  // لا نداء ثالث لقراءة الحالة: الجسر لا يعرف `getConsentInfo`.
  assert.equal(calls.length, 3, 'قراءة ثانية بعد النموذج');
});

test('بلا نموذج متاح: لا نموذج، والتهيئة بعد الموافقة', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { canRequestAds: true, isConsentFormAvailable: false };
    },
  }));

  assert.equal(calls.includes('showConsentForm'), false, 'عُرض نموذج غير متاح');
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

test('canRequestAds=false بعد النموذج: رفض صريح لا تهيئة ولا ATT', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    showConsentForm: async () => {
      calls.push('showConsentForm');
      return { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true };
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

test('فشل معلومات الموافقة: فشل مؤقت وتشخيصه بمرحلة الطلب', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      throw new Error('Timeout. Check your connection.');
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.consentFormShown, false);
  // فشل طلب المعلومات: فشل مؤقت، لا رفض محفوظ.
  assert.equal(result.outcome, 'failed');
  assert.deepEqual(calls, ['requestConsentInfo']);
  // التشخيص يسمّي المرحلة والقيم: القيم غابت ورسالة الرفض محفوظة.
  assert.equal(result.diagnostic.stage, 'request_info');
  assert.equal(result.diagnostic.status, 'missing');
  assert.equal(result.diagnostic.canRequestAds, 'missing');
  assert.equal(result.diagnostic.error, 'Timeout. Check your connection.');
});

test('فشل نموذج الموافقة: فشل مؤقت لا تهيئة', async () => {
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
  assert.equal(result.diagnostic.stage, 'form');
  assert.equal(calls.includes('initialize'), false, 'تهيئة بعد فشل النموذج');
  assert.equal(calls.includes('trackingStatus'), false);
});

test('نموذج نجح بلا قيم UMP بعده: فشل مؤقت لا منح', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    showConsentForm: async () => {
      calls.push('showConsentForm');
      return undefined;
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.outcome, 'failed');
  assert.equal(result.diagnostic.stage, 'read_after_form');
  assert.deepEqual(calls, ['requestConsentInfo', 'showConsentForm']);
});

test('فشل التهيئة: فشل مؤقت لا تحميل إعلان', async () => {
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
  assert.equal(result.diagnostic.stage, 'initialize');
  assert.equal(calls.includes('trackingStatus'), false, 'ATT بعد فشل التهيئة');
  assert.deepEqual(calls, ['requestConsentInfo', 'showConsentForm', 'initialize']);
});

test('Android: لا ATT إطلاقاً', async () => {
  const calls: string[] = [];
  // Android بحالته الصريحة: موافقة مطلوبة ونموذج متاح، ثم منح بعده.
  const result = await runAdConsentFlow(baseSteps(calls, {
    platform: 'android',
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true };
    },
  }));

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
});

test('Android بلا حاجة إلى نموذج (NOT_REQUIRED) وبلا إذن: فشل مؤقت لا منح ولا رفض', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    platform: 'android',
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      // حالة المنطقة NOT_REQUIRED، لكن UMP لم تمنح الإذن: canRequestAds=false.
      return { status: 'NOT_REQUIRED', canRequestAds: false, isConsentFormAvailable: false };
    },
  }));

  // الحالة وحدها ليست إذناً: لا إعلان، ولا نموذج بلا سبب، ولا رفض مُلفَّق.
  assert.equal(calls.includes('showConsentForm'), false, 'عُرض نموذج لا تتطلبه المنطقة');
  assert.equal(result.canRequestAds, false);
  assert.equal(result.outcome, 'failed');
  assert.equal(calls.includes('initialize'), false, 'تهيئة بلا إذن من UMP');
  // التشخيص يثبت القيم التي وصلت: حالة صريحة بلا إذن.
  assert.equal(result.diagnostic.stage, 'decision');
  assert.equal(result.diagnostic.status, 'NOT_REQUIRED');
  assert.equal(result.diagnostic.canRequestAds, 'false');
  assert.equal(result.diagnostic.formAvailable, 'false');
});

test('Android: الحالات الأربع مع canRequestAds=false لا تسمح أبداً', async () => {
  // `false` لا يُحوَّل إلى `true`، وNOT_REQUIRED/OBTAINED ليستا إذناً بذاتهما.
  for (const status of ['NOT_REQUIRED', 'OBTAINED', 'REQUIRED', 'UNKNOWN']) {
    const calls: string[] = [];
    const result = await runAdConsentFlow(baseSteps(calls, {
      platform: 'android',
      requestConsentInfo: async () => {
        calls.push('requestConsentInfo');
        return { status, canRequestAds: false, isConsentFormAvailable: false };
      },
      showConsentForm: async () => {
        calls.push('showConsentForm');
        throw new Error('نموذج مطلوب وغير متاح');
      },
    }));

    assert.equal(result.canRequestAds, false, `${status}: سماح بلا إذن`);
    assert.notEqual(result.outcome, 'granted', `${status}: منح بلا إذن`);
    assert.equal(calls.includes('initialize'), false, `${status}: تهيئة بلا إذن`);
    assert.equal(result.diagnostic.canRequestAds, 'false', `${status}: تشخيص خاطئ`);
    // الحالات التي لا تطلب UMP فيها نموذجاً أو لا تُعلم الحالة: فشل مؤقت لا رفض.
    if (status !== 'REQUIRED') {
      assert.equal(result.outcome, 'failed', `${status}: لُفظ رفضاً بلا رفض`);
    }
  }
});

test('Android: الحالات الأربع مع canRequestAds=true تسمح وتُكمل بالتهيئة', async () => {
  for (const status of ['NOT_REQUIRED', 'OBTAINED', 'REQUIRED', 'UNKNOWN']) {
    const calls: string[] = [];
    const result = await runAdConsentFlow(baseSteps(calls, {
      platform: 'android',
      requestConsentInfo: async () => {
        calls.push('requestConsentInfo');
        return { status, canRequestAds: true, isConsentFormAvailable: false };
      },
    }));

    assert.equal(result.outcome, 'granted', `${status}: لم تُمنح مع canRequestAds=true`);
    assert.equal(calls.includes('initialize'), true, `${status}: لا تهيئة بعد الإذن`);
    assert.equal(result.diagnostic.status, status);
    assert.equal(result.diagnostic.canRequestAds, 'true');
  }
});

test('Android موافقة مكتسبة (OBTAINED) بلا نموذج: تُكمل بالتهيئة', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    platform: 'android',
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { status: 'OBTAINED', canRequestAds: true, isConsentFormAvailable: false };
    },
  }));

  assert.equal(result.outcome, 'granted');
  assert.equal(calls.includes('showConsentForm'), false, 'عُرض نموذج بعد موافقة مكتسبة');
  assert.equal(result.diagnostic.status, 'OBTAINED');
});

test('Android REQUIRED وفشل النموذج: فشل مؤقت لا رفض', async () => {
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
  assert.equal(result.diagnostic.stage, 'form');
  assert.equal(calls.includes('initialize'), false, 'تهيئة قبل اكتمال الموافقة');
});

test('Android REQUIRED ورفض بعد النموذج: لا طلب إعلان', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    platform: 'android',
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true };
    },
    // قيم الجسر بعد النموذج: لا منح بعد النموذج.
    showConsentForm: async () => {
      calls.push('showConsentForm');
      return { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true };
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.outcome, 'denied');
  assert.equal(calls.includes('showConsentForm'), true, 'لم يُعرض النموذج المطلوب');
  assert.equal(calls.includes('initialize'), false, 'طلب إعلان بـcanRequestAds=false');
});

test('Android حالة موافقة غير محددة (UNKNOWN): فشل مؤقت يُعاد', async () => {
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
  assert.equal(result.diagnostic.stage, 'decision');
  assert.equal(result.diagnostic.status, 'UNKNOWN');
  assert.equal(calls.includes('initialize'), false, 'تهيئة بلا قرار موافقة');
});

test('قيم جسر غير متوقعة أو غائبة: فشل مؤقت لا منح', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    platform: 'android',
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      // قيمة غير منطقية من الجسر: نص 'true' وحالة غائبة ونموذج غائب.
      return {
        status: undefined,
        canRequestAds: 'true' as unknown as boolean,
        isConsentFormAvailable: undefined,
      };
    },
  }));

  assert.equal(result.canRequestAds, false);
  assert.equal(result.outcome, 'failed');
  assert.equal(calls.includes('initialize'), false, 'تهيئة بقيم غير متوقعة');
  assert.equal(result.diagnostic.status, 'missing');
  assert.equal(result.diagnostic.canRequestAds, 'missing');
  assert.equal(result.diagnostic.formAvailable, 'missing');
});

test('التشخيص آمن: حقول محددة، بلا بيانات شخصية، ونص مقصوص', () => {
  const diagnostic = readAdConsentDiagnostic(
    'request_info',
    { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true },
    new Error('Error: timeout\nin aani.social/user@example.com ' + 'x'.repeat(200)),
  );

  assert.deepEqual(Object.keys(diagnostic).sort(), [
    'canRequestAds',
    'error',
    'formAvailable',
    'privacyOptions',
    'stage',
    'status',
  ]);
  assert.equal(diagnostic.stage, 'request_info');
  assert.equal(diagnostic.status, 'REQUIRED');
  assert.equal(diagnostic.canRequestAds, 'false');
  assert.equal(diagnostic.formAvailable, 'true');
  assert.equal(diagnostic.privacyOptions, 'missing');
  // الرسالة مقصوصة على 80 حرفاً بلا أسطر، والبريد والنص الطويل محجوبان.
  assert.ok(diagnostic.error.length > 0 && diagnostic.error.length <= 80);
  assert.equal(diagnostic.error.includes('\n'), false);
  assert.equal(diagnostic.error.includes('user@example.com'), false, 'بريد ظاهر في التشخيص');
  assert.equal(diagnostic.error.includes('x'.repeat(64)), false, 'نص طويل ظاهر في التشخيص');
  assert.ok(diagnostic.error.includes('[محجوب]'), 'لم تُستبدل البيانات الحساسة');

  const line = describeAdConsentDiagnostic(diagnostic);
  assert.ok(line.startsWith('UMP stage=request_info'), line);
  assert.ok(line.includes('status=REQUIRED'), line);
  assert.ok(line.includes('canRequestAds=false'), line);
  assert.equal(describeAdConsentDiagnostic(null), '', 'تشخيص غائب ينتج سطراً');
});

test('تنقية تشخيص UMP: JWT وBearer والبريد ومعرّفات الجلسات والأسرار', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature-value';
  const diagnostic = readAdConsentDiagnostic(
    'request_info',
    {
      status: 'REQUIRED Bearer status-token',
      canRequestAds: false,
      isConsentFormAvailable: true,
      privacyOptionsRequirementStatus: 'REQUIRED Bearer privacy-token user2@example.com',
    },
    new Error([
      'Bearer abc.def.ghi',
      jwt,
      'user@example.com',
      'session_id=sess-123456',
      '123e4567-e89b-12d3-a456-426614174000',
      'imp-987654321',
      'secret=super-secret-value',
      'token: another-secret-token',
      'x'.repeat(64),
    ].join(' ')),
  );
  const displayed = describeAdConsentDiagnostic(diagnostic);
  const secrets = [
    'abc.def.ghi',
    'eyJhbGciOiJIUzI1NiJ9',
    'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
    'signature-value',
    'user@example.com',
    'user2@example.com',
    'status-token',
    'privacy-token',
    'sess-123456',
    '123e4567-e89b-12d3-a456-426614174000',
    'imp-987654321',
    'super-secret-value',
    'another-secret-token',
    'x'.repeat(64),
  ];
  for (const secret of secrets) {
    assert.equal(diagnostic.error.includes(secret), false, `لم يُحجب الخطأ: ${secret}`);
    assert.equal(diagnostic.status.includes(secret), false, `لم تُحجب الحالة: ${secret}`);
    assert.equal(diagnostic.privacyOptions.includes(secret), false, `لم تُحجب الخصوصية: ${secret}`);
    assert.equal(displayed.includes(secret), false, `لم يُحجب المعروض: ${secret}`);
  }
  assert.ok(diagnostic.error.includes('[محجوب]'), 'الخطأ لم يُنقَّ');
  assert.ok(diagnostic.status.includes('[محجوب]'), 'الحالة لم تُنقَّ');
  assert.ok(diagnostic.privacyOptions.includes('[محجوب]'), 'قيمة الخصوصية لم تُنقَّ');
  assert.ok(displayed.includes('[محجوب]'), 'السطر المعروض لم يُنقَّ');

  // describeAdConsentDiagnostic ينقّي أيضاً تشخيصاً مبنياً يدوياً قبل عرضه/تسجيله.
  const rawLine = describeAdConsentDiagnostic({
    stage: 'form',
    status: 'REQUIRED Bearer status-only-token',
    canRequestAds: 'false user3@example.com',
    formAvailable: 'true',
    privacyOptions: 'session_id=privacy-session',
    error: `Authorization: Bearer access-token ${jwt} secret=raw-secret-value`,
  });
  for (const secret of [
    'status-only-token',
    'user3@example.com',
    'privacy-session',
    'access-token',
    'eyJhbGciOiJIUzI1NiJ9',
    'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
    'signature-value',
    'raw-secret-value',
  ]) {
    assert.equal(rawLine.includes(secret), false, `لم يُحجب المعروض اليدوي: ${secret}`);
  }
  assert.ok(rawLine.includes('[محجوب]'), 'السطر اليدوي لم يُنقَّ');
});



test('تنقية UMP تغطي camelCase وsnake_case وkebab-case وAuthorization وCookie وBearer', () => {
  const cases: Array<{ input: string; key: string; secret: string }> = [
    { input: 'accessToken=UMP_CAMEL_ACCESS', key: 'accessToken', secret: 'UMP_CAMEL_ACCESS' },
    { input: 'refreshToken="UMP_CAMEL_REFRESH"', key: 'refreshToken', secret: 'UMP_CAMEL_REFRESH' },
    { input: "apiKey='UMP_CAMEL_KEY'", key: 'apiKey', secret: 'UMP_CAMEL_KEY' },
    { input: 'clientSecret=UMP_CAMEL_SECRET', key: 'clientSecret', secret: 'UMP_CAMEL_SECRET' },
    { input: 'access_token=UMP_SNAKE_ACCESS', key: 'access_token', secret: 'UMP_SNAKE_ACCESS' },
    { input: 'refresh_token=UMP_SNAKE_REFRESH', key: 'refresh_token', secret: 'UMP_SNAKE_REFRESH' },
    { input: 'api_key=UMP_SNAKE_KEY', key: 'api_key', secret: 'UMP_SNAKE_KEY' },
    { input: 'client_secret=UMP_SNAKE_SECRET', key: 'client_secret', secret: 'UMP_SNAKE_SECRET' },
    { input: 'access-token=UMP_KEBAB_ACCESS', key: 'access-token', secret: 'UMP_KEBAB_ACCESS' },
    { input: 'refresh-token=UMP_KEBAB_REFRESH', key: 'refresh-token', secret: 'UMP_KEBAB_REFRESH' },
    { input: 'api-key=UMP_KEBAB_KEY', key: 'api-key', secret: 'UMP_KEBAB_KEY' },
    { input: 'client-secret=UMP_KEBAB_SECRET', key: 'client-secret', secret: 'UMP_KEBAB_SECRET' },
    { input: 'Authorization: Bearer UMP_BEARER_TOKEN', key: 'Authorization', secret: 'UMP_BEARER_TOKEN' },
    { input: 'Cookie: session=UMP_COOKIE_SECRET; token=UMP_COOKIE_TOKEN', key: 'Cookie', secret: 'UMP_COOKIE_TOKEN' },
    { input: 'Bearer UMP_STANDALONE_BEARER', key: 'Bearer', secret: 'UMP_STANDALONE_BEARER' },
  ];
  for (const { input, key, secret } of cases) {
    const diagnostic = readAdConsentDiagnostic(
      'decision',
      { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true },
      new Error(input),
    );
    assert.ok(diagnostic.error.includes(key), `اسم المفتاح محجوب في القراءة: ${key}`);
    assert.equal(diagnostic.error.includes(secret), false, `لم تُحجب القيمة: ${secret}`);
    const line = describeAdConsentDiagnostic(diagnostic);
    assert.ok(line.includes(key), `اسم المفتاح محجوب في العرض: ${key}`);
    assert.equal(line.includes(secret), false, `لم تُحجب القيمة في العرض: ${secret}`);
    assert.ok(line.includes('[محجوب]'), `البديل غائب في العرض: ${line}`);
  }

  const described = describeAdConsentDiagnostic({
    stage: 'form',
    status: 'REQUIRED accessToken=MANUAL_CAMEL',
    canRequestAds: 'false api_key=MANUAL_SNAKE',
    formAvailable: 'true',
    privacyOptions: 'client-secret=MANUAL_KEBAB',
    error: 'Authorization: Bearer MANUAL_BEARER Cookie: session=MANUAL_COOKIE',
  });
  for (const key of ['accessToken', 'api_key', 'client-secret', 'Authorization', 'Cookie']) {
    assert.ok(described.includes(key), `اسم المفتاح محجوب في العرض المباشر: ${key}`);
  }
  for (const secret of [
    'MANUAL_CAMEL',
    'MANUAL_SNAKE',
    'MANUAL_KEBAB',
    'MANUAL_BEARER',
    'MANUAL_COOKIE',
  ]) {
    assert.equal(described.includes(secret), false, `لم تُحجب القيمة في العرض المباشر: ${secret}`);
  }
});

test('تعليق requestConsentInfo ثم انتهاء المهلة: فشل مؤقت لا رفض، والعملية الأصلية تبقى معلّقة', async () => {
  const calls: string[] = [];
  const pendingInfo = deferred<{ canRequestAds: boolean; isConsentFormAvailable: boolean }>();
  const result = await runAdConsentFlow(baseSteps(calls, {
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return pendingInfo.promise;
    },
    timeouts: { requestConsentInfo: 20 },
  }));
  assert.equal(result.outcome, 'failed', 'مهلة المعلومات حُفظت رفضاً');
  assert.equal(result.canRequestAds, false);
  assert.equal(result.diagnostic.stage, 'request_info');
  assert.ok(result.diagnostic.error.includes('consent operation timed out: requestConsentInfo'));
  assert.equal(calls.includes('showConsentForm'), false);
  assert.equal(calls.includes('initialize'), false);

  // وصول النتيجة القديمة بعد انتهاء المهلة لا يغيّر النتيجة السابقة.
  pendingInfo.resolve({ canRequestAds: true, isConsentFormAvailable: false });
  await sleep(10);
  assert.equal(result.outcome, 'failed');
  assert.equal(result.diagnostic.stage, 'request_info');

  // المحاولة التالية بعد الفشل المؤقت تنجح بلا رفض محفوظ.
  const nextCalls: string[] = [];
  const next = await runAdConsentFlow(baseSteps(nextCalls, {
    requestConsentInfo: async () => {
      nextCalls.push('requestConsentInfo');
      return { canRequestAds: true, isConsentFormAvailable: false };
    },
  }));
  assert.equal(next.outcome, 'granted');
});

test('تعليق showConsentForm ثم انتهاء المهلة: فشل مؤقت في مرحلة form', async () => {
  const calls: string[] = [];
  const pendingForm = deferred<{ status: string; canRequestAds: boolean; isConsentFormAvailable: boolean }>();
  const result = await runAdConsentFlow(baseSteps(calls, {
    platform: 'android',
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { status: 'REQUIRED', canRequestAds: false, isConsentFormAvailable: true };
    },
    showConsentForm: async () => {
      calls.push('showConsentForm');
      return pendingForm.promise;
    },
    timeouts: { showConsentForm: 20 },
  }));
  assert.equal(result.outcome, 'failed');
  assert.equal(result.canRequestAds, false);
  assert.equal(result.diagnostic.stage, 'form');
  assert.ok(result.diagnostic.error.includes('consent operation timed out: showConsentForm'));
  assert.equal(calls.includes('initialize'), false);
  pendingForm.resolve({ status: 'REQUIRED', canRequestAds: true, isConsentFormAvailable: true });
  await sleep(10);
  assert.equal(result.outcome, 'failed');
});

test('دورة تهيئة AdMob: مهلة الانتظار لا تنهي العملية الأصلية ولا تبدأ تهيئة ثانية', async () => {
  let initializeRuns = 0;
  let activeInitialize = 0;
  let maxActiveInitialize = 0;
  const pendingInit = deferred<void>();
  const lifecycle = createAdInitializationLifecycle(async () => {
    initializeRuns += 1;
    activeInitialize += 1;
    maxActiveInitialize = Math.max(maxActiveInitialize, activeInitialize);
    try {
      await pendingInit.promise;
    } finally {
      activeInitialize -= 1;
    }
  });
  const steps = (timeouts?: { initialize?: number }) => baseSteps([], {
    platform: 'android',
    requestConsentInfo: async () => ({ status: 'OBTAINED', canRequestAds: true, isConsentFormAvailable: false }),
    initialize: () => lifecycle.initialize(),
    timeouts,
  });
  const first = await runAdConsentFlow(steps({ initialize: 20 }));
  assert.equal(first.outcome, 'failed');
  assert.equal(first.diagnostic.stage, 'initialize');
  assert.ok(first.diagnostic.error.includes('consent operation timed out: initialize'));
  assert.equal(lifecycle.state(), 'pending', 'العملية الأصلية لم تبقَ معلّقة');
  lifecycle.markWaitTimedOut();
  assert.equal(lifecycle.waitTimedOut(), true);

  // المحاولة الثانية والعملية الأولى معلّقة: خطأ pending صريح بلا نداء أصلي ثانٍ.
  const second = await runAdConsentFlow(steps({ initialize: 20 }));
  assert.equal(second.outcome, 'failed');
  assert.equal(second.diagnostic.stage, 'initialize');
  assert.ok(
    second.diagnostic.error.includes('ad initialization still pending; no second initialize'),
    `التشخيص لم يُصرّح بالمعلّق: ${second.diagnostic.error}`,
  );
  assert.equal(initializeRuns, 1, 'تهيئة ثانية متزامنة فوق عملية معلّقة');
  assert.equal(maxActiveInitialize, 1);

  // اكتمال العملية الأصلية بنجاح: المحاولة التالية تنجح بلا تهيئة ثانية.
  pendingInit.resolve();
  await sleep(10);
  assert.equal(lifecycle.state(), 'ready');
  const third = await runAdConsentFlow(steps({ initialize: 20 }));
  assert.equal(third.outcome, 'granted');
  assert.equal(initializeRuns, 1, 'تهيئة إضافية بعد اكتمال العملية');
});

test('دورة تهيئة AdMob: فشل العملية الأصلية فعلياً يسمح بمحاولة جديدة ثم نجاح', async () => {
  let initializeRuns = 0;
  let failFirst!: (error: unknown) => void;
  const firstAttempt = new Promise<void>((_, reject) => {
    failFirst = reject;
  });
  const lifecycle = createAdInitializationLifecycle(async () => {
    initializeRuns += 1;
    if (initializeRuns === 1) return firstAttempt;
  });
  const steps = baseSteps([], {
    platform: 'android',
    requestConsentInfo: async () => ({ status: 'OBTAINED', canRequestAds: true, isConsentFormAvailable: false }),
    initialize: () => lifecycle.initialize(),
    timeouts: { initialize: 500 },
  });
  const first = runAdConsentFlow(steps);
  await sleep(10);
  failFirst(new Error('native initialize failed'));
  const firstResult = await first;
  assert.equal(firstResult.outcome, 'failed');
  assert.equal(firstResult.diagnostic.stage, 'initialize');
  assert.equal(lifecycle.state(), 'idle', 'الفشل الأصلي لم يُعد المحاولة');
  assert.equal(initializeRuns, 1);

  // المحاولة التالية تبدأ تهيئة أصلية جديدة وتنجح.
  const second = await runAdConsentFlow(steps);
  assert.equal(second.outcome, 'granted');
  assert.equal(initializeRuns, 2, 'لم تبدأ تهيئة جديدة بعد فشل العملية الأولى');
  assert.equal(lifecycle.state(), 'ready');
});

test('دورة تهيئة AdMob: رمي متزامن قبل إرجاع Promise لا يترك الحالة pending', async () => {
  let runs = 0;
  const lifecycle = createAdInitializationLifecycle(() => {
    runs += 1;
    if (runs === 1) throw new Error('synchronous initialize');
    return Promise.resolve();
  });
  await assert.rejects(() => lifecycle.initialize(), /synchronous initialize/);
  assert.equal(lifecycle.state(), 'idle', 'الحالة بقيت pending بعد الرمي المتزامن');
  await lifecycle.initialize();
  assert.equal(lifecycle.state(), 'ready');
  assert.equal(runs, 2, 'المحاولة التالية لم تبدأ تهيئة جديدة');
});

test('دورة تهيئة AdMob: النجاح المتأخر بعد انتهاء المهلة لا يُعرض نجاحاً زائفاً', async () => {
  let initializeRuns = 0;
  const pendingInit = deferred<void>();
  const lifecycle = createAdInitializationLifecycle(async () => {
    initializeRuns += 1;
    await pendingInit.promise;
  });
  const steps = (timeouts?: { initialize?: number }) => baseSteps([], {
    platform: 'android',
    requestConsentInfo: async () => ({ status: 'OBTAINED', canRequestAds: true, isConsentFormAvailable: false }),
    initialize: () => lifecycle.initialize(),
    timeouts,
  });
  const first = await runAdConsentFlow(steps({ initialize: 20 }));
  assert.equal(first.outcome, 'failed');
  lifecycle.markWaitTimedOut();
  const second = await runAdConsentFlow(steps({ initialize: 20 }));
  assert.equal(second.outcome, 'failed');
  assert.ok(second.diagnostic.error.includes('still pending'));
  assert.equal(initializeRuns, 1);
  // النجاح جاء من العملية الأصلية القديمة لا من نداء ثانٍ.
  pendingInit.resolve();
  await sleep(10);
  const third = await runAdConsentFlow(steps({ initialize: 20 }));
  assert.equal(third.outcome, 'granted');
  assert.equal(initializeRuns, 1);
});

test('بوّابة الموافقة: مهلة مؤقتة لا تُخزَّن رفضاً والنتيجة القديمة لا تستبدل الأحدث', async () => {
  const oldInfo = deferred<{ canRequestAds: boolean; isConsentFormAvailable: boolean }>();
  let runs = 0;
  const gate = createSharedConsentGate(async () => {
    runs += 1;
    const result = await runAdConsentFlow(baseSteps([], {
      platform: 'android',
      requestConsentInfo: async () => {
        if (runs === 1) return oldInfo.promise;
        return { status: 'OBTAINED', canRequestAds: true, isConsentFormAvailable: false };
      },
      timeouts: { requestConsentInfo: 20 },
    }));
    return result.outcome;
  });
  const first = await gate.ensure();
  assert.equal(first, false);
  assert.equal(gate.snapshot(), null, 'الفشل المؤقت حُفظ قراراً');
  // محاولة جديدة تنجح بينما العملية الأولى القديمة ما زالت معلّقة.
  const second = await gate.ensure();
  assert.equal(second, true);
  assert.equal(gate.snapshot(), 'granted');
  // وصول نتيجة قديمة بعد نجاح الأحدث لا تستبدل القرار.
  oldInfo.resolve({ canRequestAds: false, isConsentFormAvailable: true });
  await sleep(10);
  assert.equal(gate.snapshot(), 'granted');
  assert.equal(runs, 2);
});

test('ATT على iOS: مهلة trackingStatus لا تمنع الإعلان ولا تُحوَّل إلى رفض', async () => {
  const calls: string[] = [];
  const result = await runAdConsentFlow(baseSteps(calls, {
    requestConsentInfo: async () => {
      calls.push('requestConsentInfo');
      return { canRequestAds: true, isConsentFormAvailable: false };
    },
    trackingStatus: async () => {
      calls.push('trackingStatus');
      return new Promise<string>(() => undefined);
    },
    timeouts: { trackingStatus: 20 },
  }));
  assert.equal(result.outcome, 'granted');
  assert.equal(result.canRequestAds, true);
  assert.equal(result.trackingRequested, false);
  assert.equal(calls.includes('requestTracking'), false);
});

test('عملية UMP واحدة في المرة: لا نداء ثانٍ متزامن فوق عملية ما زالت معلّقة', async () => {
  let runs = 0;
  const first = deferred<string>();
  const op = createSingleFlightOperation(() => {
    runs += 1;
    return runs === 1 ? first.promise : Promise.resolve('second');
  });
  const a = op();
  const b = op();
  assert.equal(runs, 1, 'بدأ نداءان متزامنان');
  first.resolve('first');
  assert.equal(await a, 'first');
  assert.equal(await b, 'first');
  await sleep(10);
  assert.equal(await op(), 'second', 'لم يبدأ نداء جديد بعد انتهاء الأول');
  assert.equal(runs, 2);
});
