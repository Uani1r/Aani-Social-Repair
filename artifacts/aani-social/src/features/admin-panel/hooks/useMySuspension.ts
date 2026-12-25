/**
 * خطاف حالة تعطيل المستخدم الحالي (fail-closed).
 *
 * يستقبل هوية المستخدم (userId) لا مجرد Boolean: فتغيير الهوية — حتى من مستخدم
 * مصادق إلى مستخدم مصادق آخر دون تسجيل خروج — يُعيد التحقق من الصفر. الحالة
 * مرتبطة بالهوية، فلا تُستخدم نتيجة الحساب السابق أبداً.
 *
 * لكل تحقق جيل (generation) يتقدّم مع كل بدء: طلب قديم يصل بعد تبديل المستخدم
 * أو بعد تسجيل الخروج يُهمَل ولا يُحدّث الحالة (request generation).
 *
 * الحالات صريحة:
 *   - loading        : لم يُحسم التحقق بعد.
 *   - suspended      : تأكد من الخادم وجود تعطيل فعّال → تُعرض شاشة التعطيل.
 *   - not_suspended  : تأكد من الخادم عدم وجود تعطيل.
 *   - error          : تعذّر التحقق → لا يُعامل «غير معطّل»، ولا يحجب واجهات
 *                      التطبيق؛ يبقى الحارس الخادمي لكل عملية قائماً.
 *
 * لا تُعرض شاشة الطعن إلا بعد تأكيد تعطيل فعّال. تعذّر التحقق بسبب الشبكة لا
 * يعرض شاشة حظر، ولا يُحوَّل إلى حالة not_suspended.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminMySuspension } from '../types';
import { fetchMySuspension } from '../services/rpc';
import {
  beginSuspensionVerification,
  initialSuspensionVerification,
  settleSuspensionVerification,
  verificationForIdentity,
  type SuspensionVerification,
  type SuspensionVerificationResult,
} from '../services/suspensionGate';

export type MySuspensionState = SuspensionVerification['state'];

export interface UseMySuspensionResult {
  state: MySuspensionState;
  loading: boolean;
  suspended: boolean;
  /** بيانات التعطيل عند التأكد من وجود تعطيل فقط. */
  data: AdminMySuspension | null;
  error: string | null;
  /** تحقق كامل: يُظهر شاشة الانتظار ثم يُطبق النتيجة. */
  refetch: () => Promise<void>;
  /**
   * إعادة تحقق صامتة: تُبقي الحالة الحالية معروضة حتى تصل النتيجة. تُستدعى عند
   * عودة التطبيق للمقدمة، والتغيّر على الشبكة، ودورياً — فيُغلق التطبيق فور
   * صدور قرار التعطيل أثناء بقائه مفتوحاً.
   */
  refresh: () => Promise<void>;
}

/** دورية إعادة التحقق: كل 20 ثانية ما دامت الجلسة قائمة. */
export const SUSPENSION_REFRESH_MS = 20_000;

/**
 * قراءة حالة التعطيل مع تحويل أي رفض (شبكة/TypeError: Load failed) إلى نتيجة
 * فشل صريحة بدل وعد غير معالج أو حالة تحميل معلّقة.
 */
async function readSuspensionSafely(): Promise<SuspensionVerificationResult> {
  try {
    return await fetchMySuspension();
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'تعذّر التحقق من حالة التعطيل',
    };
  }
}

export function useMySuspension(userId: string | null): UseMySuspensionResult {
  const [verification, setVerification] = useState<SuspensionVerification>(() =>
    initialSuspensionVerification(userId),
  );
  // جيل الطلبات: يتقدّم مع كل بدء تحقق، فلا يُطبَّق طلب أقدم على حالة أحدث.
  const generationRef = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    generationRef.current += 1;
    const request = { userId, generation: generationRef.current };
    // فوراً: تحقق جديد لهذه الهوية والحالة loading (أو بلا تحقق بلا جلسة)،
    // وتُمسح بيانات الحساب السابق قبل إرسال أي طلب.
    setVerification(beginSuspensionVerification(request.userId, request.generation));
    if (request.userId === null) return;

    const result = await readSuspensionSafely();
    // نتيجة طلب قديم (هوية أخرى أو جيل أقدم) تُهمَل: لا تُحدّث الحالة بعد تبديل
    // المستخدم أو تسجيل الخروج. وفشل التحقق الجاري يبقى fail-closed.
    setVerification((current) => settleSuspensionVerification(current, request, result));
  }, [userId]);

  /**
   * إعادة تحقق صامتة بالجيل نفسه: لا تُبدّل الحالة إلى loading، ونتيجة أي طلب
   * أقدم (بعد تبديل الهوية أو تحقق كامل أحدث) تُهمَل. الفشل يبقى fail-closed.
   */
  const refresh = useCallback(async (): Promise<void> => {
    if (userId === null) return;
    const request = { userId, generation: generationRef.current };
    const result = await readSuspensionSafely();
    setVerification((current) => settleSuspensionVerification(current, request, result));
  }, [userId]);

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    void load();
  }, [load]);

  // إعادة تحقق تلقائية: لا يبقى قرار تعطيل صادر والتطبيق مفتوح بلا أثر.
  // التبويب/النافذة عند العودة، والشبكة عند استعادتها، ودورياً كل 20 ثانية.
  useEffect(() => {
    if (userId === null || typeof window === 'undefined') return undefined;
    const trigger = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refreshRef.current();
    };
    const interval = window.setInterval(trigger, SUSPENSION_REFRESH_MS);
    window.addEventListener('focus', trigger);
    window.addEventListener('online', trigger);
    window.addEventListener('pageshow', trigger);
    window.addEventListener('popstate', trigger);
    document.addEventListener('visibilitychange', trigger);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', trigger);
      window.removeEventListener('online', trigger);
      window.removeEventListener('pageshow', trigger);
      window.removeEventListener('popstate', trigger);
      document.removeEventListener('visibilitychange', trigger);
    };
  }, [userId]);

  // بين تغيّر الهوية وتشغيل الأثر تُعرض حالة الهوية الجديدة (loading) لا نتيجة
  // الحساب السابق.
  const current = verificationForIdentity(verification, userId);

  return {
    state: current.state,
    loading: current.state === 'loading',
    suspended: current.state === 'suspended',
    data: current.state === 'suspended' ? current.data : null,
    error: current.error,
    refetch: load,
    refresh,
  };
}
