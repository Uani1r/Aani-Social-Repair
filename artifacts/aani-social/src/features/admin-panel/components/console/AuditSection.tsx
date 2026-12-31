/**
 * القسم 7 — سجلات التدقيق.
 *
 * سجل للقراءة فقط: خط زمني حقيقي من الخادم مع فلاتر وأسماء عرض مسموح بها
 * (لا معرّفات UUID عارية حين يُعرف الاسم)، وبحث خادمي، وتنقّل بصفحات — لا
 * تُحمَّل أول 100 ثم يُبحث فيها في المتصفح.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import type { AdminAuditFilter, AdminAuditPage, AdminAuditRow } from '../../console/types';
import { ADMIN_PERMISSION_BY_KEY } from '../../permissions/catalog';
import type { UseAdminPanelResult } from '../../hooks/useAdminPanel';
import {
  AUDIT_FILTERS,
  CONSOLE_PAGE_SIZE,
  adminActionLabel,
  auditResultLabel,
  auditTargetTypeLabel,
  displayName,
  formatAdminDateTimeSeconds,
  pageOffset,
} from '../../console/format';
import { consoleAuditPage, consoleResetAudit } from '../../services/console';
import {
  ConsoleButton,
  ConsoleConfirm,
  EmptyState,
  LoadingLine,
  Notice,
  Pagination,
  ResultLine,
  SearchField,
  Segmented,
  StatusPill,
} from './ui';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';

function targetLabel(row: AdminAuditRow): string {
  const name = displayName(row.target_full_name, row.target_username);
  if (name !== 'بدون اسم') return name;
  // لا يُخترع اسم: يُعرض المعرّف المختصر فقط عند غياب الاسم المسموح.
  return row.target_id ? `معرّف ${row.target_id.slice(0, 8)}` : 'بلا هدف';
}

export default function AuditSection({ panel }: { panel: UseAdminPanelResult }) {
  const [filter, setFilter] = useState<AdminAuditFilter>('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminAuditPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const resetInFlight = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [filter, query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await consoleAuditPage(filter, query, CONSOLE_PAGE_SIZE, pageOffset(page));
    if (result.ok) {
      setData(result.data);
    } else {
      setData(null);
      setError(result.error);
    }
    setLoading(false);
  }, [filter, page, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadDefaults = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await consoleAuditPage('all', '', CONSOLE_PAGE_SIZE, 0);
    if (result.ok) {
      setData(result.data);
    } else {
      setData(null);
      setError(result.error);
    }
    setLoading(false);
  }, []);

  const openResetConfirm = () => {
    if (resetInFlight.current) return;
    setResetError(null);
    setConfirmOpen(true);
  };

  const cancelReset = () => {
    if (resetInFlight.current) return;
    setConfirmOpen(false);
    setResetError(null);
  };

  const confirmReset = async () => {
    if (resetInFlight.current) return;
    resetInFlight.current = true;
    setResetting(true);
    setResetError(null);
    setResetMessage(null);
    const result = await consoleResetAudit();
    if (!result.ok) {
      setResetError(result.error);
      setResetting(false);
      resetInFlight.current = false;
      return;
    }
    setConfirmOpen(false);
    setResetting(false);
    resetInFlight.current = false;
    setFilter('all');
    setSearch('');
    setQuery('');
    setPage(1);
    await loadDefaults();
    const deleted = result.data.deletedCount;
    setResetMessage(
      deleted > 0
        ? `تمت إعادة تعيين سجلات التدقيق. حُذف ${deleted} سجل.`
        : 'تمت إعادة تعيين سجلات التدقيق. السجل كان فارغاً بالفعل ولم يُحذف أي سجل.',
    );
  };

  const rows = data?.rows ?? [];
  const canRead = panel.hasPermission('admin.audit.read');
  const permission = ADMIN_PERMISSION_BY_KEY.get('admin.audit.read');

  return (
    <div className="aani-console-section">
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث في الفعل أو السبب أو اسم المنفّذ أو الهدف"
        ariaLabel="بحث سجلات التدقيق"
      />

      <Segmented
        options={AUDIT_FILTERS.map((item) => ({ id: item.id, label: item.label }))}
        value={filter}
        onChange={(id: AdminAuditFilter) => setFilter(id)}
        ariaLabel="فلاتر سجل التدقيق"
      />

      <div className="aani-console-pagination">
        <span className="aani-console-pagination__label">
          {data ? `${new Intl.NumberFormat('ar').format(data.total)} سجل` : 'جارٍ تحميل السجل…'}
        </span>
        <ConsoleButton variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
        {canRead ? (
          <ConsoleButton
            variant="danger"
            testId="audit-reset-open"
            disabled={resetting}
            onClick={openResetConfirm}
          >
            <Trash2 size={14} aria-hidden="true" />
            إعادة تعيين السجلات
          </ConsoleButton>
        ) : null}
      </div>

      {resetMessage ? <ResultLine>{resetMessage}</ResultLine> : null}

      {!canRead ? (
        <Notice tone="strong">
          لا تملك صلاحية قراءة السجل ({permission?.label ?? 'admin.audit.read'}).
        </Notice>
      ) : null}

      {error ? <Notice tone="strong">تعذّر تحميل السجل: {error}</Notice> : null}
      {loading && !data ? <LoadingLine text="جارٍ تحميل السجل…" /> : null}
      {!loading && rows.length === 0 && !error ? <EmptyState>لا سجلات مطابقة.</EmptyState> : null}

      {rows.length > 0 ? (
        <ul className="aani-console-timeline">
          {rows.map((row) => (
            <li key={row.id} className="aani-console-timeline__item">
              <div className="aani-console-timeline__head">
                <span className="aani-console-timeline__action">{adminActionLabel(row.action)}</span>
                <span className="aani-console-timeline__time">
                  {formatAdminDateTimeSeconds(row.created_at)}
                </span>
              </div>
              <span className="aani-console-timeline__meta flex min-w-0 flex-wrap items-center gap-x-1" data-name-row="true">
                <span>المنفّذ:</span>
                <span
                  className={`${row.actor_is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                  data-name-row="true"
                >
                  <FitSingleLineName
                    text={displayName(row.actor_full_name, row.actor_username)}
                    className={`min-w-0 max-w-full${row.actor_is_verified === true ? ' user-identity-name' : ''}`}
                    contentClassName="aani-console-timeline__meta"
                    keepBadgeInline={row.actor_is_verified === true}
                  >
                    {displayName(row.actor_full_name, row.actor_username)}
                  </FitSingleLineName>
                  {row.actor_is_verified === true ? (
                    <span className="user-identity-badge">
                      <VerifiedBadge />
                    </span>
                  ) : null}
                </span>
                <span>— الهدف:</span>
                <span
                  className={`${row.target_is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                  data-name-row="true"
                >
                  <FitSingleLineName
                    text={targetLabel(row)}
                    className={`min-w-0 max-w-full${row.target_is_verified === true ? ' user-identity-name' : ''}`}
                    contentClassName="aani-console-timeline__meta"
                    keepBadgeInline={row.target_is_verified === true}
                  >
                    {targetLabel(row)}
                  </FitSingleLineName>
                  {row.target_is_verified === true ? (
                    <span className="user-identity-badge">
                      <VerifiedBadge />
                    </span>
                  ) : null}
                </span>
                <span>({auditTargetTypeLabel(row.target_type)})</span>
              </span>
              <span className="aani-console-timeline__meta">
                السبب: {row.reason || 'غير مسجّل'} — النتيجة: {auditResultLabel(row.result)}
              </span>
              <span className="aani-console-timeline__meta">
                الفعل الخام: {row.action}
                {row.sensitive ? ' — إجراء حساس' : ''}
              </span>
              {row.ref_type || row.ref_id ? (
                <span className="aani-console-timeline__meta">
                  المرجع: {row.ref_type ?? 'غير محدد'}
                  {row.ref_id ? ` (${row.ref_id})` : ''}
                </span>
              ) : null}
              <div>
                <StatusPill>{auditResultLabel(row.result)}</StatusPill>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {(data?.total ?? 0) > CONSOLE_PAGE_SIZE ? (
        <Pagination page={page} total={data?.total ?? 0} loading={loading} onChange={setPage} />
      ) : null}

      <Notice>
        السجل للقراءة فقط: لا يمكن تعديل السجلات أو حذفها بشكل فردي، وإعادة التعيين الكاملة خاضعة للتأكيد والصلاحية، وكل فتح لبيانات حساسة يُضيف سجلاً جديداً.
      </Notice>

      <ConsoleConfirm
        open={confirmOpen}
        message="هل أنت متأكد من إعادة تعيين سجلات التدقيق بالكامل؟ سيُحذف سجل التدقيق الإداري نهائياً ولا يمكن التراجع عن ذلك. لن تتأثر بيانات المستخدمين أو المنشورات أو الرسائل أو البلاغات أو بقية بيانات التطبيق."
        confirmLabel="إعادة التعيين"
        busy={resetting}
        error={resetError}
        onConfirm={() => void confirmReset()}
        onCancel={cancelReset}
      />
    </div>
  );
}
