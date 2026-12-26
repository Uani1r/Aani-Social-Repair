/**
 * مسار طلب إذن الموقع في «الأشخاص القريبون» — منطق مستقل قابل للاختبار.
 *
 * القاعدة: طلب إذن المتصفح/النظام لا يبدأ من useEffect بعد عمليات غير متزامنة
 * (فتبقى الواجهة عالقة عند «جاري طلب إذن الموقع» بلا طلب فعلي). الطلب يبدأ من
 * ضغطة زر صريحة، ثم تُحفظ الإحداثيات في المصدر المستقل، ولا تُعتبر محددة إلا بعد
 * نجاح الحفظ. رفض الإذن/تعذر GPS/انتهاء المهلة/فشل الحفظ كلها حالات قابلة
 * للتعافي برسالة عربية وإعادة المحاولة أو الاختيار اليدوي.
 */

import type { NearbyCoords, NearbyRegion } from '@/lib/nearbyLocation';

export const LOCATION_REQUEST_LABEL = 'السماح بتحديد موقعي';
export const LOCATION_RETRY_LABEL = 'إعادة المحاولة';

export const LOCATION_DENIED_MESSAGE =
  'تم رفض إذن الموقع. اسمح بالوصول إلى الموقع من إعدادات المتصفح أو النظام ثم أعد المحاولة.';
export const LOCATION_SERVICE_DISABLED_MESSAGE =
  'خدمة الموقع في الهاتف متوقفة. فعّلها من إعدادات الموقع أو اختر منطقتك يدوياً.';
export const LOCATION_UNAVAILABLE_MESSAGE =
  'الموقع غير متاح حالياً. تأكد من تشغيل GPS ثم أعد المحاولة.';
export const LOCATION_TIMEOUT_MESSAGE =
  'انتهت مهلة تحديد الموقع. تأكد من تشغيل GPS ثم أعد المحاولة.';
export const LOCATION_SAVE_FAILED_MESSAGE =
  'تعذر حفظ موقعك في حسابك. تحقق من الاتصال ثم أعد المحاولة.';
export const LOCATION_GENERIC_MESSAGE =
  'تعذر تحديد موقعك. أعد المحاولة أو اختر منطقتك يدوياً.';

/** نص عربي واحد واضح لكل سبب فشل، بلا تفاصيل خادم. */
export function locationErrorMessage(error: unknown): string {
  const text = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : '';
  if (/رفض|denied|permission/i.test(text)) return LOCATION_DENIED_MESSAGE;
  if (/مهلة|timeout/i.test(text)) return LOCATION_TIMEOUT_MESSAGE;
  if (/غير متاح|unavailable/i.test(text)) return LOCATION_UNAVAILABLE_MESSAGE;
  return LOCATION_GENERIC_MESSAGE;
}

/** الحالة الأولية: موقع محفوظ، أو زر طلب صريح — لا انتظار وهمي. */
export type NearbyInitialPhase = 'saved' | 'needs-permission';

export function initialLocationPhase(saved: NearbyCoords | null): NearbyInitialPhase {
  return saved ? 'saved' : 'needs-permission';
}

export type NearbyLocationRequestOutcome =
  | { status: 'located'; coords: NearbyCoords; message: '' }
  | { status: 'denied' | 'failed' | 'service-disabled'; coords: null; message: string };

/**
 * قرار فتح شاشة «الأشخاص القريبون»: خدمة Android أولاً، ثم الكاش الحديث،
 * ثم الموقع المحفوظ الحديث، وإلا طلب موقع فعلي. لا يُعتمد كاش أو موقع محفوظ
 * قبل تأكيد أن خدمة الموقع مفعّلة على Android.
 */
export type NearbyOpenPlan =
  | { action: 'service-disabled' }
  | { action: 'cached' | 'saved'; region: NearbyRegion }
  | { action: 'locate' };

export async function resolveNearbyOpenPlan(deps: {
  ensureService: () => Promise<{ enabled: boolean }>;
  readCached: () => NearbyRegion | null;
  readSaved: () => Promise<NearbyRegion | null>;
}): Promise<NearbyOpenPlan> {
  let serviceEnabled = false;
  try {
    const service = await deps.ensureService();
    serviceEnabled = service?.enabled === true;
  } catch {
    serviceEnabled = false;
  }
  if (!serviceEnabled) return { action: 'service-disabled' };

  const cached = deps.readCached();
  if (cached) return { action: 'cached', region: cached };

  const saved = await deps.readSaved();
  if (saved) return { action: 'saved', region: saved };

  return { action: 'locate' };
}

/**
 * طلب الموقع من ضغطة المستخدم: طلب فعلي، ثم حفظ، ثم نتيجة محددة.
 *
 * لا تُعتبر الإحداثيات محددة/محفوظة إذا فشل الحفظ، ولا يُعاد إحداثي عند الفشل
 * حتى لا يُكتب في الكاش موقع لم يُحفظ.
 *
 * على Android يُفحص تشغيل خدمة الموقع أولاً (ensureService)؛ إذا رفض المستخدم
 * تفعيلها تعود حالة service-disabled منفصلة عن رفض إذن التطبيق، ولا يُطلب
 * الموقع ولا يُستدعى الحفظ.
 */
export async function runNearbyLocationRequest(deps: {
  ensureService?: () => Promise<{ enabled: boolean }>;
  request: () => Promise<NearbyCoords>;
  save: (coords: NearbyCoords) => Promise<{ error: string | null }>;
}): Promise<NearbyLocationRequestOutcome> {
  if (deps.ensureService) {
    let serviceEnabled = false;
    try {
      const service = await deps.ensureService();
      serviceEnabled = service?.enabled === true;
    } catch {
      // فشل فحص الخدمة لا يعني أنها مفعّلة: لا نتجاوز التحقق دون تأكيد.
      serviceEnabled = false;
    }
    if (!serviceEnabled) {
      return {
        status: 'service-disabled',
        coords: null,
        message: LOCATION_SERVICE_DISABLED_MESSAGE,
      };
    }
  }

  let coords: NearbyCoords;
  try {
    coords = await deps.request();
  } catch (error) {
    const message = locationErrorMessage(error);
    return {
      status: message === LOCATION_DENIED_MESSAGE ? 'denied' : 'failed',
      coords: null,
      message,
    };
  }

  let savedError: string | null;
  try {
    const saved = await deps.save(coords);
    savedError = saved.error;
  } catch {
    savedError = 'save-failed';
  }
  if (savedError) {
    return { status: 'failed', coords: null, message: LOCATION_SAVE_FAILED_MESSAGE };
  }

  return { status: 'located', coords, message: '' };
}
