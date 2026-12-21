/**
 * فرض التحقق بخطوتين في التطبيق: لا يُعرض المحتوى المحمي لمستخدم فعّل MFA
 * قبل أن يصل إلى aal2.
 *
 * - مصدر الحقيقة: `mfa.getAuthenticatorAssuranceLevel` و`mfa.listFactors`
 *   و`user.app_metadata.mfa_enabled` (يُكتب من الخادم فقط).
 * - لا قرار من `user_metadata`، ولا من حالة محلية، ولا تجاهل عند فشل القراءة:
 *   فشل القراءة يمنع العرض (fail-closed) ولا يفتح التطبيق.
 * - أي طريقة دخول (بريد، اسم مستخدم، هاتف، Google، Apple) تنتهي بنفس الجلسة،
 *   فتخضع لنفس البوابة.
 *
 * - قراءة Supabase تُربط بهوية الحساب المطلوبة في `@/lib/mfaGateReader`:
 *   جلسة القراءة قبلها وبعدها و`getUser().user.id` يجب أن تكون لهوية
 *   `userId` نفسها، وإلا فالنتيجة unavailable (fail-closed) لا allowed من
 *   بيانات حساب آخر، وأي فشل أو إلغاء قراءة = unavailable.
 * - آلة الحالة في `@/lib/mfaGateController` (منطق خالص بلا React):
 *   - كل حالة مخزّنة تحمل هوية صاحبها، و`getSnapshot(userId)` يُشتق أثناء
 *     التصيير: أول render لحساب جديد يعيد resolving فوراً ولو كانت الحالة
 *     المخزّنة `allowed` لحساب سابق (قبل أي useEffect).
 *   - لكل تقييم جيل ورمز طلب: نتيجة قديمة (أو خطأ أو finally) لا تُكتب فوق
 *     حالة أحدث، وتبديل الهوية أو الخروج يُبطل كل الطلبات فوراً.
 *   - تجديد الرمز لنفس الهوية يُقيَّم بصمت فلا وميض، والفشل يبقى fail-closed.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import {
  createMfaGateController,
  type MfaGateController,
  type MfaGateState,
  type MfaGateStatus,
} from '@/lib/mfaGateController';
import { createSupabaseMfaGateFetcher } from '@/lib/mfaGateReader';
import { supabase, supabaseConfigured } from '@/lib/supabase';

export type { MfaGateState, MfaGateStatus };

export type MfaGateHookOptions = {
  /**
   * للاختبارات: وحدة تحكم بديلة (بلا Supabase). تُملك للمكوّن وتُفكّ عند
   * unmount، فتُستخدم للتحقق من الحالة المعادة أثناء التصيير ومن ترتيب الطلبات.
   */
  controller?: MfaGateController;
};

export default function useMfaGate(
  userId: string | undefined,
  options?: MfaGateHookOptions,
) {
  const controllerRef = useRef<MfaGateController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = options?.controller ?? createMfaGateController({
      fetchEvaluation: createSupabaseMfaGateFetcher(supabase, () => supabaseConfigured),
      isConfigured: () => supabaseConfigured,
    });
  }
  const controller = controllerRef.current;
  const identityKey = userId ?? null;

  const subscribe = useCallback(
    (listener: () => void) => controller.subscribe(listener),
    [controller],
  );
  // الحالة المعادة مشتقة أثناء التصيير من الهوية الحالية: أول render بعد تبديل
  // الحساب يعيد resolving فوراً وإن كانت الحالة المخزّنة لحساب سابق.
  const getSnapshot = useCallback(
    () => controller.getSnapshot(identityKey),
    [controller, identityKey],
  );
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // بعد التصيير: تبديل الهوية أو الخروج يُبطل كل طلب سابق ويبدأ تقييم الجديدة.
  useEffect(() => {
    controller.setIdentity(identityKey);
  }, [controller, identityKey]);

  // أحداث المصادقة: تبديل الهوية/الخروج يُبطل فوراً، وتجديد الرمز لنفس الهوية
  // يُعيد التقييم بصمت (بلا وميض).
  useEffect(() => {
    if (!supabaseConfigured) return undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      controller.syncIdentity(session?.user?.id ?? null);
    });
    return () => subscription.unsubscribe();
  }, [controller]);

  // عند unmount: إبطال كل الطلبات الجارية — لا كتابة State بعدها.
  useEffect(() => () => controller.dispose(), [controller]);

  const refresh = useCallback(() => controller.refresh(), [controller]);
  return { state, refresh };
}
