/**
 * هيكل لوحة الإدارة: رأس «الإدارة» وقائمة عمودية بأقسام اللوحة الأحد عشر.
 *
 * القائمة هي الشاشة الأولى وحدها (لا أقسام رئيسية إضافية)، وكل صف يعرض عدداً
 * حقيقياً من `aani_admin_console_counts`.
 *
 * التنقّل:
 *   * X أعلى اليسار (في القائمة وفي كل قسم) يخرج إلى /profile.
 *   * رجوع أعلى اليمين في كل قسم يعيد إلى قائمة الأقسام لا إلى صفحة أخرى.
 *   * فتح قسم يدفع خطوة واحدة في السجل، والرجوع (في اللوحة أو المتصفح/الهاتف)
 *     يستهلكها، فلا تتكرر خطوات ولا يبقى سجل غير متوازن.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ChevronLeft, X } from 'lucide-react';
import type { ConsoleSectionId } from '../../console/sections';
import { CONSOLE_SECTIONS } from '../../console/sections';
import type { ConsoleCounts } from '../../console/types';
import {
  ADMIN_EXIT_PATH,
  ADMIN_SECTION_HISTORY_KEY,
  adminBackAction,
  adminSectionHistoryState,
  hasAdminSectionHistoryState,
} from '../../console/navigation';
import type { UseAdminPanelResult } from '../../hooks/useAdminPanel';
import { consoleCounts } from '../../services/console';
import { CountBadge, ConsoleSurface, Notice, ResultLine } from './ui';
import AccountsSection from './AccountsSection';
import AppealsSection from './AppealsSection';
import ContentSection from './ContentSection';
import MessagesReviewSection from './MessagesReviewSection';
import ReportsSection from './ReportsSection';
import ProblemReportsSection from './ProblemReportsSection';
import RolesSection from './RolesSection';
import AuditSection from './AuditSection';
import DiagnosticsSection from './DiagnosticsSection';
import FounderNumbersSection from './FounderNumbersSection';
import AdsSection from './AdsSection';
import SoundLibrarySection from './SoundLibrarySection';
import UsernamesSection from './UsernamesSection';
import HideFollowListsSection from './HideFollowListsSection';
import SupportChatsSection from './SupportChatsSection';
import HiddenAccountsSection from './HiddenAccountsSection';
import { AdminBroadcastSection } from '@/modules/admin-broadcast';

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
    case 'founder-numbers':
      return null;
    case 'problem-reports':
      // لا عدّاد لبلاغات المشاكل في RPC الأعداد؛ لا يُخترع رقم.
      return null;
    case 'broadcast':
      return null;
    case 'support-chats':
      return null;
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
    case 'founder-numbers':
      return 'لا عدّاد';
    case 'problem-reports':
      return 'لا عدّاد';
    case 'broadcast':
      return 'لا عدّاد';
    case 'support-chats':
      return 'لا عدّاد';
    default:
      return 'عدد';
  }
}

export default function ConsoleShell({ panel }: { panel: UseAdminPanelResult }) {
  const [openId, setOpenId] = useState<ConsoleSectionId | null>(null);
  const [counts, setCounts] = useState<ConsoleCounts | null>(null);
  const [countsError, setCountsError] = useState<string | null>(null);
  const [, navigate] = useLocation();
  const backPendingRef = useRef(false);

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

  // استعادة القسم المفتوح من history.state (مع دمج البيانات الأخرى).
  useEffect(() => {
    const state = window.history?.state;
    if (hasAdminSectionHistoryState(state)) {
      setOpenId((state as Record<string, string>)[ADMIN_SECTION_HISTORY_KEY] as any);
    }
  }, []);

  // زر الرجوع في الهاتف/المتصفح يعيد إلى القائمة بدل مغادرة اللوحة.
  useEffect(() => {
    const onPop = () => {
      backPendingRef.current = false;
      const state = window.history?.state;
      if (hasAdminSectionHistoryState(state)) {
        setOpenId((state as Record<string, string>)[ADMIN_SECTION_HISTORY_KEY] as any);
      } else {
        setOpenId(null);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const openSection = useCallback((id: ConsoleSectionId) => {
    // أثناء انتقال رجوع جارٍ لا تُدفع خطوة جديدة (فلا يبقى سجل غير متوازن).
    if (backPendingRef.current) return;
    setOpenId(id);
    // خطوة واحدة فقط لكل فتح قسم؛ إن كانت الحالة الحالية حالة قسم نستبدلها.
    // دمج مع history.state (عدم مسح بيانات التنقل الأخرى).
    const rawState = window.history.state;
    const base = (rawState && typeof rawState === 'object' && !Array.isArray(rawState))
      ? { ...(rawState as Record<string, unknown>) }
      : {};
    const next = { ...base, ...adminSectionHistoryState(id) };
    if (adminBackAction(window.history.state) === 'history') {
      window.history.replaceState(next, '');
    } else {
      window.history.pushState(next, '');
    }
  }, []);

  const backToMenu = useCallback(() => {
    setOpenId(null);
    // إن كانت الخطوة الأخيرة هي حالتنا نستهلكها؛ وإلا لا نمسّ سجل التطبيق.
    if (adminBackAction(window.history.state) === 'history') {
      backPendingRef.current = true;
      window.history.back();
    }
  }, []);

  const exitPanel = useCallback(() => {
    setOpenId(null);
    // إزالة حالتنا من الخطوة الحالية (مع حفظ بقية history.state) حتى يعود زر الرجوع
    // من /profile إلى اللوحة (قائمة الأقسام) بلا خطوة إضافية ولا تكرار.
    if (adminBackAction(window.history.state) === 'history') {
      const rawState = window.history.state;
      const base = (rawState && typeof rawState === 'object' && !Array.isArray(rawState))
        ? { ...(rawState as Record<string, unknown>) }
        : {};
      delete base[ADMIN_SECTION_HISTORY_KEY];
      window.history.replaceState(Object.keys(base).length ? base : null, '');
    }
    navigate(ADMIN_EXIT_PATH);
  }, [navigate]);

  if (openId) {
    const def = CONSOLE_SECTIONS.find((section) => section.id === openId);
    const allowed = def ? panel.hasPermission(def.permission) : false;
    return (
      <ConsoleSurface>
        <div className="aani-console-shell">
          <div className="aani-console-bar">
            <button
              type="button"
              className="aani-console-bar__back"
              aria-label="رجوع إلى أقسام الإدارة"
              data-testid="console-back"
              onClick={backToMenu}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <h1 className="aani-console-bar__title">{def?.label ?? 'قسم'}</h1>
            <button
              type="button"
              className="aani-console-close"
              aria-label="إغلاق لوحة الإدارة"
              data-testid="console-close"
              onClick={exitPanel}
            >
              <X size={20} aria-hidden="true" />
            </button>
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
              {openId === 'founder-numbers' ? <FounderNumbersSection /> : null}
              {openId === 'problem-reports' ? <ProblemReportsSection panel={panel} /> : null}
              {openId === 'ads' ? <AdsSection /> : null}
              {openId === 'broadcast' ? <AdminBroadcastSection /> : null}
              {openId === 'sounds' ? <SoundLibrarySection panel={panel} /> : null}
              {openId === 'usernames' ? <UsernamesSection /> : null}
              {openId === 'hide-follow-lists' ? <HideFollowListsSection /> : null}
              {openId === 'support-chats' ? <SupportChatsSection panel={panel} /> : null}
              {openId === 'hidden-accounts' ? <HiddenAccountsSection /> : null}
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
          <button
            type="button"
            className="aani-console-close"
            aria-label="إغلاق لوحة الإدارة"
            data-testid="console-close"
            onClick={exitPanel}
          >
            <X size={20} aria-hidden="true" />
          </button>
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
                  data-testid={`console-section-${section.id}`}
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
            {panel.actor.capability === 'admin'
              ? 'جلستك الحالية: حساب إداري معتمد'
              : 'جلستك الحالية: حساب مُنح صلاحيات إدارية فردية'}{' '}
            — {new Intl.NumberFormat('ar').format(panel.actor.permissions.length)} صلاحية فعلية.
          </ResultLine>
        ) : null}

        <Notice>
          الأعداد من قاعدة البيانات، وكل إجراء يتحقق خادمياً ويُسجَّل في سجل التدقيق. ما لا مصدر له
          (التوثيق، الدولة، عنوان IP، مراجعة الرسائل، الحذف النهائي) يُعرض معطّلاً بسببه، والتفويض
          الفردي للصلاحيات مفعّل خادمياً منذ 20280102000000.
        </Notice>
      </div>
    </ConsoleSurface>
  );
}
