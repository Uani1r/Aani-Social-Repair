/**
 * خطاف حالة تعطيل المستخدم الحالي (fail-closed).
 *
 * يحلّ حالة التعطيل خادمياً عبر fetchMySuspension() (RPC مؤمن). الحالات صريحة:
 *   - loading        : لم يُحسم التحقق بعد.
 *   - suspended      : تأكد من الخادم وجود تعطيل فعّال → تُعرض شاشة التعطيل.
 *   - not_suspended  : تأكد من الخادم عدم وجود تعطيل → يُسمح بالدخول.
 *   - error          : تعذّر التحقق → لا يُسمح بالدخول إطلاقاً (fail-closed)،
 *                      تُعرض شاشة تعذّر التحقق مع إعادة المحاولة وتسجيل الخروج.
 *
 * لا تُعرض شاشة الطعن إلا بعد تأكيد تعطيل فعّال، ولا يُعرض التطبيق إلا بعد
 * تأكيد عدم وجود تعطيل. القرار الأمني النهائي يبقى في الخادم لكل عملية.
 */

import { useCallback, useEffect, useState } from 'react';
import type { AdminMySuspension } from '../types';
import { fetchMySuspension } from '../services/rpc';
import type { SuspensionState } from '../services/suspensionGate';

/** حالة التحقق: معرّفة في منطق البوابة الخالص (مصدر واحد للحالات). */
export type MySuspensionState = SuspensionState;

export interface UseMySuspensionResult {
  state: MySuspensionState;
  loading: boolean;
  suspended: boolean;
  /** بيانات التعطيل عند التأكد من وجود تعطيل فقط. */
  data: AdminMySuspension | null;
  error: string | null;
  refetch: () => Promise<void>;
}

export function useMySuspension(enabled: boolean): UseMySuspensionResult {
  const [state, setState] = useState<MySuspensionState>(enabled ? 'loading' : 'not_suspended');
  const [data, setData] = useState<AdminMySuspension | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    if (!enabled) {
      setState('not_suspended');
      return;
    }
    setState('loading');
    setError(null);
    const result = await fetchMySuspension();
    if (result.ok) {
      setData(result.data);
      setState(result.data.suspended ? 'suspended' : 'not_suspended');
    } else {
      // تعذّر التحقق: fail-closed — لا دخول، لا افتراض «غير معطّل».
      setData(null);
      setError(result.error);
      setState('error');
    }
  }, [enabled]);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    state,
    loading: state === 'loading',
    suspended: state === 'suspended',
    data: state === 'suspended' ? data : null,
    error,
    refetch: load,
  };
}