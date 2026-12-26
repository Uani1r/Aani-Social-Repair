/**
 * القسم 3 — المحتوى والتوصية والترويج.
 *
 * قائمة **منشورات حقيقية** من الخادم (`aani_admin_list_posts`): صاحب المنشور
 * ومحتواه ووسائطه ووجهته ورؤيته وتاريخه، وحالة توصيته الفعّالة (الحالة والسبب
 * والأولوية والانتهاء والمسؤول). بحث وصفحات وتحديث خادميون. المسؤول يختار
 * المنشور مباشرة من القائمة (لا UUID يدوي)، ثم يوصّي/يلغي الترويج بالسبب
 * والأولوية والمدة عبر `aani_admin_recommend_post` / `aani_admin_unrecommend_post`.
 *
 * كل قراءة/كتابة عبر RPC خادمية تتحقق من `admin.posts.recommend` وتُسجّل التدقيق؛
 * لا قراءة مباشرة للجداول الحساسة ولا تجاوز RLS، ولا إجراء مدمر جديد.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MoreHorizontal, RefreshCw } from 'lucide-react';
import type { AdminPostPage, AdminPostRow, AdminPromotionPage } from '../../console/types';
import {
  CONSOLE_PAGE_SIZE,
  describePromotionWindow,
  displayName,
  displayUsername,
  formatAdminDate,
  pageOffset,
  promotionStateLabel,
} from '../../console/format';
import { consolePostsList, consolePromotionLog } from '../../services/console';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
import { recommendPost, unrecommendPost } from '../../services/rpc';
import { useMediaUrl } from '@/lib/mediaAccess';
import {
  ConsoleButton,
  ConsoleInput,
  ConsoleModal,
  ConsoleSheet,
  ConsoleTextarea,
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

type Tab = 'posts' | 'log';

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'posts', label: 'المنشورات' },
  { id: 'log', label: 'سجل الترويج' },
];

/** معاينة وسيط المنشور: رابط موقّع قصير الصلاحية (لا رابط عام مخزّن). */
function PostThumb({ url }: { url: string | null }) {
  const signed = useMediaUrl(url);
  if (!signed) return null;
  return <img src={signed} alt="" className="aani-console-row__thumb" />;
}

export default function ContentSection() {
  const [tab, setTab] = useState<Tab>('posts');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const [posts, setPosts] = useState<AdminPostPage | null>(null);
  const [postsLoading, setPostsLoading] = useState(false);
  const [postsError, setPostsError] = useState<string | null>(null);

  const [log, setLog] = useState<AdminPromotionPage | null>(null);
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  const [menuFor, setMenuFor] = useState<AdminPostRow | null>(null);
  const [promoteFor, setPromoteFor] = useState<AdminPostRow | null>(null);
  const [cancelFor, setCancelFor] = useState<AdminPostRow | null>(null);
  const [reason, setReason] = useState('');
  const [priority, setPriority] = useState('50');
  const [hours, setHours] = useState('24');

  const action = useServerAction();

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [query, tab]);

  const loadPosts = useCallback(async () => {
    setPostsLoading(true);
    setPostsError(null);
    const result = await consolePostsList(query, CONSOLE_PAGE_SIZE, pageOffset(page));
    if (result.ok) {
      setPosts(result.data);
    } else {
      setPosts(null);
      setPostsError(result.error);
    }
    setPostsLoading(false);
  }, [page, query]);

  const loadLog = useCallback(async () => {
    setLogLoading(true);
    setLogError(null);
    const result = await consolePromotionLog(CONSOLE_PAGE_SIZE, pageOffset(page));
    if (result.ok) {
      setLog(result.data);
    } else {
      setLog(null);
      setLogError(result.error);
    }
    setLogLoading(false);
  }, [page]);

  useEffect(() => {
    if (tab === 'posts') void loadPosts();
    else void loadLog();
  }, [loadLog, loadPosts, tab]);

  // المنشور يُختار من القائمة مباشرة: لا إدخال UUID يدوي.
  const openPromote = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    setReason(row?.recommendation?.reason ?? '');
    setPriority(String(row?.recommendation?.priority ?? 50));
    setHours('24');
    action.reset();
    setPromoteFor(row);
  }, [action, menuFor]);

  const openCancel = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    setReason('إلغاء الترويج');
    action.reset();
    setCancelFor(row);
  }, [action, menuFor]);

  const submitPromote = useCallback(async () => {
    if (!promoteFor) return;
    const ok = await action.run(
      () =>
        recommendPost({
          postId: promoteFor.id,
          reason: reason.trim(),
          priority: Number(priority),
          durationHours: Number(hours),
        }),
      'تم تسجيل الترويج بمدة محددة وسُجّل في سجل التدقيق.',
    );
    if (ok) {
      setPromoteFor(null);
      await loadPosts();
      if (tab === 'log') await loadLog();
    }
  }, [action, hours, loadLog, loadPosts, priority, promoteFor, reason, tab]);

  const submitCancel = useCallback(async () => {
    if (!cancelFor) return;
    const ok = await action.run(
      () => unrecommendPost({ postId: cancelFor.id, reason: reason.trim() || 'إلغاء الترويج' }),
      'تم إلغاء الترويج وسُجّل في سجل التدقيق.',
    );
    if (ok) {
      setCancelFor(null);
      await loadPosts();
      if (tab === 'log') await loadLog();
    }
  }, [action, cancelFor, loadLog, loadPosts, reason, tab]);

  const postRows = posts?.rows ?? [];
  const logRows = useMemo(() => log?.rows ?? [], [log]);

  return (
    <div className="aani-console-section">
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث بنص المنشور أو صاحبه"
        ariaLabel="بحث المنشورات"
      />

      <Segmented
        options={TABS}
        value={tab}
        onChange={(id: Tab) => setTab(id)}
        ariaLabel="تبويب المحتوى والتوصية"
      />

      {tab === 'posts' ? (
        <>
          <div className="aani-console-pagination">
            <span className="aani-console-pagination__label" data-testid="content-posts-total">
              {posts ? `${new Intl.NumberFormat('ar').format(posts.total)} منشور` : 'جارٍ تحميل المنشورات…'}
            </span>
            <ConsoleButton variant="ghost" disabled={postsLoading} onClick={() => void loadPosts()}>
              <RefreshCw size={14} aria-hidden="true" />
              تحديث
            </ConsoleButton>
          </div>

          {postsError ? <Notice tone="strong">تعذّر تحميل المنشورات: {postsError}</Notice> : null}
          {postsLoading && !posts ? <LoadingLine text="جارٍ تحميل المنشورات…" /> : null}
          {!postsLoading && postRows.length === 0 && !postsError ? (
            <EmptyState>لا منشورات مطابقة.</EmptyState>
          ) : null}

          {postRows.length > 0 ? (
            <ul className="aani-console-rowlist">
              {postRows.map((row) => (
                <li key={row.id}>
                  <div className="aani-console-row" data-testid="content-post-row" data-name-row="true">
                    <PostThumb url={row.media_url} />
                    <div className="aani-console-row__main">
                      <span className="aani-console-row__name">
                        <span
                          className={`${row.author_is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                          data-name-row="true"
                        >
                          <FitSingleLineName
                            text={displayName(row.author_full_name, row.author_username)}
                            className={`min-w-0 max-w-full${row.author_is_verified === true ? ' user-identity-name' : ''}`}
                            contentClassName="aani-console-row__name-text text-right"
                            keepBadgeInline={row.author_is_verified === true}
                          >
                            {displayName(row.author_full_name, row.author_username)}
                          </FitSingleLineName>
                          {row.author_is_verified === true ? (
                            <span className="user-identity-badge">
                              <VerifiedBadge />
                            </span>
                          ) : null}
                        </span>
                        <span className="aani-console-row__meta">{displayUsername(row.author_username)}</span>
                      </span>
                      <span className="aani-console-row__text" data-testid="content-post-text">
                        {row.content ? row.content.slice(0, 140) : 'منشور بلا نص'}
                      </span>
                      <span className="aani-console-row__meta">
                        {row.post_type} — {row.destination} — {row.visibility} —{' '}
                        {formatAdminDate(row.created_at)}
                      </span>
                      {row.recommendation ? (
                        <span className="aani-console-row__meta" data-testid="content-recommendation">
                          توصية: {promotionStateLabel(row.recommendation.state)} — الأولوية{' '}
                          {new Intl.NumberFormat('ar').format(row.recommendation.priority)} —{' '}
                          {describePromotionWindow(row.recommendation.state, row.recommendation.promoted_until)} —{' '}
                          المسؤول {displayName(row.recommendation.admin_full_name, row.recommendation.admin_username)}
                          {row.recommendation.reason ? ` — السبب: ${row.recommendation.reason}` : ''}
                        </span>
                      ) : (
                        <span className="aani-console-row__meta">لا توصية فعّالة الآن.</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="aani-console-row__action"
                      data-testid="content-options-open"
                      aria-label={`خيارات التوصية لـ${displayName(row.author_full_name, row.author_username)}`}
                      onClick={() => setMenuFor(row)}
                    >
                      <MoreHorizontal size={18} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          {(posts?.total ?? 0) > CONSOLE_PAGE_SIZE ? (
            <Pagination page={page} total={posts?.total ?? 0} loading={postsLoading} onChange={setPage} />
          ) : null}

          <Notice>
            الترويج إشارة ترتيب محددة المدة فقط — لا زيادة مصطنعة في المشاهدات أو الإعجابات. يُختار
            المنشور من القائمة مباشرة، ويتحقق الخادم من الصلاحية والمدة.
          </Notice>
        </>
      ) : (
        <>
          <div className="aani-console-pagination">
            <span className="aani-console-pagination__label">
              {log ? `${new Intl.NumberFormat('ar').format(log.total)} سجل ترويج` : 'جارٍ تحميل السجل…'}
            </span>
            <ConsoleButton variant="ghost" disabled={logLoading} onClick={() => void loadLog()}>
              <RefreshCw size={14} aria-hidden="true" />
              تحديث
            </ConsoleButton>
          </div>

          {logError ? <Notice tone="strong">تعذّر تحميل سجل الترويج: {logError}</Notice> : null}
          {logLoading && !log ? <LoadingLine text="جارٍ تحميل السجل…" /> : null}
          {!logLoading && logRows.length === 0 && !logError ? (
            <EmptyState>لا ترويج مسجّل بعد.</EmptyState>
          ) : null}

          {logRows.length > 0 ? (
            <ul className="aani-console-rowlist">
              {logRows.map((row) => (
                <li key={row.id}>
                  <div className="aani-console-row">
                    <div className="aani-console-row__main">
                      <span className="aani-console-row__name">
                        {row.post_excerpt ? row.post_excerpt : `منشور ${row.post_id.slice(0, 8)}`}
                      </span>
                      <span className="aani-console-row__meta">
                        المسؤول: {displayName(row.admin_full_name, row.admin_username)} — الأولوية{' '}
                        {new Intl.NumberFormat('ar').format(row.priority)}
                      </span>
                      <span className="aani-console-row__meta">
                        بدأ {formatAdminDate(row.created_at)} —{' '}
                        {describePromotionWindow(row.state, row.promoted_until)}
                      </span>
                      <span className="aani-console-row__text">السبب: {row.reason || 'غير مسجّل'}</span>
                      <span className="aani-console-row__meta">
                        صاحب المنشور: {displayName(row.owner_full_name, row.owner_username)}
                      </span>
                    </div>
                    <StatusPill>{promotionStateLabel(row.state)}</StatusPill>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          {(log?.total ?? 0) > CONSOLE_PAGE_SIZE ? (
            <Pagination page={page} total={log?.total ?? 0} loading={logLoading} onChange={setPage} />
          ) : null}

          <Notice>السجل للقراءة فقط: كل صف يحمل المسؤول والنافذة الزمنية والسبب والحالة.</Notice>
        </>
      )}

      <ConsoleSheet
        open={menuFor !== null}
        title={menuFor ? (
          <FitSingleLineName
            text={displayName(menuFor.author_full_name, menuFor.author_username)}
            className="min-w-0 max-w-full"
            contentClassName="text-[16px] font-bold"
          >
            {displayName(menuFor.author_full_name, menuFor.author_username)}
          </FitSingleLineName>
        ) : 'خيارات الترويج'}
        onClose={() => setMenuFor(null)}
      >
        <button
          type="button"
          className="aani-console-sheet__item"
          data-testid="content-promote"
          onClick={openPromote}
        >
          ترويج المنشور
        </button>
        <button
          type="button"
          className="aani-console-sheet__item"
          data-testid="content-promote-cancel"
          onClick={openCancel}
        >
          إلغاء الترويج
        </button>
      </ConsoleSheet>

      <ConsoleModal
        open={promoteFor !== null}
        title={promoteFor ? (
          <FitSingleLineName
            text={`ترويج منشور — ${displayName(promoteFor.author_full_name, promoteFor.author_username)}`}
            className="min-w-0 max-w-full"
            contentClassName="text-[16px] font-bold"
          >
            {`ترويج منشور — ${displayName(promoteFor.author_full_name, promoteFor.author_username)}`}
          </FitSingleLineName>
        ) : 'ترويج منشور'}
        onClose={() => setPromoteFor(null)}
      >
        <Notice>المنشور مختار من القائمة مباشرة؛ لا يُدخل معرّفه يدوياً.</Notice>
        <Field label="السبب">
          <ConsoleTextarea value={reason} onChange={setReason} placeholder="سبب الترويج" rows={2} />
        </Field>
        <Field label="الأولوية (0..100)">
          <ConsoleInput value={priority} onChange={setPriority} type="number" min={0} max={100} ltr />
        </Field>
        <Field label="المدة بالساعات (إلزامية وموجبة)">
          <ConsoleInput value={hours} onChange={setHours} type="number" min={1} ltr />
        </Field>
        <ConsoleButton
          block
          disabled={
            action.busy ||
            !promoteFor ||
            !(Number(hours) > 0) ||
            Number(priority) < 0 ||
            Number(priority) > 100
          }
          onClick={() => void submitPromote()}
        >
          تنفيذ الترويج
        </ConsoleButton>
        {action.message ? <ResultLine>{action.message}</ResultLine> : null}
      </ConsoleModal>

      <ConsoleModal
        open={cancelFor !== null}
        title={cancelFor ? (
          <FitSingleLineName
            text={`إلغاء الترويج — ${displayName(cancelFor.author_full_name, cancelFor.author_username)}`}
            className="min-w-0 max-w-full"
            contentClassName="text-[16px] font-bold"
          >
            {`إلغاء الترويج — ${displayName(cancelFor.author_full_name, cancelFor.author_username)}`}
          </FitSingleLineName>
        ) : 'إلغاء الترويج'}
        onClose={() => setCancelFor(null)}
      >
        <Field label="السبب">
          <ConsoleInput value={reason} onChange={setReason} placeholder="سبب الإلغاء" />
        </Field>
        <ConsoleButton
          block
          variant="secondary"
          disabled={action.busy || !cancelFor}
          onClick={() => void submitCancel()}
        >
          تأكيد الإلغاء
        </ConsoleButton>
        {action.message ? <ResultLine>{action.message}</ResultLine> : null}
      </ConsoleModal>
    </div>
  );
}
