/**
 * القسم 3 — المحتوى والتوصية والترويج.
 *
 * بحث، ثم تبويبان: الحسابات والمستخدمون (ملفات حقيقية من الخادم مع قائمة ⋯
 * للترويج/إلغائه) وسجل الترويج (السجل الحقيقي مع هوية المسؤول ونافذة الترويج).
 * أفعال الترويج لا تظهر في قسم الحسابات، وكل فعل يستدعي الدالة المعتمدة
 * `aani_admin_recommend_post` / `aani_admin_unrecommend_post`.
 */

import { useCallback, useEffect, useState } from 'react';
import { MoreHorizontal, RefreshCw } from 'lucide-react';
import type { AdminPromotionPage, AdminUserPage, AdminUserRow } from '../../console/types';
import {
  CONSOLE_PAGE_SIZE,
  describePromotionWindow,
  displayName,
  displayUsername,
  formatAdminDate,
  pageOffset,
  promotionStateLabel,
} from '../../console/format';
import { consoleListUsers, consolePromotionLog } from '../../services/console';
import { recommendPost, unrecommendPost } from '../../services/rpc';
import {
  ConsoleAvatar,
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

type Tab = 'users' | 'log';

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'users', label: 'الحسابات والمستخدمون' },
  { id: 'log', label: 'سجل الترويج' },
];

export default function ContentSection() {
  const [tab, setTab] = useState<Tab>('users');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const [users, setUsers] = useState<AdminUserPage | null>(null);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);

  const [log, setLog] = useState<AdminPromotionPage | null>(null);
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  const [menuFor, setMenuFor] = useState<AdminUserRow | null>(null);
  const [promoteFor, setPromoteFor] = useState<AdminUserRow | null>(null);
  const [cancelFor, setCancelFor] = useState<AdminUserRow | null>(null);
  const [postId, setPostId] = useState('');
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

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError(null);
    const result = await consoleListUsers(query, CONSOLE_PAGE_SIZE, pageOffset(page));
    if (result.ok) {
      setUsers(result.data);
    } else {
      setUsers(null);
      setUsersError(result.error);
    }
    setUsersLoading(false);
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
    if (tab === 'users') void loadUsers();
    else void loadLog();
  }, [loadLog, loadUsers, tab]);

  const openPromote = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    setPostId('');
    setReason('');
    setPriority('50');
    setHours('24');
    action.reset();
    setPromoteFor(row);
  }, [action, menuFor]);

  const openCancel = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    setPostId('');
    setReason('إلغاء الترويج');
    action.reset();
    setCancelFor(row);
  }, [action, menuFor]);

  const submitPromote = useCallback(async () => {
    const ok = await action.run(
      () =>
        recommendPost({
          postId: postId.trim(),
          reason: reason.trim(),
          priority: Number(priority),
          durationHours: Number(hours),
        }),
      'تم تسجيل الترويج بمدة محددة وسُجّل في سجل التدقيق.',
    );
    if (ok) {
      setPromoteFor(null);
      if (tab === 'log') await loadLog();
    }
  }, [action, hours, loadLog, postId, priority, reason, tab]);

  const submitCancel = useCallback(async () => {
    const ok = await action.run(
      () => unrecommendPost({ postId: postId.trim(), reason: reason.trim() || 'إلغاء الترويج' }),
      'تم إلغاء الترويج وسُجّل في سجل التدقيق.',
    );
    if (ok) {
      setCancelFor(null);
      if (tab === 'log') await loadLog();
    }
  }, [action, loadLog, postId, reason, tab]);

  const userRows = users?.rows ?? [];
  const logRows = log?.rows ?? [];

  return (
    <div className="aani-console-section">
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث بالاسم الكامل أو اسم المستخدم"
        ariaLabel="بحث المحتوى والحسابات"
      />

      <Segmented
        options={TABS}
        value={tab}
        onChange={(id: Tab) => setTab(id)}
        ariaLabel="تبويب المحتوى والتوصية"
      />

      {tab === 'users' ? (
        <>
          <div className="aani-console-pagination">
            <span className="aani-console-pagination__label">
              {users ? `${new Intl.NumberFormat('ar').format(users.total)} حساب` : 'جارٍ تحميل الحسابات…'}
            </span>
            <ConsoleButton variant="ghost" disabled={usersLoading} onClick={() => void loadUsers()}>
              <RefreshCw size={14} aria-hidden="true" />
              تحديث
            </ConsoleButton>
          </div>

          {usersError ? <Notice tone="strong">تعذّر تحميل الحسابات: {usersError}</Notice> : null}
          {usersLoading && !users ? <LoadingLine text="جارٍ تحميل الحسابات…" /> : null}
          {!usersLoading && userRows.length === 0 && !usersError ? (
            <EmptyState>لا حسابات مطابقة.</EmptyState>
          ) : null}

          {userRows.length > 0 ? (
            <ul className="aani-console-rowlist">
              {userRows.map((row) => (
                <li key={row.id}>
                  <div className="aani-console-row">
                    <ConsoleAvatar url={row.avatar_url} />
                    <div className="aani-console-row__main">
                      <span className="aani-console-row__name">{displayName(row.full_name, row.username)}</span>
                      <span className="aani-console-row__meta">{displayUsername(row.username)}</span>
                    </div>
                    <button
                      type="button"
                      className="aani-console-row__action"
                      aria-label={`خيارات الترويج لـ${displayName(row.full_name, row.username)}`}
                      onClick={() => setMenuFor(row)}
                    >
                      <MoreHorizontal size={18} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          {(users?.total ?? 0) > CONSOLE_PAGE_SIZE ? (
            <Pagination page={page} total={users?.total ?? 0} loading={usersLoading} onChange={setPage} />
          ) : null}

          <Notice>
            الترويج إشارة ترتيب محددة المدة فقط — لا زيادة مصطنعة في المشاهدات أو الإعجابات. يُدخل
            معرّف المنشور الذي يملكه الحساب، ويتحقق الخادم من الصلاحية والمدة.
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
        title={menuFor ? displayName(menuFor.full_name, menuFor.username) : 'خيارات الترويج'}
        onClose={() => setMenuFor(null)}
      >
        <button type="button" className="aani-console-sheet__item" onClick={openPromote}>
          ترويج منشور لهذا الحساب
        </button>
        <button type="button" className="aani-console-sheet__item" onClick={openCancel}>
          إلغاء ترويج منشور
        </button>
      </ConsoleSheet>

      <ConsoleModal
        open={promoteFor !== null}
        title={`ترويج منشور — ${promoteFor ? displayName(promoteFor.full_name, promoteFor.username) : ''}`}
        onClose={() => setPromoteFor(null)}
      >
        <Field label="معرّف المنشور (UUID)">
          <ConsoleInput value={postId} onChange={setPostId} ltr placeholder="post uuid" />
        </Field>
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
            postId.trim().length === 0 ||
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
        title={`إلغاء الترويج — ${cancelFor ? displayName(cancelFor.full_name, cancelFor.username) : ''}`}
        onClose={() => setCancelFor(null)}
      >
        <Field label="معرّف المنشور (UUID)">
          <ConsoleInput value={postId} onChange={setPostId} ltr placeholder="post uuid" />
        </Field>
        <Field label="السبب">
          <ConsoleInput value={reason} onChange={setReason} placeholder="سبب الإلغاء" />
        </Field>
        <ConsoleButton
          block
          variant="secondary"
          disabled={action.busy || postId.trim().length === 0}
          onClick={() => void submitCancel()}
        >
          تأكيد الإلغاء
        </ConsoleButton>
        {action.message ? <ResultLine>{action.message}</ResultLine> : null}
      </ConsoleModal>
    </div>
  );
}
