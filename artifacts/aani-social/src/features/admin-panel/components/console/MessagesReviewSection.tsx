/**
 * القسم 5 — مراجعة الرسائل.
 *
 * الميزة معطّلة خادمياً: لا مصدر قانوني معتمد يربط بلاغاً موثّقاً بنطاق محدد.
 * هذا القسم يعرض فقط الحسابات المرتبطة ببلاغات معلّقة (بيانات البلاغ، لا
 * الرسائل)، ولا يعرض أي محتوى رسالة، ولا يُنشئ أي منحة. «عرض سجل الرسائل»
 * يستدعي دالة الجلب القائمة فترفض من الخادم ويُعرض سبب الرفض نفسه.
 */

import { useCallback, useEffect, useState } from 'react';
import { MoreHorizontal, RefreshCw } from 'lucide-react';
import type { AdminReviewCandidate, AdminReviewQueuePage } from '../../console/types';
import {
  CONSOLE_PAGE_SIZE,
  MESSAGE_REVIEW_DISABLED_REASON,
  displayName,
  displayUsername,
  formatAdminDate,
  pageOffset,
} from '../../console/format';
import { consoleMessageReviewAttempt, consoleReviewQueue } from '../../services/console';
import {
  ConsoleAvatar,
  ConsoleButton,
  ConsoleModal,
  ConsoleSheet,
  EmptyState,
  LoadingLine,
  Notice,
  Pagination,
  ResultLine,
  SearchField,
  StatusPill,
  useServerAction,
} from './ui';

export default function MessagesReviewSection() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminReviewQueuePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [menuFor, setMenuFor] = useState<AdminReviewCandidate | null>(null);
  const [logFor, setLogFor] = useState<AdminReviewCandidate | null>(null);

  const action = useServerAction();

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

  const openLog = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    action.reset();
    setLogFor(row);
  }, [action, menuFor]);

  const requestLog = useCallback(async () => {
    await action.run(
      () => consoleMessageReviewAttempt(),
      // لا مسار نجاح: الخادم يرفض دائماً ما دامت الميزة معطّلة.
      'تم قبول الطلب.',
    );
  }, [action]);

  const rows = data?.rows ?? [];
  // الخادم يعيد enabled = false صراحةً؛ تُقرأ القيمة كما هي بلا مقارنة محرّمة.
  const enabled = data ? Boolean(data.enabled) : false;

  return (
    <div className="aani-console-section">
      <Notice tone="strong">
        المراجعة مرتبطة بالبلاغات فقط لأغراض أمنية. لا تُفتح أي رسالة، ولا يُعرض أي محتوى، ولا تُنشأ
        أي منحة مراجعة.
      </Notice>

      <Notice>
        {MESSAGE_REVIEW_DISABLED_REASON} الحالة من الخادم:{' '}
        {enabled ? 'مفعّلة' : 'معطّلة (enabled = false)'}
      </Notice>

      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث باسم المستخدم أو الاسم الكامل"
        ariaLabel="بحث حسابات مراجعة الرسائل"
      />

      <div className="aani-console-pagination">
        <span className="aani-console-pagination__label">
          {data
            ? `${new Intl.NumberFormat('ar').format(data.total)} حساب مرتبط ببلاغات معلّقة`
            : 'جارٍ تحميل القائمة…'}
        </span>
        <ConsoleButton variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
      </div>

      {error ? <Notice tone="strong">تعذّر تحميل القائمة: {error}</Notice> : null}
      {loading && !data ? <LoadingLine text="جارٍ تحميل الحسابات…" /> : null}
      {!loading && rows.length === 0 && !error ? (
        <EmptyState>لا حسابات مرتبطة ببلاغات معلّقة.</EmptyState>
      ) : null}

      {rows.length > 0 ? (
        <ul className="aani-console-rowlist">
          {rows.map((row) => (
            <li key={row.id}>
              <div className="aani-console-row">
                <ConsoleAvatar url={row.avatar_url} />
                <div className="aani-console-row__main">
                  <span className="aani-console-row__name">{displayName(row.full_name, row.username)}</span>
                  <span className="aani-console-row__meta">{displayUsername(row.username)}</span>
                  <span className="aani-console-row__meta">
                    {new Intl.NumberFormat('ar').format(row.report_count)} بلاغ معلّق — آخر بلاغ{' '}
                    {formatAdminDate(row.last_report_at)}
                  </span>
                </div>
                <StatusPill>مراجعة معطّلة</StatusPill>
                <button
                  type="button"
                  className="aani-console-row__action"
                  aria-label={`خيارات ${displayName(row.full_name, row.username)}`}
                  onClick={() => setMenuFor(row)}
                >
                  <MoreHorizontal size={18} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {(data?.total ?? 0) > CONSOLE_PAGE_SIZE ? (
        <Pagination page={page} total={data?.total ?? 0} loading={loading} onChange={setPage} />
      ) : null}

      <ConsoleSheet
        open={menuFor !== null}
        title={menuFor ? displayName(menuFor.full_name, menuFor.username) : 'خيارات الحساب'}
        onClose={() => setMenuFor(null)}
      >
        <button type="button" className="aani-console-sheet__item" onClick={openLog}>
          <span>
            عرض سجل الرسائل
            <span className="aani-console-sheet__hint">
              الطلب يمرّ بالخادم، ويُرفض ما دام لا يوجد مصدر قانوني معتمد.
            </span>
          </span>
        </button>
      </ConsoleSheet>

      <ConsoleModal
        open={logFor !== null}
        title="سجل الرسائل"
        onClose={() => setLogFor(null)}
      >
        {logFor ? (
          <>
            <div className="aani-console-inline">
              <ConsoleAvatar url={logFor.avatar_url} size={48} />
              <div className="aani-console-row__main">
                <span className="aani-console-row__name">
                  {displayName(logFor.full_name, logFor.username)}
                </span>
                <span className="aani-console-row__meta">{displayUsername(logFor.username)}</span>
              </div>
            </div>

            <Notice tone="strong">{MESSAGE_REVIEW_DISABLED_REASON}</Notice>

            <Notice>
              لا توجد منحة مراجعة لهذا الحساب، ولا يُعرض أي نص رسالة. المحاولة تُسجَّل في سجل
              المراجعة وسجل التدقيق دون محتوى.
            </Notice>

            <ConsoleButton block disabled={action.busy} onClick={() => void requestLog()}>
              طلب عرض السجل من الخادم
            </ConsoleButton>

            {action.message ? <ResultLine>{action.message}</ResultLine> : null}

            <Notice>
              لا يُعاد هنا نجاح وهمي: سبب الرفض أعلاه هو نصّ الخادم. لا يمكن تجاوز هذا الرفض من
              الواجهة.
            </Notice>
          </>
        ) : null}
      </ConsoleModal>
    </div>
  );
}
