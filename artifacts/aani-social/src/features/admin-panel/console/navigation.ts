/**
 * تنقّل لوحة الإدارة — منطق خالص (بلا React وبلا Supabase).
 *
 * مصدر واحد للمسار وحالة السجل، يستخدمه هيكل التطبيق (لإخفاء شريط التنقل
 * السفلي ومساحته) وهيكل اللوحة (زر الرجوع وزر الإغلاق) والاختبارات.
 */

/** مسار لوحة الإدارة. */
export const ADMIN_PANEL_PATH = '/admin/panel';

/** مسار الخروج من اللوحة (زر X). */
export const ADMIN_EXIT_PATH = '/profile';

/** مفتاح حالة السجل التي تُدفع عند فتح قسم فرعي. */
export const ADMIN_SECTION_HISTORY_KEY = 'aaniAdminSection';

/**
 * هل المسار هو لوحة الإدارة؟ يتجاهل بادئة الأصل، والمسافات، وشرط الاستعلام،
 * والشرطة الأخيرة.
 */
export function isAdminPanelPath(path: string | null | undefined): boolean {
  if (typeof path !== 'string') return false;
  const withoutQuery = path.split('?')[0]?.split('#')[0] ?? '';
  const withoutTrailing = withoutQuery.replace(/\/+$/, '');
  const clean = withoutTrailing || '/';
  return clean === ADMIN_PANEL_PATH;
}

/** حالة السجل التي تُدفع عند فتح قسم فرعي واحد. */
export function adminSectionHistoryState(sectionId: string): Record<string, string> {
  return { [ADMIN_SECTION_HISTORY_KEY]: sectionId };
}

/** هل حالة السجل الحالية هي حالة قسم فرعي دفعتها اللوحة؟ */
export function hasAdminSectionHistoryState(state: unknown): boolean {
  if (typeof state !== 'object' || state === null) return false;
  return Object.prototype.hasOwnProperty.call(state, ADMIN_SECTION_HISTORY_KEY);
}

/**
 * كيف يعود زر الرجوع إلى قائمة الأقسام:
 *   'history' عندما تكون الخطوة الأخيرة في السجل هي حالة القسم (تُستهلك),
 *   'state'   عندما لا توجد خطوة دفعتها اللوحة (نغلق القسم دون مساس بالسجل).
 */
export function adminBackAction(historyState: unknown): 'history' | 'state' {
  return hasAdminSectionHistoryState(historyState) ? 'history' : 'state';
}
