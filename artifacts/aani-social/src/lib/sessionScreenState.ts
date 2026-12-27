const STORAGE_PREFIX = 'aani.screen-state.v1:';

function storageKey(userId: string, screenKey: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(userId)}:${encodeURIComponent(screenKey)}`;
}

/** قراءة حالة شاشة من الجلسة، مع الرجوع للقيمة الافتراضية عند أي خطأ. */
export function readSessionScreenState<T>(
  userId: string,
  screenKey: string,
  fallback: T,
): T {
  if (!userId || !screenKey || typeof window === 'undefined') return fallback;

  try {
    const raw = window.sessionStorage.getItem(storageKey(userId, screenKey));
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** حفظ حالة واجهة غير حساسة داخل الجلسة فقط. */
export function writeSessionScreenState<T>(
  userId: string,
  screenKey: string,
  value: T,
): void {
  if (!userId || !screenKey || typeof window === 'undefined') return;

  try {
    window.sessionStorage.setItem(storageKey(userId, screenKey), JSON.stringify(value));
  } catch {
    // تعذر التخزين لا يجب أن يعطل التنقل أو استخدام الشاشة.
  }
}

/** حذف حالة شاشة واحدة، مثلاً عند إغلاق مسار فرعي نهائياً. */
export function clearSessionScreenState(userId: string, screenKey: string): void {
  if (!userId || !screenKey || typeof window === 'undefined') return;

  try {
    window.sessionStorage.removeItem(storageKey(userId, screenKey));
  } catch {
    // لا نعطل الواجهة إذا كان التخزين غير متاح.
  }
}