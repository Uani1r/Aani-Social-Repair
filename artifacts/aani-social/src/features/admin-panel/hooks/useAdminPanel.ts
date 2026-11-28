/**
 * خطاف لوحة الإدارة.
 *
 * يحلّ الدور والصلاحيات خادمياً عبر fetchAdminActor() (RPC مؤمن، fail-closed)
 * ويوفّر دوال تحقق للواجهة. تحقق الواجهة غرضه تجربة المستخدم فقط؛ كل عملية
 * حساسة تُعاد التحقق منها خادمياً. لا يُستخدم user_metadata أبداً.
 */

import { useCallback, useEffect, useState } from 'react';
import type { AdminActor, AdminPermissionKey } from '../types';
import { fetchAdminActor } from '../services/rpc';
import {
  canAccessAdminPanel,
  canAccessFinancialPanel,
  actorHasPermission,
} from '../services/guards';

export interface UseAdminPanelResult {
  actor: AdminActor | null;
  loading: boolean;
  error: Error | null;
  /** حساب إداري (يدخل اللوحة المجتمعية). */
  isAdmin: boolean;
  /** الحساب المالي الحصري. */
  isFinancial: boolean;
  canAccessPanel: boolean;
  canAccessFinancial: boolean;
  hasPermission: (key: AdminPermissionKey) => boolean;
  refetch: () => Promise<void>;
}

export function useAdminPanel(): UseAdminPanelResult {
  const [actor, setActor] = useState<AdminActor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const fetchActor = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchAdminActor();
      setActor(next);
    } catch (err) {
      setActor(null);
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchActor();
  }, [fetchActor]);

  const isAdmin = canAccessAdminPanel(actor);
  const isFinancial = canAccessFinancialPanel(actor);

  const hasPermission = useCallback(
    (key: AdminPermissionKey): boolean => actorHasPermission(actor, key),
    [actor],
  );

  return {
    actor,
    loading,
    error,
    isAdmin,
    isFinancial,
    canAccessPanel: isAdmin,
    canAccessFinancial: isFinancial,
    hasPermission,
    refetch: fetchActor,
  };
}