/**
 * لوحة الإدارة المجتمعية — صفحة عربية RTL متجاوبة.
 *
 * تُعرض للحسابات الإدارية فقط (الحساب المالي لا يدخلها، ولا الحساب الرسمي،
 * ولا المستخدم العادي). تُحسم الصلاحية خادمياً عبر useAdminPanel (fail-closed).
 * كل قسم يُعرض فقط إذا ملك الحساب صلاحيته الفعلية، ويعرض الصلاحيات الحقيقية.
 */

import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAdminPanel } from '../hooks/useAdminPanel';
import type { AdminPermissionKey } from '../types';
import { ADMIN_PERMISSION_BY_KEY } from '../permissions/catalog';
import {
  AccountsSection,
  SuspensionSection,
  ContentSection,
  RecommendSection,
  ReportsSection,
  MessageReviewSection,
  RolesSection,
  DiagnosticsSection,
  AuditSection,
} from './sections';

type SectionDef = {
  id: string;
  title: string;
  permission: AdminPermissionKey;
  Component: (props: { panel: ReturnType<typeof useAdminPanel> }) => ReactElement;
};

const SECTIONS: SectionDef[] = [
  { id: 'accounts', title: 'الحسابات والمستخدمون', permission: 'admin.users.manage', Component: AccountsSection },
  { id: 'suspension', title: 'التعطيل والحذف والطعون', permission: 'admin.users.suspend', Component: SuspensionSection },
  { id: 'content', title: 'المحتوى', permission: 'admin.content.moderate', Component: ContentSection },
  { id: 'recommend', title: 'التوصية والترويج', permission: 'admin.posts.recommend', Component: RecommendSection },
  { id: 'reports', title: 'البلاغات والمراجعة القانونية', permission: 'admin.reports.review', Component: ReportsSection },
  { id: 'messages', title: 'مراجعة الرسائل', permission: 'admin.messages.review', Component: MessageReviewSection },
  { id: 'roles', title: 'الأدوار والصلاحيات', permission: 'admin.roles.delegate', Component: RolesSection },
  { id: 'diagnostics', title: 'فحص النظام والإشعارات', permission: 'admin.system.diagnostics', Component: DiagnosticsSection },
  { id: 'audit', title: 'سجلات التدقيق', permission: 'admin.audit.read', Component: AuditSection },
];

export default function AdminPanel() {
  const panel = useAdminPanel();
  const [active, setActive] = useState<string>('accounts');

  const visibleSections = useMemo(
    () => SECTIONS.filter((s) => panel.hasPermission(s.permission)),
    [panel],
  );

  if (panel.loading) {
    return (
      <div dir="rtl" className="mx-auto max-w-3xl p-6">
        <div className="flex items-center gap-2 text-zinc-300">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-current" />
          جارٍ التحقق من صلاحية الإدارة…
        </div>
      </div>
    );
  }

  if (!panel.canAccessPanel) {
    return (
      <div dir="rtl" className="mx-auto max-w-3xl p-6">
        <div className="rounded-2xl border border-red-500/30 bg-red-500/5 p-6">
          <div className="mb-2 flex items-center gap-2 text-red-300">
            <ShieldCheck size={20} />
            <h1 className="text-lg font-bold">غير مصرّح بالدخول</h1>
          </div>
          <p className="text-sm text-zinc-300">
            لوحة الإدارة المجتمعية محصورة في الحسابات الإدارية المعتمدة فقط. لا يدخلها الحساب المالي ولا الحساب الرسمي ولا أي مستخدم آخر. الصلاحية تُتحقق في الخادم، ولا تُستنتج من الواجهة.
          </p>
          {panel.error && <p className="mt-2 text-xs text-zinc-500">{panel.error.message}</p>}
        </div>
      </div>
    );
  }

  const current = visibleSections.find((s) => s.id === active) ?? visibleSections[0];

  return (
    <div dir="rtl" className="mx-auto max-w-5xl p-4 sm:p-6">
      <header className="mb-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="text-emerald-400" size={24} />
          <h1 className="text-xl font-bold text-white">لوحة الإدارة</h1>
          <Badge variant="secondary" className="mr-auto">{panel.actor?.capability === 'admin' ? 'حساب إداري' : 'غير محدد'}</Badge>
        </div>
        <div className="mt-3 rounded-2xl border border-[#2F3336] bg-[#111] p-3">
          <p className="mb-2 text-xs font-semibold text-zinc-500">الصلاحيات الفعلية الممنوحة لهذا الحساب:</p>
          <div className="flex flex-wrap gap-1.5">
            {(panel.actor?.permissions ?? []).length === 0 ? (
              <span className="text-xs text-zinc-500">لا صلاحيات مفوّضة إضافية (الافتراضية فقط).</span>
            ) : (
              (panel.actor?.permissions ?? []).map((p) => (
                <Badge key={p} variant="outline" className="text-[10px]">
                  {ADMIN_PERMISSION_BY_KEY.get(p)?.label ?? p}
                </Badge>
              ))
            )}
          </div>
        </div>
      </header>

      {visibleSections.length === 0 ? (
        <div className="rounded-2xl border border-[#2F3336] bg-[#111] p-6 text-sm text-zinc-400">
          لا توجد أقسام مسموحة لهذا الحساب.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-[220px_1fr]">
          <nav className="flex gap-2 overflow-x-auto md:flex-col md:overflow-visible">
            {visibleSections.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActive(s.id)}
                className={`whitespace-nowrap rounded-xl px-3 py-2.5 text-right text-sm transition ${
                  current?.id === s.id ? 'bg-emerald-600 text-white' : 'bg-[#111] text-zinc-300 hover:bg-[#191919]'
                }`}
              >
                {s.title}
              </button>
            ))}
          </nav>

          <div className="min-w-0">
            {current ? <current.Component panel={panel} /> : null}
          </div>
        </div>
      )}

      <footer className="mt-6 text-center text-xs text-zinc-600">
        كل إجراء يتحقق خادمياً ويُسجَّل في سجل التدقيق. لا تُحفظ أسرار في الواجهة.
      </footer>
    </div>
  );
}