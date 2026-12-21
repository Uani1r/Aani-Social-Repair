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
 * آلة الحالة في `@/lib/mfaGateController` (منطق خالص بلا React):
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
  MFA_GATE_UNAVAILABLE_MESSAGE,
  type MfaGateController,
  type MfaGateEvaluation,
  type MfaGateState,
  type MfaGateStatus,
} from '@/lib/mfaGateController';
import type { AssuranceLevel, MfaFactor } from '@/lib/accountMfa';
import { supabase, supabaseConfigured } from '@/lib/supabase';

export type { MfaGateState, MfaGateStatus };

export type MfaGateHookOptions = {
  /**
   * للاختبارات: وحدة تحكم بديلة (بلا Supabase). تُملك للمكوّن وتُفكّ عند
   * unmount، فتُستخدم للتحقق من الحالة المعادة أثناء التصيير ومن ترتيب الطلبات.
   */
  controller?: MfaGateController;
};

function mapFactors(data: unknown): MfaFactor[] {
  const all = (data as { all?: unknown } | null)?.all;
  if (!Array.isArray(all)) return [];
  const factors: MfaFactor[] = [];
  for (const item of all) {
    if (!item || typeof item !== 'object') continue;
    const record = item as {
      id?: unknown;
      factor_type?: unknown;
      status?: unknown;
      friendly_name?: unknown;
      created_at?: unknown;
    };
    if (typeof record.id !== 'string' || !record.id) continue;
    factors.push({
      id: record.id,
      factorType: typeof record.factor_type === 'string' ? record.factor_type : '',
      status: record.status === 'verified' ? 'verified' : 'unverified',
      friendlyName: typeof record.friendly_name === 'string' && record.friendly_name
        ? record.friendly_name
        : 'تطبيق المصادقة',
      createdAt: typeof record.created_at === 'string' ? record.created_at : '',
    });
  }
  return factors;
}

/** قراءة حالة MFA من Supabase للهوية الحالية (بلا قرار — القرار في resolveMfaGate). */
async function fetchSupabaseMfaGate(
  _userId: string,
  signal: AbortSignal,
): Promise<MfaGateEvaluation> {
  if (!supabaseConfigured) {
    return { ok: true, enabled: false, level: 'unknown', factors: [] };
  }
  try {
    const [levelResult, factorsResult, userResult] = await Promise.all([
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      supabase.auth.mfa.listFactors(),
      supabase.auth.getUser(),
    ]);
    // أُلغيت العملية (تبدّل حساب أو خروج أو unmount): النتيجة تُهمل بالجيل أيضاً،
    // لكن الإلغاء يوقف العمل الزائد هنا حيث أمكن.
    if (signal.aborted) return { ok: false, message: MFA_GATE_UNAVAILABLE_MESSAGE };

    if (levelResult.error || factorsResult.error || userResult.error) {
      // فشل القراءة لا يعني «مسموح»: البوابة تُغلق حتى تُحسم الحالة.
      return { ok: false, message: MFA_GATE_UNAVAILABLE_MESSAGE };
    }

    const current = levelResult.data?.currentLevel;
    const level: AssuranceLevel = current === 'aal2' ? 'aal2' : current === 'aal1' ? 'aal1' : 'unknown';
    const appMetadata = userResult.data?.user?.app_metadata as { mfa_enabled?: unknown } | undefined;
    const enabled = appMetadata?.mfa_enabled === true;
    const factors = mapFactors(factorsResult.data);
    return { ok: true, enabled, level, factors };
  } catch {
    return { ok: false, message: MFA_GATE_UNAVAILABLE_MESSAGE };
  }
}

export default function useMfaGate(
  userId: string | undefined,
  options?: MfaGateHookOptions,
) {
  const controllerRef = useRef<MfaGateController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = options?.controller ?? createMfaGateController({
      fetchEvaluation: fetchSupabaseMfaGate,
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
