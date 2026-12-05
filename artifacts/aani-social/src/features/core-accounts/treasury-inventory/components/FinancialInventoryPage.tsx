/**
 * شاشة الجرد المالي — مرجع للقراءة فقط، للمؤسس المالي وحده.
 *
 * الحماية خادمية: الدور من `aani_current_account_role` (getCoreAccountRole)،
 * والصلاحية من `aani_has_permission` بالصلاحية القائمة `core.founder.financial.read`.
 * إخفاء الرابط ليس حماية: فتح المسار مباشرة يمرّ بالتحقق نفسه، وأي حساب آخر
 * (إداري/رسمي/عادي) يُرفض قبل عرض أي محتوى.
 *
 * لا تُنفّذ هذه الشاشة أي عملية مالية، ولا تقرأ `public.user_wallets` ولا
 * `gift_transactions` ولا `wallet_top_ups`، ولا تلمس Sandbox: محتواها نصّي
 * مرجعي فقط من `report.ts`.
 */

import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { useCoreAccount } from '../../hooks/useCoreAccount';
import { coreHasPermissionServer } from '../../services/rbac';
import { FINANCIAL_INVENTORY } from '../report';
import {
  FINANCIAL_INVENTORY_PERMISSION,
  coreRoleLabel,
  decideFinancialInventoryAccess,
} from '../access';
import InventoryReport from './InventoryReport';

const FOUNDER_PANEL_PATH = '/core/founder';

export default function FinancialInventoryPage() {
  const { role, loading: roleLoading, error: roleError, refetch } = useCoreAccount();
  const [permission, setPermission] = useState<boolean | null>(null);
  const [permissionLoading, setPermissionLoading] = useState(true);
  const [permissionError, setPermissionError] = useState<Error | null>(null);
  const [, navigate] = useLocation();

  const verifyPermission = useCallback(async () => {
    setPermissionLoading(true);
    setPermissionError(null);
    try {
      const granted = await coreHasPermissionServer(FINANCIAL_INVENTORY_PERMISSION);
      setPermission(granted);
    } catch (error) {
      setPermission(false);
      setPermissionError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      setPermissionLoading(false);
    }
  }, []);

  useEffect(() => {
    void verifyPermission();
  }, [verifyPermission]);

  const access = decideFinancialInventoryAccess({
    role,
    permissionGranted: permission === true,
    roleLoading,
    permissionLoading,
    error: roleError ?? permissionError,
  });

  const retry = useCallback(async () => {
    await refetch();
    await verifyPermission();
  }, [refetch, verifyPermission]);

  if (access.status === 'checking') {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-zinc-950 px-4 py-10 text-white"
        data-testid="financial-inventory-checking"
      >
        <div className="mx-auto max-w-2xl space-y-4">
          <h1 className="text-xl font-bold">الجرد المالي</h1>
          <p className="flex items-center gap-2 text-sm text-zinc-400">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current" aria-hidden="true" />
            جارٍ التحقق خادمياً من هوية الحساب وصلاحيته…
          </p>
        </div>
      </div>
    );
  }

  if (access.status === 'denied') {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-zinc-950 px-4 py-10 text-white"
        data-testid="financial-inventory-denied"
      >
        <div className="mx-auto max-w-2xl space-y-4">
          <h1 className="text-xl font-bold">الجرد المالي</h1>
          <p className="rounded-xl border border-red-900/60 bg-red-950/30 p-4 text-sm leading-7 text-red-100">
            غير مصرّح بالدخول. {access.reason}
          </p>
          <p className="text-xs leading-6 text-zinc-400">
            دورك الحالي: {coreRoleLabel(role)}. الشاشة مرجعية للجرد المالي وحده، ولا تُنفّذ أي
            عملية مالية.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-zinc-900"
              onClick={() => void retry()}
            >
              إعادة التحقق
            </button>
            <button
              type="button"
              className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-white"
              onClick={() => navigate(FOUNDER_PANEL_PATH)}
            >
              رجوع إلى واجهة المؤسس
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div dir="rtl" className="min-h-screen bg-zinc-950 text-white" data-testid="financial-inventory">
      <header className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <button
            type="button"
            className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-white"
            onClick={() => navigate(FOUNDER_PANEL_PATH)}
          >
            رجوع
          </button>
          <span className="text-sm font-semibold">الجرد المالي — مرجع للقراءة فقط</span>
          <span className="rounded-full border border-emerald-800 bg-emerald-950/40 px-2 py-0.5 text-[11px] text-emerald-200">
            {coreRoleLabel(role)}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-6 pb-16">
        <p className="rounded-xl border border-zinc-700 bg-zinc-900/60 p-3 text-xs leading-6 text-zinc-300">
          هذه الشاشة مرجع للجرد فقط، ولا تعني اكتمال الخزينة أو جاهزية العمليات المالية
          الحقيقية. لا تُنفّذ أي عملية مالية، ولا تعرض أرقاماً غير قادمة من تقرير الجرد.
        </p>

        <InventoryReport
          title={FINANCIAL_INVENTORY.title}
          subtitle={FINANCIAL_INVENTORY.subtitle}
          reference={FINANCIAL_INVENTORY.reference}
          sections={FINANCIAL_INVENTORY.sections}
        />
      </main>
    </div>
  );
}
