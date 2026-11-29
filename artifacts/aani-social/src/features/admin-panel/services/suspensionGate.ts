/**
 * بوابة حالة التعطيل — منطق خالص يُستخدم في App.tsx ويُختبر وحده.
 *
 * البوابة تُطبَّق على كل مستخدم مصادق، بما فيهم الحساب الإداري: القرار لا يقرأ
 * الدور ولا الصلاحية، فالحساب الإداري لا يتجاوز فحص التعطيل. القرار الأمني
 * الحقيقي في الخادم (aani_admin_my_suspension وكل RPC محمي بالتعطيل).
 *
 * fail-closed: لا يُسمح بالدخول إلا بعد تأكيد «غير معطّل» من الخادم. أي تعذّر
 * تحقق حقيقي (شبكة/جلسة/استجابة غير صالحة) يُبقي البوابة مغلقة بشاشة تحقق،
 * ولا يُفسَّر كـ«غير معطّل».
 */

import type { AdminMySuspension } from '../types';

/** حالات التحقق من التعطيل (تُحلّها useMySuspension خادمياً). */
export type SuspensionState = 'loading' | 'suspended' | 'not_suspended' | 'error';

export type SuspensionGateScreen = 'none' | 'waiting' | 'suspended' | 'verification_error';

export interface SuspensionGateInput {
  /** هل الجلسة مصادقة؟ البوابة تُفعَّل لكل مستخدم مصادق. */
  enabled: boolean;
  /** حالة التحقق الخادمية. */
  state: SuspensionState;
  /** هل بيانات التعطيل المؤكدة موجودة فعلاً (لا شاشة تعطيل بلا بيانات)؟ */
  hasData: boolean;
}

export interface SuspensionGateDecision {
  screen: SuspensionGateScreen;
}

export function resolveSuspensionGate(input: SuspensionGateInput): SuspensionGateDecision {
  // بلا جلسة لا فحص: بوابة الجلسة وحدها تتعامل مع غير المسجل.
  if (!input.enabled) return { screen: 'none' };

  switch (input.state) {
    case 'loading':
      return { screen: 'waiting' };
    case 'suspended':
      // لا تُعرض شاشة التعطيل إلا ببيانات مؤكدة؛ وإلا فهي تعذّر تحقق.
      return { screen: input.hasData ? 'suspended' : 'verification_error' };
    case 'not_suspended':
      // الحالة الوحيدة التي تسمح بالدخول: تأكيد خادمي بأن الحساب غير معطّل.
      return { screen: 'none' };
    case 'error':
    default:
      return { screen: 'verification_error' };
  }
}


/**
 * حالة التحقق نفسها، مربوطًة بهوية صاحبها وبجيل الطلب:
 *
 *   - userId     : الهوية التي تنتمي إليها الحالة. لا تُستخدم نتيجة حساب آخر.
 *   - generation : يتقدّم مع كل تحقق جديد (تبديل هوية، إعادة محاولة، خروج)، فأي
 *                  طلب أقدم يصل متأخراً لا يُطبَّق.
 *   - state/data : نتيجة الهوية والجيل الحاليين فقط.
 */
export interface SuspensionVerification {
  userId: string | null;
  generation: number;
  state: SuspensionState;
  data: AdminMySuspension | null;
  error: string | null;
}

/** نتيجة التحقق كما يصل من RPC (fail-closed). */
export type SuspensionVerificationResult =
  | { ok: true; data: AdminMySuspension }
  | { ok: false; error: string };

/** طلب تحقق: هويته وجيله، يُطابق بهما عند وصول النتيجة. */
export interface SuspensionVerificationRequest {
  userId: string | null;
  generation: number;
}

/**
 * الحالة قبل أي تحقق: بلا جلسة لا تحقق (بوابة الجلسة وحدها)؛ ومع جلسة تبدأ
 * الحالة loading حتى يُؤكّد الخادم، ولا تُعرض نتيجة سابقة.
 */
export function initialSuspensionVerification(userId: string | null): SuspensionVerification {
  return {
    userId,
    generation: 0,
    state: userId === null ? 'not_suspended' : 'loading',
    data: null,
    error: null,
  };
}

/**
 * بدء تحقق جديد لهوية وجيل صريحين: تُمسح بيانات الحساب السابق فوراً، والحالة
 * loading (أو not_suspended بلا جلسة). الجيل يتقدّم في المُنادي ويمنع أي طلب
 * أقدم من تحديث الحالة.
 */
export function beginSuspensionVerification(
  userId: string | null,
  generation: number,
): SuspensionVerification {
  return {
    userId,
    generation,
    state: userId === null ? 'not_suspended' : 'loading',
    data: null,
    error: null,
  };
}

/**
 * تطبيق نتيجة طلب على الحالة — فقط إن كانت الحالة ما زالت لهوية الطلب وجيله.
 * نتيجة حساب سابق (أو طلب أقدم) تُهمَل تماماً ولا تلمس الحالة الحالية، ونتيجة
 * الفشل تُبقي البوابة مغلقة (fail-closed) ولا تُفسَّر كـ«غير معطّل».
 */
export function settleSuspensionVerification(
  current: SuspensionVerification,
  request: SuspensionVerificationRequest,
  result: SuspensionVerificationResult,
): SuspensionVerification {
  if (current.userId !== request.userId || current.generation !== request.generation) {
    return current;
  }
  if (result.ok) {
    return {
      ...current,
      state: result.data.suspended ? 'suspended' : 'not_suspended',
      data: result.data,
      error: null,
    };
  }
  return { ...current, state: 'error', data: null, error: result.error };
}

/**
 * حالة التحقق المعروضة للهوية الحالية. بين تغيّر الهوية وتشغيل الأثر تُعرض حالة
 * الهوية الجديدة (loading) لا نتيجة الحساب السابق.
 */
export function verificationForIdentity(
  current: SuspensionVerification,
  userId: string | null,
): SuspensionVerification {
  return current.userId === userId ? current : initialSuspensionVerification(userId);
}
