import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

import type {
  NativePermissionStatus,
  NativePlatform,
  NativePushBridge,
  NativePushRegistration,
} from '@/lib/pushNative';

/**
 * جسر الإشعارات الأصلية: Capacitor.getPlatform() و@capacitor/push-notifications.
 *
 * لا يُحمَّل هنا أي رمز على الويب: الدوال تُستدعى فقط عند طلبها، والوحدات
 * تُستورَد عند الحاجة لذلك. وعلى الويب (Capacitor.isNativePlatform() = false)
 * لا يُنشئ الجسر شيئاً — مسار الويب الحالي يبقى كما هو.
 */

type CapacitorPushNotificationsPlugin = {
  checkPermissions: () => Promise<{ receive?: string }>;
  requestPermissions: () => Promise<{ receive?: string }>;
  register: () => Promise<void>;
  unregister: () => Promise<void>;
  addListener: (
    eventName: 'registration' | 'registrationError',
    listener: (value: { value?: string; error?: string }) => void,
  ) => Promise<PluginListenerHandle>;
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

/** حالة إذن النظام من Capacitor: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied'. */
function toPermissionStatus(value: string | undefined): NativePermissionStatus {
  if (value === 'granted') return { status: 'granted', promptWindow: true };
  if (value === 'denied') return { status: 'denied', promptWindow: true };
  return { status: 'prompt', promptWindow: true };
}

function platform(): NativePlatform | null {
  if (!Capacitor.isNativePlatform()) return null;
  return toNativePlatform(Capacitor.getPlatform());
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
      return { status: toPermissionStatus(result.receive), promptWindow: true };
    },
    requestPermission: async () => {
      // نافذة إذن النظام الأصلية وحدها: Capacitor يسأل النظام مباشرة.
      const result = await PushNotifications.requestPermissions();
      return { status: toPermissionStatus(result.receive), promptWindow: true };
    },
    addRegistrationListener: async listener => {
      await PushNotifications.addListener('registration', value => {
        const registration: NativePushRegistration = {
          token: typeof value?.value === 'string' ? value.value : '',
          provider: platform() === 'ios' ? 'apns' : 'fcm',
        };
        listener(registration);
      });
    },
    addRegistrationErrorListener: async listener => {
      await PushNotifications.addListener('registrationError', value => {
        listener(typeof value?.error === 'string' ? value.error : '');
      });
    },
    register: () => PushNotifications.register(),
    unregister: () => PushNotifications.unregister(),
  };
}
