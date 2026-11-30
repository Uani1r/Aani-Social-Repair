import type { PublicProfileRow } from '@/lib/profileFields';
import type { Profile } from '@/lib/types';

/**
 * دمج صف الملف المقروء مع الحقول الشرطية والتفضيلات الشخصية.
 *
 * الخطأ الذي يمنعه: `fetchProfileVerification` يقرأ الشارة ويضيفها إلى صف الملف
 * المقروء (`profileRow`)، لكن تمرير الصف الأصلي (`data`) إلى تطبيق الحالة
 * يُسقط `is_verified` فتُختفي الشارة. الدمج هنا يبدأ من الصف **بعد** إضافة
 * الشارة، ويبني فوقه الحقول الشرطية والتفضيلات بلا مسّ `is_verified`.
 *
 * لا يقرأ الشبكة ولا Supabase: دالة نقية تُختبر وحدها ويستدعيها الخطاف.
 */
export function mergeLoadedProfile(
  row: PublicProfileRow | null | undefined,
  conditionalFields?: object | null,
  preferences?: object | null,
): Profile | null {
  if (!row) return null;
  return {
    ...(row as unknown as Profile),
    ...(conditionalFields ?? {}),
    ...(preferences ?? {}),
  } as Profile;
}


/**
 * يطبّق حالة التوثيق المقروءة على الملف المدموج.
 *
 * الخطأ الذي يمنعه: صفحة الملف تقرأ `PUBLIC_PROFILE_COLUMNS` (تستثني
 * `is_verified`) ثم تنادي `setPerson` وتستبدل الحالة، فتُسقط الشارة التي سبق
 * تحميلها. القراءة المنفصلة هنا هي المصدر الوحيد للشارة في الصفحة.
 *
 *  - قراءة ناجحة (true/false): تُطبَّق كما هي.
 *  - قراءة فاشلة (null): تبقى آخر قيمة معروفة (من حالة الصفحة أو ملف الجلسة)،
 *    فلا تُسقط الشارة ولا تتحول إلى false.
 *  - لا قيمة معروفة: يبقى الحقل غير معروف (undefined)، فلا تُخترع قيمة.
 *
 * لا يقرأ الشبكة ولا Supabase: دالة نقية تُختبر وحدها.
 */
export function applyLoadedVerification(
  row: Profile | null | undefined,
  verifiedFlag: boolean | null,
  lastKnownVerified?: boolean | null,
): Profile | null {
  if (!row) return null;
  if (verifiedFlag !== null) return { ...row, is_verified: verifiedFlag };
  if (lastKnownVerified === true || lastKnownVerified === false) {
    return { ...row, is_verified: lastKnownVerified };
  }
  return { ...row };
}
