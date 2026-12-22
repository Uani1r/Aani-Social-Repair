import { isHorizontalGestureArea } from './appShared';

/**
 * إيماءة السحب للتحديث المشتركة (الرئيسية، البحث، الملف الشخصي):
 * عتبات واحدة للصفحات الثلاث — المسافة الدنيا للبدء 72px، ومسافة السير 80px،
 * ونسبة المحور 0.55 — فلا نسخة ثانية من الأرقام في كل صفحة.
 */
export const PULL_REFRESH_THRESHOLD_PX = 72;
export const PULL_REFRESH_TRAVEL_PX = 80;
export const PULL_REFRESH_AXIS_RATIO = 0.55;
/** هامش ضجيج صغير: ما دونه يُعتبر أعلى الصفحة فعلاً (بكسل). */
export const PULL_REFRESH_START_NOISE_PX = 2;

/** عناصر لا تبدأ منها الإيماءة: أزرار وروابط وحقول وحوارات وشريط القصص. */
export const PULL_REFRESH_EXCLUDE_SELECTOR = 'button, a, input, textarea, select, [role="dialog"], [contenteditable="true"], .story-strip';

/** هل تبدأ اللمسة من عنصر مستثنى (زر/رابط/حقل/حوار/قصص/منطقة أفقية)؟ */
export function isPullRefreshExcludedTarget(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : null;
  if (!element) return true;
  if (element.closest(PULL_REFRESH_EXCLUDE_SELECTOR)) return true;
  return isHorizontalGestureArea(element);
}

/** هل يكفي السحب عند رفع الإصبع لبدء التحديث؟ (المسافة + المحور + السير). */
export function isPullRefreshRelease(deltaX: number, deltaY: number, travel: number): boolean {
  return deltaY >= PULL_REFRESH_THRESHOLD_PX
    && deltaY >= Math.abs(deltaX) * PULL_REFRESH_AXIS_RATIO
    && travel >= PULL_REFRESH_TRAVEL_PX;
}

/** موضع تمرير الصفحة الفعلي (المحتوى في الرئيسية والملف الشخصي = تمرير النافذة). */
export function readPageScrollTop(): number {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    0,
    window.scrollY || 0,
    document.scrollingElement?.scrollTop || 0,
    document.documentElement?.scrollTop || 0,
    document.body?.scrollTop || 0,
  );
}

/** موضع تمرير حاوية محتوى بعينها (مثل .reels-container في الريلز). */
export function readElementScrollTop(element: Element | null): number {
  return element instanceof HTMLElement ? Math.max(0, element.scrollTop) : 0;
}

/** هل الصفحة عند بدايتها الفعلية؟ (بهامش ضجيج صغير فقط). */
export function isPullRefreshAtStart(scrollTop: number): boolean {
  return scrollTop <= PULL_REFRESH_START_NOISE_PX;
}
