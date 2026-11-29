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
