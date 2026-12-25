/**
 * القسم 9 — بلاغات المشاكل (مستقل تماماً عن بلاغات المنشورات والمحتوى).
 *
 * يقرأ من دالة الإدارة الخادمية `aani_admin_problem_reports` وحدها، وهي تتحقق
 * من صلاحية `admin.problem_reports.read` قبل أي قراءة: من لا يملكها لا يقرأ
 * شيئاً ولو استدعى الـRPC مباشرة. القسم يعرض وصف المشكلة وصاحبها وتاريخ
 * الإرسال وحالتها، وفتح البلاغ يعرض التفاصيل والصورة برابط موقّع قصير من
 * الحاوية الخاصة `problem-reports`.
 */

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { AdminProblemReportPage, AdminProblemReportRow } from '../../console/types';
import { ADMIN_PERMISSION_BY_KEY } from '../../permissions/catalog';
import type { UseAdminPanelResult } from '../../hooks/useAdminPanel';
import { CONSOLE_PAGE_SIZE, displayName, formatAdminDate } from '../../console/format';
import { consoleProblemReportImageUrl, consoleProblemReports } from '../../services/console';
import {
  ConsoleButton,
  ConsoleModal,
  DetailGroup,
  DetailRow,
  EmptyState,
  LoadingLine,
  Notice,
  Pagination,
  ResultLine,
  SearchField,
  StatusPill,
} from './ui';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';

const STATUS_LABELS: Record<AdminProblemReportRow['status'], string> = {
  new: 'جديد',
  in_review: 'قيد المراجعة',
  resolved: 'محلول',
  rejected: 'مرفوض',
};

function reporterLabel(report: AdminProblemReportRow): string {
  const reporter = report.reporter;
  if (!reporter) return 'غير متاح';
  const name = displayName(reporter.fullName, reporter.username);
  return reporter.username ? `${name} — @${reporter.username}` : name;
}

export default function ProblemReportsSection({ panel }: { panel: UseAdminPanelResult }) {
  const canRead = panel.hasPermission('admin.problem_reports.read');
  const permission = ADMIN_PERMISSION_BY_KEY.get('admin.problem_reports.read');

  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminProblemReportPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<AdminProblemReportRow | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageLoading, setImageLoading] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      setData(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    const result = await consoleProblemReports(query, CONSOLE_PAGE_SIZE, (page - 1) * CONSOLE_PAGE_SIZE);
    if (result.ok) {
      setData(result.data);
    } else {
      setData(null);
      setError(result.error);
    }
    setLoading(false);
  }, [canRead, page, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / CONSOLE_PAGE_SIZE));

  useEffect(() => {
    if (!selected?.imagePath) {
      setImageUrl(null);
      setImageLoading(false);
      setImageError(null);
      return;
    }
    let active = true;
    setImageLoading(true);
    setImageUrl(null);
    setImageError(null);
    void consoleProblemReportImageUrl(selected.imagePath).then((result) => {
      if (!active) return;
      setImageLoading(false);
      if (result.ok) setImageUrl(result.data.url);
      else setImageError(result.error);
    });
    return () => {
      active = false;
    };
  }, [selected]);

  if (!canRead) {
    return (
      <div className="aani-console-section">
        <Notice tone="strong">
          لا تملك صلاحية بلاغات المشاكل ({permission?.label ?? 'قراءة بلاغات المشاكل'}). الحماية
          خادمية: دالتا الجلب والتفاصيل ترفضان بلا الصلاحية حتى عبر استدعاء API مباشرة.
        </Notice>
      </div>
    );
  }

  return (
    <div className="aani-console-section">
      <div className="aani-console-inline">
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder="ابحث في وصف المشكلة أو اسم صاحبها..."
        />
        <ConsoleButton onClick={() => void load()} disabled={loading}>
          <RefreshCw size={16} aria-hidden="true" /> تحديث
        </ConsoleButton>
      </div>

      {loading ? <LoadingLine text="جارٍ تحميل بلاغات المشاكل..." /> : null}
      {error ? <Notice tone="strong">تعذّر تحميل البلاغات: {error}</Notice> : null}

      {!loading && !error && rows.length === 0 ? (
        <EmptyState>لا بلاغات مشاكل مطابقة الآن.</EmptyState>
      ) : null}

      <ul className="aani-console-rowlist">
        {rows.map((row) => (
          <li key={row.id}>
            <button type="button" className="aani-console-row" onClick={() => setSelected(row)} data-name-row="true">
              <div className="aani-console-row__main">
                <span className="aani-console-row__title">{row.description}</span>
                <span className="aani-console-row__meta flex min-w-0 flex-wrap items-center gap-x-1" data-name-row="true">
                  {row.reporter ? (
                    <>
                      <span
                        className={`${row.reporter.isVerified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                        data-name-row="true"
                      >
                        <FitSingleLineName
                          text={displayName(row.reporter.fullName, row.reporter.username)}
                          className={`min-w-0 max-w-full${row.reporter.isVerified === true ? ' user-identity-name' : ''}`}
                          contentClassName="aani-console-row__meta text-right"
                          keepBadgeInline={row.reporter.isVerified === true}
                        >
                          {displayName(row.reporter.fullName, row.reporter.username)}
                        </FitSingleLineName>
                        {row.reporter.isVerified === true ? (
                          <span className="user-identity-badge">
                            <VerifiedBadge />
                          </span>
                        ) : null}
                      </span>
                      {row.reporter.username ? (
                        <FitSingleLineName
                          text={`@${row.reporter.username}`}
                          dir="ltr"
                          className="min-w-0 max-w-full"
                          contentClassName="aani-console-row__meta"
                        >
                          {`@${row.reporter.username}`}
                        </FitSingleLineName>
                      ) : null}
                    </>
                  ) : <span>غير متاح</span>}
                  <span>· {formatAdminDate(row.createdAt)}</span>
                </span>
              </div>
              <StatusPill>{STATUS_LABELS[row.status]}</StatusPill>
            </button>
          </li>
        ))}
      </ul>

      {total > CONSOLE_PAGE_SIZE ? (
        <Pagination page={page} total={total} loading={loading} onChange={setPage} />
      ) : null}

      <ResultLine>
        {new Intl.NumberFormat('ar').format(total)} بلاغ مشكلة · الصفحة{' '}
        {new Intl.NumberFormat('ar').format(page)} من{' '}
        {new Intl.NumberFormat('ar').format(totalPages)}
      </ResultLine>

      <ConsoleModal
        open={selected !== null}
        title="تفاصيل بلاغ المشكلة"
        onClose={() => {
          setSelected(null);
          setImageUrl(null);
          setImageError(null);
        }}
      >
        {selected ? (
          <>
            <DetailGroup title="البلاغ">
              <DetailRow label="الوصف" value={selected.description} />
              <DetailRow label="الحالة" value={STATUS_LABELS[selected.status]} />
              <DetailRow label="تاريخ الإرسال" value={formatAdminDate(selected.createdAt)} />
              <DetailRow label="معرّف البلاغ" value={selected.id} />
            </DetailGroup>

            <DetailGroup title="صاحب البلاغ">
              <DetailRow label="الاسم" value={reporterLabel(selected)} />
              <DetailRow label="معرّف الحساب" value={selected.reporter?.userId ?? 'غير متاح'} />
            </DetailGroup>

            <DetailGroup title="الصورة المرفقة">
              {!selected.imagePath ? (
                <DetailRow label="الصورة" value="أُرسل البلاغ دون صورة." />
              ) : imageLoading ? (
                <DetailRow label="الصورة" value="جارٍ تجهيز رابط الصورة..." />
              ) : imageError ? (
                <DetailRow label="الصورة" value={imageError} />
              ) : (
                <DetailRow label="الصورة" value="رابط موقّع قصير (أدناه)." />
              )}
            </DetailGroup>

            {imageUrl ? (
              <div className="aani-console-inline">
                <img
                  src={imageUrl}
                  alt="صورة بلاغ المشكلة"
                  style={{ maxWidth: '100%', borderRadius: '10px' }}
                />
              </div>
            ) : null}

            <Notice>الصورة تُقرأ برابط موقّع قصير؛ الحاوية خاصة، ولا تُخدم الصورة برابط عام.</Notice>
          </>
        ) : null}
      </ConsoleModal>
    </div>
  );
}
