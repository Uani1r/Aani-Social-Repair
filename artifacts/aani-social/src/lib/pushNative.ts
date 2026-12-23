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

/** حالة إذن نظام الإشعارات: على الويب من Notification، وعلى الهاتف من Capacitor. */
export type NativePermissionReading = {
  status: NativePermissionEvent;
  /** هل سبق أن سألنا النظام؟ الرفض لا يُعاد طلبه. */
  asked: boolean;
};

/** منصة التطبيق الأصلي كما يعيدها Capacitor.getPlatform(). */
export type NativePlatform = 'android' | 'ios';

/** نوع إشعار النظام: يختلف إلغاء التسجيل وعرض النافذة بين المنصتين. */
export type NativePermissionEvent = 'granted' | 'denied' | 'prompt';

export type NativePermissionStatus = {
  /** حالة إذن النظام كما يقرأها Capacitor من النظام نفسه. */
  status: NativePermissionEvent;
  /** على iOS: نظام الإشعارات الأصلي يعرض نافذة النظام هنا وحدها. */
  promptWindow: boolean;
};

export type NativePermissionCheck = {
  /** هل جهاز أصلي مدعوم لهذا المسار؟ (android أو ios فقط) */
  native: boolean;
  platform: NativePlatform | null;
  /** هل فعل المستخدم رفضه من قبل؟ (حتى لا يُعاد الطلب عند كل إعادة فتح) */
  asked: boolean;
  status: NativePermissionStatus;
};

/** مزوّد الإشعارات الأصلي المقابل: FCM على Android وAPNs على iOS. */
export type NativePushProvider = 'fcm' | 'apns';

export type NativePushRegistration = {
  token: string;
  /** رمز FCM في Android ورمز APNs في iOS — يُرفض إن جاء رمزاً فارغاً. */
  provider: NativePushProvider;
};

export type NativePushBridge = {
  /** يقرأ المنصة الفعلية من Capacitor.getPlatform()؛ لا صيغة موحّدة. */
  platform: () => NativePlatform | null;
  /** هل جسر Capacitor أصلي في هذه الصفحة؟ */
  isNative: () => boolean;
  /** هل سبق رفضه؟ يُحفظ محلياً كي لا يُعاد طلب الإذن في كل مرة. */
  hasAsked: () => boolean;
  markAsked: () => void;
  checkPermission: () => Promise<NativePermissionStatus>;
  requestPermission: () => Promise<NativePermissionStatus>;
  addRegistrationListener: (listener: (registration: NativePushRegistration) => void) => Promise<void>;
  addRegistrationErrorListener: (listener: (error: string) => void) => Promise<void>;
  /** يبدأ التسجيل في نظام الإشعارات (يعرض نافذة الإذن إن لم يُمنح). */
  register: () => Promise<void>;
  unregister: () => Promise<void>;
};

/**
 * هل المنصة أصليّة وبها مزوّد إشعارات معروف؟
 * على Android: FCM، وعلى iOS: APNs. لا يُسجَّل رمز APNs كمزوّد FCM ولا العكس.
 */
export function nativePushProviderFor(platform: NativePlatform): NativePushProvider {
  return platform === 'ios' ? 'apns' : 'fcm';
}

/** هل يجوز طلب إذن النظام الآن؟ بعد الدخول الناجح أُضيف في App، وبلا رفض سابق. */
export function shouldRequestNativePermission(input: {
  entered: boolean;
  asked: boolean;
  status: NativePermissionEvent;
  hasWindow: boolean;
}): boolean {
  // أول دخول ناجح فقط، وبلا إذن سابق؛ الرفض لا يُعاد، والمنح لا يعيد النافذة.
  if (!input.entered || !input.hasWindow) return false;
  if (input.status !== 'prompt') return false;
  return !input.asked;
}

/**
 * تسجيل رمز الجهاز الأصلي: يُنشئ التسجيل في نظام الإشعارات مرة واحدة،
 * ينتظر رمز الجهاز الصادر من النظام نفسه، ثم يعيد الرمز والمزوّد لمن يسجله
 * في مسار الأجهزة الحالي. لا نجاح قبل صدور رمز من النظام؛ إعادة النداء
 * لا تستدعي register مرتين في وقت واحد.
 */
export function createNativePushRegistrar(bridge: NativePushBridge) {
  let inflight: Promise<NativePushRegistration> | null = null;

  const registerOnce = (timeoutMs: number): Promise<NativePushRegistration> => {
    if (inflight) return inflight;
    const native = bridge.platform();
    if (!native) {
      return Promise.reject(new Error('المسار الأصلي غير متاح على هذا الجهاز.'));
    }
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const promise = new Promise<NativePushRegistration>((resolve, reject) => {
      const finish = (error: Error | null, value?: NativePushRegistration) => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        if (error) reject(error);
        else resolve(value as NativePushRegistration);
      };
      timer = setTimeout(() => {
        finish(new Error('لم يُصدر نظام الإشعارات رمز جهاز لهذا الجهاز بعد.'));
      }, timeoutMs);
      const guard = (action: () => Promise<unknown>) => {
        try {
          action().catch(error => finish(
            error instanceof Error ? error : new Error(String(error)),
          ));
        } catch (error) {
          finish(error instanceof Error ? error : new Error(String(error)));
        }
      };
      // يُسجَّل الرمز بعد نجاح التسجيل في نظام الإشعارات وحده (أول رمز صالح
      // يكفي)، والمزوّد من المنصة نفسها (APNs على iOS، FCM على Android).
      guard(() => bridge.addRegistrationListener(registration => {
        const token = typeof registration?.token === 'string' ? registration.token.trim() : '';
        if (!token) {
          finish(new Error('لم يُصدر نظام الإشعارات رمزاً صالحاً لهذا الجهاز.'));
          return;
        }
        finish(null, { token, provider: nativePushProviderFor(native) });
      }));
      guard(() => bridge.addRegistrationErrorListener(message => {
        finish(new Error(message || 'تعذر تسجيل الجهاز في نظام الإشعارات.'));
      }));
      guard(() => bridge.register());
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

/** حالة إذن النظام كما تعيدها واجهة Capacitor: 'prompt' | 'granted' | 'denied'. */
export function nativePushPermissionStatus(read: string | undefined): NativePermissionEvent {
  if (read === 'granted') return 'granted';
  if (read === 'denied') return 'denied';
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
 * الخطاف الذي يُستدعى بعد أول دخول ناجح للحساب (ظهور القشرة) بلا طلب إذن
 * قبل ذلك. تُقرأ الحالة من جسر Capacitor وحده: لا طلب على الويب (نافذة
 * المتصفح قد تشترط تفاعلاً)، ولا طلب ثانٍ بعد المنح أو الرفض.
 */
export function createNativePushManager(
  createBridge: () => Promise<NativePushBridge | null>,
  registerToken: (input: { token: string; provider: NativePushProvider }) => Promise<void>,
  options: { timeoutMs?: number } = {},
) {
  const timeoutMs = options.timeoutMs ?? 20_000;
  let requested = false;
  let inFlight: Promise<{ requested: boolean; token: string | null }> | null = null;
  const bridgeCache: { current: NativePushBridge | null } = { current: null };

  const runOnce = async (): Promise<{ requested: boolean; token: string | null }> => {
    // جسر واحد لكل عمر الصفحة: مستمعو التسجيل لا يُضافون مرتين ولا يتراكمون.
    if (!bridgeCache.current) bridgeCache.current = await createBridge();
    const bridge = bridgeCache.current;
    if (!bridge || !bridge.isNative()) return { requested: false, token: null };
    const platform = bridge.platform();
    if (!platform) return { requested: false, token: null };
    // التحقق من الجلسة وهوية الحساب قبل أي طلب — يُمرَّر من المستدعي على الويب.
    const checked = await bridge.checkPermission();
    let status = checked.status;
    if (shouldRequestNativePermission({
      entered: true,
      asked: checked.asked,
      status,
      hasWindow: checked.promptWindow,
    })) {
      // إذن النظام يُطلب من النظام نفسه هنا وحده، وبعد أول دخول ناجح.
      bridge.markAsked();
      requested = true;
      status = await bridge.requestPermission();
    }
    if (status !== 'granted') return { requested: status === 'denied' || requested, token: null };
    // إذن النظام ممنوح (مسبقاً أو الآن): لا نافذة أخرى، نتحقق من التسجيل ونكمله.
    requested = true;

    const registrar = createNativePushRegistrar(bridge);
    const registration = await registrar.registerOnce(timeoutMs);
    // لا نجاح قبل تأكيد الخادم: التسجيل في مسار الأجهزة الحالي يعيد دليل النجاح.
    await registerToken(registration);
    return { requested: true, token: registration.token };
  };

  return {
    /** أول دخول ناجح فقط: يفحص الإذن ويطلب إذن النظام إن لم يُسأل. */
    onFirstEntry(): Promise<{ requested: boolean; token: string | null }> {
      if (inFlight) return inFlight;
      if (requested) return Promise.resolve({ requested: false, token: null });
      inFlight = runOnce().then(result => {
        inFlight = null;
        return result;
      }, error => {
        inFlight = null;
        throw error;
      });
      return inFlight;
    },
  };
}
