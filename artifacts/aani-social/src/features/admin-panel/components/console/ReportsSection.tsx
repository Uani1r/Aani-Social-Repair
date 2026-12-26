/**
 * القسم 4 — البلاغات (المرحلة الثانية).
 *
 * تبويبان (قيد المراجعة / المحسومة)، بحث خادمي، وقائمة موحّدة لمصادر البلاغات
 * الثلاثة: المنشورات والريلز (`public.reports`)، والقصص (`public.story_reports`)،
 * والحسابات (`public.user_reports`) — كل صف يحمل مصدره ونوعه ومعرّفه الأصلي.
 *
 * فتح البلاغ يقرأ تفاصيله من الخادم (`aani_admin_report_details`): طرفا البلاغ
 * وروابط ملفاتهما، والنوع والسبب والتفاصيل والوقت والحالة وسجل القرارات، ومعاينة
 * المحتوى بحسب النوع — والمعاينة تُحجب خادمياً للخاص/المخفي، فلا تُفتح بسبب بلاغ.
 *
 * القرار ثلاثة أفعال منفصلة (`aani_admin_decide_report`): قبول وحذف المحتوى
 * الهدف، قبول وتعطيل الحساب الهدف، أو رفض بلا أثر. السبب إلزامي، والقرار يُنفَّذ
 * ويُسجَّل في الخادم وحده: لا ينتقل البلاغ إلى «محسوم» قبل رد الخادم.
 */

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type {
  AdminReportDecision,
  AdminReportDetails,
  AdminReportParty,
  AdminReportPage,
  AdminReportRow,
} from '../../console/types';
import { ADMIN_PERMISSION_BY_KEY } from '../../permissions/catalog';
import type { UseAdminPanelResult } from '../../hooks/useAdminPanel';
import {
  CONSOLE_PAGE_SIZE,
  displayName,
  formatAdminDate,
  pageOffset,
  reportDecisionLabel,
  reportKindLabel,
  reportSourceLabel,
  reportStateLabel,
  reportTargetUnavailableReason,
} from '../../console/format';
import { consoleDecideReport, consoleListReports, consoleReportDetails } from '../../services/console';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
import {
  REPORT_TARGET_UNAVAILABLE,
  canOpenReportTarget,
  openReportTarget,
  reportTargetActionLabel,
  reportTargetItem,
} from '../../console/reportTarget';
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

/** مدة تعطيل الحساب من قرار البلاغ: أسبوع واحد (قاعدة النظام المعلنة هنا). */
const SUSPENSION_HOURS = 24 * 7;

const DECISION_MESSAGES: Record<AdminReportDecision, string> = {
  delete_content: 'قُبل البلاغ وحُذف المحتوى الهدف وحده، والقرار محفوظ في التدقيق.',
  suspend_account: 'قُبل البلاغ وعُطّل الحساب الهدف عبر المسار المعتمد، والقرار محفوظ في التدقيق.',
  reject: 'رُفض البلاغ بلا أي تغيير على المحتوى أو الحساب، والقرار محفوظ في التدقيق.',
};

/** سطر طرف واحد: الاسم الكامل ثم اسم المستخدم. */
function partyLine(party: AdminReportParty | null): string {
  if (!party) return 'غير متاح';
  const name = displayName(party.full_name, party.username);
  return party.username ? `${name} — @${party.username}` : name;
}

/** وصف مصدر الهدف كما استنتجه الخادم. */
function targetSourceLabel(source: string | null | undefined): string {
  if (source === 'reported') return 'مسجّل في البلاغ';
  if (source === 'content_owner') return 'صاحب المحتوى (علاقة موثوقة)';
  if (source === 'unverified') return 'غير مُتحقَّق (المنشور المرتبط غير موجود)';
  if (source === 'mismatch') return 'متعارض (لا يُخمَّن حساب بديل)';
  return 'غير متاح';
}

export default function ReportsSection({ panel }: { panel: UseAdminPanelResult }) {
  const [state, setState] = useState<State>('pending');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminReportPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<AdminReportRow | null>(null);
  const [details, setDetails] = useState<AdminReportDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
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

  const loadDetails = useCallback(async (row: AdminReportRow) => {
    setDetailsLoading(true);
    setDetailsError(null);
    setDetails(null);
    const result = await consoleReportDetails(row.source, row.id);
    if (result.ok) {
      setDetails(result.data);
    } else {
      setDetailsError(result.error);
    }
    setDetailsLoading(false);
  }, []);

  const openReport = useCallback(
    (row: AdminReportRow) => {
      setNote('');
      action.reset();
      setSelected(row);
      void loadDetails(row);
    },
    [action, loadDetails],
  );

  const decide = useCallback(
    async (decision: AdminReportDecision) => {
      if (!selected) return;
      const ok = await action.run(
        () =>
          consoleDecideReport({
            source: selected.source,
            reportId: selected.id,
            action: decision,
            reason: note.trim(),
            durationHours: decision === 'suspend_account' ? SUSPENSION_HOURS : null,
          }),
        DECISION_MESSAGES[decision],
      );
      if (ok) {
        setSelected(null);
        setDetails(null);
        await load();
      }
    },
    [action, load, note, selected],
  );

  const rows = data?.rows ?? [];
  const canReview = panel.hasPermission('admin.reports.review');
  const reportsPermission = ADMIN_PERMISSION_BY_KEY.get('admin.reports.review');
  const preview = details?.content.preview ?? null;
  const target = details?.target ?? null;
  const reporter = details?.reporter ?? null;
  const canSuspend = details?.allowed_actions.includes('suspend_account') ?? false;
  // القرارات كما يعيدها الخادم: بلاغ التعليق بلا قرارات في هذه الشاشة اليوم،
  // فلا تُعرض له أزرار قرار وهمية (نظام القرارات لم يتغيّر).
  const canDecide = (details?.allowed_actions.length ?? 0) > 0;
  // العنصر الأصلي الذي يتعلّق به البلاغ: يُفتح بزر واحد، ولا يُفتح حين يكون
  // محذوفاً أو غير موثوق أو خارج الجمهور (الخادم يستنتج الحالة).
  const targetItem = selected ? reportTargetItem(details, selected) : null;
  const canOpen = canOpenReportTarget(targetItem);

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
            <li key={`${row.source}-${row.id}`}>
              <button type="button" className="aani-console-row" onClick={() => openReport(row)} data-name-row="true">
                <ConsoleAvatar url={row.reporter_avatar_url} />
                <div className="aani-console-row__main">
                  <span className="aani-console-row__name">
                    <span
                      className={`${row.reporter_is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                      data-name-row="true"
                    >
                      <FitSingleLineName
                        text={displayName(row.reporter_full_name, row.reporter_username)}
                        className={`min-w-0 max-w-full${row.reporter_is_verified === true ? ' user-identity-name' : ''}`}
                        contentClassName="aani-console-row__name-text text-right"
                        keepBadgeInline={row.reporter_is_verified === true}
                      >
                        {displayName(row.reporter_full_name, row.reporter_username)}
                      </FitSingleLineName>
                      {row.reporter_is_verified === true ? (
                        <span className="user-identity-badge">
                          <VerifiedBadge />
                        </span>
                      ) : null}
                    </span>
                  </span>
                  <span className="aani-console-row__meta">
                    النوع: {reportKindLabel(row.kind)} — {reportSourceLabel(row.source)}
                  </span>
                  <span className="aani-console-row__meta flex min-w-0 flex-wrap items-center gap-x-1" data-name-row="true">
                    <span>الهدف:</span>
                    {row.target_available ? (
                      <span
                        className={`${row.target_is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                        data-name-row="true"
                      >
                        <FitSingleLineName
                          text={displayName(row.target_full_name, row.target_username)}
                          className={`min-w-0 max-w-full${row.target_is_verified === true ? ' user-identity-name' : ''}`}
                          contentClassName="aani-console-row__meta text-right"
                          keepBadgeInline={row.target_is_verified === true}
                        >
                          {displayName(row.target_full_name, row.target_username)}
                        </FitSingleLineName>
                        {row.target_is_verified === true ? (
                          <span className="user-identity-badge">
                            <VerifiedBadge />
                          </span>
                        ) : null}
                      </span>
                    ) : <span>غير متاح (لا علاقة موثوقة)</span>}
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
        onClose={() => {
          setSelected(null);
          setDetails(null);
        }}
      >
        {selected ? (
          <>
            <DetailGroup title="تفاصيل البلاغ">
              <DetailRow label="المصدر" value={reportSourceLabel(selected.source)} />
              <DetailRow label="النوع" value={reportKindLabel(selected.kind)} />
              <DetailRow label="المعرّف الأصلي" value={`${selected.source} · ${selected.id}`} />
              <DetailRow label="السبب" value={selected.reason} />
              <DetailRow label="التفاصيل" value={selected.details || 'لا تفاصيل إضافية'} />
              <DetailRow label="الحالة" value={reportStateLabel(selected.status)} />
              <DetailRow label="التاريخ والوقت" value={formatAdminDate(selected.created_at)} />
              <DetailRow
                label="حُسم في"
                value={selected.resolved_at ? formatAdminDate(selected.resolved_at) : 'لم يُحسم بعد'}
              />
              <DetailRow
                label="القرار"
                value={selected.resolution ? reportDecisionLabel(selected.resolution) : 'لا قرار بعد'}
              />
            </DetailGroup>

            {detailsLoading ? <LoadingLine text="جارٍ تحميل تفاصيل البلاغ…" /> : null}
            {detailsError ? <Notice tone="strong">تعذّرت تفاصيل البلاغ: {detailsError}</Notice> : null}

            <DetailGroup title="الأطراف">
              <DetailRow label="المُبلِّغ" value={partyLine(reporter)} />
              <DetailRow
                label="الحساب الهدف"
                value={
                  target?.available
                    ? partyLine(target)
                    : reportTargetUnavailableReason(target?.source ?? selected.target_source)
                }
              />
              <DetailRow
                label="مصدر الهدف"
                value={targetSourceLabel(target?.source ?? selected.target_source)}
              />
            </DetailGroup>

            {reporter?.href || target?.href ? (
              <div className="aani-console-row__main">
                <span className="aani-console-row__meta">روابط الملفات (بصلاحية القراءة نفسها):</span>
                <span className="aani-console-row__meta">
                  {reporter?.href ? (
                    <a className="aani-console-row__name" href={reporter.href}>
                      ملف المُبلِّغ
                    </a>
                  ) : null}
                  {reporter?.href && target?.href ? ' — ' : null}
                  {target?.href ? (
                    <a className="aani-console-row__name" href={target.href}>
                      ملف الحساب الهدف
                    </a>
                  ) : null}
                </span>
              </div>
            ) : null}

            <DetailGroup title="معاينة المحتوى">
              {preview?.available ? (
                <>
                  <DetailRow label="النوع" value={reportKindLabel(preview.type ?? selected.kind)} />
                  {preview.content ? <DetailRow label="النص" value={preview.content} /> : null}
                  {preview.caption ? <DetailRow label="التعليق" value={preview.caption} /> : null}
                  {preview.media_url ? <DetailRow label="الوسائط" value={preview.media_url} /> : null}
                  {typeof preview.media_count === 'number' && preview.media_count > 1 ? (
                    <DetailRow label="عدد الوسائط" value={String(preview.media_count)} />
                  ) : null}
                  {preview.destination ? (
                    <DetailRow label="الوجهة" value={preview.destination} />
                  ) : null}
                  {preview.visibility ? (
                    <DetailRow label="الرؤية" value={preview.visibility} />
                  ) : null}
                  {preview.username ? (
                    <DetailRow label="اسم المستخدم" value={`@${preview.username}`} />
                  ) : null}
                </>
              ) : (
                <DetailRow
                  label="المحتوى"
                  value={
                    preview?.reason ??
                    selected.target_excerpt ??
                    'لا معاينة متاحة لهذا النوع من البلاغات'
                  }
                />
              )}
            </DetailGroup>

            {/* زر «عرض العنصر المبلّغ عنه»: يفتح العنصر الأصلي نفسه داخل التطبيق
                (منشور/ريل/ستوري/ملف شخصي/تعليق) بحسب نوعه، عبر حدث واحد يستمع
                إليه الشل. العنصر المحذوف/غير الموثوق لا يُفتح، وتعذّر العرض لا
                يمنع مراجعة البلاغ ولا قراره. */}
            <div className="aani-console-decision" data-testid="report-open-target-block">
              <ConsoleButton
                block
                variant="secondary"
                testId="report-open-target"
                disabled={!canOpen}
                onClick={() => {
                  if (!openReportTarget(targetItem)) return;
                  setSelected(null);
                  setDetails(null);
                }}
              >
                {reportTargetActionLabel(targetItem)}
              </ConsoleButton>
              {!canOpen ? (
                <Notice tone="strong">{targetItem?.unavailableReason ?? REPORT_TARGET_UNAVAILABLE}</Notice>
              ) : null}
            </div>

            <DetailGroup title="سجل القرارات">
              {details && details.history.length > 0 ? (
                details.history.map((entry) => (
                  <DetailRow
                    key={`${entry.action}-${entry.outcome_at}`}
                    label={entry.decision ? reportDecisionLabel(entry.decision) : entry.action}
                    value={`${entry.result === 'ok' ? 'منفّذ' : 'مرفوض'} — ${
                      entry.reason || 'بلا سبب'
                    } — ${displayName(entry.admin_full_name, entry.admin_username)} — ${formatAdminDate(
                      entry.outcome_at,
                    )}`}
                  />
                ))
              ) : (
                <DetailRow label="السجل" value="لا قرار سابق مسجّل لهذا البلاغ" />
              )}
            </DetailGroup>

            <DetailGroup title="الإسناد">
              <DetailRow
                label="المسؤول المكلّف"
                value={
                  panel.actor ? `${panel.actor.userId.slice(0, 8)} (جلستك الحالية)` : 'لا جلسة'
                }
              />
              <DetailRow
                label="يُسجَّل مع القرار"
                value="هوية المنفّذ ووقت التنفيذ ونتيجته في الخادم"
              />
            </DetailGroup>

            {selected.status === 'pending' && canDecide ? (
              <Field label="سبب القرار (إلزامي، يُحفظ في التدقيق)">
                <ConsoleTextarea
                  value={note}
                  onChange={setNote}
                  placeholder="سبب القبول أو التعطيل أو الرفض"
                  rows={2}
                />
              </Field>
            ) : (
              <Notice>
                {selected.status === 'pending'
                  ? 'قرارات بلاغات التعليقات غير مدعومة في هذه الشاشة بعد: يبقى البلاغ معلّقاً ولا يتغيّر أي قرار ولا أي حساب.'
                  : 'البلاغ محسوم: لا قرار ثانٍ. القرار يُنفَّذ من الخادم مرة واحدة فقط للبلاغ المعلّق.'}
              </Notice>
            )}

            {action.message ? <ResultLine>{action.message}</ResultLine> : null}

            {/* أزرار القرار **أسفل النافذة** لا أعلاها: بعد التفاصيل والأطراف
                والمعاينة والسبب، فلا يُتخذ قرار قبل قراءة البلاغ. وكل قرار يُنفَّذ
                ويُسجَّل في الخادم وحده (حذف المحتوى الهدف، تعطيل الحساب الهدف،
                أو رفض بلا أثر)، ولا ينتقل البلاغ إلى «محسوم» قبل رد الخادم. */}
            {selected.status === 'pending' && canDecide ? (
              <div className="aani-console-decision" data-testid="report-decision-actions">
                <ConsoleButton
                  block
                  testId="report-accept"
                  disabled={action.busy || !canReview || note.trim().length === 0}
                  onClick={() => void decide('delete_content')}
                >
                  قبول البلاغ وحذف المحتوى الهدف
                </ConsoleButton>
                <ConsoleButton
                  block
                  variant="secondary"
                  testId="report-suspend"
                  disabled={action.busy || !canReview || note.trim().length === 0 || !canSuspend}
                  onClick={() => void decide('suspend_account')}
                >
                  قبول البلاغ وتعطيل الحساب الهدف (7 أيام)
                </ConsoleButton>
                <ConsoleButton
                  block
                  variant="ghost"
                  testId="report-reject"
                  disabled={action.busy || !canReview || note.trim().length === 0}
                  onClick={() => void decide('reject')}
                >
                  رفض البلاغ بلا أي أثر
                </ConsoleButton>
              </div>
            ) : null}

            <Notice>
              لا يُحذف إلا المحتوى الهدف نفسه ولا يُعطّل إلا الحساب الهدف عبر المسار المعتمد:
              الحذف والتعطيل يحدثان في الخادم وحده، والنتيجة تُسجَّل في التدقيق.
            </Notice>
          </>
        ) : null}
      </ConsoleModal>
    </div>
  );
}
