/**
 * خطاف حالة تعطيل المستخدم الحالي (fail-closed).
 *
 * يحلّ حالة التعطيل خادمياً عبر fetchMySuspension() (RPC مؤمن). عند أي فشل
 * يُعامل كـ«غير معطّل» (fail-open تجاه الدخول) لأن التعطيل ليس إجراءً حساساً
 * يمنح صلاحية؛ لكن القرار الأمني الحقيقي يبقى في الخادم لكل عملية.
 */

import { useCallback, useEffect, useState } from 'react';
import type { AdminMySuspension } from '../types';
import { fetchMySuspension } from '../services/rpc';

export interface UseMySuspensionResult {
  loading: boolean;
  suspended: boolean;
  data: AdminMySuspension | null;
  refetch: () => Promise<void>;
}

export function useMySuspension(enabled: boolean): UseMySuspensionResult {
  const [loading, setLoading] = useState(enabled);
  const [data, setData] = useState<AdminMySuspension | null>(null);

  const load = useCallback(async (): Promise<void> => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const next = await fetchMySuspension();
      setData(next);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void load();
  }, [load]);

  return { loading, suspended: data?.suspended === true, data, refetch: load };
}