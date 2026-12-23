/**
 * ذاكرة موضع التمرير لكل مسار (Route):
 * يحفظ موضع تمرير الصفحة عند مغادرة المسار ويعيده عند العودة إليه،
 * بينما تبقى البيانات مخزنة في الكاش (مثل postsCache في usePosts)
 * فلا يعود المستخدم إلى أعلى الصفحة أو يرى فراغاً أثناء التحديث.
 */

const scrollPositions = new Map<string, number>();
const visitedRoutes = new Set<string>();

/** سجل الزيارة في تاريخ المتصفح تحت هذا المفتاح (بلا تغيير للمسار). */
const HISTORY_STATE_KEY = 'aaniRouteMemory';

type RouteHistoryState = {
  aaniRouteMemory?: Record<string, true>;
};

export function saveRouteScrollPosition(key: string, value: number) {
  scrollPositions.set(key, value);
}

export function readRouteScrollPosition(key: string): number {
  return scrollPositions.get(key) || 0;
}

export function hasVisitedRoute(key: string): boolean {
  return visitedRoutes.has(key);
}

/**
 * هل سبق زيارة المسار؟ يفحص قائمة الزيارات في هذا العمود أولاً، ثم سجل
 * الزيارة المحفوظ في window.history.state.aaniRouteMemory (يبقى بعد إعادة
 * تحميل الصفحة حيث تُصفَّر القائمة في الذاكرة) — معًا فيقود أيٌّ منهما الاستعادة.
 */
function readHistoryState(): RouteHistoryState | null {
  if (typeof window === 'undefined') return null;
  const state: unknown = window.history.state;
  return state && typeof state === 'object' ? state as RouteHistoryState : null;
}

export function mayHaveVisitedRoute(key: string): boolean {
  if (visitedRoutes.has(key)) return true;
  const state = readHistoryState();
  const visited = state?.aaniRouteMemory;
  return Boolean(visited && typeof visited === 'object' && visited[key] === true);
}

export function markRouteVisited(key: string) {
  visitedRoutes.add(key);
  // سجل الزيارة في تاريخ المتصفح (replaceState بلا تغيير للمسار) للحفاظ على
  // الزيارة عبر إعادة تحميل الصفحة، مع الحفاظ على حقول التاريخ الحالية.
  if (typeof window === 'undefined' || typeof window.history?.replaceState !== 'function') return;
  const state = window.history.state;
  const base: RouteHistoryState = state && typeof state === 'object' ? state as RouteHistoryState : {};
  const visited: Record<string, true> = { ...(base.aaniRouteMemory ?? {}) };
  visited[key] = true;
  try {
    window.history.replaceState({ ...base, [HISTORY_STATE_KEY]: visited }, '');
  } catch {
    /* بيئة بلا تاريخ قابل للكتابة: تبقى الزيارة في قائمة الذاكرة */
  }
}

/** تصفير موضع مسار بعينه فقط (مثل الرئيسية بعد تحديثها) دون مسح بقية المسارات. */
export function clearRouteScrollPosition(key: string) {
  scrollPositions.delete(key);
  visitedRoutes.delete(key);
  // يمسح سجل الزيارة في تاريخ المتصفح لهذا المسار وحده (فلا تعود زيارة بعد تصفيره).
  if (typeof window === 'undefined' || typeof window.history?.replaceState !== 'function') return;
  const state = window.history.state;
  if (!state || typeof state !== 'object' || !(state as RouteHistoryState).aaniRouteMemory) return;
  const base = state as RouteHistoryState;
  const visited: Record<string, true> = { ...(base.aaniRouteMemory ?? {}) };
  delete visited[key];
  try {
    window.history.replaceState({ ...base, [HISTORY_STATE_KEY]: visited }, '');
  } catch {
    /* بيئة بلا تاريخ قابل للكتابة */
  }
}

/** إعادة الضبط عند تسجيل الخروج أو تغيّر الحساب حتى لا تُستعاد مواضع قديمة */
export function clearRouteScrollMemory() {
  scrollPositions.clear();
  visitedRoutes.clear();
  // مسح سجل الزيارة من تاريخ المتصفح (replaceState بلا تغيير للمسار) حتى لا
  // تعود زيارة قديمة بعد تسجيل الخروج/تغيير الحساب.
  if (typeof window === 'undefined' || typeof window.history?.replaceState !== 'function') return;
  const state = window.history.state;
  if (!state || typeof state !== 'object' || !(state as RouteHistoryState).aaniRouteMemory) return;
  const base = state as RouteHistoryState;
  const rest: Record<string, unknown> = { ...base };
  delete rest[HISTORY_STATE_KEY];
  try {
    window.history.replaceState(rest, '');
  } catch {
    /* بيئة بلا تاريخ قابل للكتابة */
  }
}
