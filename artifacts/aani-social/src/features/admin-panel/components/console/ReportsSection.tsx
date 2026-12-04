/**
 * القسم 4 — البلاغات.
 *
 * تبويبان (قيد المراجعة / المحسومة)، بحث خادمي، وقائمة موحّدة لبلاغات المنشورات
 * والقصص. فتح البلاغ يعرض التفاصيل والمحتوى المرتبط عندما يكون مسموحاً، والقرار
 * (قبول/رفض) يُحسم عبر `aani_admin_resolve_report` وحدها: لا ينتقل البلاغ إلى
 * «محسوم» في الواجهة قبل رد الخادم.
 */

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { AdminReportPage, AdminReportRow } from '../../console/types';
import { ADMIN_PERMISSION_BY_KEY } from '../../permissions/catalog';
import type { UseAdminPanelResult } from '../../hooks/useAdminPanel';
import {
  CONSOLE_PAGE_SIZE,
  displayName,
  formatAdminDate,
  pageOffset,
  reportKindLabel,
  reportStateLabel,
} from '../../console/format';
import { consoleListReports, consoleResolveReport } from '../../services/console';
import {
  ConsoleAvatar,
  ConsoleButton,
  ConsoleModal,
  ConsoleTextarea,
  DetailGroup,
  DetailRow,
  EmptyState,
  Field,
  LoadingLine,
  Notice,
  Pagination,
  ResultLine,
  SearchField,
  Segmented,
  StatusPill,
  useServerAction,
} from './ui';

type State = 'pending' | 'resolved';

const TABS: ReadonlyArray<{ id: State; label: string }> = [
  { id: 'pending', label: 'قيد المراجعة' },
  { id: 'resolved', label: 'المحسومة' },
];

export default function ReportsSection({ panel }: { panel: UseAdminPanelResult }) {
  const [state, setState] = useState<State>('pending');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminReportPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<AdminReportRow | null>(null);
  const [note, setNote] = useState('');

  const action = useServerAction();

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [query, state]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await consoleListReports(state, query, CONSOLE_PAGE_SIZE, pageOffset(page));
    if (result.ok) {
      setData(result.data);
    } else {
      setData(null);
      setError(result.error);
    }
    setLoading(false);
  }, [page, query, state]);

  useEffect(() => {
    void load();
  }, [load]);

  const openReport = useCallback(
    (row: AdminReportRow) => {
      setNote('');
      action.reset();
      setSelected(row);
    },
    [action],
  );

  const decide = useCallback(
    async (decision: 'resolved' | 'rejected') => {
      if (!selected) return;
      const ok = await action.run(
        () =>
          consoleResolveReport({
            kind: selected.kind,
            reportId: selected.id,
            decision,
            note: note.trim(),
          }),
        decision === 'resolved'
          ? 'تم قبول البلاغ وحسمه، والقرار محفوظ مع وقته وهوية المسؤول.'
          : 'تم رفض البلاغ وحسمه، والقرار محفوظ مع وقته وهوية المسؤول.',
      );
      if (ok) {
        setSelected(null);
        await load();
      }
    },
    [action, load, note, selected],
  );

  const rows = data?.rows ?? [];
  const canReview = panel.hasPermission('admin.reports.review');
  const reportsPermission = ADMIN_PERMISSION_BY_KEY.get('admin.reports.review');

  return (
    <div className="aani-console-section">
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث بالسبب أو اسم المُبلِّغ أو الهدف"
        ariaLabel="بحث البلاغات"
      />

      <Segmented
        options={TABS}
        value={state}
        onChange={(id: State) => setState(id)}
        ariaLabel="حالة البلاغات"
      />

      <div className="aani-console-pagination">
        <span className="aani-console-pagination__label">
          {data
            ? `${new Intl.NumberFormat('ar').format(data.total)} بلاغ ${state === 'pending' ? 'قيد المراجعة' : 'محسوم'}`
            : 'جارٍ تحميل البلاغات…'}
        </span>
        <ConsoleButton variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
      </div>

      {!canReview ? (
        <Notice tone="strong">
          لا تملك صلاحية مراجعة البلاغات ({reportsPermission?.label ?? 'admin.reports.review'}).
        </Notice>
      ) : null}

      {error ? <Notice tone="strong">تعذّر تحميل البلاغات: {error}</Notice> : null}
      {loading && !data ? <LoadingLine text="جارٍ تحميل البلاغات…" /> : null}
      {!loading && rows.length === 0 && !error ? (
        <EmptyState>لا بلاغات في هذه الحالة.</EmptyState>
      ) : null}

      {rows.length > 0 ? (
        <ul className="aani-console-rowlist">
          {rows.map((row) => (
            <li key={`${row.kind}-${row.id}`}>
              <button type="button" className="aani-console-row" onClick={() => openReport(row)}>
                <ConsoleAvatar url={row.reporter_avatar_url} />
                <div className="aani-console-row__main">
                  <span className="aani-console-row__name">
                    {displayName(row.reporter_full_name, row.reporter_username)}
                  </span>
                  <span className="aani-console-row__meta">
                    المُبلِّغ: {displayName(row.reporter_full_name, row.reporter_username)} — النوع:{' '}
                    {reportKindLabel(row.kind)}
                  </span>
                  <span className="aani-console-row__meta">
                    الهدف: {displayName(row.target_full_name, row.target_username)}
                  </span>
                  <span className="aani-console-row__text">السبب: {row.reason}</span>
                  <span className="aani-console-row__meta">{formatAdminDate(row.created_at)}</span>
                </div>
                <StatusPill>{reportStateLabel(row.status)}</StatusPill>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {(data?.total ?? 0) > CONSOLE_PAGE_SIZE ? (
        <Pagination page={page} total={data?.total ?? 0} loading={loading} onChange={setPage} />
      ) : null}

      <ConsoleModal
        open={selected !== null}
        title={selected ? `بلاغ ${reportKindLabel(selected.kind)}` : 'بلاغ'}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <>
            <DetailGroup title="تفاصيل البلاغ">
              <DetailRow label="النوع" value={reportKindLabel(selected.kind)} />
              <DetailRow label="السبب" value={selected.reason} />
              <DetailRow label="التفاصيل" value={selected.details || 'لا تفاصيل إضافية'} />
              <DetailRow label="الحالة" value={reportStateLabel(selected.status)} />
              <DetailRow label="التاريخ والوقت" value={formatAdminDate(selected.created_at)} />
              <DetailRow
                label="حُسم في"
                value={selected.resolved_at ? formatAdminDate(selected.resolved_at) : 'لم يُحسم بعد'}
              />
              <DetailRow label="القرار" value={selected.resolution ?? 'لا قرار بعد'} />
            </DetailGroup>

            <DetailGroup title="الأطراف">
              <DetailRow
                label="المُبلِّغ"
                value={`${displayName(selected.reporter_full_name, selected.reporter_username)}${
                  selected.reporter_username ? ` — @${selected.reporter_username}` : ''
                }`}
              />
              <DetailRow
                label="الحساب الهدف"
                value={
                  selected.target_user_id
                    ? displayName(selected.target_full_name, selected.target_username)
                    : 'لا حساب هدف مسجّل'
                }
              />
              <DetailRow
                label="المحتوى المرتبط"
                value={selected.target_excerpt || 'لا مقتطف متاح لهذا النوع'}
              />
            </DetailGroup>

            <DetailGroup title="الإسناد">
              <DetailRow
                label="المسؤول المكلّف"
                value={
                  panel.actor
                    ? `${panel.actor.userId.slice(0, 8)} (جلستك الحالية)`
                    : 'لا جلسة'
                }
              />
              <DetailRow label="يُسجَّل مع القرار" value="هوية المنفّذ ووقت الحسم في الخادم" />
            </DetailGroup>

            {selected.status === 'pending' ? (
              <Field label="سبب القرار (إلزامي، يُحفظ مع البلاغ)">
                <ConsoleTextarea
                  value={note}
                  onChange={setNote}
                  placeholder="سبب القبول أو الرفض"
                  rows={2}
                />
              </Field>
            ) : (
              <Notice>
                البلاغ محسوم: لا قرار ثانٍ. الحسم يحدث من الخادم مرة واحدة فقط للبلاغ المعلّق.
              </Notice>
            )}

            {action.message ? <ResultLine>{action.message}</ResultLine> : null}

            {/* أزرار القرار **أسفل النافذة** لا أعلاها: بعد التفاصيل والأطراف
                والسبب، فلا يُتخذ قرار قبل قراءة البلاغ. ويبقى القرار عبر
                `aani_admin_resolve_report` وحدها (خادمياً)، ولا ينتقل البلاغ إلى
                «محسوم» في الواجهة قبل رد الخادم. */}
            {selected.status === 'pending' ? (
              <div className="aani-console-decision" data-testid="report-decision-actions">
                <ConsoleButton
                  block
                  testId="report-accept"
                  disabled={action.busy || !canReview || note.trim().length === 0}
                  onClick={() => void decide('resolved')}
                >
                  قبول البلاغ وحسمه
                </ConsoleButton>
                <ConsoleButton
                  block
                  variant="secondary"
                  testId="report-reject"
                  disabled={action.busy || !canReview || note.trim().length === 0}
                  onClick={() => void decide('rejected')}
                >
                  رفض البلاغ
                </ConsoleButton>
              </div>
            ) : null}

            <Notice>
              لا يُحذف المحتوى تلقائياً من هذه الشاشة: القرار يُحسم ويُسجّل، وأي إجراء على المحتوى
              منفصل ومسجّل.
            </Notice>
          </>
        ) : null}
      </ConsoleModal>
    </div>
  );
}
