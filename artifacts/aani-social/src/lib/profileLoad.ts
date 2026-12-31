import type { ProfileLoadState } from '@/lib/authGate';
import type {
  ConditionalProfileFields,
  ConditionalProfileFieldsResult,
  PublicProfileRow,
} from '@/lib/profileFields';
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
 * هل يُعاد تحميل الملف عند حدث online؟
 *
 * القاعدة الأولى: إذا كانت حالة الملف الحالية loading فالطلب جارٍ ولا يُبدأ
 * طلب ثانٍ أبداً. بعد ذلك: failed أو offlinePreview أو غياب الملف المطلوب
 * تسمح بإعادة المحاولة، والملف الجاهز دون انقطاع أو فشل لا يُعاد تحميله.
 * دالة نقية تُختبر وحدها.
 */
export function shouldReloadProfileOnOnline(params: {
  profileState: ProfileLoadState;
  profileLoaded: boolean;
  offlinePreview: boolean;
}): boolean {
  if (params.profileState === 'loading') return false;
  return params.profileState === 'failed' || params.offlinePreview || !params.profileLoaded;
}

/**
 * هل نتيجة طلب ملف ما زالت صالحة للتطبيق؟ يجب أن تكون الأحدث (نفس رقم الطلب)
 * وأن تطابق هوية الحساب التي بدأ بها الطلب الهوية الحالية؛ فنتيجة حساب سابق
 * انتهت متأخرة لا تستبدل ملف الحساب الجديد، وإعادة المحاولة بعد الفشل تأخذ
 * رقماً جديداً فتبقى ممكنة.
 */
export function isProfileLoadResultCurrent(params: {
  requestId: number;
  currentRequestId: number;
  requestUserId: string;
  currentUserId: string | null | undefined;
}): boolean {
  return params.requestId === params.currentRequestId
    && Boolean(params.requestUserId)
    && params.currentUserId === params.requestUserId;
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
  conditionalFields?: ConditionalProfileFieldsResult | Partial<ConditionalProfileFields> | null,
  preferences?: object | null,
): Profile | null {
  if (!row) return null;
  // نتيجة صريحة: النجاح يدمج القيم (حتى null الصريحة)، والفشل لا يكتب شيئاً
  // فوق الصف فلا تُستبدل قيم معروفة بقيم غير معروفة ولا تتحول إلى null.
  let fields: Partial<ConditionalProfileFields> | null = null;
  if (conditionalFields && 'ok' in conditionalFields) {
    fields = conditionalFields.ok ? conditionalFields.fields : null;
  } else {
    // توافق مع استدعاءات قديمة تمرّر كائن الحقول مباشرةً.
    fields = (conditionalFields as Partial<ConditionalProfileFields> | null | undefined) ?? null;
  }
  return {
    ...(row as unknown as Profile),
    ...(fields ?? {}),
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
