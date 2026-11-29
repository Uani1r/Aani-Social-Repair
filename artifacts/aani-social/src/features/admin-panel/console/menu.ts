/**
 * قائمة ⋯ لصف الحساب — الترتيب والمسمّيات وحالة كل خيار.
 *
 * مصدر واحد تستخدمه الواجهة والاختبارات: خياران يعملان فعلاً (تعطيل الحساب،
 * عرض بيانات المستخدم) وخياران معطّلان بسببهما (التوثيق والحذف النهائي، لأن
 * لا مصدر خادمي لهما)، وبهذا الترتيب بالضبط.
 */

import { FINAL_DELETE_DISABLED_REASON, VERIFICATION_UNAVAILABLE_REASON } from './format';

export type AccountMenuId = 'suspend' | 'verify' | 'details' | 'delete';

export interface AccountMenuEntry {
  id: AccountMenuId;
  label: string;
  /** الخيار المتاح فقط هو الذي يُستدعى؛ المعطّل لا يُخفي وظيفة غير موجودة. */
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
    enabled: false,
    reason: `${VERIFICATION_UNAVAILABLE_REASON} إلغاء التوثيق غير متاح للسبب نفسه.`,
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
    enabled: false,
    reason: FINAL_DELETE_DISABLED_REASON,
  },
] as ReadonlyArray<AccountMenuEntry>);

/** معرّفات الخيارات بالترتيب المعروض. */
export const ACCOUNT_MENU_ORDER: ReadonlyArray<AccountMenuId> = Object.freeze(
  ACCOUNT_MENU_ENTRIES.map((entry) => entry.id),
);

/** الخيار المعطّل الوحيد الذي يحمل سبباً معروضاً. */
export function disabledAccountMenuEntries(): ReadonlyArray<AccountMenuEntry> {
  return ACCOUNT_MENU_ENTRIES.filter((entry) => !entry.enabled);
}
