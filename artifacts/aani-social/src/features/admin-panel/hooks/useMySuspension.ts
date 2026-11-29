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
 *   - not_suspended  : تأكد من الخادم عدم وجود تعطيل → يُسمح بالدخول.
 *   - error          : تعذّر التحقق → لا يُسمح بالدخول إطلاقاً (fail-closed)،
 *                      تُعرض شاشة تعذّر التحقق مع إعادة المحاولة وتسجيل الخروج.
 *
 * لا تُعرض شاشة الطعن إلا بعد تأكيد تعطيل فعّال، ولا يُعرض التطبيق إلا بعد
 * تأكيد عدم وجود تعطيل. القرار الأمني النهائي يبقى في الخادم لكل عملية.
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
} from '../services/suspensionGate';

export type MySuspensionState = SuspensionVerification['state'];

export interface UseMySuspensionResult {
  state: MySuspensionState;
  loading: boolean;
  suspended: boolean;
  /** بيانات التعطيل عند التأكد من وجود تعطيل فقط. */
  data: AdminMySuspension | null;
  error: string | null;
  refetch: () => Promise<void>;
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

    const result = await fetchMySuspension();
    // نتيجة طلب قديم (هوية أخرى أو جيل أقدم) تُهمَل: لا تُحدّث الحالة بعد تبديل
    // المستخدم أو تسجيل الخروج. وفشل التحقق الجاري يُبقي البوابة مغلقة.
    setVerification((current) => settleSuspensionVerification(current, request, result));
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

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
  };
}
