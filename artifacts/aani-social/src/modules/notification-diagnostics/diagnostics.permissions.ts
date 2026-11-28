import type { CapabilityInput, PermissionState } from './diagnostics.types';

/**
 * فحص المنصة والأذونات والإمكانات — دوال نقية تُختبر بلا متصفح.
 *
 * iOS: Web Push لا يعمل قبل «إضافة إلى الشاشة الرئيسية»، وفتح الموقع في تبويب
 * Safari عادي ليس دليلاً على أن Push خارج التطبيق يعمل.
 */

export type PlatformKind = 'ios' | 'android' | 'web';

export const PERMISSION_LABELS: Record<PermissionState, string> = {
  granted: 'ممنوح',
  denied: 'مرفوض',
  default: 'لم يُطلب بعد',
  unsupported: 'غير مدعوم',
};

/** iOS/iPadOS: iPadOS يعرّف نفسه Macintosh، فيُعرف بنقاط اللمس. */
export function detectPlatform(userAgent: string, maxTouchPoints: number): PlatformKind {
  const value = typeof userAgent === 'string' ? userAgent.toLowerCase() : '';
  if (!value) return 'web';
  if (/iphone|ipod|ipad/.test(value)) return 'ios';
  if (/macintosh/.test(value) && typeof maxTouchPoints === 'number' && maxTouchPoints > 1) return 'ios';
  if (/android/.test(value)) return 'android';
  return 'web';
}

/** إصدار iOS من User-Agent — null إذا تعذر استخراجه. */
export function parseIosVersion(userAgent: string): number | null {
  const value = typeof userAgent === 'string' ? userAgent : '';
  const match = /OS (\d+)[_.](\d+)/.exec(value);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (!Number.isFinite(major)) return null;
  return major + (Number.isFinite(minor) ? minor / 10 : 0);
}

/** وصف نظام التشغيل كما يظهر في التقرير. */
export function describeOs(userAgent: string, platform: PlatformKind): string {
  const value = typeof userAgent === 'string' ? userAgent : '';
  if (platform === 'ios') {
    const version = parseIosVersion(value);
    return version === null ? 'iOS/iPadOS' : `iOS/iPadOS ${version.toFixed(1)}`;
  }
  if (platform === 'android') {
    const match = /Android (\d+(?:\.\d+)?)/.exec(value);
    return match ? `Android ${match[1]}` : 'Android';
  }
  if (/windows nt/i.test(value)) return 'Windows';
  if (/mac os x/i.test(value)) return 'macOS';
  if (/cros/i.test(value)) return 'ChromeOS';
  if (/linux/i.test(value)) return 'Linux';
  return 'غير معروف';
}

/** اسم المتصفح وإصداره — WebKit على iOS يعني كل المتصفحات Safari-مبنية. */
export function describeBrowser(userAgent: string, platform: PlatformKind): { name: string; version: string } {
  const value = typeof userAgent === 'string' ? userAgent : '';
  if (platform === 'ios') {
    const version = /Version\/(\d+(?:\.\d+)?)/.exec(value)?.[1] ?? '';
    if (/CriOS/.test(value)) return { name: 'Chrome (iOS)', version: /CriOS\/(\d+(?:\.\d+)?)/.exec(value)?.[1] ?? '' };
    if (/FxiOS/.test(value)) return { name: 'Firefox (iOS)', version: /FxiOS\/(\d+(?:\.\d+)?)/.exec(value)?.[1] ?? '' };
    if (/EdgiOS/.test(value)) return { name: 'Edge (iOS)', version: /EdgiOS\/(\d+(?:\.\d+)?)/.exec(value)?.[1] ?? '' };
    return { name: 'Safari (WebKit)', version };
  }
  const chrome = /Chrome\/(\d+(?:\.\d+)?)/.exec(value)?.[1];
  if (/Edg\//.test(value)) return { name: 'Edge', version: /Edg\/(\d+(?:\.\d+)?)/.exec(value)?.[1] ?? '' };
  if (/OPR\//.test(value)) return { name: 'Opera', version: /OPR\/(\d+(?:\.\d+)?)/.exec(value)?.[1] ?? '' };
  if (/SamsungBrowser/.test(value)) return { name: 'Samsung Internet', version: /SamsungBrowser\/(\d+(?:\.\d+)?)/.exec(value)?.[1] ?? '' };
  if (chrome) return { name: 'Chrome', version: chrome };
  if (/Firefox\/(\d+(?:\.\d+)?)/.test(value)) return { name: 'Firefox', version: /Firefox\/(\d+(?:\.\d+)?)/.exec(value)?.[1] ?? '' };
  if (/Safari\//.test(value)) return { name: 'Safari', version: /Version\/(\d+(?:\.\d+)?)/.exec(value)?.[1] ?? '' };
  return { name: 'غير معروف', version: '' };
}

/** حالة الإذن من كائن Notification، وبلا كائن يعني unsupported. */
export function readPermissionState(notificationPermission: unknown): PermissionState {
  if (typeof notificationPermission !== 'string') return 'unsupported';
  if (notificationPermission === 'granted') return 'granted';
  if (notificationPermission === 'denied') return 'denied';
  if (notificationPermission === 'default') return 'default';
  return 'unsupported';
}

/** وصف إمكانات المتصفح كما هي فعلياً. */
export function readCapabilities(input: {
  hasNotificationApi: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasIndexedDb: boolean;
  firebaseMessagingSupport: boolean | null;
}): CapabilityInput {
  return {
    notificationApi: input.hasNotificationApi === true,
    serviceWorker: input.hasServiceWorker === true,
    pushManager: input.hasPushManager === true,
    indexedDb: input.hasIndexedDb === true,
    firebaseMessagingSupport: input.firebaseMessagingSupport === null
      ? null
      : input.firebaseMessagingSupport === true,
  };
}

export type IosReadinessCheck = {
  code: string;
  status: 'SUCCESS' | 'FAILED' | 'WARNING' | 'NOT_TESTED';
  detail: string;
};

/**
 * شروط Web Push على iOS كما تُفحص فعلياً:
 * إصدار 16.4+، تثبيت على الشاشة الرئيسية، تشغيل من أيقونة التطبيق، إذن،
 * عامل خدمة صالح، ورمز/اشتراك Push.
 *
 * «التشغيل من الأيقونة» لا يُثبت من داخل الصفحة: standalone دليل قوي لا قاطع،
 * لذلك تبقى الحالة WARNING مع توضيح السبب.
 */
export function evaluateIosReadiness(input: {
  iosVersion: number | null;
  standalone: boolean;
  permission: PermissionState;
  serviceWorkerActive: boolean;
  tokenOk: boolean;
}): IosReadinessCheck[] {
  const checks: IosReadinessCheck[] = [];
  if (input.iosVersion === null) {
    checks.push({
      code: 'ios-version-unknown',
      status: 'NOT_TESTED',
      detail: 'تعذر تحديد إصدار iOS من User-Agent.',
    });
  } else if (input.iosVersion < 16.4) {
    checks.push({
      code: 'ios-version-old',
      status: 'FAILED',
      detail: `إصدار ${input.iosVersion.toFixed(1)} لا يدعم Web Push (المطلوب 16.4 أو أحدث).`,
    });
  } else {
    checks.push({
      code: 'ios-version-ok',
      status: 'SUCCESS',
      detail: `إصدار ${input.iosVersion.toFixed(1)} يدعم Web Push.`,
    });
  }

  checks.push(input.standalone
    ? { code: 'ios-installed', status: 'SUCCESS', detail: 'التطبيق يعمل بوضع standalone بعد التثبيت.' }
    : { code: 'ios-not-installed', status: 'FAILED', detail: 'التطبيق ليس مثبتاً على الشاشة الرئيسية: لا Push على iOS قبل التثبيت.' });

  checks.push({
    code: 'ios-launch-source',
    status: input.standalone ? 'WARNING' : 'NOT_TESTED',
    detail: input.standalone
      ? 'وضع standalone دليل قوي على الفتح من الأيقونة، لكنه لا يثبته قطعياً من داخل الصفحة.'
      : 'لا يمكن اختبار الفتح من أيقونة الشاشة الرئيسية قبل التثبيت.',
  });

  if (input.permission === 'granted') {
    checks.push({ code: 'ios-permission', status: 'SUCCESS', detail: 'إذن الإشعارات ممنوح.' });
  } else if (input.permission === 'denied') {
    checks.push({ code: 'ios-permission', status: 'FAILED', detail: 'إذن الإشعارات مرفوض من إعدادات النظام.' });
  } else if (input.permission === 'default') {
    checks.push({ code: 'ios-permission', status: 'WARNING', detail: 'لم يُطلب الإذن بعد، ولا يُطلب قبل التثبيت.' });
  } else {
    checks.push({ code: 'ios-permission', status: 'FAILED', detail: 'واجهة الإشعارات غير متاحة في هذا المتصفح.' });
  }

  checks.push(input.serviceWorkerActive
    ? { code: 'ios-service-worker', status: 'SUCCESS', detail: 'عامل الخدمة مسجّل ونشط.' }
    : { code: 'ios-service-worker', status: 'FAILED', detail: 'لا عامل خدمة نشط: لا يمكن استقبال Push.' });

  checks.push(input.tokenOk
    ? { code: 'ios-subscription', status: 'SUCCESS', detail: 'يوجد رمز FCM صالح لهذا الجهاز.' }
    : { code: 'ios-subscription', status: 'NOT_TESTED', detail: 'لم يُحصل على رمز FCM في هذا الفحص.' });

  return checks;
}
