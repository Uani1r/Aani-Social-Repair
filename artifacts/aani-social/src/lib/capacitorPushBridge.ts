import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

import type {
  NativePermissionState,
  NativePermissionStatus,
  NativePlatform,
  NativePushBridge,
  NativePushRegistration,
  NativePushRegistrationHandlers,
} from '@/lib/pushNative';

/**
 * جسر الإشعارات الأصلية: Capacitor.getPlatform() و@capacitor/push-notifications.
 *
 * لا يُحمَّل هنا أي رمز على الويب: الدوال تُستدعى فقط عند طلبها، والوحدات
 * تُستورَد عند الحاجة لذلك. وعلى الويب (Capacitor.isNativePlatform() = false)
 * لا يُنشئ الجسر شيئاً — مسار الويب الحالي يبقى كما هو.
 */

export type NativePushAddListener = (
  eventName: 'registration' | 'registrationError',
  listener: (value: { value?: string; error?: string }) => void,
) => Promise<PluginListenerHandle>;

type CapacitorPushNotificationsPlugin = {
  checkPermissions: () => Promise<{ receive?: string }>;
  requestPermissions: () => Promise<{ receive?: string }>;
  register: () => Promise<void>;
  unregister: () => Promise<void>;
  addListener: NativePushAddListener;
};

const PushNotifications = registerPlugin<CapacitorPushNotificationsPlugin>('PushNotifications');

const ASKED_STORAGE_KEY = 'aani_native_push_asked';

function readAsked(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem(ASKED_STORAGE_KEY) === '1'
      : false;
  } catch {
    return false;
  }
}

function markAsked(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ASKED_STORAGE_KEY, '1');
    }
  } catch {
    /* التخزين المحلي غير متاح */
  }
}

function toNativePlatform(value: string): NativePlatform | null {
  if (value === 'android') return 'android';
  if (value === 'ios') return 'ios';
  return null;
}

/** تحويل نتيجة Capacitor إلى العقد الموحّد دون تغليف الحالة داخل status ثانياً. */
function toPermissionState(value: string | undefined): NativePermissionState {
  if (value === 'granted') return 'granted';
  if (value === 'denied') return 'denied';
  if (value === 'prompt-with-rationale') return 'prompt-with-rationale';
  return 'prompt';
}

function toPermissionStatus(value: string | undefined, asked: boolean): NativePermissionStatus {
  return { status: toPermissionState(value), asked };
}

function platform(): NativePlatform | null {
  if (!Capacitor.isNativePlatform()) return null;
  return toNativePlatform(Capacitor.getPlatform());
}

/**
 * يثبّت مستمعَي registration وregistrationError معاً. إذا فشل أحدهما تُزال
 * كل المستمعات التي نجحت فعلاً ثم يُعاد الخطأ الأصلي إلى المستدعي؛ وإذا نجحا
 * تعيد دالة remove تُزيل كلاهما دون تكرار أو ترك مستمع معلّق.
 */
export async function attachNativePushListeners(
  addListener: NativePushAddListener,
  { onRegistration, onRegistrationError }: NativePushRegistrationHandlers,
): Promise<{ remove: () => Promise<void> }> {
  const results = await Promise.allSettled([
    addListener('registration', value => {
      const provider = platform() === 'ios' ? 'apns' : 'fcm';
      const registration: NativePushRegistration = {
        token: typeof value?.value === 'string' ? value.value : '',
        provider,
      };
      onRegistration(registration);
    }),
    addListener('registrationError', value => {
      onRegistrationError(typeof value?.error === 'string' ? value.error : '');
    }),
  ]);
  const handles = results
    .filter(
      (result): result is PromiseFulfilledResult<PluginListenerHandle> =>
        result.status === 'fulfilled',
    )
    .map(result => result.value);
  const failure = results.find(
    (result): result is PromiseRejectedResult => result.status === 'rejected',
  );
  if (failure) {
    await Promise.allSettled(handles.map(handle => handle.remove()));
    throw failure.reason;
  }
  return {
    remove: async () => {
      await Promise.allSettled(handles.map(handle => handle.remove()));
    },
  };
}

export async function createCapacitorNativePushBridge(): Promise<NativePushBridge | null> {
  if (!platform()) return null;
  return {
    platform,
    isNative: () => Capacitor.isNativePlatform(),
    hasAsked: readAsked,
    markAsked,
    checkPermission: async () => {
      const result = await PushNotifications.checkPermissions();
      return toPermissionStatus(result.receive, readAsked());
    },
    requestPermission: async () => {
      // نافذة إذن النظام الأصلية وحدها: Capacitor يسأل النظام مباشرة.
      const result = await PushNotifications.requestPermissions();
      return toPermissionStatus(result.receive, readAsked());
    },
    registerForToken: ({ onRegistration, onRegistrationError }) => (
      // يُثبَّت المستمعان معاً؛ عند فشل أحدهما تُزال الناجية ويُعاد الخطأ الأصلي.
      attachNativePushListeners(PushNotifications.addListener, {
        onRegistration,
        onRegistrationError,
      })
    ),
    register: () => PushNotifications.register(),
    unregister: () => PushNotifications.unregister(),
  };
}
