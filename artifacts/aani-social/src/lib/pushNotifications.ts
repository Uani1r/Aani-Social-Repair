import { supabase, supabaseConfigured, supabasePublicKey, supabaseUrl } from '@/lib/supabase';
import type { DeviceSignOutDeps } from '@/lib/pushSignOut';
import {
  buildRegistrationInput,
  buildRevocationInput,
  readInstallationId,
  readOrCreateInstallationId,
  validateRegistrationInput,
  type RegistrationInput,
  type StorageLike,
} from '@/lib/deviceTokens';
import type { NativePlatform, NativePushRegistration } from '@/lib/pushNative';
import {
  createForegroundNotifier,
  shouldAttachForegroundOnStartup,
  type ForegroundPayload,
  type ForegroundState,
} from '@/lib/pushForeground';

const readEnv = (): Record<string, string | undefined> => {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    return env && typeof env === 'object' ? env : {};
  } catch {
    return {};
  }
};

const env = readEnv();
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY?.trim() || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: env.VITE_FIREBASE_APP_ID?.trim() || '',
};
const vapidKey = env.VITE_FIREBASE_VAPID_KEY?.trim() || '';

/** مشروع Firebase القديم ممنوع: المشروع المعتمد هو Ani Social. */
const FORBIDDEN_FIREBASE_PROJECT = 'ani1-20bed';

export const isFirebaseMessagingConfigured = () => Boolean(
  firebaseConfig.apiKey
  && firebaseConfig.projectId
  && firebaseConfig.messagingSenderId
  && firebaseConfig.appId
  && vapidKey
  && firebaseConfig.projectId !== FORBIDDEN_FIREBASE_PROJECT,
);

/**
 * رسائل بيئة الإشعارات: مصدر واحد للواجهة وللتسجيل.
 * على iPhone وiPad لا تعمل إشعارات الويب قبل إضافة التطبيق إلى الشاشة
 * الرئيسية، ولا يجوز طلب إذن المتصفح في متصفح عادي.
 */
export const PUSH_MESSAGES = {
  ready: 'إشعارات هذا الجهاز مفعّلة.',
  needsPermission: 'اسمح بالإشعارات من نافذة المتصفح لإكمال التفعيل.',
  denied: 'الإشعارات محظورة من إعدادات المتصفح. اسمح بها ثم حاول مجدداً.',
  iosInstall:
    'على iPhone وiPad لا تصل إشعارات الويب قبل تثبيت التطبيق: افتح آني في Safari، اضغط زر المشاركة، اختر «إضافة إلى الشاشة الرئيسية»، ثم افتح آني من الشاشة الرئيسية وفعّل الإشعارات من هنا.',
  iosInstalledHint:
    'التطبيق مفتوح من الشاشة الرئيسية — يمكنك الآن تفعيل الإشعارات على هذا الجهاز.',
  unsupported: 'هذا المتصفح لا يدعم إشعارات الويب على هذا الجهاز.',
  insecure: 'تتطلب الإشعارات فتح التطبيق عبر HTTPS.',
  saveFailed: 'تعذر حفظ رمز الإشعارات. تأكد من تطبيق ترحيل قاعدة البيانات ثم حاول مجدداً.',
  saveUnverified: 'لم يتأكد حفظ رمز الإشعارات على الخادم. أعد المحاولة.',
} as const;

/** هل المتصفح على iPhone/iPad؟ كل المتصفحات هناك تعمل على WebKit. */
export function isIosBrowser(userAgent: string): boolean {
  const value = typeof userAgent === 'string' ? userAgent.toLowerCase() : '';
  if (!value) return false;
  return /iphone|ipad|ipod/.test(value);
}

/**
 * هل التطبيق مفتوح بوضع standalone بعد التثبيت؟
 * `navigator.standalone` في iOS، و`display-mode: standalone` في بقية المتصفحات.
 */
export function isStandaloneDisplay(input: {
  navigatorStandalone?: unknown;
  displayModeStandalone?: unknown;
}): boolean {
  return input.navigatorStandalone === true || input.displayModeStandalone === true;
}

export type PushEnvironmentStatus =
  | 'ready'
  | 'needs-permission'
  | 'denied'
  | 'ios-install-required'
  | 'unsupported'
  | 'insecure';

export type PushEnvironment = {
  status: PushEnvironmentStatus;
  message: string;
  /** هل يجوز طلب إذن المتصفح الآن؟ لا قبل التثبيت على iOS. */
  canRequestPermission: boolean;
};

/**
 * بيئة الإشعارات كقرار واحد قابل للاختبار:
 *   1. بلا HTTPS → غير ممكن.
 *   2. بلا Notification أو Service Worker → غير مدعوم.
 *   3. iOS بلا تثبيت → شرح الإضافة إلى الشاشة الرئيسية، وبلا طلب إذن.
 *   4. الإذن محظور → رسالة المحظور.
 *   5. الإذن ممنوح → التفعيل متاح.
 *   6. غير محسوم → طلب الإذن بتفاعل المستخدم.
 */
export function evaluatePushEnvironment(input: {
  isIos: boolean;
  standalone: boolean;
  hasNotificationApi: boolean;
  hasServiceWorker: boolean;
  secureContext: boolean;
  permission: 'default' | 'granted' | 'denied' | 'unsupported';
}): PushEnvironment {
  if (!input.secureContext) {
    return { status: 'insecure', message: PUSH_MESSAGES.insecure, canRequestPermission: false };
  }
  if (!input.hasNotificationApi || !input.hasServiceWorker) {
    return { status: 'unsupported', message: PUSH_MESSAGES.unsupported, canRequestPermission: false };
  }
  // الترتيب مقصود: التثبيت يُفحص قبل الإذن، فلا يُطلب إذن في متصفح عادي على iOS.
  if (input.isIos && !input.standalone) {
    return { status: 'ios-install-required', message: PUSH_MESSAGES.iosInstall, canRequestPermission: false };
  }
  if (input.permission === 'denied') {
    return { status: 'denied', message: PUSH_MESSAGES.denied, canRequestPermission: false };
  }
  if (input.permission === 'granted') {
    return { status: 'ready', message: PUSH_MESSAGES.ready, canRequestPermission: false };
  }
  if (input.permission === 'default') {
    return { status: 'needs-permission', message: PUSH_MESSAGES.needsPermission, canRequestPermission: true };
  }
  return { status: 'unsupported', message: PUSH_MESSAGES.unsupported, canRequestPermission: false };
}

/**
 * بيئة هذا المتصفح فعلياً. iPadOS يعرّف نفسه Macintosh، فيُعامل iOS عند
 * وجود نقاط لمس (maxTouchPoints > 1) — وهذا يمنع طلب إذن في متصفح iPad عادي.
 */
export function readPushEnvironment(): PushEnvironment {
  const userAgent = typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
    ? navigator.userAgent
    : '';
  const maxTouchPoints = typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number'
    ? navigator.maxTouchPoints
    : 0;
  const isIos = isIosBrowser(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1);
  const standalone = isStandaloneDisplay({
    navigatorStandalone: typeof navigator !== 'undefined'
      ? (navigator as Navigator & { standalone?: unknown }).standalone
      : false,
    displayModeStandalone: typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(display-mode: standalone)').matches
      : false,
  });
  const hasNotificationApi = typeof window !== 'undefined' && 'Notification' in window;
  const hasServiceWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const secureContext = typeof window !== 'undefined' && window.isSecureContext === true;
  const permission: 'default' | 'granted' | 'denied' | 'unsupported' =
    hasNotificationApi ? Notification.permission : 'unsupported';

  return evaluatePushEnvironment({
    isIos,
    standalone,
    hasNotificationApi,
    hasServiceWorker,
    secureContext,
    permission,
  });
}

type FirebaseAppSdk = {
  getApps: () => Array<{ name: string }>;
  getApp: () => unknown;
  initializeApp: (options: Record<string, string>) => unknown;
};

type FirebaseMessagingSdk = {
  isSupported: () => Promise<boolean>;
  getMessaging: (app: unknown) => unknown;
  getToken: (messaging: unknown, options: { vapidKey: string; serviceWorkerRegistration: ServiceWorkerRegistration }) => Promise<string>;
  /** رسائل FCM والصفحة مرئية تصل هنا وحدها، لا إلى عامل الخدمة. */
  onMessage?: (messaging: unknown, handler: (payload: unknown) => void) => void;
};

export type PushRegistrationResult = {
  ok: boolean;
  message: string;
};

function browserStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * هوية الجلسة المحلية لمطابقة userId الممرر لمسار تسجيل الجهاز.
 * قراءة محلية من getSession() بلا طلب Auth API؛ التحقق الخادمي من JWT يبقى
 * في الخادم وEdge Functions كما هو.
 */
export async function readSessionUserId(): Promise<string | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

let foregroundAttached = false;

/** حالة العرض الآن: الإذن وحالة الصفحة. */
export function readForegroundState(): ForegroundState {
  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
  const normalized: ForegroundState['permission'] =
    permission === 'granted' || permission === 'denied' || permission === 'default' ? permission : 'unsupported';
  const visibility = typeof document !== 'undefined' ? document.visibilityState : null;
  return { permission: normalized, visibility };
}

/**
 * لا عرض إشعار نظام من هذه المسار: الصفحة الظاهرة تعرض البطاقة الداخلية فقط
 * (Realtime في Shell). ولذلك لا يوجد هنا أي نداء عرض من الصفحة، ولا
 * حجز في مخزن منع التكرار — حجز بلا تأكيد كان يحجب عرض عامل الخدمة للحدث نفسه.
 */

/**
 * إشعارات FCM والصفحة مفتوحة: Firebase يسلّم حدث push إلى الصفحة وحدها
 * (`onMessage`) ما دامت مرئية، ولا يمرّ بعامل الخدمة. الربط هنا يقرأ الحالة
 * ويهمل الحدث صامتاً، لأن البطاقة الداخلية هي العرض الوحيد في هذه الحالة،
 * وإشعار النظام يبقى من عامل الخدمة عندما يكون التطبيق في الخلفية أو مغلقاً.
 *
 * كل فشل هنا يُهمل: لا يُفشل تسجيل الجهاز ولا إشعارات الخلفية، ولا يُعاد
 * الربط مرتين في عمر الصفحة.
 */
export function attachForegroundMessaging(
  messagingSdk: Pick<FirebaseMessagingSdk, 'onMessage'>,
  messaging: unknown,
  overrides: Partial<{
    state: () => ForegroundState;
  }> = {},
): boolean {
  if (foregroundAttached) return false;
  const onMessage = messagingSdk.onMessage;
  if (typeof onMessage !== 'function') return false;
  try {
    const notifier = createForegroundNotifier({
      state: overrides.state ?? readForegroundState,
    });
    onMessage.call(messagingSdk, messaging, (payload: unknown) => {
      void notifier.handle((payload && typeof payload === 'object' ? payload : {}) as ForegroundPayload);
    });
    foregroundAttached = true;
    return true;
  } catch (error) {
    console.warn('[push] تعذر ربط إشعارات الصفحة المفتوحة:', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}

/** وحدتا Firebase من CDN: تُحمَّلان بلا حزمة في البناء، مرة لكل صفحة. */
async function loadFirebaseSdk(): Promise<[FirebaseAppSdk, FirebaseMessagingSdk]> {
  return Promise.all([
    import(/* @vite-ignore */ 'https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js') as Promise<FirebaseAppSdk>,
    import(/* @vite-ignore */ 'https://www.gstatic.com/firebasejs/13.0.0/firebase-messaging.js') as Promise<FirebaseMessagingSdk>,
  ]);
}

/** تطبيق Firebase الافتراضي (أو إنشاؤه) ثم Messaging عليه. */
function messagingForSdk(appSdk: FirebaseAppSdk, messagingSdk: FirebaseMessagingSdk): unknown {
  const app = appSdk.getApps().some(firebaseApp => firebaseApp.name === '[DEFAULT]')
    ? appSdk.getApp()
    : appSdk.initializeApp(firebaseConfig);
  return messagingSdk.getMessaging(app);
}

/**
 * هل يوجد تسجيل عامل خدمة محفوظ من قبل؟ قراءة فقط: لا تسجيل ولا انتظار
 * (`navigator.serviceWorker.ready` لا يُحلّ أبداً إن لم يكن هناك تسجيل).
 */
async function hasExistingServiceWorkerRegistration(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
    const registration = await navigator.serviceWorker.getRegistration('/');
    return Boolean(registration);
  } catch {
    return false;
  }
}

/**
 * ربط إشعارات الصفحة المفتوحة عند فتح التطبيق من جديد.
 *
 * رمز FCM قد يكون محفوظاً من جلسة سابقة، لكن `onMessage` لا يُربط إلا داخل
 * `registerPushNotifications` (من زر التفعيل). بلا هذا المسار يبقى إشعار الصفحة
 * المفتوحة غائباً بعد كل إعادة فتح حتى يعود المستخدم إلى شاشة الإشعارات.
 *
 * هنا: لا طلب إذن، ولا تسجيل عامل خدمة، ولا تسجيل رمز جهاز. وبلا إذن ممنوح أو
 * بلا تسجيل سابق لا يحدث شيء. الربط مرة واحدة في عمر الصفحة (`foregroundAttached`)
 * فلا معالج مكرر ولا إشعار مزدوج، ويُعاد الربط في صفحة جديدة بعد إعادة الفتح.
 */
export async function attachForegroundNotificationsOnStartup(
  overrides: Partial<{
    permission: ForegroundState['permission'];
    hasServiceWorkerRegistration: () => Promise<boolean>;
    loadSdk: () => Promise<[FirebaseAppSdk, FirebaseMessagingSdk]>;
  }> = {},
): Promise<boolean> {
  const configured = isFirebaseMessagingConfigured();
  const permission: ForegroundState['permission'] = overrides.permission ?? (
    typeof Notification !== 'undefined'
      ? Notification.permission as ForegroundState['permission']
      : 'unsupported'
  );
  try {
    if (!configured || permission !== 'granted') return false;
    const hasRegistration = overrides.hasServiceWorkerRegistration ?? hasExistingServiceWorkerRegistration;
    const ready = await hasRegistration();
    if (!shouldAttachForegroundOnStartup({
      configured,
      permission,
      hasServiceWorkerRegistration: ready,
      alreadyAttached: foregroundAttached,
    })) {
      return false;
    }
    const [appSdk, messagingSdk] = await (overrides.loadSdk ?? loadFirebaseSdk)();
    return attachForegroundMessaging(messagingSdk, messagingForSdk(appSdk, messagingSdk));
  } catch (error) {
    console.warn('[push] تعذر ربط إشعارات الصفحة المفتوحة عند بدء التطبيق:', error instanceof Error ? error.message : 'unknown');
    return false;
  }
}

/**
 * تسجيل هذا الجهاز في public.device_tokens (متعدد الأجهزة).
 *
 * لا يكتب profiles.fcm_token: هذا هو المسار القديم لجهاز واحد، والمسار الجديد
 * هو جدول الأجهزة عبر aani_register_device_token. يُلغي التسجيل السابق للرمز
 * نفسه أو للتثبيت نفسه (بما فيه حساب سابق على الجهاز نفسه) داخل القاعدة.
 */
export async function registerPushNotifications(
  userId: string,
  requestPermission: boolean,
): Promise<PushRegistrationResult> {
  if (!userId) return { ok: false, message: 'سجّل الدخول أولاً لتفعيل الإشعارات.' };
  if (!supabaseConfigured) return { ok: false, message: 'قاعدة البيانات غير مهيأة.' };
  // التحقق من الجلسة وهوية المستخدم قبل أي تسجيل.
  const sessionUserId = await readSessionUserId();
  if (!sessionUserId) return { ok: false, message: 'تعذر التحقق من الحساب النشط. أعد تسجيل الدخول ثم حاول مجدداً.' };
  if (sessionUserId !== userId) return { ok: false, message: 'الحساب النشط لا يطابق هذا الجهاز. أعد تسجيل الدخول.' };

  // بيئة الإشعارات أولاً: على iPhone/iPad بلا تثبيت لا يُطلب إذن أبداً.
  // هذا مسار الويب/PWA وحده؛ تطبيق الهاتف (Capacitor) له مسار واحد في
  // pushNative + registerPushNotificationsForNative.
  const environment = readPushEnvironment();
  if (environment.status === 'ios-install-required') return { ok: false, message: environment.message };
  if (environment.status === 'unsupported') return { ok: false, message: environment.message };
  if (environment.status === 'insecure') return { ok: false, message: environment.message };
  if (environment.status === 'denied') return { ok: false, message: environment.message };

  // إذن المتصفح يُطلب فقط بتفاعل المستخدم، وبعد اجتياز بوابة التثبيت.
  let permission = Notification.permission;
  if (permission === 'default' && requestPermission) {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      message: permission === 'denied' ? PUSH_MESSAGES.denied : PUSH_MESSAGES.needsPermission,
    };
  }

  try {
    const serviceWorkerUrl = new URL('/firebase-messaging-sw.js', window.location.origin);
    Object.entries(firebaseConfig).forEach(([key, value]) => serviceWorkerUrl.searchParams.set(key, value));
    // عنوان Supabase ومفتاحه العام (publishable) ليؤكد عامل الخدمة وصول الإشعار
    // عبر aani_confirm_message_delivery بلا جلسة مستخدم وبلا أي سر خادم.
    if (supabaseUrl) serviceWorkerUrl.searchParams.set('supabaseUrl', supabaseUrl);
    if (supabasePublicKey) serviceWorkerUrl.searchParams.set('supabaseAnonKey', supabasePublicKey);
    await navigator.serviceWorker.register(serviceWorkerUrl.href, { scope: '/' });
    const serviceWorkerRegistration = await navigator.serviceWorker.ready;
    const [appSdk, messagingSdk] = await loadFirebaseSdk();
    if (!(await messagingSdk.isSupported())) {
      return { ok: false, message: 'خدمة Firebase Messaging غير مدعومة في هذا المتصفح.' };
    }

    const messaging = messagingForSdk(appSdk, messagingSdk);
    const token = await messagingSdk.getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration,
    });
    // إشعارات الصفحة المفتوحة: الفشل هنا لا يُفشل تسجيل الجهاز.
    attachForegroundMessaging(messagingSdk, messaging);

    const validation = validateRegistrationInput({ token, platform: 'web', provider: 'fcm' });
    if (!validation.ok) return { ok: false, message: validation.error || 'لم يُصدر Firebase رمزاً لهذا الجهاز.' };

    const installationId = readOrCreateInstallationId(browserStorage());
    const registration = buildRegistrationInput({
      token,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      installationId,
    });

    return registerDeviceTokenViaRpc(registration, 'web');
  } catch (error) {
    console.error('[push] تعذر تفعيل إشعارات Firebase:', error instanceof Error ? error.message : 'unknown');
    return { ok: false, message: 'تعذر تفعيل الإشعارات الآن. تحقق من إعداد Firebase والاتصال ثم حاول مجدداً.' };
  }
}

/**
 * حفظ رمز جهاز عبر aani_register_device_token (مسار واحد للويب والهاتف).
 * لا نجاح قبل دليل حفظ: الدالة تُعيد صف الجهاز المسجّل نفسه، وبلا صف لا
 * يُعلن نجاح.
 */
async function registerDeviceTokenViaRpc(
  registration: RegistrationInput,
  surface: 'web' | 'native',
): Promise<PushRegistrationResult> {
  const { data: registeredRow, error } = await supabase.rpc('aani_register_device_token', {
    p_platform: registration.platform,
    p_token: registration.token,
    p_provider: registration.provider,
    p_installation_id: registration.installationId,
    p_device_name: registration.deviceName,
    p_metadata: { ...registration.metadata, surface },
  });
  if (error) {
    console.error('[push] تعذر حفظ رمز الجهاز في device_tokens:', error.code || error.message);
    return { ok: false, message: PUSH_MESSAGES.saveFailed };
  }

  const registered = Array.isArray(registeredRow) ? registeredRow[0] : registeredRow;
  const registeredId = registered && typeof (registered as { id?: unknown }).id === 'string'
    ? String((registered as { id: unknown }).id)
    : '';
  if (!registeredId) {
    console.error('[push] لم يُعِد الخادم صف جهاز مسجّل — لا يُعلن نجاح.');
    return { ok: false, message: PUSH_MESSAGES.saveUnverified };
  }

  return { ok: true, message: PUSH_MESSAGES.ready };
}

/**
 * تسجيل جهاز الهاتف (Android FCM / iOS APNs) بعد إذن النظام الأصلي.
 * نافذة الإذن من النظام نفسه (Capacitor PushNotifications)، والرمز الصادر
 * من النظام يُسجَّل بمنصته ومزوّده الصحيحين (apns على iOS، fcm على Android)
 * عبر نفس aani_register_device_token. لا إذن إذ نجح سابقاً إلا تحقق تسجيل.
 */
/** هل التطبيق يعمل داخل تطبيق الهاتف (Capacitor) على Android أو iOS؟ */
function nativePlatform(): NativePlatform | null {
  try {
    const capacitor = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor;
    if (!capacitor || typeof capacitor.isNativePlatform !== 'function') return null;
    if (capacitor.isNativePlatform() !== true) return null;
    const platform = typeof capacitor.getPlatform === 'function' ? capacitor.getPlatform() : '';
    if (platform === 'android') return 'android';
    if (platform === 'ios') return 'ios';
    return null;
  } catch {
    return null;
  }
}

/**
 * تسجيل رمز جهاز الهاتف في مسار الأجهزة الحالي: نفس aani_register_device_token
 * وبمنصة الجهاز ومزوّده الصحيحين (apns على iOS وfcm على Android). لا نجاح قبل
 * دليل حفظ الصف على الخادم، ويتحقق من هوية الحساب قبل الطلب وبعده.
 */
export async function registerPushNotificationsForNative(
  userId: string,
  registration: NativePushRegistration,
): Promise<PushRegistrationResult> {
  if (!userId) return { ok: false, message: 'سجّل الدخول أولاً لتفعيل الإشعارات.' };
  if (!supabaseConfigured) return { ok: false, message: 'قاعدة البيانات غير مهيأة.' };
  const sessionUserId = await readSessionUserId();
  if (!sessionUserId) return { ok: false, message: 'تعذر التحقق من الحساب النشط. أعد تسجيل الدخول ثم حاول مجدداً.' };
  if (sessionUserId !== userId) return { ok: false, message: 'الحساب النشط لا يطابق هذا الجهاز. أعد تسجيل الدخول.' };
  const platform = nativePlatform();
  if (!platform) return { ok: false, message: 'المسار الأصلي غير متاح على هذا الجهاز.' };
  const installationId = readOrCreateInstallationId(browserStorage());
  const input = buildRegistrationInput({
    token: registration.token,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    installationId,
    platform,
    provider: registration.provider,
    surface: 'native',
  });
  const result = await registerDeviceTokenViaRpc(input, 'native');
  if (!result.ok) return result;
  // تحقق بعد العملية غير المتزامنة: لا يُعتمد نجاح لحساب تبدّل أثناء التسجيل.
  const afterUserId = await readSessionUserId();
  if (!afterUserId) return { ok: false, message: 'تعذر التحقق من الحساب النشط بعد التسجيل. أعد المحاولة.' };
  if (afterUserId !== userId) return { ok: false, message: 'تغيّر الحساب النشط أثناء التسجيل. أعد المحاولة.' };
  return result;
}

/**
 * تسجيل رمز PushKit (VoIP) لهذا الجهاز على الخادم بـaani_register_device_token
 * نفسه (provider = 'pushkit')، بجلسة المستخدم الحالية وبمعرّف التثبيت نفسه.
 * يُستدعى عندما يصل رمز VoIP من الأصلية أو عند فتح التطبيق مجدداً.
 */
export async function registerVoipTokenForNative(
  userId: string,
  token: string,
  platform: NativePlatform,
): Promise<PushRegistrationResult> {
  if (!userId) return { ok: false, message: 'سجّل الدخول أولاً لتفعيل إشعارات المكالمات.' };
  if (!supabaseConfigured) return { ok: false, message: 'قاعدة البيانات غير مهيأة.' };
  const trimmed = typeof token === 'string' ? token.trim() : '';
  if (!trimmed) return { ok: false, message: 'لم يصل رمز VoIP صالح من النظام.' };
  const sessionUserId = await readSessionUserId();
  if (!sessionUserId || sessionUserId !== userId) {
    return { ok: false, message: 'الحساب النشط لا يطابق هذا الجهاز. أعد تسجيل الدخول.' };
  }
  const installationId = readOrCreateInstallationId(browserStorage());
  const input = buildRegistrationInput({
    token: trimmed,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    installationId,
    platform,
    provider: 'pushkit',
    surface: 'native',
  });
  return registerDeviceTokenViaRpc(input, 'native');
}

/**
 * إلغاء تسجيل هذا الجهاز عند تسجيل الخروج: علامة revoked_at فقط (لا حذف)،
 * عبر aani_revoke_device_token وبمعرّف التثبيت. لا يمسّ أجهزة حساب آخر.
 */
export async function unregisterPushNotifications(userId: string): Promise<PushRegistrationResult> {
  if (!userId) return { ok: false, message: 'لا حساب نشط.' };
  if (!supabaseConfigured) return { ok: false, message: 'قاعدة البيانات غير مهيأة.' };

  const sessionUserId = await readSessionUserId();
  if (!sessionUserId || sessionUserId !== userId) {
    return { ok: false, message: 'تعذر التحقق من الحساب النشط قبل إلغاء تسجيل الجهاز.' };
  }

  const installationId = readInstallationId(browserStorage());
  if (!installationId) return { ok: true, message: 'لا جهاز مسجّل محلياً.' };

  try {
    const { error } = await supabase.rpc('aani_revoke_device_token', buildRevocationInput({ installationId }));
    if (error) {
      console.error('[push] تعذر إلغاء تسجيل الجهاز:', error.code || error.message);
      return { ok: false, message: 'تعذر إلغاء تسجيل هذا الجهاز الآن.' };
    }
    return { ok: true, message: 'تم إلغاء تسجيل هذا الجهاز.' };
  } catch (error) {
    console.error('[push] تعذر إلغاء تسجيل الجهاز:', error instanceof Error ? error.message : 'unknown');
    return { ok: false, message: 'تعذر إلغاء تسجيل هذا الجهاز الآن.' };
  }
}


/** معرّف تثبيت هذا المتصفح المحفوظ — بلا إنشاء جديد. مفتاح إلغاء رمز الجهاز. */
export function currentDeviceInstallationId(): string | null {
  return readInstallationId(browserStorage());
}

/**
 * إلغاء رمز جهاز هذا المتصفح على الخادم بمعرّف التثبيت وحده.
 * `aani_revoke_device_token` تضبط `revoked_at` ولا تحذف الصف، ولا تمسّ جهازاً آخر.
 * أي خطأ يُعاد كما هو ولا يُترجم إلى «لا شيء يُلغى»: رمز خطأ «الدالة غير ظاهرة
 * في schema cache» لا يثبت أن الدالة أو جدول الأجهزة غير موجود، فقد تكون
 * الدالة موجودة في القاعدة وغير محمّلة في الـcache — والخطأ الملتبس ليس دليلاً.
 */
export async function revokeDeviceTokenForSignOut(installationId: string): Promise<{ error: unknown }> {
  const { error } = await supabase.rpc('aani_revoke_device_token', buildRevocationInput({ installationId }));
  return { error };
}

/**
 * قوالب تسجيل الخروج لهذا الجهاز: الجلسة الحالية، معرّف هذا التثبيت، الإلغاء
 * على الخادم، ثم إنهاء الجلسة الذي يمرّره المستدعي (محلي أو عام).
 */
export function deviceSignOutDeps(endSession: () => Promise<{ error: unknown }>): DeviceSignOutDeps {
  return {
    readUserId: async () => {
      const { data, error } = await supabase.auth.getUser();
      // فشل getUser ليس «لا مستخدم»: يُرمى ليُعامل كفشل تحقق، فلا يُلغى رمز
      // ولا تُنهى الجلسة على حالة غير معروفة. null تبقى لنجاح القراءة وحدها.
      if (error) throw error;
      return data.user?.id ?? null;
    },
    readInstallationId: currentDeviceInstallationId,
    revokeDeviceToken: revokeDeviceTokenForSignOut,
    endSession,
  };
}
