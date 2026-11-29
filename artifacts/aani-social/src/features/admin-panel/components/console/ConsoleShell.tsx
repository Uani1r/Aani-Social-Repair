/**
 * هيكل لوحة الإدارة: رأس «الإدارة» وقائمة عمودية بالأقسام الثمانية.
 *
 * القائمة هي الشاشة الأولى وحدها (لا أقسام رئيسية إضافية)، وكل صف يعرض عدداً
 * حقيقياً من `aani_admin_console_counts`. فتح قسم يدفع حالة في السجل، وزر
 * الرجوع (في اللوحة أو في المتصفح/الهاتف) يعيد إلى القائمة.
 */

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import type { ConsoleSectionId } from '../../console/sections';
import { CONSOLE_SECTIONS } from '../../console/sections';
import type { ConsoleCounts } from '../../console/types';
import type { UseAdminPanelResult } from '../../hooks/useAdminPanel';
import { consoleCounts } from '../../services/console';
import { CountBadge, ConsoleSurface, Notice, ResultLine } from './ui';
import AccountsSection from './AccountsSection';
import AppealsSection from './AppealsSection';
import ContentSection from './ContentSection';
import MessagesReviewSection from './MessagesReviewSection';
import ReportsSection from './ReportsSection';
import RolesSection from './RolesSection';
import AuditSection from './AuditSection';
import DiagnosticsSection from './DiagnosticsSection';

/** العدد الحقيقي المعروض لكل قسم (من RPC الأعداد وحده). */
function countForSection(id: ConsoleSectionId, counts: ConsoleCounts | null): number | null {
  if (!counts) return null;
  switch (id) {
    case 'accounts':
      return counts.users;
    case 'appeals':
      return counts.appeals;
    case 'content':
      return counts.promotions;
    case 'reports':
      return counts.reports;
    case 'messages':
      return counts.messageReviewEligible;
    case 'roles':
      // لا يوجد عدّاد للحسابات الإدارية في RPC الأعداد؛ لا يُخترع رقم.
      return null;
    case 'audit':
      return counts.audit;
    case 'diagnostics':
      return counts.devices;
    default:
      return null;
  }
}

function countLabel(id: ConsoleSectionId): string {
  switch (id) {
    case 'accounts':
      return 'عدد الحسابات';
    case 'appeals':
      return 'طعون مفتوحة';
    case 'content':
      return 'ترويج نشط';
    case 'reports':
      return 'بلاغات معلّقة';
    case 'messages':
      return 'حسابات مرتبطة ببلاغات';
    case 'roles':
      return 'لا عدّاد';
    case 'audit':
      return 'سجلات التدقيق';
    case 'diagnostics':
      return 'أجهزة نشطة';
    default:
      return 'عدد';
  }
}

export default function ConsoleShell({ panel }: { panel: UseAdminPanelResult }) {
  const [openId, setOpenId] = useState<ConsoleSectionId | null>(null);
  const [counts, setCounts] = useState<ConsoleCounts | null>(null);
  const [countsError, setCountsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void consoleCounts().then((result) => {
      if (!active) return;
      if (result.ok) {
        setCounts(result.data);
        setCountsError(null);
      } else {
        setCounts(null);
        setCountsError(result.error);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // زر الرجوع في الهاتف/المتصفح يعيد إلى القائمة بدل مغادرة اللوحة.
  useEffect(() => {
    const onPop = () => setOpenId(null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const openSection = useCallback((id: ConsoleSectionId) => {
    setOpenId(id);
    window.history.pushState({ aaniAdminSection: id }, '');
  }, []);

  const backToMenu = useCallback(() => {
    setOpenId(null);
    // الخطوة الأخيرة في السجل هي حالتنا المدفوعة؛ الرجوع يستدعي popstate.
    window.history.back();
  }, []);

  if (openId) {
    const def = CONSOLE_SECTIONS.find((section) => section.id === openId);
    const allowed = def ? panel.hasPermission(def.permission) : false;
    return (
      <ConsoleSurface>
        <div className="aani-console-shell">
          <div className="aani-console-bar">
            <button type="button" className="aani-console-bar__back" aria-label="رجوع" onClick={backToMenu}>
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <h1 className="aani-console-bar__title">{def?.label ?? 'قسم'}</h1>
          </div>

          {allowed ? (
            <>
              {openId === 'accounts' ? <AccountsSection /> : null}
              {openId === 'appeals' ? <AppealsSection /> : null}
              {openId === 'content' ? <ContentSection /> : null}
              {openId === 'reports' ? <ReportsSection panel={panel} /> : null}
              {openId === 'messages' ? <MessagesReviewSection /> : null}
              {openId === 'roles' ? <RolesSection /> : null}
              {openId === 'audit' ? <AuditSection panel={panel} /> : null}
              {openId === 'diagnostics' ? <DiagnosticsSection /> : null}
            </>
          ) : (
            <Notice tone="strong">
              لا تملك صلاحية هذا القسم ({def?.permission ?? 'غير محددة'}). الحماية خادمياً: كل دالة
              ترفض بلا الصلاحية.
            </Notice>
          )}
        </div>
      </ConsoleSurface>
    );
  }

  return (
    <ConsoleSurface>
      <div className="aani-console-shell">
        <header className="aani-console-header">
          <h1 className="aani-console-header__title">الإدارة</h1>
        </header>

        {countsError ? (
          <Notice tone="strong">تعذّر تحميل الأعداد الحقيقية: {countsError}</Notice>
        ) : null}

        <ul className="aani-console-sections">
          {CONSOLE_SECTIONS.map((section) => {
            const allowed = panel.hasPermission(section.permission);
            return (
              <li key={section.id}>
                <button
                  type="button"
                  className="aani-console-section-row"
                  disabled={!allowed}
                  onClick={() => openSection(section.id)}
                >
                  <span className="aani-console-section-row__index">
                    {new Intl.NumberFormat('ar').format(section.order)}
                  </span>
                  <span className="aani-console-section-row__label">{section.label}</span>
                  {allowed ? (
                    <CountBadge value={countForSection(section.id, counts)} label={countLabel(section.id)} />
                  ) : (
                    <span className="aani-console-pill">بلا صلاحية</span>
                  )}
                  <span className="aani-console-section-row__chevron">
                    <ChevronLeft size={16} aria-hidden="true" />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {panel.actor ? (
          <ResultLine>
            جلستك الحالية: حساب إداري معتمد — {new Intl.NumberFormat('ar').format(panel.actor.permissions.length)}{' '}
            صلاحية فعلية.
          </ResultLine>
        ) : null}

        <Notice>
          الأعداد من قاعدة البيانات، وكل إجراء يتحقق خادمياً ويُسجَّل في سجل التدقيق. ما لا مصدر له
          (التوثيق، الدولة، عنوان IP، مراجعة الرسائل، الحذف النهائي، التفويض) يُعرض معطّلاً بسببه.
        </Notice>
      </div>
    </ConsoleSurface>
  );
}
