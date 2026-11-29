/**
 * القسم 1 — الحسابات والمستخدمون.
 *
 * كل شيء هنا حقيقي: العدد من الخادم، البحث خادمي (اسم كامل + اسم مستخدم)،
 * والتحميل بصفحات (لا تُحمَّل كل الحسابات). التفاصيل تُقرأ من RPC مسجّلة في
 * التدقيق، والتعطيل/إعادة التفعيل تُستدعى من الإجراءات القائمة.
 * ما لا مصدر له (التوثيق، الدولة، عنوان IP) يُعرض «غير متاح» ولا يُخترع.
 * الحذف النهائي يبقى معطّلاً حتى اعتماد سياسة احتفاظ خادمية.
 */

import { Fragment, useCallback, useEffect, useState } from 'react';
import { ChevronLeft, MoreHorizontal, RefreshCw } from 'lucide-react';
import type { AdminUserDetails, AdminUserPage, AdminUserRow } from '../../console/types';
import { ACCOUNT_MENU_ENTRIES } from '../../console/menu';
import {
  COUNTRY_UNAVAILABLE_REASON,
  IP_UNAVAILABLE_REASON,
  VERIFICATION_UNAVAILABLE_REASON,
  CONSOLE_PAGE_SIZE,
  describeSuspensionEnd,
  displayName,
  displayUsername,
  formatAdminDate,
  pageOffset,
} from '../../console/format';
import { consoleListUsers, consoleUserDetails } from '../../services/console';
import { reinstateUser, suspendUser } from '../../services/rpc';
import {
  ConsoleAvatar,
  ConsoleButton,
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

type SuspendMode = 'permanent' | 'temporary';

const MISSING = 'غير متاح';

export default function AccountsSection() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminUserPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [menuFor, setMenuFor] = useState<AdminUserRow | null>(null);
  const [detailsFor, setDetailsFor] = useState<AdminUserRow | null>(null);
  const [suspendFor, setSuspendFor] = useState<AdminUserRow | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspendMode, setSuspendMode] = useState<SuspendMode>('permanent');
  const [suspendEnd, setSuspendEnd] = useState('');
  const [reinstateReason, setReinstateReason] = useState('');

  const [details, setDetails] = useState<AdminUserDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  const action = useServerAction();

  // البحث خادمي بتأجيل قصير: لا يُطلق طلباً مع كل محرف.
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
    const result = await consoleListUsers(query, CONSOLE_PAGE_SIZE, pageOffset(page));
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

  const closeMenu = useCallback(() => setMenuFor(null), []);

  const openDetails = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    setDetailsFor(row);
  }, [menuFor]);

  const openSuspend = useCallback(() => {
    const row = menuFor;
    setMenuFor(null);
    setSuspendReason('');
    setSuspendMode('permanent');
    setSuspendEnd('');
    action.reset();
    setSuspendFor(row);
  }, [action, menuFor]);

  const submitSuspend = useCallback(async () => {
    if (!suspendFor) return;
    const endAt = suspendMode === 'temporary' && suspendEnd ? new Date(suspendEnd).toISOString() : null;
    const ok = await action.run(
      () => suspendUser({ userId: suspendFor.id, reason: suspendReason.trim(), endAt }),
      'تم تسجيل التعطيل وتُسجّل العملية في سجل التدقيق.',
    );
    if (ok) {
      setSuspendFor(null);
      await load();
    }
  }, [action, load, suspendEnd, suspendFor, suspendMode, suspendReason]);

  const submitReinstate = useCallback(async () => {
    if (!details?.suspension) return;
    const ok = await action.run(
      () => reinstateUser({ suspensionId: details.suspension!.id, reason: reinstateReason.trim() || 'إعادة تفعيل إداري' }),
      'تم إلغاء التعطيل وتُسجّل العملية في سجل التدقيق.',
    );
    if (ok) {
      setDetailsFor(null);
      await load();
    }
  }, [action, details, load, reinstateReason]);

  const rows = data?.rows ?? [];

  return (
    <div className="aani-console-section">
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث بالاسم الكامل أو اسم المستخدم"
        ariaLabel="بحث الحسابات"
      />

      <div className="aani-console-pagination">
        <span className="aani-console-pagination__label">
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
        <EmptyState>لا حسابات مطابقة. البحث يعمل على الاسم الكامل واسم المستخدم على الخادم.</EmptyState>
      ) : null}

      {rows.length > 0 ? (
        <ul className="aani-console-rowlist">
          {rows.map((row) => (
            <li key={row.id}>
              <div className="aani-console-row">
                <ConsoleAvatar url={row.avatar_url} />
                <div className="aani-console-row__main">
                  <button
                    type="button"
                    className="aani-console-row__name"
                    style={{ background: 'none', border: 0, padding: 0, textAlign: 'right', cursor: 'pointer' }}
                    onClick={() => setDetailsFor(row)}
                  >
                    {displayName(row.full_name, row.username)}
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
        title={menuFor ? displayName(menuFor.full_name, menuFor.username) : 'خيارات الحساب'}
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
                entry.id === 'suspend' ? openSuspend : entry.id === 'details' ? openDetails : undefined
              }
            >
              <span className="aani-console-sheet__row">
                <span
                  className="aani-console-sheet__label"
                  data-testid={`account-label-${entry.id}`}
                >
                  {entry.label}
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
        title={suspendFor ? `تعطيل ${displayName(suspendFor.full_name, suspendFor.username)}` : 'تعطيل حساب'}
        onClose={() => setSuspendFor(null)}
      >
        <Notice>
          الحسابات المحمية (المالية والإدارية والرسمية) لا تُعطَّل: يرفض الخادم ذلك. لا يمكن تعطيل
          حسابك الحالي.
        </Notice>
        <Field label="السبب (إلزامي)">
          <ConsoleTextarea value={suspendReason} onChange={setSuspendReason} placeholder="سبب التعطيل" />
        </Field>
        <Field label="المدة">
          <div className="aani-console-inline">
            <ConsoleButton
              variant={suspendMode === 'permanent' ? 'primary' : 'ghost'}
              onClick={() => setSuspendMode('permanent')}
            >
              دائم
            </ConsoleButton>
            <ConsoleButton
              variant={suspendMode === 'temporary' ? 'primary' : 'ghost'}
              onClick={() => setSuspendMode('temporary')}
            >
              مؤقت
            </ConsoleButton>
          </div>
        </Field>
        {suspendMode === 'temporary' ? (
          <Field label="ينتهي في">
            <ConsoleInput value={suspendEnd} onChange={setSuspendEnd} type="datetime-local" ltr />
          </Field>
        ) : (
          <Notice>تعطيل دائم: يبقى حتى إعادة التفعيل أو قبول طعن.</Notice>
        )}
        <ConsoleButton
          block
          disabled={action.busy || suspendReason.trim().length === 0 || (suspendMode === 'temporary' && !suspendEnd)}
          onClick={() => void submitSuspend()}
        >
          تأكيد التعطيل
        </ConsoleButton>
        {action.message ? <ResultLine>{action.message}</ResultLine> : null}
      </ConsoleModal>

      {/* تفاصيل المستخدم */}
      <ConsoleModal
        open={detailsFor !== null}
        title={detailsFor ? displayName(detailsFor.full_name, detailsFor.username) : 'بيانات المستخدم'}
        onClose={() => setDetailsFor(null)}
      >
        {detailsLoading ? <LoadingLine text="جارٍ قراءة البيانات المسموحة…" /> : null}
        {detailsError ? <Notice tone="strong">رفض الخادم عرض البيانات: {detailsError}</Notice> : null}
        {details ? (
          <>
            <div className="aani-console-inline">
              <ConsoleAvatar url={details.avatarUrl} size={56} />
              <div className="aani-console-row__main">
                <span className="aani-console-row__name">{displayName(details.fullName, details.username)}</span>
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
              <DetailRow label="شارة التوثيق" value={VERIFICATION_UNAVAILABLE_REASON} />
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

            <DetailGroup title="حالة التعطيل">
              {details.suspension ? (
                <>
                  <DetailRow label="الحالة" value={details.suspension.state} />
                  <DetailRow label="السبب" value={details.suspension.reason} />
                  <DetailRow label="المدة" value={describeSuspensionEnd(details.suspension.end_at)} />
                  <DetailRow label="بدأ في" value={formatAdminDate(details.suspension.start_at)} />
                </>
              ) : (
                <DetailRow label="الحالة" value="لا تعطيل مسجّل" />
              )}
            </DetailGroup>

            {details.suspension && details.suspension.state === 'active' ? (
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
