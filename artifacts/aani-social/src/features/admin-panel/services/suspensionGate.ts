/**
 * بوابة حالة التعطيل — منطق خالص يُستخدم في App.tsx ويُختبر وحده.
 *
 * البوابة تُطبَّق على كل مستخدم مصادق، بما فيهم الحساب الإداري: القرار لا يقرأ
 * الدور ولا الصلاحية، فالحساب الإداري لا يتجاوز فحص التعطيل. القرار الأمني
 * الحقيقي في الخادم (aani_admin_my_suspension وكل RPC محمي بالتعطيل).
 *
 * لا تحجب البوابة واجهات التطبيق أثناء انتظار التحقق أو عند فشل اتصال التحقق:
 * الشبكة المنقطعة لا تساوي «الحساب معطّل»، ولا تساوي أيضاً «الحساب غير معطّل».
 * تظهر شاشة التعطيل فقط عند تأكيد الخادم وجود تعطيل فعّال، وتبقى الحالة
 * 'error' صريحة (fail-closed للعمليات الخادمية) بدل تحويلها إلى not_suspended.
 */

import type { AdminMySuspension } from '../types';

/** حالات التحقق من التعطيل (تُحلّها useMySuspension خادمياً). */
export type SuspensionState = 'loading' | 'suspended' | 'not_suspended' | 'error';

export type SuspensionGateScreen = 'none' | 'waiting' | 'suspended';

export interface SuspensionGateInput {
  /** هل الجلسة مصادقة؟ البوابة تُفعَّل لكل مستخدم مصادق. */
  enabled: boolean;
  /** حالة التحقق الخادمية. */
  state: SuspensionState;
  /** هل بيانات التعطيل المؤكدة موجودة فعلاً؟ */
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
      // انتظار فحص التعطيل لا يمنع فتح واجهات التطبيق؛ الشاشة تُحسب للاختبارات
      // والتشخيص ولا تُستخدم بوابةً مانعة في App.
      return { screen: 'waiting' };
    case 'suspended':
      // تأكيد خادمي لتعطيل فعّال: يظهر فوراً، ببيانات أو بانتظار بياناته.
      return { screen: 'suspended' };
    case 'not_suspended':
      return { screen: 'none' };
    case 'error':
    default:
      // فشل الاتصال لا يعرض شاشة حظر، ولا يُفسَّر كـ«غير معطّل»: الحالة تبقى error
      // والحماية الحقيقية تبقى في الخادم لكل عملية.
      return { screen: 'none' };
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
 * بدء طلب تحقق جديد مع الحفاظ على القرار المؤكد للهوية نفسها:
 *   - هوية جديدة (أو بلا هوية): تحقق أولي كامل بحالة loading وبيانات فارغة.
 *   - الهوية نفسها: لا تُمسح حالة suspended/data أثناء انتظار الرد، ولا يتغير
 *     إلا رقم الجيل ليُهمل أي طلب أقدم.
 */
export function startSuspensionVerification(
  current: SuspensionVerification,
  userId: string | null,
  generation: number,
): SuspensionVerification {
  if (userId === null || current.userId !== userId || current.generation <= 0) {
    return beginSuspensionVerification(userId, generation);
  }
  return {
    ...current,
    generation,
    userId,
  };
}

/**
 * تطبيق نتيجة طلب على الحالة — فقط إن كانت الحالة ما زالت لهوية الطلب وجيله.
 * نتيجة حساب سابق (أو طلب أقدم) تُهمَل تماماً ولا تلمس الحالة الحالية.
 *
 * قواعد الفشل:
 *   - إذا كان الحساب قد تأكد تعطيله سابقاً، يبقى suspended مع بياناته المؤكدة
 *     ويُسجَّل الخطأ منفصلاً؛ لا يتحول إلى error يفتح واجهة التطبيق.
 *   - غير ذلك: error بلا بيانات تعطيل (لا يُفسَّر كـ«غير معطّل»).
 * ونجاح not_suspended الصريح هو وحده الذي يزيل بيانات التعطيل.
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
    if (result.data.suspended) {
      return {
        ...current,
        state: 'suspended',
        data: result.data,
        error: null,
      };
    }
    return {
      ...current,
      state: 'not_suspended',
      data: null,
      error: null,
    };
  }
  if (current.state === 'suspended' && current.data) {
    return {
      ...current,
      state: 'suspended',
      error: result.error,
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
