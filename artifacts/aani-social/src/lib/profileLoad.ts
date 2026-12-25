import type { PublicProfileRow } from '@/lib/profileFields';
import type { Profile } from '@/lib/types';

/**
 * هل يبقى الملف المحمّل عند حدث مصادقة؟
 *
 * السبب الجذري لعودة مفتاح الظهور إلى «مطفأ» عند العودة إلى التطبيق:
 * `onAuthStateChange` كان يُفرّغ الملف عند كل حدث، ومنها TOKEN_REFRESHED
 * الذي يصل عند استئناف التطبيق أو تجديد الرمز. وبما أن تأثير إعادة التحميل
 * يعتمد على حقول المستخدم وحدها، فلا يُعاد الجلب بعد الإفراغ، ويبقى
 * `currentProfile === null`؛ فتظهر الشاشة مفتاحاً مطفأً ومعطّلاً.
 *
 * القاعدة: ملف محمّل لنفس المستخدم يبقى عند التجديد أو العودة؛ ويُفرَّغ فقط
 * عند خروج أو تبديل حساب. لا يُخترع ظهور ولا يُطفأ بلا طلب المستخدم.
 */
export function shouldPreserveLoadedProfile(params: {
  event: string;
  previousUserId: string | null;
  nextUserId: string | null;
  profileLoaded: boolean;
}): boolean {
  if (!params.profileLoaded) return false;
  if (!params.nextUserId || params.nextUserId !== params.previousUserId) return false;
  return params.event !== 'SIGNED_OUT';
}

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
/**
 * ذاكرة آخر حالة توثيق معروفة، مربوطة بمعرّف صاحبها.
 *
 * الخطأ الذي يمنعه: الصفحة تحتفظ بآخر قيمة معروفة لتُبقيها عند فشل قراءة
 * لاحقة، لكن القيمة كانت بلا صاحب. فتح ملف مستخدم آخر بعد ملف موثّق، ثم فشل
 * قراءة توثيقه، كان يعرض شارة الحساب السابق على الحساب الجديد — أي حالة
 * توثيق غير حالة صاحب الملف.
 */
export type VerificationMemory = { userId: string | null; value: boolean | null };

/**
 * يسجّل قراءة توثيق لصاحب ملف محدّد.
 *  - قراءة ناجحة: تحلّ محل أي قيمة سابقة، وتُنسب لهذا الصاحب.
 *  - قراءة فاشلة (`null`) لنفس الصاحب: تُبقي آخر قيمة معروفة.
 *  - قراءة فاشلة لصاحب آخر أو بلا صاحب: لا تُنقل قيمة أحد إلى أحد.
 */
export function rememberVerification(
  current: VerificationMemory | null | undefined,
  userId: string | null,
  read: boolean | null,
): VerificationMemory {
  if (!userId) return { userId: null, value: null };
  if (current && current.userId === userId) {
    return { userId, value: read ?? current.value };
  }
  return { userId, value: read };
}

/** آخر قيمة معروفة، فقط إن كانت لهذا الصاحب تحديداً؛ وإلا فلا قيمة. */
export function lastKnownVerification(
  memory: VerificationMemory | null | undefined,
  userId: string | null,
): boolean | null {
  if (!memory || !userId || memory.userId !== userId) return null;
  return memory.value;
}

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
