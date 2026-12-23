import assert from 'node:assert/strict';
import test from 'node:test';

import { buildRegistrationInput } from './deviceTokens';
import {
  createNativePushManager,
  createNativePushRegistrar,
  nativePushPluginName,
  nativePushPermissionSource,
  nativePushProviderFor,
  nativePushTokenSource,
  shouldRequestNativePermission,
  type NativePermissionStatus,
  type NativePlatform,
  type NativePushBridge,
} from './pushNative';

function fakeBridge(options: {
  platform: NativePlatform | null;
  status: NativePermissionStatus['status'];
  asked?: boolean;
  requestReturns?: NativePermissionStatus['status'];
  token?: string;
  registerError?: string;
}) {
  const calls = {
    markAsked: 0,
    checkPermission: 0,
    requestPermission: 0,
    addRegistrationListener: 0,
    addRegistrationErrorListener: 0,
    register: 0,
    unregister: 0,
  };
  let asked = options.asked === true;
  let status = options.status;
  let registrationListener: ((value: { token: string; provider: 'fcm' | 'apns' }) => void) | null = null;
  const bridge: NativePushBridge = {
    platform: () => options.platform,
    isNative: () => options.platform !== null,
    hasAsked: () => asked,
    markAsked: () => { asked = true; calls.markAsked += 1; },
    checkPermission: async () => {
      calls.checkPermission += 1;
      return { status, promptWindow: true };
    },
    requestPermission: async () => {
      calls.requestPermission += 1;
      status = options.requestReturns ?? status;
      return { status, promptWindow: true };
    },
    addRegistrationListener: async listener => {
      calls.addRegistrationListener += 1;
      registrationListener = listener;
      if (options.registerError) return;
      queueMicrotask(() => listener({ token: options.token ?? 'fcm-token-1', provider: 'fcm' }));
    },
    addRegistrationErrorListener: async listener => {
      calls.addRegistrationErrorListener += 1;
      if (options.registerError) queueMicrotask(() => listener(options.registerError));
    },
    register: async () => {
      calls.register += 1;
      if (!options.registerError && registrationListener) {
        const provider = nativePushProviderFor(options.platform as NativePlatform);
        registrationListener({ token: options.token ?? 'token-1', provider });
      }
    },
    unregister: async () => { calls.unregister += 1; },
  };
  return { bridge, calls, isAsked: () => asked };
}

test('قرار طلب إذن النظام: أول دخول فقط، بلا إذن سابق، ولا يُعاد بعد الرفض', () => {
  assert.equal(shouldRequestNativePermission({
    entered: true, asked: false, status: 'prompt', hasWindow: true,
  }), true);
  // قبل أول دخول ناجح: لا طلب إذن.
  assert.equal(shouldRequestNativePermission({
    entered: false, asked: false, status: 'prompt', hasWindow: true,
  }), false);
  // بعد الرفض أو المنح: لا نافذة أخرى.
  assert.equal(shouldRequestNativePermission({
    entered: true, asked: false, status: 'denied', hasWindow: true,
  }), false);
  assert.equal(shouldRequestNativePermission({
    entered: true, asked: false, status: 'granted', hasWindow: true,
  }), false);
  // بعد محاولة سابقة: لا يُعاد الطلب عند كل إعادة فتح.
  assert.equal(shouldRequestNativePermission({
    entered: true, asked: true, status: 'prompt', hasWindow: true,
  }), false);
  // بلا نافذة نظام: لا طلب.
  assert.equal(shouldRequestNativePermission({
    entered: true, asked: false, status: 'prompt', hasWindow: false,
  }), false);
});

test('مزوّد النظام الصحيح: APNs على iOS وFCM على Android — لا خلط', () => {
  assert.equal(nativePushProviderFor('ios'), 'apns');
  assert.equal(nativePushProviderFor('android'), 'fcm');
});

test('أول دخول ناجح: طلب إذن النظام ثم تسجيل الرمز بمزوّده الصحيح في الخادم', async () => {
  const { bridge, calls, isAsked } = fakeBridge({
    platform: 'ios',
    status: 'prompt',
    requestReturns: 'granted',
    token: 'apns-token-1',
  });
  const registered: Array<{ token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async registration => { registered.push(registration); },
  );

  const result = await manager.onFirstEntry();
  assert.equal(calls.checkPermission, 1);
  assert.equal(calls.requestPermission, 1, 'إذن النظام الأصلية طُلبت مرة واحدة');
  assert.equal(isAsked(), true, 'الرفض/الطلب يُحفظ فلا يُعاد');
  assert.equal(calls.register, 1);
  assert.equal(calls.addRegistrationListener, 1);
  assert.equal(result.token, 'apns-token-1');
  assert.deepEqual(registered, [{ token: 'apns-token-1', provider: 'apns' }]);
});

test('إذن النظام ممنوح مسبقاً: لا نافذة أخرى، ويتحقق من التسجيل ويكمله', async () => {
  const { bridge, calls } = fakeBridge({
    platform: 'android',
    status: 'granted',
    token: 'fcm-token-2',
  });
  const registered: Array<{ token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async registration => { registered.push(registration); },
  );

  await manager.onFirstEntry();
  assert.equal(calls.requestPermission, 0, 'لا تُعرض نافذة إذن ثانية');
  assert.equal(calls.register, 1, 'التسجيل يكمله عند الحاجة');
  assert.deepEqual(registered, [{ token: 'fcm-token-2', provider: 'fcm' }]);
});

test('رفض المستخدم: لا تُعلن نجاح ولا تُكسر الدخول، ولا يُعاد الطلب', async () => {
  const { bridge, calls } = fakeBridge({
    platform: 'android',
    status: 'prompt',
    requestReturns: 'denied',
  });
  const registered: Array<{ token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async registration => { registered.push(registration); },
  );

  const result = await manager.onFirstEntry();
  assert.equal(result.requested, true);
  assert.equal(result.token, null);
  assert.equal(calls.requestPermission, 1);
  assert.equal(calls.register, 0, 'بلا تسجيل بعد الرفض');
  assert.deepEqual(registered, []);

  // إعادة التصيير أو فتح جديد: لا طلب إذن ثانٍ ولا تسجيل.
  await manager.onFirstEntry();
  assert.equal(calls.requestPermission, 1);
  assert.equal(calls.register, 0);
});

test('لا نجاح قبل تأكيد الخادم: فشل التسجيل يرفع خطأ ولا يُعلن نجاحاً', async () => {
  const { bridge } = fakeBridge({ platform: 'android', status: 'granted', token: 't-1' });
  const manager = createNativePushManager(
    async () => bridge,
    async () => { throw new Error('save failed'); },
  );
  await assert.rejects(() => manager.onFirstEntry(), /save failed/);
});

test('لا رمز من النظام: لا تسجيل ولا نجاح', async () => {
  const { bridge, calls } = fakeBridge({ platform: 'android', status: 'granted', token: '' });
  const registrar = createNativePushRegistrar(bridge);
  await assert.rejects(() => registrar.registerOnce(500), /رمزاً صالحاً/);
  assert.equal(calls.register, 1);
});

test('خطأ تسجيل النظام: يُعاد كما هو ولا يُعلن نجاح', async () => {
  const { bridge } = fakeBridge({
    platform: 'ios',
    status: 'granted',
    registerError: 'تعذر التسجيل',
  });
  const registrar = createNativePushRegistrar(bridge);
  await assert.rejects(() => registrar.registerOnce(500), /تعذر التسجيل/);
});

test('الويب: بلا مسار أصلي لا إذن ولا تسجيل من مدير الهاتف', async () => {
  const { bridge, calls } = fakeBridge({ platform: null, status: 'prompt' });
  const registered: Array<{ token: string; provider: string }> = [];
  const manager = createNativePushManager(
    async () => bridge,
    async registration => { registered.push(registration); },
  );
  const result = await manager.onFirstEntry();
  assert.equal(result.token, null);
  assert.equal(calls.checkPermission, 0);
  assert.equal(calls.requestPermission, 0);
  assert.equal(calls.register, 0);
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
