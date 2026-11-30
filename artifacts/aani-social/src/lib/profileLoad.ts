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
