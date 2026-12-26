/**
 * القسم 1 — الحسابات والمستخدمون.
 *
 * كل شيء هنا حقيقي: العدد من الخادم، البحث خادمي (اسم كامل + اسم مستخدم +
 * بريد)، والتصفية (موثّق/غير موثّق/موقوف ذاتياً/معطّل) والترتيب (الأحدث/
 * الأقدم/الاسم) خادميان، والتحميل بصفحات (لا تُحمَّل كل الحسابات). التفاصيل
 * تُقرأ من RPC مسجّلة في التدقيق، والتوثيق وإلغاؤه يُستدعيان من نافذة تأكيد
 * صغيرة بلا سبب مكتوب (السبب الافتراضي 'قرار إداري' من الخدمة)، والتعطيل
 * وإلغاؤه كذلك: زر واحد يقلب بين «تعطيل الحساب» و«إلغاء التعطيل» بحسب الحالة
 * الفعلية من الخادم، ومدة التعطيل وسببه اختياريان (الفراغ = تعطيل دائم،
 * ويُسجَّل السبب الافتراضي في التدقيق). الحذف النهائي يمر عبر دالة Edge
 * خادمية تُخفي الهوية وتحذف سجل الدخول، ولا يُعلن نجاحه قبل تأكيد الخادم.
 * ما لا مصدر له (الدولة، عنوان IP) يُعرض «غير متاح» ولا يُخترع.
 */

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, MoreHorizontal, RefreshCw } from 'lucide-react';
import type {
  AdminUserDetails,
  AdminUserFilter,
  AdminUserPage,
  AdminUserRow,
  AdminUserSort,
} from '../../console/types';
import { ACCOUNT_MENU_ENTRIES, accountMenuLabel } from '../../console/menu';
import {
  COUNTRY_UNAVAILABLE_REASON,
  IP_UNAVAILABLE_REASON,
  CONSOLE_PAGE_SIZE,
  describeSuspensionEnd,
  displayName,
  displayUsername,
  formatAdminDate,
  pageOffset,
} from '../../console/format';
import { consoleListUsers, consoleUserDetails } from '../../services/console';
import {
  ADMIN_DEFAULT_ACTION_REASON,
  ADMIN_DELETE_CONFIRMATION_PHRASE,
  adminRoseBadgeState,
  deleteUser,
  grantRoseBadge,
  reinstateUser,
  revokeRoseBadge,
  suspendUser,
  unverifyUser,
  verifyUser,
  type AdminRoseBadgeState,
} from '../../services/rpc';
import VerifiedBadge from '@/components/VerifiedBadge';
import FitSingleLineName from '@/components/FitSingleLineName';
import {
  ConsoleAvatar,
  ConsoleButton,
  ConsoleConfirm,
  ConsoleInput,
  ConsoleModal,
  ConsoleSheet,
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
  useServerAction,
} from './ui';

const MISSING = 'غير متاح';

/** خيارات التصفية — تُطبَّق خادمياً في `aani_admin_list_users`. */
const FILTER_OPTIONS: ReadonlyArray<{ id: AdminUserFilter; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'verified', label: 'موثّق' },
  { id: 'unverified', label: 'غير موثّق' },
  { id: 'suspended', label: 'موقوف إدارياً' },
  { id: 'deactivated', label: 'موقوف ذاتياً' },
];

/** خيارات الترتيب — يطبّقها الخادم. */
const SORT_OPTIONS: ReadonlyArray<{ id: AdminUserSort; label: string }> = [
  { id: 'newest', label: 'الأحدث' },
  { id: 'oldest', label: 'الأقدم' },
  { id: 'name', label: 'الاسم' },
];

export default function AccountsSection() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AdminUserFilter>('all');
  const [sort, setSort] = useState<AdminUserSort>('newest');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminUserPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [menuFor, setMenuFor] = useState<AdminUserRow | null>(null);
  const [detailsFor, setDetailsFor] = useState<AdminUserRow | null>(null);
  const [suspendFor, setSuspendFor] = useState<AdminUserRow | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspendEnd, setSuspendEnd] = useState('');
  /** إلغاء التعطيل من الزر نفسه بعد قراءة معرّف التعطيل الفعّال من الخادم. */
  const [reinstateFor, setReinstateFor] = useState<AdminUserRow | null>(null);
  const [reinstateReason, setReinstateReason] = useState('');
  const [verifyFor, setVerifyFor] = useState<AdminUserRow | null>(null);
  const [deleteFor, setDeleteFor] = useState<AdminUserRow | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deletePhrase, setDeletePhrase] = useState('');

  const [details, setDetails] = useState<AdminUserDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  // وسام الوردة: الحالة تُقرأ من الخادم وحده (aani_admin_rose_badge_state)
  // وتحدّد الزر: «منح وردة» أو «سحب الوردة». لا حالة محلية تُفترض.
  const [roseBadge, setRoseBadge] = useState<AdminRoseBadgeState | null>(null);
  const [roseLoading, setRoseLoading] = useState(false);
  const [roseError, setRoseError] = useState<string | null>(null);
  const [roseFor, setRoseFor] = useState<AdminUserRow | null>(null);

  const action = useServerAction();

  // حماية من النقر المزدوج: النقر الثاني أثناء الطلب لا يطلق عملية أخرى
  // (حالة busy وحدها قد تتأخر عن النقرة الثانية داخل نفس الدورة).
  const verifyInFlight = useRef(false);

  // البحث خادمي بتأجيل قصير: لا يُطلق طلباً مع كل محرف.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [query, filter, sort]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await consoleListUsers(query, CONSOLE_PAGE_SIZE, pageOffset(page), filter, sort);
    if (result.ok) {
      // صفحة أخيرة تقلّصت بعد حذف/تعطيل: تُقصّ إلى آخر صفحة موجودة بدل
      // إظهار «لا حسابات مطابقة» بعد نجاح العملية.
      const lastPage = Math.max(1, Math.ceil(result.data.total / CONSOLE_PAGE_SIZE));
      if (page > lastPage) {
        setPage(lastPage);
        setLoading(false);
        return;
      }
      setData(result.data);
    } else {
      setData(null);
      setError(result.error);
    }
    setLoading(false);
  }, [filter, page, query, sort]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!detailsFor) {
      setDetails(null);
      setDetailsError(null);
      return;
    }
    let active = true;
    setDetailsLoading(true);
    setDetailsError(null);
    void consoleUserDetails(detailsFor.id).then((result) => {
      if (!active) return;
      if (result.ok) {
        setDetails(result.data);
      } else {
        setDetails(null);
        setDetailsError(result.error);
      }
      setDetailsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [detailsFor]);

  // حالة وسام الوردة للحساب المفتوح: قراءة خادمية مستقلة عن التفاصيل، فلا
  // يُخفي فشلها بقية البيانات ولا يُفترض امتلاك.
  useEffect(() => {
    if (!detailsFor) {
      setRoseBadge(null);
      setRoseError(null);
      setRoseLoading(false);
      return;
    }
    let active = true;
    setRoseLoading(true);
    setRoseError(null);
    void adminRoseBadgeState(detailsFor.id).then((result) => {
      if (!active) return;
      if (result.ok) {
        setRoseBadge(result.data);
      } else {
        setRoseBadge(null);
        setRoseError(result.error);
      }
      setRoseLoading(false);
    });
    return () => {
      active = false;
    };
  }, [detailsFor]);

  const closeMenu = useCallback(() => setMenuFor(null), []);

  const openDetails = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    setDetailsFor(row);
  }, [menuFor]);

  // زر واحد يقلب بين التعطيل وإلغائه: الحالة تُقرأ من الصف كما أعادها الخادم
  // (aani_admin_list_users)، لا من حالة واجهة محلية. والإلغاء يحتاج معرّف
  // التعطيل الفعّال، فيُقرأ من aani_admin_user_details عند التأكيد.
  const openSuspend = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    action.reset();
    if (row?.suspended) {
      setReinstateFor(row);
      return;
    }
    setSuspendReason('');
    setSuspendEnd('');
    setSuspendFor(row);
  }, [action, menuFor]);

  const openVerify = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    action.reset();
    setVerifyFor(row);
  }, [action, menuFor]);

  const openDelete = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    setDeleteReason('');
    setDeletePhrase('');
    action.reset();
    setDeleteFor(row);
  }, [action, menuFor]);

  /**
   * تحديث فوري بعد نجاح الخادم: يُطبَّق الحقل المؤكَّد على الصف (والبيانات إن
   * كانت مفتوحة) ثم يُعاد الجلب من الخادم في `load`، فلا تبقى حالة واجهة مؤقتة
   * ولا يُعرض زر أو شارة من حالة قديمة.
   */
  const applyRowState = useCallback((id: string, patch: Partial<AdminUserRow>) => {
    setData((current) => (current
      ? { ...current, rows: current.rows.map((row) => (row.id === id ? { ...row, ...patch } : row)) }
      : current));
    setDetailsFor((current) => (current && current.id === id ? { ...current, ...patch } : current));
  }, []);

  const submitSuspend = useCallback(async () => {
    if (!suspendFor) return;
    // السبب والمدة اختياريان: الفراغ = تعطيل دائم حتى إلغائه يدوياً أو قبول
    // طعن، وبلا سبب يُرسل 'قرار إداري' ويُسجَّل في سجل التدقيق (الخادم يكتبه).
    const endAt = suspendEnd ? new Date(suspendEnd).toISOString() : null;
    const reason = suspendReason.trim() || ADMIN_DEFAULT_ACTION_REASON;
    const ok = await action.run(
      () => suspendUser({ userId: suspendFor.id, reason, endAt }),
      'تم تسجيل التعطيل وتُسجّل العملية في سجل التدقيق.',
    );
    if (ok) {
      applyRowState(suspendFor.id, { suspended: true });
      setSuspendFor(null);
      await load();
    }
  }, [action, applyRowState, load, suspendEnd, suspendFor, suspendReason]);

  const submitVerify = useCallback(async () => {
    if (!verifyFor || verifyInFlight.current) return;
    verifyInFlight.current = true;
    const isVerified = verifyFor.is_verified === true;
    try {
      // لا سبب من المستخدم: الخدمة ترسل 'قرار إداري' ثابتاً، والخادم يكتبه.
      const ok = await action.run(
        () =>
          isVerified
            ? unverifyUser({ userId: verifyFor.id })
            : verifyUser({ userId: verifyFor.id }),
        isVerified
          ? 'أُلغي توثيق الحساب، والعملية مسجّلة في سجل التدقيق.'
          : 'وُثّق الحساب، والعملية مسجّلة في سجل التدقيق.',
      );
      if (ok) {
        applyRowState(verifyFor.id, { is_verified: !isVerified });
        setVerifyFor(null);
        await load();
      }
    } finally {
      verifyInFlight.current = false;
    }
  }, [action, applyRowState, load, verifyFor]);

  /**
   * منح/سحب وسام الوردة: تأكيد صغير ثم RPC خادمي يتحقق من الصلاحية والهوية
   * من الجلسة، ويرفض الحسابات المحمية، ويسجّل التدقيق.
   *
   * لا كتابة مباشرة على profiles من هنا: الحالة تُقرأ من الخادم بعد التنفيذ
   * وتُعرض وحدها، فالواجهة لا تسبق الخادم ولا تفترض نتيجة.
   */
  const submitRoseBadge = useCallback(async () => {
    if (!roseFor || roseBadge === null || verifyInFlight.current) return;
    verifyInFlight.current = true;
    const target = roseFor;
    const granting = roseBadge.enabled !== true;
    try {
      const ok = await action.run(
        async () => {
          const result = granting
            ? await grantRoseBadge({ userId: target.id })
            : await revokeRoseBadge({ userId: target.id });
          if (!result.ok) return result;
          return adminRoseBadgeState(target.id);
        },
        granting
          ? 'مُنح وسام الوردة، والعملية مسجّلة في سجل التدقيق.'
          : 'سُحب وسام الوردة، والعملية مسجّلة في سجل التدقيق.',
      );
      if (ok) {
        setRoseFor(null);
        const state = await adminRoseBadgeState(target.id);
        if (state.ok) {
          setRoseBadge(state.data);
          setRoseError(null);
        } else {
          setRoseError(state.error);
        }
      }
    } finally {
      verifyInFlight.current = false;
    }
  }, [action, roseBadge, roseFor]);

  // إلغاء التعطيل من الزر نفسه: يُقرأ معرّف التعطيل الفعّال من الخادم
  // (aani_admin_user_details) ثم يُلغى بالسبب الافتراضي المسجّل في التدقيق.
  const submitReinstateFromRow = useCallback(async () => {
    if (!reinstateFor || verifyInFlight.current) return;
    verifyInFlight.current = true;
    const target = reinstateFor;
    try {
      const ok = await action.run(async () => {
        const detailsResult = await consoleUserDetails(target.id);
        if (!detailsResult.ok) return detailsResult;
        const suspensionId = detailsResult.data.suspension?.id;
        if (!suspensionId) return { ok: false, error: 'لا يوجد تعطيل فعّال على هذا الحساب.' };
        return reinstateUser({ suspensionId, reason: ADMIN_DEFAULT_ACTION_REASON });
      }, 'أُلغي تعطيل الحساب وتُسجّل العملية في سجل التدقيق.');
      if (ok) {
        applyRowState(target.id, { suspended: false });
        setReinstateFor(null);
        await load();
      }
    } finally {
      verifyInFlight.current = false;
    }
  }, [action, applyRowState, load, reinstateFor]);

  const submitDelete = useCallback(async () => {
    if (!deleteFor) return;
    const ok = await action.run(
      () =>
        deleteUser({
          userId: deleteFor.id,
          confirm: deletePhrase.trim(),
          reason: deleteReason.trim(),
        }),
      'نُفّذ الحذف الإداري على الخادم، والعملية مسجّلة في سجل التدقيق.',
    );
    if (ok) {
      setDeleteFor(null);
      await load();
    }
  }, [action, deleteFor, deletePhrase, deleteReason, load]);

  const submitReinstate = useCallback(async () => {
    if (!details?.suspension) return;
    const ok = await action.run(
      () => reinstateUser({
        suspensionId: details.suspension!.id,
        reason: reinstateReason.trim() || ADMIN_DEFAULT_ACTION_REASON,
      }),
      'تم إلغاء التعطيل وتُسجّل العملية في سجل التدقيق.',
    );
    if (ok) {
      applyRowState(details.id, { suspended: false });
      setDetailsFor(null);
      await load();
    }
  }, [action, applyRowState, details, load, reinstateReason]);

  const rows = data?.rows ?? [];

  return (
    <div className="aani-console-section">
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث بالاسم أو اسم المستخدم أو البريد"
        ariaLabel="بحث الحسابات"
      />

      <div className="aani-console-inline" role="group" aria-label="تصفية الحسابات">
        {FILTER_OPTIONS.map((option) => (
          <ConsoleButton
            key={option.id}
            variant={filter === option.id ? 'primary' : 'ghost'}
            disabled={loading}
            testId={`account-filter-${option.id}`}
            onClick={() => setFilter(option.id)}
          >
            {option.label}
          </ConsoleButton>
        ))}
      </div>

      <div className="aani-console-inline" role="group" aria-label="ترتيب الحسابات">
        {SORT_OPTIONS.map((option) => (
          <ConsoleButton
            key={option.id}
            variant={sort === option.id ? 'primary' : 'ghost'}
            disabled={loading}
            testId={`account-sort-${option.id}`}
            onClick={() => setSort(option.id)}
          >
            {option.label}
          </ConsoleButton>
        ))}
      </div>

      <div className="aani-console-pagination">
        <span
          className="aani-console-pagination__label"
          data-testid="accounts-total"
          data-total={data ? data.total : ''}
        >
          {data ? `${new Intl.NumberFormat('ar').format(data.total)} حساب` : 'جارٍ عدّ الحسابات…'}
        </span>
        <ConsoleButton variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
      </div>

      {error ? <Notice tone="strong">تعذّر تحميل الحسابات: {error}</Notice> : null}
      {loading && !data ? <LoadingLine text="جارٍ تحميل الحسابات…" /> : null}

      {!loading && rows.length === 0 && !error ? (
        <EmptyState>لا حسابات مطابقة. البحث يعمل على الاسم الكامل واسم المستخدم والبريد، والتصفية والترتيب على الخادم.</EmptyState>
      ) : null}

      {rows.length > 0 ? (
        <ul className="aani-console-rowlist">
          {rows.map((row) => (
            <li key={row.id}>
              <div
                className="aani-console-row"
                data-testid="account-row"
                data-name={displayName(row.full_name, row.username)}
                data-name-row="true"
              >
                <ConsoleAvatar url={row.avatar_url} />
                <div className="aani-console-row__main">
                  <button
                    type="button"
                    className="aani-console-row__name"
                    style={{ background: 'none', border: 0, padding: 0, textAlign: 'right', cursor: 'pointer' }}
                    onClick={() => setDetailsFor(row)}
                  >
                    <span
                      className={`${row.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                      data-name-row="true"
                    >
                      <FitSingleLineName
                        text={displayName(row.full_name, row.username)}
                        className={`min-w-0 max-w-full${row.is_verified === true ? ' user-identity-name' : ''}`}
                        contentClassName="aani-console-row__name-text text-right"
                        keepBadgeInline={row.is_verified === true}
                      >
                        {displayName(row.full_name, row.username)}
                      </FitSingleLineName>
                      {row.is_verified === true ? (
                        <span className="user-identity-badge">
                          <VerifiedBadge />
                        </span>
                      ) : null}
                    </span>
                  </button>
                  <span className="aani-console-row__meta">
                    {displayUsername(row.username)}
                    {row.city ? ` — ${row.city}` : ''}
                  </span>
                  <span className="aani-console-row__meta">
                    أُنشئ في {formatAdminDate(row.created_at)}
                  </span>
                </div>
                {row.suspended ? <StatusPill>معطّل</StatusPill> : null}
                {row.is_deactivated ? <StatusPill>موقوف ذاتياً</StatusPill> : null}
                <button
                  type="button"
                  className="aani-console-row__action"
                  data-testid="account-options-open"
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

      <Notice>
        التفاصيل لا تعرض كلمة مرور ولا رمز جلسة، وكل عرض لبيانات حساسة يُسجَّل في سجل التدقيق من
        الخادم.
      </Notice>

      {/* قائمة ⋯ لكل حساب */}
      <ConsoleSheet
        open={menuFor !== null}
        title={menuFor ? (
          <FitSingleLineName
            text={displayName(menuFor.full_name, menuFor.username)}
            className="min-w-0 max-w-full"
            contentClassName="text-[16px] font-bold"
          >
            {displayName(menuFor.full_name, menuFor.username)}
          </FitSingleLineName>
        ) : 'خيارات الحساب'}
        onClose={closeMenu}
      >
        {ACCOUNT_MENU_ENTRIES.map((entry, index) => (
          <Fragment key={entry.id}>
            {index === ACCOUNT_MENU_ENTRIES.length - 1 ? <hr className="aani-console-divider" /> : null}
            <button
              type="button"
              className="aani-console-sheet__item"
              data-testid={`account-menu-${entry.id}`}
              disabled={!entry.enabled}
              aria-disabled={!entry.enabled}
              onClick={
                entry.id === 'suspend'
                  ? openSuspend
                  : entry.id === 'verify'
                    ? openVerify
                    : entry.id === 'details'
                      ? openDetails
                      : openDelete
              }
            >
              <span className="aani-console-sheet__row">
                <span
                  className="aani-console-sheet__label"
                  data-testid={`account-label-${entry.id}`}
                >
                  {accountMenuLabel(
                    entry.id,
                    menuFor?.is_verified === true,
                    menuFor?.suspended === true,
                  )}
                </span>
                {entry.enabled ? null : <span className="aani-console-sheet__hint">{entry.reason}</span>}
              </span>
              {entry.enabled ? <ChevronLeft size={16} aria-hidden="true" /> : null}
            </button>
          </Fragment>
        ))}
      </ConsoleSheet>

      {/* نافذة التعطيل */}
      <ConsoleModal
        open={suspendFor !== null}
        title={suspendFor ? (
          <FitSingleLineName
            text={`تعطيل ${displayName(suspendFor.full_name, suspendFor.username)}`}
            className="min-w-0 max-w-full"
            contentClassName="text-[16px] font-bold"
          >
            {`تعطيل ${displayName(suspendFor.full_name, suspendFor.username)}`}
          </FitSingleLineName>
        ) : 'تعطيل حساب'}
        onClose={() => setSuspendFor(null)}
      >
        <Notice>
          الحسابات المحمية (المالية والإدارية والرسمية) لا تُعطَّل: يرفض الخادم ذلك. لا يمكن تعطيل
          حسابك الحالي.
        </Notice>
        <Field label="السبب (اختياري)">
          <ConsoleTextarea value={suspendReason} onChange={setSuspendReason} placeholder="سبب التعطيل (اختياري)" />
        </Field>
        <Field label="المدة (اختيارية)">
          <ConsoleInput value={suspendEnd} onChange={setSuspendEnd} type="datetime-local" ltr />
        </Field>
        <Notice>
          بلا تاريخ = تعطيل دائم حتى إلغائه يدوياً أو قبول طعن. وبلا سبب يُسجَّل «قرار إداري» في
          سجل التدقيق.
        </Notice>
        <ConsoleButton block disabled={action.busy} onClick={() => void submitSuspend()}>
          تأكيد التعطيل
        </ConsoleButton>
        {action.message ? <ResultLine>{action.message}</ResultLine> : null}
      </ConsoleModal>

      {/* توثيق / إلغاء توثيق: تأكيد صغير بلا سبب مكتوب */}
      <ConsoleConfirm
        open={verifyFor !== null}
        message={
          verifyFor?.is_verified
            ? 'هل تريد إلغاء توثيق هذا الحساب؟'
            : 'هل تريد توثيق هذا الحساب؟'
        }
        confirmLabel={verifyFor?.is_verified ? 'تأكيد إلغاء التوثيق' : 'تأكيد التوثيق'}
        busy={action.busy}
        error={action.failed ? action.message : null}
        onCancel={() => setVerifyFor(null)}
        onConfirm={() => void submitVerify()}
      />

      {/* إلغاء التعطيل: تأكيد صغير بلا سبب مكتوب، ومعرّف التعطيل من الخادم */}
      <ConsoleConfirm
        open={reinstateFor !== null}
        message="هل تريد إلغاء تعطيل هذا الحساب؟"
        confirmLabel="تأكيد إلغاء التعطيل"
        busy={action.busy}
        error={action.failed ? action.message : null}
        onCancel={() => setReinstateFor(null)}
        onConfirm={() => void submitReinstateFromRow()}
      />

      {/* وسام الوردة: تأكيد صغير بلا سبب مكتوب (القرار الإداري الافتراضي في الخدمة) */}
      <ConsoleConfirm
        open={roseFor !== null}
        message={
          roseBadge?.enabled === true
            ? 'هل تريد سحب وسام الوردة من هذا الحساب؟'
            : 'هل تريد منح وسام الوردة لهذا الحساب؟'
        }
        confirmLabel={roseBadge?.enabled === true ? 'تأكيد سحب الوردة' : 'تأكيد منح الوردة'}
        busy={action.busy}
        error={action.failed ? action.message : null}
        onCancel={() => setRoseFor(null)}
        onConfirm={() => void submitRoseBadge()}
      />

      {/* حذف نهائي */}
      <ConsoleModal
        open={deleteFor !== null}
        title={deleteFor ? (
          <FitSingleLineName
            text={`حذف ${displayName(deleteFor.full_name, deleteFor.username)} نهائياً`}
            className="min-w-0 max-w-full"
            contentClassName="text-[16px] font-bold"
          >
            {`حذف ${displayName(deleteFor.full_name, deleteFor.username)} نهائياً`}
          </FitSingleLineName>
        ) : 'حذف الحساب نهائياً'}
        onClose={() => setDeleteFor(null)}
      >
        <Notice tone="strong">
          لا يمكن التراجع. يُخفى الحساب وتُزال بياناته الشخصية ووسائطه وتُعطّل الكتابة نهائياً، وتبقى
          السجلات المالية وسجل التدقيق. الحسابات الإدارية والمالية والرسمية محمية ولا تُحذف.
        </Notice>
        <Field label={`عبارة التأكيد (${ADMIN_DELETE_CONFIRMATION_PHRASE})`}>
          <ConsoleInput
            value={deletePhrase}
            onChange={setDeletePhrase}
            placeholder={ADMIN_DELETE_CONFIRMATION_PHRASE}
            ltr
          />
        </Field>
        <Field label="السبب (يُسجَّل في التدقيق)">
          <ConsoleInput value={deleteReason} onChange={setDeleteReason} placeholder="سبب الحذف" />
        </Field>
        <ConsoleButton
          block
          disabled={action.busy || deletePhrase.trim() !== ADMIN_DELETE_CONFIRMATION_PHRASE}
          onClick={() => void submitDelete()}
        >
          تأكيد الحذف النهائي
        </ConsoleButton>
        {action.message ? <ResultLine>{action.message}</ResultLine> : null}
      </ConsoleModal>

      {/* تفاصيل المستخدم */}
      <ConsoleModal
        open={detailsFor !== null}
        title={detailsFor ? (
          <span
            className={`${detailsFor.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
            data-name-row="true"
            data-testid="account-details-title"
          >
            <FitSingleLineName
              text={displayName(detailsFor.full_name, detailsFor.username)}
              className={`min-w-0 max-w-full${detailsFor.is_verified === true ? ' user-identity-name' : ''}`}
              contentClassName="text-[16px] font-bold"
              keepBadgeInline={detailsFor.is_verified === true}
            >
              {displayName(detailsFor.full_name, detailsFor.username)}
            </FitSingleLineName>
            {detailsFor.is_verified === true ? (
              <span className="user-identity-badge">
                <VerifiedBadge />
              </span>
            ) : null}
          </span>
        ) : 'بيانات المستخدم'}
        onClose={() => setDetailsFor(null)}
      >
        {detailsLoading ? <LoadingLine text="جارٍ قراءة البيانات المسموحة…" /> : null}
        {detailsError ? <Notice tone="strong">رفض الخادم عرض البيانات: {detailsError}</Notice> : null}
        {details ? (
          <>
            <div className="aani-console-inline" data-name-row="true">
              <ConsoleAvatar url={details.avatarUrl} size={56} />
              <div className="aani-console-row__main">
                <span
                  className={`${details.verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                  data-name-row="true"
                  data-testid="account-details-name"
                >
                  <FitSingleLineName
                    text={displayName(details.fullName, details.username)}
                    className={`min-w-0 max-w-full${details.verified === true ? ' user-identity-name' : ''}`}
                    contentClassName="aani-console-row__name-text"
                    keepBadgeInline={details.verified === true}
                  >
                    {displayName(details.fullName, details.username)}
                  </FitSingleLineName>
                  {details.verified === true ? (
                    <span className="user-identity-badge">
                      <VerifiedBadge />
                    </span>
                  ) : null}
                </span>
                <span className="aani-console-row__meta">{displayUsername(details.username)}</span>
                {details.isDeactivated ? <StatusPill>موقوف ذاتياً</StatusPill> : null}
              </div>
            </div>

            <DetailGroup title="الأساسية">
              <DetailRow label="الاسم الكامل" value={details.fullName ?? MISSING} />
              <DetailRow label="اسم المستخدم" value={details.username ?? MISSING} />
              <DetailRow label="البريد" value={details.email ?? MISSING} />
              <DetailRow label="الهاتف" value={details.phone ?? MISSING} />
              <DetailRow label="تاريخ الميلاد" value={details.birthDate ?? MISSING} />
              <DetailRow label="تاريخ الإنشاء" value={formatAdminDate(details.createdAt)} />
            </DetailGroup>

            <DetailGroup title="الموقع والشبكة">
              <DetailRow label="الدولة" value={COUNTRY_UNAVAILABLE_REASON} />
              <DetailRow label="المدينة" value={details.city ?? MISSING} />
              <DetailRow label="الموقع التقريبي" value={details.location ?? MISSING} />
              <DetailRow label="عناوين IP المسجلة" value={IP_UNAVAILABLE_REASON} />
              <DetailRow
                label="آخر اتصال"
                value={details.lastSignInAt ? formatAdminDate(details.lastSignInAt) : MISSING}
              />
            </DetailGroup>

            <DetailGroup title="الجهاز">
              <DetailRow label="حالة التوثيق" value={details.verified ? 'موثّق' : 'غير موثّق'} />
              {details.devices.length === 0 ? (
                <DetailRow label="الأجهزة" value="لا أجهزة مسجّلة" />
              ) : (
                details.devices.map((device, index) => (
                  <DetailRow
                    key={`${device.installation_id ?? index}`}
                    label={`جهاز ${index + 1}`}
                    value={[
                      device.platform || MISSING,
                      device.device_name || MISSING,
                      device.installation_id ? `معرّف: ${device.installation_id}` : 'معرّف الجهاز غير متاح',
                      `آخر ظهور: ${formatAdminDate(device.last_seen_at)}`,
                      device.revoked ? 'ملغى' : 'نشط',
                    ].join(' — ')}
                  />
                ))
              )}
            </DetailGroup>

            <DetailGroup title="وسام الوردة">
              <DetailRow
                label="الحالة"
                value={
                  roseLoading
                    ? 'جارٍ التحقق من الخادم…'
                    : roseBadge?.enabled === true
                      ? 'مملوك'
                      : 'غير مملوك'
                }
              />
              {roseBadge?.enabled === true && roseBadge.x !== null && roseBadge.y !== null ? (
                <DetailRow
                  label="الموضع"
                  value={`${Math.round(roseBadge.x)}% / ${Math.round(roseBadge.y)}%${roseBadge.scale !== null ? ` — الحجم ${roseBadge.scale.toFixed(2)}` : ''}`}
                />
              ) : null}
              {roseError ? <DetailRow label="ملاحظة" value={roseError} /> : null}
              <ConsoleButton
                block
                testId="account-rose-badge-toggle"
                disabled={action.busy || roseLoading || roseBadge === null}
                onClick={() => {
                  action.reset();
                  setRoseFor(detailsFor);
                }}
              >
                {roseBadge?.enabled === true ? 'سحب الوردة' : 'منح وردة'}
              </ConsoleButton>
              <Notice>
                المنح والسحب إجراءان خادميان بصلاحية admin.users.manage، ويُسجَّلان في سجل
                التدقيق. حالة الوسام لا تُعدَّل من الواجهة مباشرة، وصاحب الحساب يحدّد الموضع
                والحجم وحده.
              </Notice>
            </DetailGroup>

            <DetailGroup title="حالة التعطيل">
              {details.suspension ? (
                <>
                  <DetailRow label="الحالة" value={details.suspensionState === 'active' ? 'تعطيل فعّال' : details.suspensionState ?? 'تعطيل فعّال'} />
                  <DetailRow label="السبب" value={details.suspension.reason} />
                  <DetailRow label="المدة" value={describeSuspensionEnd(details.suspension.end_at)} />
                  <DetailRow label="بدأ في" value={formatAdminDate(details.suspension.start_at)} />
                </>
              ) : details.suspensionState === 'expired' ? (
                // التعطيل المؤقت المنتهي لم يعد فعّالاً: لا يُعرض كتعطيل قائم.
                <DetailRow label="الحالة" value="انتهت مدة التعطيل" />
              ) : (
                <DetailRow label="الحالة" value="لا تعطيل فعّال" />
              )}
            </DetailGroup>

            {details.suspended ? (
              <>
                <Field label="سبب إعادة التفعيل">
                  <ConsoleInput value={reinstateReason} onChange={setReinstateReason} placeholder="سبب إعادة التفعيل" />
                </Field>
                <ConsoleButton block disabled={action.busy} onClick={() => void submitReinstate()}>
                  إعادة تفعيل الحساب
                </ConsoleButton>
                {action.message ? <ResultLine>{action.message}</ResultLine> : null}
              </>
            ) : null}

            <Notice>
              لا تُعرض كلمة مرور ولا رمز جلسة ولا مفتاح جهاز. الإجراءات المتاحة في هذه النافذة
              خادمية ومسجّلة.
            </Notice>
          </>
        ) : null}
      </ConsoleModal>
    </div>
  );
}
