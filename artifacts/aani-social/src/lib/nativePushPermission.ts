/**
 * قراءة حالة إذن إشعارات النظام للعرض داخل إعدادات الإشعارات وحدها.
 *
 * الحالة هنا قراءة فقط: لا يُطلب إذن ولا نافذة ولا يبدأ تسجيل. تُعرض الحالة
 * الفعلية من نظام التشغيل (checkPermissions في Capacitor) داخل تطبيق الهاتف،
 * ومن Notification في المتصفح. لا تُستخدم قيمة محلية بديلاً عن حالة النظام.
 */
import { nativePushPermissionStatus, type NativePermissionState } from '@/lib/pushNative';

const capacitorPlatform = (): 'android' | 'ios' | 'web' => {
  try {
    const capacitor = (globalThis as {
      Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    }).Capacitor;
    if (!capacitor || typeof capacitor.isNativePlatform !== 'function'
      || capacitor.isNativePlatform() !== true) return 'web';
    const value = typeof capacitor.getPlatform === 'function' ? capacitor.getPlatform() : '';
    if (value === 'android') return 'android';
    if (value === 'ios') return 'ios';
    return 'web';
  } catch {
    return 'web';
  }
};

function readBrowserPermission(): NativePermissionState {
  try {
    const permission = typeof Notification !== 'undefined' ? Notification.permission : 'default';
    return nativePushPermissionStatus(permission === 'default' ? 'prompt' : permission);
  } catch {
    return 'prompt';
  }
}

/** قراءة حالة إذن نظام الهاتف فعلياً (checkPermissions فقط، بلا طلب). */
export async function readNativePermissionStatus(): Promise<NativePermissionState> {
  if (capacitorPlatform() === 'web') return readBrowserPermission();
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const result = await PushNotifications.checkPermissions();
    return nativePushPermissionStatus(result.receive);
  } catch {
    return 'prompt';
  }
}
