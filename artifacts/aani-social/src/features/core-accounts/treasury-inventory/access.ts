/**
 * حارس شاشة الجرد المالي — منطق خالص (بلا React وبلا Supabase).
 *
 * الدور يُحلّ خادمياً من `aani_current_account_role`، والصلاحية تُتحقق خادمياً
 * من `aani_has_permission` بالصلاحية القائمة `core.founder.financial.read`.
 * لا صلاحية جديدة، ولا دور رابع، ولا اعتماد على user_metadata.
 * أي فشل أو غياب أو دور آخر غير المؤسس المالي → رفض (fail-closed).
 */

import type { CoreAccountRole } from '../types/account';
import { isFounderFinancialAllowed } from '../founder/guard';

/** الصلاحية القائمة التي يحرس بها المؤسس المالي شاشته. */
export const FINANCIAL_INVENTORY_PERMISSION = 'core.founder.financial.read';

export interface FinancialInventoryAccessInput {
  /** الدور المحلول خادمياً من aani_current_account_role (null = غير محسوم). */
  role: CoreAccountRole | null;
  /** نتيجة coreHasPermissionServer(FINANCIAL_INVENTORY_PERMISSION) من الخادم. */
  permissionGranted: boolean;
  roleLoading: boolean;
  permissionLoading: boolean;
  /** خطأ جلب الدور أو التحقق من الصلاحية. */
  error: Error | null;
}

export type FinancialInventoryAccess =
  | { status: 'checking' }
  | { status: 'denied'; reason: string }
  | { status: 'allowed' };

/** مسمّى الدور للعرض في رسالة الرفض (لا يُمنح أي صلاحية). */
export function coreRoleLabel(role: CoreAccountRole | null): string {
  switch (role) {
    case 'founder':
      return 'المؤسس المالي';
    case 'admin':
      return 'الحساب الإداري';
    case 'official':
      return 'الحساب الرسمي';
    case 'user':
      return 'حساب عادي';
    default:
      return 'غير محسوم';
  }
}

/**
 * قرار فتح شاشة الجرد المالي:
 *   - بنجاح فقط إذا كان الدور من الخادم `founder` والصلاحية الخادمية مؤكدة.
 *   - غير ذلك رفض صريح بسببه، أو انتظار أثناء التحقق.
 */
export function decideFinancialInventoryAccess(
  input: FinancialInventoryAccessInput,
): FinancialInventoryAccess {
  if (input.error) {
    return {
      status: 'denied',
      reason: `تعذّر التحقق خادمياً من هوية الحساب أو صلاحيته: ${input.error.message}`,
    };
  }
  if (input.roleLoading || input.permissionLoading) {
    return { status: 'checking' };
  }
  if (!input.role) {
    return {
      status: 'denied',
      reason:
        'الجلسة غير محسومة أو غير مصادقة: الدور يُقرأ من الخادم وحده (aani_current_account_role)، ولا يُشتق في الواجهة.',
    };
  }
  if (!isFounderFinancialAllowed(input.role)) {
    return {
      status: 'denied',
      reason: `هذه الشاشة محصورة في المؤسس المالي وحده. دورك الحالي: ${coreRoleLabel(input.role)}.`,
    };
  }
  if (!input.permissionGranted) {
    return {
      status: 'denied',
      reason:
        'صلاحية المؤسس المالي غير مؤكدة خادمياً (aani_has_permission: core.founder.financial.read)؛ لا يُعرض التقرير بلا تحقق خادمي.',
    };
  }
  return { status: 'allowed' };
}
