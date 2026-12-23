/**
 * مزوّد الإشعارات الأصلية (Android FCM / iOS APNs) عبر جسر Capacitor.
 *
 * القاعدة الحاكمة: إذن النظام يُطلب من التطبيق الأصلي نفسه، لا من نافذة HTML
 * ولا رسالة داخلية، ويُطلب بعد أول دخول ناجح للحساب (بعد اجتياز كل بوابات
 * App) — لا قبل الدخول ولا عند كل تصيير. موافقة النظام واحدة على مستوى
 * الجهاز، وقرار الرفض يُحترم ولا يُعاد الطلب. حتى نجاح الإذن لا يُعرض نجاح
 * التفعيل: يُعلن النجاح بعد دليل تسجيل الجهاز وحده — نفس مسار تسجيل الأجهزة
 * الحالي (aani_register_device_token عبر تسجيل الرموز في lib/pushNotifications).
 *
 * مسار الويب يبقى كما هو: هذا المسار ينشط وحده داخل تطبيق الهاتف
 * (Capacitor.isNativePlatform())، ولا يستبدل مسار الويب (Firebase + service
 * worker) ولا يمسّ مفاتيح أنواع الإشعارات الأربعة.
 *
 * الحالة هنا نقيّة وقابلة للاختبار بلا Capacitor وبلا شبكة: تُبنى الجسور
 * وتُمرّر الدوال من النطاق (globalThis) في اختبار Node بلا @capacitor/core،
 * وهذا الملف يوفّر الجسر الأصلي وحده (../capacitorPushBridge.ts).
 */

const PUSH_ASKED_KEY = 'aani_native_push_asked';

export function nativePushAskedKey(): string {
  return PUSH_ASKED_KEY;
}

/** منصة التطبيق الأصلي كما يعيدها Capacitor.getPlatform(). */
export type NativePlatform = 'android' | 'ios';

/** حالة إذن نظام الإشعارات كما يعيدها Capacitor. */
export type NativePermissionState = 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied';

/** عقد موحّد لحالة إذن النظام: الحالة النصية + هل سبق أن طُلب من التطبيق. */
export type NativePermissionStatus = {
  status: NativePermissionState;
  asked: boolean;
};

/** مزوّد الإشعارات الأصلي المقابل: FCM على Android وAPNs على iOS. */
export type NativePushProvider = 'fcm' | 'apns';

export type NativePushRegistration = {
  token: string;
  /** رمز FCM في Android ورمز APNs في iOS — يُرفض إن جاء رمزاً فارغاً. */
  provider: NativePushProvider;
};

export type NativePushRegistrationHandlers = {
  onRegistration: (registration: NativePushRegistration) => void;
  onRegistrationError: (error: string) => void;
};

export type NativePushListenerCleanup = {
  remove: () => Promise<void>;
};

export type NativePushBridge = {
  /** يقرأ المنصة الفعلية من Capacitor.getPlatform()؛ لا صيغة موحّدة. */
  platform: () => NativePlatform | null;
  /** هل جسر Capacitor أصلي في هذه الصفحة؟ */
  isNative: () => boolean;
  /** هل سبق أن حاول التطبيق طلب الإذن؟ يُحفظ محلياً كي لا يُعاد تلقائياً. */
  hasAsked: () => boolean;
  markAsked: () => void;
  checkPermission: () => Promise<NativePermissionStatus>;
  requestPermission: () => Promise<NativePermissionStatus>;
  /** يثبّت المستمعين معاً ويعيد مرجع إزالتهم؛ لا يُبدأ register قبل اكتمالها. */
  registerForToken: (handlers: NativePushRegistrationHandlers) => Promise<NativePushListenerCleanup>;
  /** يبدأ التسجيل في نظام الإشعارات (يعرض نافذة الإذن إن لم يُمنح). */
  register: () => Promise<void>;
  unregister: () => Promise<void>;
};

export type NativePushEntryResult = {
  permissionRequested: boolean;
  registered: boolean;
  token: string | null;
};

/**
 * هل المنصة أصليّة وبها مزوّد إشعارات معروف؟
 * على Android: FCM، وعلى iOS: APNs. لا يُسجَّل رمز APNs كمزوّد FCM ولا العكس.
 */
export function nativePushProviderFor(platform: NativePlatform): NativePushProvider {
  return platform === 'ios' ? 'apns' : 'fcm';
}

/** هل يجوز طلب إذن النظام الآن؟ بعد الدخول الناجح أُضيف في App، وبلا طلب سابق. */
export function shouldRequestNativePermission(input: {
  entered: boolean;
  asked: boolean;
  status: NativePermissionState;
}): boolean {
  if (!input.entered) return false;
  if (input.status === 'granted' || input.status === 'denied') return false;
  return !input.asked;
}

/**
 * تسجيل رمز الجهاز الأصلي: يثبّت مستمعي registration وregistrationError
 * أولاً، ثم يبدأ register وينتظر أول رمز صالح أو خطأ أو المهلة. تُزال المستمعات
 * كلها في جميع الحالات، وأي حدث متأخر بعد الانتهاء يُهمل. إعادة النداء لا
 * تستدعي register مرتين في وقت واحد.
 */
export function createNativePushRegistrar(bridge: NativePushBridge) {
  let inflight: Promise<NativePushRegistration> | null = null;

  const registerOnce = (timeoutMs: number): Promise<NativePushRegistration> => {
    if (inflight) return inflight;
    const native = bridge.platform();
    if (!native) {
      return Promise.reject(new Error('المسار الأصلي غير متاح على هذا الجهاز.'));
    }
    const promise = new Promise<NativePushRegistration>((resolve, reject) => {
      let settled = false;
      let cleanup: (() => Promise<void>) | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const settle = (action: () => void) => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        const remove = cleanup;
        cleanup = null;
        if (remove) {
          void remove().catch(() => undefined).then(action);
        } else {
          action();
        }
      };
      const succeed = (value: NativePushRegistration) => settle(() => resolve(value));
      const fail = (error: Error) => settle(() => reject(error));

      timer = setTimeout(() => {
        fail(new Error('لم يُصدر نظام الإشعارات رمز جهاز لهذا الجهاز بعد.'));
      }, timeoutMs);

      // يُثبَّت المستمعان أولاً؛ register لا يُستدعى قبل اكتمال التثبيت.
      const setup = bridge.registerForToken({
        onRegistration: registration => {
          if (settled) return;
          const token = typeof registration?.token === 'string' ? registration.token.trim() : '';
          if (!token) {
            fail(new Error('لم يُصدر نظام الإشعارات رمزاً صالحاً لهذا الجهاز.'));
            return;
          }
          succeed({ token, provider: nativePushProviderFor(native) });
        },
        onRegistrationError: message => {
          if (settled) return;
          fail(new Error(message || 'تعذر تسجيل الجهاز في نظام الإشعارات.'));
        },
      });

      Promise.resolve(setup).then(listener => {
        cleanup = listener.remove;
        if (settled) {
          const remove = cleanup;
          cleanup = null;
          void remove().catch(() => undefined);
          return;
        }
        return Promise.resolve(bridge.register()).catch(error => {
          fail(error instanceof Error ? error : new Error(String(error)));
        });
      }).catch(error => {
        fail(error instanceof Error ? error : new Error(String(error)));
      });
    });
    inflight = promise;
    void promise.then(
      () => { inflight = null; },
      () => { inflight = null; },
    );
    return promise;
  };

  return {
    registerOnce,
    async requestPermissionOnce(): Promise<NativePermissionStatus> {
      return bridge.requestPermission();
    },
    /** إلغاء التسجيل عند الخروج من الحساب: يبقى الجهاز مربوطاً بالحساب النشط وحده. */
    unregister: () => bridge.unregister(),
  };
}

/** اسم واجهة Capacitor الأصلية للإشعارات: PushNotifications. */
export function nativePushPluginName(): string {
  return 'PushNotifications';
}

/** هل صدر رمز الجهاز من نظام الإشعارات الأصلي بعد نجاح التسجيل؟ */
export function nativePushTokenSource(): 'native' {
  return 'native';
}

/** نافذة الإذن الأصلية من النظام (لا نافذة HTML ولا رسالة داخلية). */
export function nativePushPermissionSource(): 'native' {
  return 'native';
}

/** تحويل حالة Capacitor النصية إلى قيمة العقد الموحّد. */
export function nativePushPermissionStatus(read: string | undefined): NativePermissionState {
  if (read === 'granted') return 'granted';
  if (read === 'denied') return 'denied';
  if (read === 'prompt-with-rationale') return 'prompt-with-rationale';
  return 'prompt';
}

/** إيماءة جسر Capacitor: مصدر واحد للنافذة والرمز. */
export function nativePushSources(): { permission: string; token: string } {
  return { permission: 'native', token: 'native' };
}

/** القراءة الأولى للرمز: من نظام الإشعارات نفسه. */
export function nativePushRegistrationEvent(): string {
  return 'registration';
}

/**
 * مدير الإشعارات الأصلية:
 * - إذن نظام التشغيل حالة على مستوى الجهاز (asked محفوظ في الجسر).
 * - تسجيل الرمز عملية مرتبطة بالحساب الحالي، وتُعاد عند تبديل الحساب.
 * - userId يُمرَّر صراحةً، والجيل يمنع أي نتيجة متأخرة من حساب سابق.
 * - لا نجاح تسجيل قبل تأكيد الخادم (registerToken يرمي عند الفشل).
 */
export function createNativePushManager(
  createBridge: () => Promise<NativePushBridge | null>,
  registerToken: (userId: string, registration: NativePushRegistration) => Promise<void>,
  options: { timeoutMs?: number } = {},
) {
  const timeoutMs = options.timeoutMs ?? 20_000;
  const bridgeCache: { current: NativePushBridge | null } = { current: null };
  let accountId: string | null = null;
  let generation = 0;
  let registeredUserId: string | null = null;
  let registeredToken: string | null = null;
  let inFlight: {
    userId: string;
    generation: number;
    promise: Promise<NativePushEntryResult>;
  } | null = null;

  const isCurrent = (userId: string, token: number) => (
    accountId === userId && generation === token
  );

  const emptyResult = (permissionRequested = false): NativePushEntryResult => ({
    permissionRequested,
    registered: false,
    token: null,
  });

  const runOnce = async (userId: string, token: number): Promise<NativePushEntryResult> => {
    if (!bridgeCache.current) bridgeCache.current = await createBridge();
    if (!isCurrent(userId, token)) return emptyResult();
    const bridge = bridgeCache.current;
    if (!bridge || !bridge.isNative()) return emptyResult();
    const platform = bridge.platform();
    if (!platform) return emptyResult();

    const checked = await bridge.checkPermission();
    if (!isCurrent(userId, token)) return emptyResult();
    let status = checked.status;
    let permissionRequested = false;

    if (shouldRequestNativePermission({
      entered: true,
      asked: checked.asked,
      status,
    })) {
      // إذن النظام يُطلب من النظام نفسه هنا وحده، وبعد أول دخول مؤهل.
      bridge.markAsked();
      permissionRequested = true;
      const requested = await bridge.requestPermission();
      if (!isCurrent(userId, token)) return emptyResult(permissionRequested);
      status = requested.status;
    }
    if (status !== 'granted') return emptyResult(permissionRequested);

    const registrar = createNativePushRegistrar(bridge);
    let registration: NativePushRegistration;
    try {
      registration = await registrar.registerOnce(timeoutMs);
    } catch (error) {
      if (!isCurrent(userId, token)) return emptyResult(permissionRequested);
      throw error;
    }
    if (!isCurrent(userId, token)) return emptyResult(permissionRequested);

    try {
      // لا نجاح قبل تأكيد الخادم: التسجيل في مسار الأجهزة يعيد دليل النجاح.
      await registerToken(userId, registration);
    } catch (error) {
      if (!isCurrent(userId, token)) return emptyResult(permissionRequested);
      throw error;
    }
    if (!isCurrent(userId, token)) return emptyResult(permissionRequested);

    registeredUserId = userId;
    registeredToken = registration.token;
    return { permissionRequested, registered: true, token: registration.token };
  };

  return {
    /** عند تغيّر الحساب أو الخروج: تُبطل نتائج الحساب السابق ويُسمح بتسجيل جديد. */
    setAccount(userId: string | null): void {
      if (accountId === userId) return;
      accountId = userId;
      generation += 1;
      inFlight = null;
      registeredUserId = null;
      registeredToken = null;
    },
    /** أول دخول مؤهل للحساب: إذن النظام مرة واحدة، ثم تسجيل رمز لهذا الحساب. */
    onFirstEntry(userId: string): Promise<NativePushEntryResult> {
      if (!userId) return Promise.resolve(emptyResult());
      if (accountId !== userId) {
        accountId = userId;
        generation += 1;
        inFlight = null;
        registeredUserId = null;
        registeredToken = null;
      }
      if (registeredUserId === userId) {
        return Promise.resolve({
          permissionRequested: false,
          registered: true,
          token: registeredToken,
        });
      }
      if (inFlight && inFlight.userId === userId && inFlight.generation === generation) {
        return inFlight.promise;
      }
      const token = generation;
      const promise = runOnce(userId, token);
      const entry = { userId, generation: token, promise };
      inFlight = entry;
      void promise.then(
        () => { if (inFlight === entry) inFlight = null; },
        () => { if (inFlight === entry) inFlight = null; },
      );
      return promise;
    },
  };
}
