/**
 * جسر إعدادات خدمة الموقع على Android (Capacitor 8).
 *
 * يستدعي الإضافة الأصلية AaniLocationSettings التي تعرض نافذة Android النظامية
 * عبر SettingsClient، أو صفحة إعدادات الموقع الرسمية عند تعذّر النافذة. لا
 * يُستدعى هذا الجسر على الويب ولا على iOS، ولا يغيّر مسار المتصفح الحالي.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';

export type AndroidLocationSettingsResult = {
  enabled: boolean;
  via?: 'already-enabled' | 'system-dialog' | 'settings' | 'unavailable';
};

export type AndroidLocationSettingsPlugin = {
  checkLocationService: () => Promise<{ enabled: boolean }>;
  requestLocationSettings: () => Promise<AndroidLocationSettingsResult>;
};

export type AndroidLocationServiceBridge = {
  checkLocationService: () => Promise<{ enabled: boolean }>;
  requestLocationSettings: () => Promise<AndroidLocationSettingsResult>;
};

let pluginInstance: AndroidLocationSettingsPlugin | null = null;

function androidLocationSettingsPlugin(): AndroidLocationSettingsPlugin {
  if (!pluginInstance) {
    pluginInstance = registerPlugin<AndroidLocationSettingsPlugin>('AaniLocationSettings');
  }
  return pluginInstance;
}

/** هل نعمل داخل تطبيق Android الأصلي؟ */
export function isAndroidNativeLocationAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/**
 * هل الإضافة الأصلية مسجّلة في نسخة التطبيق الحالية؟ نسخة Android أقدم بلا
 * الإضافة تُعدّ «بلا جسر» فتبقى على مسار geolocation القديم، بخلاف وجود الجسر
 * مع فشل الفحص الفعلي.
 */
export function isAndroidLocationSettingsPluginAvailable(): boolean {
  return typeof Capacitor.isPluginAvailable === 'function'
    && Capacitor.isPluginAvailable('AaniLocationSettings');
}

/**
 * الجسر المتاح للبيئة الحالية، أو null خارج Android الأصلي. يُبنى فقط عند
 * الحاجة، فلا يُستدعى أي شيء أصلي في المتصفح أو الاختبارات النقية.
 */
export function createAndroidLocationServiceBridge(
  options: {
    isAvailable?: () => boolean;
    isPluginAvailable?: () => boolean;
    plugin?: Pick<AndroidLocationSettingsPlugin, 'checkLocationService' | 'requestLocationSettings'>;
  } = {},
): AndroidLocationServiceBridge | null {
  const available = options.isAvailable ?? isAndroidNativeLocationAvailable;
  if (!available()) return null;
  const pluginAvailable = options.isPluginAvailable ?? isAndroidLocationSettingsPluginAvailable;
  if (!options.plugin && !pluginAvailable()) return null;
  const plugin = options.plugin ?? androidLocationSettingsPlugin();
  return {
    checkLocationService: () => plugin.checkLocationService(),
    requestLocationSettings: () => plugin.requestLocationSettings(),
  };
}

export type EnsureAndroidLocationServiceResult = {
  enabled: boolean;
  /** هل عُرضت نافذة/شاشة نظام لتفعيل الخدمة في هذه المحاولة؟ */
  prompted: boolean;
};

/**
 * يضمن تشغيل خدمة الموقع دورياً:
 *   1) يقرأ الحالة الفعلية من النظام.
 *   2) إن كانت مطفأة يعرض الطلب النظامي (أو إعدادات الموقع).
 *   3) يعيد قراءة الحالة الفعلية بعد عودة المستخدم — لا يعتمد على نتيجة
 *      النافذة وحدها ولا يدّعي أن GPS أصبح مفعلاً قبل تأكيد النظام.
 *      رفض المستخدم يعيد enabled=false بلا حلقة إعادة محاولة.
 */
export async function ensureAndroidLocationService(
  bridge: AndroidLocationServiceBridge | null,
): Promise<EnsureAndroidLocationServiceResult> {
  if (!bridge) return { enabled: true, prompted: false };

  // قراءة الحالة الفعلية أولاً. فشل الفحص الفعلي لا يعني أن الخدمة مفعّلة:
  // نكمل إلى طلب التفعيل ولا نعتبر GPS مفعلاً إلا بعد تأكيد النظام.
  let initialEnabled = false;
  try {
    const initial = await bridge.checkLocationService();
    initialEnabled = initial?.enabled === true;
  } catch {
    initialEnabled = false;
  }
  if (initialEnabled) return { enabled: true, prompted: false };

  try {
    await bridge.requestLocationSettings();
  } catch {
    // نعيد الفحص أدناه: الحالة الفعلية وحدها هي المرجع.
  }

  try {
    const confirmed = await bridge.checkLocationService();
    return { enabled: confirmed?.enabled === true, prompted: true };
  } catch {
    return { enabled: false, prompted: true };
  }
}
