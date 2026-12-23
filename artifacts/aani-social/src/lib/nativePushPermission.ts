/**
 * قراءة حالة إذن إشعارات النظام للعرض داخل إعدادات الإشعارات وحدها.
 *
 * الحالة هنا قراءة فقط: لا يُطلب إذن ولا نافذة ولا يبدأ تسجيل. تُعرض الحالة
 * الفعلية التي يعرفها التطبيق (إذن نظام Capacitor) إن كان داخل تطبيق الهاتف؛
 * وإلا المتصفح العادي. لا ادعاء تفعيل قبل تأكيد إذن النظام.
 */
const readAsked = (): boolean => {
  try {
    return typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem('aani_native_push_asked') === '1'
      : false;
  } catch {
    return false;
  }
};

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

/** حالة مسجّلة محلياً من إعلان الرفض/الطلب نفسه حتى لا تُقرأ قراءةً خاطئة. */
export function readNativePermissionState(): string {
  if (capacitorPlatform() === 'web') {
    try {
      const permission = typeof Notification !== 'undefined' ? Notification.permission : 'default';
      if (permission === 'granted') return 'granted';
      if (permission === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'prompt';
    }
  }
  return readAsked() ? 'prompt' : 'prompt';
}

/** قراءة حالة إذن نظام الهاتف فعلياً (checkPermissions فقط، بلا طلب). */
export async function readNativePermissionStatus(): Promise<string> {
  const platform = capacitorPlatform();
  if (platform === 'web') return readNativePermissionState();
  try {
    const mod = await import('@capacitor/push-notifications') as unknown as {
      PushNotifications: { checkPermissions: () => Promise<{ receive?: string }> };
    };
    const result = await mod.PushNotifications.checkPermissions();
    const value = result?.receive;
    if (value === 'granted') return 'granted';
    if (value === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'prompt';
  }
}
