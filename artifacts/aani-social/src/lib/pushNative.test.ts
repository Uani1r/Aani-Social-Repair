import assert from 'node:assert/strict';
import test from 'node:test';

import { buildRegistrationInput } from './deviceTokens';
import {
  attachNativePushListeners,
  type NativePushAddListener,
} from './capacitorPushBridge';
import {
  createNativePushManager,
  createNativePushRegistrar,
  nativePushPluginName,
  nativePushPermissionSource,
  nativePushProviderFor,
  nativePushTokenSource,
  shouldRequestNativePermission,
  type NativePermissionState,
  type NativePlatform,
  type NativePushBridge,
  type NativePushRegistration,
  type NativePushRegistrationHandlers,
} from './pushNative';

function fakeBridge(options: {
  platform: NativePlatform | null;
  status: NativePermissionState;
  asked?: boolean;
  requestReturns?: NativePermissionState;
  token?: string;
  registerError?: string;
  manualRegistration?: boolean;
}) {
  const calls = {
    markAsked: 0,
    checkPermission: 0,
    requestPermission: 0,
    registerForToken: 0,
    register: 0,
    removeListeners: 0,
    unregister: 0,
  };
  const order: string[] = [];
  let asked = options.asked === true;
  let status = options.status;
  let handlers: NativePushRegistrationHandlers | null = null;
  const bridge: NativePushBridge = {
    platform: () => options.platform,
    isNative: () => options.platform !== null,
    hasAsked: () => asked,
    markAsked: () => { asked = true; calls.markAsked += 1; },
    checkPermission: async () => {
      calls.checkPermission += 1;
      return { status, asked };
    },
    requestPermission: async () => {
      calls.requestPermission += 1;
      status = options.requestReturns ?? status;
      asked = true;
      return { status, asked };
    },
    registerForToken: async nextHandlers => {
      calls.registerForToken += 1;
      order.push('listeners-start');
      await Promise.resolve();
      handlers = nextHandlers;
      order.push('listeners-ready');
      return {
        remove: async () => {
          calls.removeListeners += 1;
          handlers = null;
        },
      };
    },
    register: async () => {
      calls.register += 1;
      order.push('register');
      if (options.manualRegistration || !handlers) return;
      if (options.registerError) {
        handlers.onRegistrationError(options.registerError);
        return;
      }
      if (options.platform) {
        handlers.onRegistration({
          token: options.token ?? 'token-1',
          provider: nativePushProviderFor(options.platform),
        });
      }
    },
    unregister: async () => { calls.unregister += 1; },
  };
  const emitRegistration = (token: string) => {
    if (!handlers || !options.platform) return;
    handlers.onRegistration({ token, provider: nativePushProviderFor(options.platform) });
  };
  const emitError = (message: string) => {
    handlers?.onRegistrationError(message);
  };
  return { bridge, calls, order, emitRegistration, emitError, isAsked: () => asked };
}

async function waitFor(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (check()) return;
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  throw new Error('waitFor timed out');
}

test('قرار طلب إذن النظام: أول دخول فقط، ولا يُعاد بعد طلب سابق', () => {
  assert.equal(shouldRequestNativePermission({
    entered: true, asked: false, status: 'prompt',
  }), true);
  assert.equal(shouldRequestNativePermission({
    entered: true, asked: false, status: 'prompt-with-rationale',
  }), true);
  assert.equal(shouldRequestNativePermission({
    entered: false, asked: false, status: 'prompt',
  }), false);
  assert.equal(shouldRequestNativePermission({
    entered: true, asked: false, status: 'denied',
  }), false);
  assert.equal(shouldRequestNativePermission({
    entered: true, asked: false, status: 'granted',
  }), false);
  assert.equal(shouldRequestNativePermission({
    entered: true, asked: true, status: 'prompt',
  }), false);
});

test('مزوّد النظام الصحيح: APNs على iOS وFCM على Android', () => {
  assert.equal(nativePushProviderFor('ios'), 'apns');
  assert.equal(nativePushProviderFor('android'), 'fcm');
});

test('الإذن ممنوح مسبقاً: لا نافذة جديدة، ويُسجَّل الرمز للحساب', async () => {
  const { bridge, calls } = fakeBridge({
    platform: 'android',
    status: 'granted',
    token: 'fcm-token-2',
  });
  const registered: Array<{ userId: string; token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async (userId, registration) => {
      registered.push({ userId, token: registration.token, provider: registration.provider });
    },
  );

  const result = await manager.onFirstEntry('user-1');
  assert.equal(calls.requestPermission, 0, 'لا تُعرض نافذة إذن ثانية');
  assert.equal(calls.register, 1);
  assert.equal(result.registered, true);
  assert.equal(result.token, 'fcm-token-2');
  assert.deepEqual(registered, [{ userId: 'user-1', token: 'fcm-token-2', provider: 'fcm' }]);
});

test('الإذن مرفوض: لا يتكرر الطلب تلقائياً ولا يُمنع الدخول ولا يُسجَّل رمز', async () => {
  const { bridge, calls, isAsked } = fakeBridge({
    platform: 'android',
    status: 'prompt',
    requestReturns: 'denied',
  });
  const registered: Array<{ userId: string; token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async (userId, registration) => {
      registered.push({ userId, token: registration.token, provider: registration.provider });
    },
  );

  const result = await manager.onFirstEntry('user-1');
  assert.equal(calls.requestPermission, 1);
  assert.equal(isAsked(), true, 'محاولة الطلب تُحفظ فلا تُعاد تلقائياً');
  assert.equal(calls.register, 0, 'بلا تسجيل بعد الرفض');
  assert.equal(result.registered, false);
  assert.deepEqual(registered, []);

  await manager.onFirstEntry('user-1');
  assert.equal(calls.requestPermission, 1);
  assert.equal(calls.register, 0);
});

test('الإذن غير محسوم: يُطلب في أول دخول مؤهل ثم يُسجَّل الرمز', async () => {
  const { bridge, calls, isAsked } = fakeBridge({
    platform: 'ios',
    status: 'prompt',
    requestReturns: 'granted',
    token: 'apns-token-1',
  });
  const registered: Array<{ userId: string; token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async (userId, registration) => {
      registered.push({ userId, token: registration.token, provider: registration.provider });
    },
  );

  const result = await manager.onFirstEntry('user-1');
  assert.equal(calls.checkPermission, 1);
  assert.equal(calls.requestPermission, 1);
  assert.equal(isAsked(), true);
  assert.equal(result.permissionRequested, true);
  assert.equal(result.registered, true);
  assert.deepEqual(registered, [{ userId: 'user-1', token: 'apns-token-1', provider: 'apns' }]);
});

test('لا يبدأ register قبل اكتمال تركيب المستمعين، وتُزال المستمعات عند النجاح', async () => {
  const { bridge, calls, order } = fakeBridge({
    platform: 'android',
    status: 'granted',
    token: 'token-1',
  });
  const registrar = createNativePushRegistrar(bridge);
  const registration = await registrar.registerOnce(500);
  assert.equal(registration.token, 'token-1');
  assert.deepEqual(order, ['listeners-start', 'listeners-ready', 'register']);
  assert.equal(calls.removeListeners, 1);
});

test('تُزال المستمعات عند خطأ التسجيل وعند انتهاء المهلة', async () => {
  const failed = fakeBridge({
    platform: 'ios',
    status: 'granted',
    registerError: 'تعذر التسجيل',
  });
  await assert.rejects(() => createNativePushRegistrar(failed.bridge).registerOnce(500), /تعذر التسجيل/);
  assert.equal(failed.calls.removeListeners, 1);

  const timedOut = fakeBridge({
    platform: 'android',
    status: 'granted',
    manualRegistration: true,
  });
  await assert.rejects(() => createNativePushRegistrar(timedOut.bridge).registerOnce(5), /رمز جهاز/);
  assert.equal(timedOut.calls.removeListeners, 1);
});

test('فشل إضافة مستمع واحد يُزيل الناجي ولا يبدأ register ويعيد الخطأ الأصلي', async () => {
  const originalError = new Error('تعذرت إضافة مستمع registrationError');
  let removed = 0;
  let registerCalls = 0;
  const addListener: NativePushAddListener = async (eventName, _listener) => {
    if (eventName === 'registration') {
      return {
        remove: async () => {
          removed += 1;
        },
      };
    }
    throw originalError;
  };
  const bridge: NativePushBridge = {
    platform: () => 'android',
    isNative: () => true,
    hasAsked: () => false,
    markAsked: () => undefined,
    checkPermission: async () => ({ status: 'granted', asked: false }),
    requestPermission: async () => ({ status: 'granted', asked: true }),
    registerForToken: handlers => attachNativePushListeners(addListener, handlers),
    register: async () => {
      registerCalls += 1;
    },
    unregister: async () => undefined,
  };

  await assert.rejects(
    () => createNativePushRegistrar(bridge).registerOnce(500),
    (error: unknown) => {
      assert.equal(error, originalError);
      return true;
    },
  );
  assert.equal(removed, 1, 'يُزال المستمع الذي أُضيف بنجاح');
  assert.equal(registerCalls, 0, 'لا يُستدعى register عند فشل تثبيت المستمعين');
});

test('لا تكرار للتسجيل عند إعادة التصيير لنفس الحساب', async () => {
  const { bridge, calls } = fakeBridge({
    platform: 'android',
    status: 'granted',
    token: 'token-1',
  });
  const registered: Array<{ userId: string; token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async (userId, registration) => {
      registered.push({ userId, token: registration.token, provider: registration.provider });
    },
  );

  const [first, second] = await Promise.all([
    manager.onFirstEntry('user-1'),
    manager.onFirstEntry('user-1'),
  ]);
  assert.equal(first.registered, true);
  assert.equal(second.registered, true);
  await manager.onFirstEntry('user-1');
  assert.equal(calls.register, 1);
  assert.equal(calls.registerForToken, 1);
  assert.equal(registered.length, 1);
});

test('تسجيل الخروج ثم حساب مختلف: يُسجَّل الجهاز للحساب الجديد بلا طلب إذن ثانٍ', async () => {
  const { bridge, calls } = fakeBridge({
    platform: 'android',
    status: 'prompt',
    requestReturns: 'granted',
    token: 'token-shared',
  });
  const registered: Array<{ userId: string; token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async (userId, registration) => {
      registered.push({ userId, token: registration.token, provider: registration.provider });
    },
  );

  await manager.onFirstEntry('user-1');
  manager.setAccount(null);
  const next = await manager.onFirstEntry('user-2');
  assert.equal(calls.requestPermission, 1, 'لا تُعاد نافذة إذن النظام لنفس الجهاز');
  assert.equal(calls.register, 2);
  assert.equal(next.registered, true);
  assert.deepEqual(registered.map(item => item.userId), ['user-1', 'user-2']);
});

test('نتيجة تسجيل متأخرة تخص الحساب السابق لا تُسجَّل ولا تحدّث الحساب الجديد', async () => {
  const { bridge, calls, emitRegistration } = fakeBridge({
    platform: 'ios',
    status: 'granted',
    manualRegistration: true,
  });
  const registered: Array<{ userId: string; token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async (userId, registration) => {
      registered.push({ userId, token: registration.token, provider: registration.provider });
    },
  );

  const previous = manager.onFirstEntry('user-1');
  await waitFor(() => calls.register === 1);
  manager.setAccount('user-2');
  emitRegistration('late-token-from-user-1');
  const result = await previous;
  assert.equal(result.registered, false);
  assert.equal(result.token, null);
  assert.deepEqual(registered, []);

  const next = manager.onFirstEntry('user-2');
  await waitFor(() => calls.register === 2);
  emitRegistration('fresh-token-for-user-2');
  const nextResult = await next;
  assert.equal(nextResult.registered, true);
  assert.deepEqual(registered, [{ userId: 'user-2', token: 'fresh-token-for-user-2', provider: 'apns' }]);
});

test('لا نجاح قبل تأكيد الخادم: ينتظر حفظ الرمز ويرفض عند فشله', async () => {
  const { bridge, calls } = fakeBridge({
    platform: 'android',
    status: 'granted',
    token: 'token-1',
  });
  let releaseSave: (() => void) | null = null;
  const saveGate = new Promise<void>(resolve => { releaseSave = resolve; });
  let savedCount = 0;
  let settled = false;
  const manager = createNativePushManager(
    async () => bridge,
    async () => {
      savedCount += 1;
      await saveGate;
    },
  );

  const pending = manager.onFirstEntry('user-1').then(result => {
    settled = true;
    return result;
  });
  await waitFor(() => savedCount === 1);
  assert.equal(calls.register, 1);
  assert.equal(settled, false, 'لا يُعلن النجاح قبل تأكيد الخادم');
  if (releaseSave) releaseSave();
  const result = await pending;
  assert.equal(result.registered, true);

  const failing = fakeBridge({ platform: 'android', status: 'granted', token: 'token-1' });
  const failingManager = createNativePushManager(
    async () => failing.bridge,
    async () => { throw new Error('save failed'); },
  );
  await assert.rejects(() => failingManager.onFirstEntry('user-1'), /save failed/);
});

test('الويب/PWA: لا يُشغّل مسار Capacitor ولا يطلب إذناً ولا يسجّل رمزاً', async () => {
  const { bridge, calls } = fakeBridge({ platform: null, status: 'prompt' });
  const registered: Array<{ userId: string; token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async (userId, registration) => {
      registered.push({ userId, token: registration.token, provider: registration.provider });
    },
  );
  const result = await manager.onFirstEntry('user-1');
  assert.equal(result.registered, false);
  assert.equal(result.permissionRequested, false);
  assert.equal(calls.checkPermission, 0);
  assert.equal(calls.requestPermission, 0);
  assert.equal(calls.register, 0);
  assert.equal(calls.registerForToken, 0);
  assert.deepEqual(registered, []);
});

test('الرمز الأصلي يُسجَّل بمنصته ومزوّده الصحيحين في مسار الأجهزة الحالي', () => {
  const ios = buildRegistrationInput({
    token: 'apns-token',
    userAgent: '',
    installationId: '11111111-1111-4111-a111-111111111111',
    platform: 'ios',
    provider: 'apns',
    surface: 'native',
  });
  assert.equal(ios.platform, 'ios');
  assert.equal(ios.provider, 'apns');
  assert.deepEqual(ios.metadata, { app: 'aani-social', surface: 'native' });
});

test('نافذة الإذن من نظام الإشعارات الأصلي (Capacitor PushNotifications)', () => {
  assert.equal(nativePushPluginName(), 'PushNotifications');
  assert.equal(nativePushPermissionSource(), 'native');
  assert.equal(nativePushTokenSource(), 'native');
});

// منع تحذير عدم استخدام النوع (يوثّق العقد الموحّد للحالة).
const registrationExample: NativePushRegistration = { token: 't', provider: 'fcm' };
assert.equal(registrationExample.provider, 'fcm');
