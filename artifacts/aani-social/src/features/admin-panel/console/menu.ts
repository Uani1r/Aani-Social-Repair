/**
 * قائمة ⋯ لصف الحساب — الترتيب والمسمّيات وحالة كل خيار.
 *
 * الخيارات الأربعة مفعّلة ومرتبطة بإجراءات خادمية:
 *   1) تعطيل الحساب / إلغاء التعطيل بحسب `suspended` الفعلي من الخادم.
 *   2) توثيق الحساب / إلغاء توثيقه بحسب `profiles.is_verified`.
 *   3) عرض بيانات المستخدم.
 *   4) حذف الحساب نهائياً (بعبارة تأكيد خادمية).
 * كل إجراء يتحقق من الصلاحية خادمياً ويُسجَّل في سجل التدقيق.
 */

export type AccountMenuId = 'suspend' | 'verify' | 'details' | 'delete';

export interface AccountMenuEntry {
  id: AccountMenuId;
  label: string;
  enabled: boolean;
  /** سبب التعطيل المعروض تحت الخيار (null للخيارات المتاحة). */
  reason: string | null;
}

/** الخيارات الأربعة بهذا الترتيب: تعطيل، توثيق، بيانات، حذف. */
export const ACCOUNT_MENU_ENTRIES: ReadonlyArray<AccountMenuEntry> = Object.freeze([
  {
    id: 'suspend',
    label: 'تعطيل الحساب',
    enabled: true,
    reason: null,
  },
  {
    id: 'verify',
    label: 'توثيق الحساب',
    enabled: true,
    reason: null,
  },
  {
    id: 'details',
    label: 'عرض بيانات المستخدم',
    enabled: true,
    reason: null,
  },
  {
    id: 'delete',
    label: 'حذف الحساب نهائياً',
    enabled: true,
    reason: null,
  },
] as ReadonlyArray<AccountMenuEntry>);

/** معرّفات الخيارات بالترتيب المعروض. */
export const ACCOUNT_MENU_ORDER: ReadonlyArray<AccountMenuId> = Object.freeze(
  ACCOUNT_MENU_ENTRIES.map((entry) => entry.id),
);

/**
 * مسمّى الخيار بحسب الحالة الحقيقية للحساب من الخادم: التعطيل يقلب إلى
 * «إلغاء التعطيل» عندما يكون الحساب موقوفاً إدارياً فعلاً، والتوثيق يقلب إلى
 * «إلغاء توثيق الحساب» عندما يكون موثّقاً. البقية مسمّياتها ثابتة.
 */
export function accountMenuLabel(id: AccountMenuId, verified: boolean, suspended = false): string {
  if (id === 'suspend') return suspended ? 'إلغاء التعطيل' : 'تعطيل الحساب';
  if (id === 'verify') return verified ? 'إلغاء توثيق الحساب' : 'توثيق الحساب';
  return ACCOUNT_MENU_ENTRIES.find((entry) => entry.id === id)?.label ?? '';
}

/** لا خيارات معطّلة الآن؛ تُبقى للاختبارات ولتوافق الاستيراد. */
export function disabledAccountMenuEntries(): ReadonlyArray<AccountMenuEntry> {
  return ACCOUNT_MENU_ENTRIES.filter((entry) => !entry.enabled);
}
