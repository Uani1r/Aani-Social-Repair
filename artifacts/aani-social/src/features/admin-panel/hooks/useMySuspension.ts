/**
 * خطاف حالة تعطيل المستخدم الحالي (fail-closed).
 *
 * يستقبل هوية المستخدم (userId) لا مجرد Boolean: فتغيير الهوية — حتى من مستخدم
 * مصادق إلى مستخدم مصادق آخر دون تسجيل خروج — يُعيد التحقق من الصفر. الحالة
 * مرتبطة بالهوية، فلا تُستخدم نتيجة الحساب السابق أبداً.
 *
 * لكل تحقق — بما فيه refresh وإعادة المحاولة الدورية — جيل (generation) فريد
 * يتقدّم مع كل بدء: طلب قديم يصل بعد تبديل المستخدم أو تسجيل الخروج أو بعد طلب
 * أحدث لنفس الهوية يُهمَل ولا يُحدّث الحالة (request generation).
 *
 * الحالات صريحة:
 *   - loading        : لم يُحسم التحقق الأولي بعد.
 *   - suspended      : تأكد من الخادم وجود تعطيل فعّال → تُعرض شاشة التعطيل.
 *   - not_suspended  : تأكد من الخادم عدم وجود تعطيل.
 *   - error          : تعذّر التحقق الأولي → لا يُعامل «غير معطّل»، ولا يحجب
 *                      واجهات التطبيق؛ يبقى الحارس الخادمي لكل عملية قائماً.
 *
 * التعطيل المؤكد لا يختفي عند فشل إعادة التحقق: تبقى الحالة suspended وبياناتها
 * ويُسجَّل الخطأ منفصلاً، ولا تُرفع شاشة التعطيل إلا بعد تأكيد خادمي صريح
 * بـnot_suspended. تعذّر التحقق الأولي بسبب الشبكة لا يعرض شاشة حظر ولا يُحوَّل
 * إلى not_suspended.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminMySuspension } from '../types';
import { fetchMySuspension } from '../services/rpc';
import {
  initialSuspensionVerification,
  settleSuspensionVerification,
  startSuspensionVerification,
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
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    const request = { userId, generation };
    // هوية جديدة: تحقق أولي بحالة loading وبيانات فارغة. الهوية نفسها: يبقى
    // القرار المؤكد (خصوصاً suspended) وبياناته معروضاً حتى يصل الرد الجديد.
    setVerification((current) => startSuspensionVerification(current, request.userId, request.generation));
    if (request.userId === null) return;

    const result = await readSuspensionSafely();
    // نتيجة طلب قديم (هوية أخرى أو جيل أقدم) تُهمَل: لا تُحدّث الحالة بعد تبديل
    // المستخدم أو تسجيل الخروج أو بعد طلب أحدث. وفشل إعادة تحقق التعطيل المؤكد
    // يُبقي الحالة suspended.
    setVerification((current) => settleSuspensionVerification(current, request, result));
  }, [userId]);

  /**
   * إعادة تحقق صامتة بجيل جديد: لا تُبدّل الحالة إلى loading ولا تمسح تعطيلاً
   * مؤكداً، ونتيجة أي طلب أقدم (بعد تبديل الهوية أو طلب أحدث لنفس الهوية) تُهمَل.
   */
  const refresh = useCallback(async (): Promise<void> => {
    if (userId === null) return;
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    const request = { userId, generation };
    setVerification((current) => startSuspensionVerification(current, request.userId, request.generation));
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
