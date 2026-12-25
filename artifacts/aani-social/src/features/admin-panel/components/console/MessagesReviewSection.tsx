/**
 * القسم 5 — مراجعة الرسائل بنطاق البلاغ.
 *
 * لا قائمة محادثات ولا بحث يفتح رسائل: القائمة تعرض بلاغات الرسائل الحقيقية
 * فقط (public.message_reports)، والفتح يمرّ ببلاغ مؤهل بسبب إلزامي. الخادم يتحقق
 * من البلاغ والرسالة والطرفين والصلاحية والتعطيل، ويسجّل الوصول في سجل المراجعة
 * والتدقيق قبل عرض السياق. السياق 25 رسالة كحد أقصى من المحادثة نفسها، ولا
 * تُحفظ نسخة من نص الرسائل في المتصفح أو التخزين المحلي.
 */

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type {
  AdminMessageReportQueuePage,
  AdminMessageReportRow,
  AdminMessageReview,
} from '../../console/types';
import {
  CONSOLE_PAGE_SIZE,
  MESSAGE_REVIEW_DISABLED_REASON,
  displayName,
  displayUsername,
  formatAdminDate,
  pageOffset,
} from '../../console/format';
import {
  consoleCloseMessageReview,
  consoleOpenMessageReview,
  consoleReviewQueue,
} from '../../services/console';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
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
  StatusPill,
} from './ui';

const REPORT_CATEGORY_LABELS: Record<string, string> = {
  spam: 'محتوى مزعج',
  harassment: 'تحرش أو إساءة',
  hate: 'خطاب كراهية',
  fake_account: 'حساب مزيّف',
  other: 'أخرى',
};

const reportCategoryLabel = (category: string): string => REPORT_CATEGORY_LABELS[category] ?? category;

const shortId = (id: string): string => id.slice(0, 8);

export default function MessagesReviewSection() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminMessageReportQueuePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<AdminMessageReportRow | null>(null);
  const [reason, setReason] = useState('');
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [review, setReview] = useState<AdminMessageReview | null>(null);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await consoleReviewQueue(query, CONSOLE_PAGE_SIZE, pageOffset(page));
    if (result.ok) {
      setData(result.data);
    } else {
      setData(null);
      setError(result.error);
    }
    setLoading(false);
  }, [page, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const pick = useCallback((row: AdminMessageReportRow) => {
    setSelected(row);
    setReason('');
    setFailure(null);
    setReview(null);
  }, []);

  const openReview = useCallback(async () => {
    if (!selected) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setFailure('سبب المراجعة إلزامي قبل أي محتوى.');
      return;
    }
    setOpening(true);
    setFailure(null);
    const result = await consoleOpenMessageReview(selected.id, trimmed);
    setOpening(false);
    if (result.ok) {
      setReview(result.data);
      setReason('');
    } else {
      setReview(null);
      setFailure(result.error);
    }
  }, [reason, selected]);

  const closeReview = useCallback(async () => {
    const grantId = review?.grant_id ?? null;
    setReview(null);
    setFailure(null);
    setSelected(null);
    if (!grantId) return;
    setClosing(true);
    await consoleCloseMessageReview(grantId);
    setClosing(false);
    void load();
  }, [load, review]);

  const rows = data?.rows ?? [];
  const enabled = data ? Boolean(data.enabled) : false;
  const parties: Record<string, string> = review
    ? {
        [review.reporter_id]: 'المبلّغ',
        [review.reported_user_id]: 'صاحب الرسالة المبلّغ عنها',
      }
    : {};

  return (
    <div className="aani-console-section">
      <Notice tone="strong">
        المراجعة مرتبطة ببلاغات الرسائل فقط: لا قائمة محادثات، ولا بحث بأسماء يفتح رسائل، ولا اختيار
        محادثة من دون بلاغ مؤهل.
      </Notice>

      <Notice>
        {MESSAGE_REVIEW_DISABLED_REASON} الحالة من الخادم: {enabled ? 'مفعّلة' : 'معطّلة (enabled = false)'}
      </Notice>

      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث باسم المبلّغ أو صاحب الرسالة المبلّغ عنها"
        ariaLabel="بحث بلاغات الرسائل"
      />

      <div className="aani-console-pagination">
        <span className="aani-console-pagination__label">
          {data
            ? `${new Intl.NumberFormat('ar').format(data.total)} بلاغ رسالة`
            : 'جارٍ تحميل البلاغات…'}
        </span>
        <ConsoleButton variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
      </div>

      {error ? <Notice tone="strong">تعذّر تحميل البلاغات: {error}</Notice> : null}
      {loading && !data ? <LoadingLine text="جارٍ تحميل بلاغات الرسائل…" /> : null}
      {!loading && rows.length === 0 && !error ? (
        <EmptyState>لا بلاغات رسائل معلّقة.</EmptyState>
      ) : null}

      {rows.length > 0 ? (
        <ul className="aani-console-rowlist">
          {rows.map((row) => (
            <li key={row.id}>
              <div className="aani-console-row" data-name-row="true">
                <ConsoleAvatar url={row.reported.avatar_url} />
                <div className="aani-console-row__main">
                  <span className="aani-console-row__name">
                    <span>بلاغ #{shortId(row.id)}</span>
                    <span
                      className={`${row.reported.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                      data-name-row="true"
                    >
                    <FitSingleLineName
                      text={displayName(row.reported.full_name, row.reported.username)}
                      className={`min-w-0 max-w-full${row.reported.is_verified === true ? ' user-identity-name' : ''}`}
                      contentClassName="aani-console-row__name-text text-right"
                      keepBadgeInline={row.reported.is_verified === true}
                    >
                      {displayName(row.reported.full_name, row.reported.username)}
                    </FitSingleLineName>
                      {row.reported.is_verified === true ? (
                        <span className="user-identity-badge">
                          <VerifiedBadge />
                        </span>
                      ) : null}
                    </span>
                  </span>
                  <span className="aani-console-row__meta flex min-w-0 flex-wrap items-center gap-x-1" data-name-row="true">
                    <span>المبلّغ</span>
                    <span
                      className={`${row.reporter.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                      data-name-row="true"
                    >
                      <FitSingleLineName
                        text={displayName(row.reporter.full_name, row.reporter.username)}
                        className={`min-w-0 max-w-full${row.reporter.is_verified === true ? ' user-identity-name' : ''}`}
                        contentClassName="aani-console-row__meta text-right"
                        keepBadgeInline={row.reporter.is_verified === true}
                      >
                        {displayName(row.reporter.full_name, row.reporter.username)}
                      </FitSingleLineName>
                      {row.reporter.is_verified === true ? (
                        <span className="user-identity-badge">
                          <VerifiedBadge />
                        </span>
                      ) : null}
                    </span>
                    {row.reporter.username ? (
                      <FitSingleLineName
                        text={`(${displayUsername(row.reporter.username)})`}
                        dir="ltr"
                        className="min-w-0 max-w-full"
                        contentClassName="aani-console-row__meta"
                      >
                        {`(${displayUsername(row.reporter.username)})`}
                      </FitSingleLineName>
                    ) : ''}
                  </span>
                  <span className="aani-console-row__meta">
                    {reportCategoryLabel(row.category)} — {formatAdminDate(row.created_at)}
                    {row.message_id ? ` — رسالة ${shortId(row.message_id)}` : ' — بلا رسالة مرجعية'}
                  </span>
                </div>
                <StatusPill>{row.status === 'pending' ? 'معلّق' : 'قيد المراجعة'}</StatusPill>
                <ConsoleButton variant="ghost" onClick={() => pick(row)}>
                  فتح المراجعة
                </ConsoleButton>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {(data?.total ?? 0) > CONSOLE_PAGE_SIZE ? (
        <Pagination page={page} total={data?.total ?? 0} loading={loading} onChange={setPage} />
      ) : null}

      <ConsoleModal
        open={selected !== null}
        title="مراجعة بلاغ رسالة"
        onClose={() => {
          if (review) {
            void closeReview();
            return;
          }
          setSelected(null);
          setFailure(null);
        }}
      >
        {selected ? (
          <>
            <DetailGroup title="البلاغ">
              <DetailRow label="رقم البلاغ" value={selected.id} />
              <DetailRow label="الرسالة المرجعية" value={selected.message_id ?? 'غير متوفرة'} />
              <DetailRow
                label="المبلّغ"
                value={`${displayName(selected.reporter.full_name, selected.reporter.username)}${
                  selected.reporter.username ? ` (${displayUsername(selected.reporter.username)})` : ''
                }`}
              />
              <DetailRow
                label="صاحب الرسالة المبلّغ عنها"
                value={`${displayName(selected.reported.full_name, selected.reported.username)}${
                  selected.reported.username ? ` (${displayUsername(selected.reported.username)})` : ''
                }`}
              />
              <DetailRow label="نوع البلاغ" value={reportCategoryLabel(selected.category)} />
              <DetailRow label="التفاصيل" value={selected.details || '—'} />
              <DetailRow label="الحالة" value={selected.status === 'pending' ? 'معلّق' : 'قيد المراجعة'} />
              <DetailRow label="التاريخ" value={formatAdminDate(selected.created_at)} />
            </DetailGroup>

            {review ? (
              <DetailGroup title="السياق المحدود">
                <DetailRow label="رقم البلاغ" value={review.report_id} />
                <DetailRow label="الرسالة المبلّغ عنها" value={review.message_id} />
                <DetailRow label="السبب المسجّل" value={review.reason} />
                <DetailRow label="تنتهي الجلسة" value={formatAdminDate(review.expires_at)} />
                <DetailRow
                  label="عدد الرسائل"
                  value={`${new Intl.NumberFormat('ar').format(review.context.messages.length)} رسالة (25 كحد أقصى)`}
                />
                <Notice>
                  السياق من المحادثة نفسها وبين الطرفين نفسهما فقط، بالترتيب الزمني. لا تُحفظ نسخة من
                  الرسائل في المتصفح، والجلسة تُغلق عند الانتهاء أو انتهاء المنحة.
                </Notice>
                <ul className="aani-console-rowlist">
                  {review.context.messages.map((message) => (
                    <li key={message.id}>
                      <div className="aani-console-row">
                        <div className="aani-console-row__main">
                          <span className="aani-console-row__name">
                            <FitSingleLineName
                              text={`${parties[message.sender_id] ?? 'طرف المحادثة'}${message.reported ? ' — الرسالة المبلّغ عنها' : ''}`}
                              className="min-w-0 max-w-full"
                              contentClassName="aani-console-row__name-text"
                            >
                              {parties[message.sender_id] ?? 'طرف المحادثة'}
                              {message.reported ? ' — الرسالة المبلّغ عنها' : ''}
                            </FitSingleLineName>
                          </span>
                          <span className="aani-console-row__meta">{message.content}</span>
                          <span className="aani-console-row__meta">
                            {formatAdminDate(message.created_at)} — {shortId(message.id)}
                          </span>
                        </div>
                        {message.reported ? <StatusPill>مبلّغ عنها</StatusPill> : null}
                      </div>
                    </li>
                  ))}
                </ul>
                <ConsoleButton block disabled={closing} onClick={() => void closeReview()}>
                  إغلاق جلسة المراجعة
                </ConsoleButton>
              </DetailGroup>
            ) : (
              <Field label="سبب المراجعة (إلزامي، يُسجَّل قبل عرض أي محتوى)">
                <ConsoleTextarea
                  value={reason}
                  onChange={setReason}
                  placeholder="سبب فتح مراجعة هذه الرسالة"
                  rows={2}
                />
              </Field>
            )}

            {failure ? <ResultLine>{failure}</ResultLine> : null}

            {review ? null : (
              <ConsoleButton
                block
                disabled={opening || reason.trim().length === 0}
                onClick={() => void openReview()}
              >
                فتح المراجعة وتسجيل الوصول
              </ConsoleButton>
            )}

            <Notice>
              لا أزرار لتصفح محادثات أخرى ولا لفتح رسائل من دون بلاغ. الرفض يُسجَّل في سجل المراجعة
              والتدقيق دون أي محتوى، ولا يمكن تجاوزه من الواجهة.
            </Notice>
          </>
        ) : null}
      </ConsoleModal>
    </div>
  );
}
