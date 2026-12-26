/**
 * القسم 6 — الأدوار والصلاحيات وإدارة الصلاحيات الفردية.
 *
 * البحث هنا يغطي **كل الحسابات المسجّلة** لا الحسابات الإدارية وحدها: يعيد
 * الخادم (aani_admin_search_permission_accounts) الصورة والاسم الكامل واسم
 * المستخدم والنطاق والصلاحيات الفعلية لكل حساب، والمحمي منها موسوم.
 *
 * القائمة الثلاثية النقاط بجانب كل حساب تعرض **كل أقسام الصلاحيات في النظام**
 * (مجموعات الكتالوج الثمانية + قسم الخزينة المحمي للتوضيح)، واختيار قسم يعرض
 * صلاحياته الدقيقة، ولكل صلاحية مربع اختيار مستقل: واحدة أو أكثر تُختار أو
 * تُسحب بلا مسّ الأخرى.
 *
 * «حفظ الصلاحيات» لا يغيّر الواجهة: يستدعي دالتي المنح/السحب الخادميتين
 * لكل فرق فقط، ثم يعيد قراءة حالة الخادم الحقيقية ويُظهر نتيجتها. الحماية
 * كلها خادمية (SECURITY DEFINER + سجل التدقيق)، والواجهة تعرض ما يُعاد لها.
 */

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, MoreHorizontal, RefreshCw } from 'lucide-react';
import type { AdminPermissionAccount, AdminPermissionAccountPage } from '../../console/types';
import type { AdminPermissionKey } from '../../types';
import { ADMIN_PERMISSION_BY_KEY } from '../../permissions/catalog';
import {
  CINEMATIC_ENTRY_SECTION,
  CONSOLE_PAGE_SIZE,
  DELEGATION_RULES_REASON,
  PERMISSION_SECTIONS,
  capabilityLabel,
  displayAccountName,
  displayUsername,
  groupGrantedCount,
  pageOffset,
  sectionDelegable,
  type ConsolePermissionGroup,
} from '../../console/format';
import { consolePermissionAccounts } from '../../services/console';
import {
  cinematicEntryState,
  grantCinematicEntry,
  grantPermission,
  revokeCinematicEntry,
  revokePermission,
} from '../../services/rpc';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
import {
  ConsoleAvatar,
  ConsoleButton,
  ConsoleSheet,
  EmptyState,
  LoadingLine,
  Notice,
  Pagination,
  ResultLine,
  SearchField,
  StatusPill,
} from './ui';

const SAVE_REASON = 'تعديل صلاحيات فردية من لوحة الإدارة';

/** مفاتيح الكتالوج الحقيقية فقط؛ أي نص آخر لا يُعرض ولا يُرسل. */
function toPermissionKeys(permissions: ReadonlyArray<string>): AdminPermissionKey[] {
  return permissions.filter((permission): permission is AdminPermissionKey =>
    ADMIN_PERMISSION_BY_KEY.has(permission as AdminPermissionKey),
  );
}

export default function RolesSection() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminPermissionAccountPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** قائمة الأقسام لحساب (ثلاثية النقاط). */
  const [menuFor, setMenuFor] = useState<AdminPermissionAccount | null>(null);
  /** الحساب المفتوح وقسمه المختار. */
  const [selected, setSelected] = useState<AdminPermissionAccount | null>(null);
  const [sectionId, setSectionId] = useState<ConsolePermissionGroup['id'] | null>(null);
  const [draft, setDraft] = useState<AdminPermissionKey[]>([]);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  /**
   * استحقاق «منح الأنيميشن»: مستقل تماماً عن مسودة الصلاحيات (لا مربعات
   * admin.*)، ويُقرأ ويكتب من الخادم عبر دوال الترحيل 20280125000000 وحدها.
   */
  const [cinematicEntry, setCinematicEntry] = useState<boolean | null>(null);
  const [cinematicEntryLoading, setCinematicEntryLoading] = useState(false);
  const [cinematicEntrySaving, setCinematicEntrySaving] = useState(false);
  const [cinematicEntryResult, setCinematicEntryResult] = useState<string | null>(null);

  // البحث خادمي بتأجيل قصير: لا يُطلق طلباً مع كل محرف.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = useCallback(async (term: string, nextPage: number): Promise<void> => {
    setLoading(true);
    setError(null);
    const response = await consolePermissionAccounts(term, CONSOLE_PAGE_SIZE, pageOffset(nextPage));
    if (response.ok) {
      setData(response.data);
    } else {
      setData(null);
      setError(response.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(query, page);
  }, [load, query, page]);

  /** فتح قائمة الأقسام لحساب. */
  const openSections = useCallback((account: AdminPermissionAccount) => {
    setResult(null);
    setSelected(null);
    setSectionId(null);
    setMenuFor(account);
  }, []);

  /** اختيار قسم: تُعرض صلاحياته الدقيقة بمربعات اختيار مستقلة. */
  const openSection = useCallback((account: AdminPermissionAccount, section: ConsolePermissionGroup) => {
    setMenuFor(null);
    setResult(null);
    setCinematicEntryResult(null);
    setDraft(toPermissionKeys(account.permissions));
    setSectionId(section.id);
    setSelected(account);
    if (section.id === CINEMATIC_ENTRY_SECTION.id) {
      // الحالة تُقرأ من الخادم وحده؛ أي فشل = غير ممنوح.
      setCinematicEntry(null);
      setCinematicEntryLoading(true);
      void cinematicEntryState(account.userId)
        .then((response) => {
          setCinematicEntry(response.ok ? response.data === true : false);
        })
        .finally(() => setCinematicEntryLoading(false));
    }
  }, []);

  /** منح الأنيميشن أو سحبه: نداء خادمي واحد ثم إعادة قراءة الحالة الحقيقية. */
  const saveCinematicEntry = useCallback(async (next: boolean) => {
    if (!selected || cinematicEntrySaving) return;
    const targetId = selected.userId;
    setCinematicEntrySaving(true);
    setCinematicEntryResult(null);
    try {
      // لا نجاح إلا بتأكيد الخادم ok:true؛ الرفض يعرض رسالة الخادم الأصلية.
      try {
        const response = next
          ? await grantCinematicEntry({ userId: targetId, reason: SAVE_REASON })
          : await revokeCinematicEntry({ userId: targetId, reason: SAVE_REASON });
        if (response.ok) {
          setCinematicEntryResult(next
            ? 'تم منح الأنيميشن خادمياً وأُضيف السجل إلى التدقيق.'
            : 'تم سحب الأنيميشن خادمياً وأُضيف السجل إلى التدقيق.');
        } else {
          setCinematicEntryResult(`رفض الخادم العملية: ${response.error}`);
        }
      } catch (error) {
        setCinematicEntryResult(
          `فشل تنفيذ العملية: ${error instanceof Error ? error.message : 'خطأ غير متوقع'}`,
        );
      }
      // إعادة قراءة الحالة الحقيقية من الخادم بعد المحاولة (لا تُظهر الحالة
      // المحلية محفوظة، ولا تمسح رسالة الرفض إن وُجدت).
      const refreshed = await cinematicEntryState(targetId);
      setCinematicEntry(refreshed.ok ? refreshed.data === true : false);
    } finally {
      setCinematicEntrySaving(false);
    }
  }, [cinematicEntrySaving, selected]);

  /** تبديل صلاحية واحدة لا يمسّ البقية. */
  const toggle = useCallback((permission: AdminPermissionKey, next: boolean) => {
    setDraft((current) => {
      const without = current.filter((key) => key !== permission);
      return next ? [...without, permission] : without;
    });
  }, []);

  const submit = useCallback(async () => {
    if (!selected) return;
    const initial = new Set(toPermissionKeys(selected.permissions));
    const changes: { permission: AdminPermissionKey; grant: boolean }[] = [];
    // الفرق يُحسب على أقسام الصلاحيات القابلة للمنح فقط (لا الخزينة).
    for (const section of PERMISSION_SECTIONS) {
      if (!sectionDelegable(section)) continue;
      for (const permission of section.permissions) {
        const wasEnabled = initial.has(permission);
        const isEnabled = draft.includes(permission);
        if (wasEnabled !== isEnabled) changes.push({ permission, grant: isEnabled });
      }
    }
    if (changes.length === 0) {
      setResult('لا تغيير لحفظه: الحالة المعروضة هي حالة الخادم.');
      return;
    }

    setSaving(true);
    setResult(null);
    const refusals: string[] = [];
    for (const change of changes) {
      const response = change.grant
        ? await grantPermission({
            userId: selected.userId,
            permission: change.permission,
            reason: SAVE_REASON,
            expiresAt: null,
          })
        : await revokePermission({
            userId: selected.userId,
            permission: change.permission,
            reason: SAVE_REASON,
          });
      if (!response.ok) {
        const label = ADMIN_PERMISSION_BY_KEY.get(change.permission)?.label ?? change.permission;
        refusals.push(`${label}: ${response.error}`);
      }
    }
    setSaving(false);
    setResult(
      refusals.length > 0
        ? `رفض الخادم حفظ الصلاحيات: ${refusals.join(' — ')}`
        : 'تم تحديث الصلاحيات خادمياً وأُضيف السجل إلى التدقيق.',
    );

    // القراءة بعد المحاولة تُظهر حالة الخادم الحقيقية، لا حالة التبديل المحلية.
    const refreshed = await consolePermissionAccounts(query, CONSOLE_PAGE_SIZE, pageOffset(page));
    if (refreshed.ok) {
      setData(refreshed.data);
      const same = refreshed.data.rows.find((account) => account.userId === selected.userId);
      if (same) {
        setSelected(same);
        setDraft(toPermissionKeys(same.permissions));
      }
    } else {
      setData(null);
      setError(refreshed.error);
    }
  }, [draft, page, query, selected]);

  const rows = data?.rows ?? [];
  const currentSection =
    sectionId === null
      ? null
      : (PERMISSION_SECTIONS.find((section) => section.id === sectionId)
        ?? (sectionId === CINEMATIC_ENTRY_SECTION.id ? CINEMATIC_ENTRY_SECTION : null));
  const selectedProtected = selected?.protected === true;
  const sectionLocked = currentSection !== null && !sectionDelegable(currentSection);

  return (
    <div className="aani-console-section">
      <div className="aani-console-section-head">
        <h2 className="aani-console-section-head__title">الحسابات الإدارية</h2>
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder="بحث في كل الحسابات المسجّلة"
          ariaLabel="بحث الحسابات المسجّلة"
        />
      </div>

      <div className="aani-console-pagination">
        <span className="aani-console-pagination__label">
          {data
            ? `${new Intl.NumberFormat('ar').format(data.total)} حساب مسجّل`
            : 'جارٍ تحميل الحسابات…'}
        </span>
        <ConsoleButton variant="ghost" disabled={loading} onClick={() => void load(query, page)}>
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
      </div>

      {error ? <Notice tone="strong">تعذّر تحميل الحسابات: {error}</Notice> : null}
      {loading && !data ? <LoadingLine text="جارٍ تحميل الحسابات المسجّلة…" /> : null}
      {!loading && rows.length === 0 && !error ? (
        <EmptyState>
          لا حسابات مطابقة. البحث يشمل كل الحسابات المسجّلة لا الإدارية وحدها.
        </EmptyState>
      ) : null}

      {rows.length > 0 ? (
        <ul className="aani-console-rowlist">
          {rows.map((account) => (
            <li key={account.userId}>
              <div className="aani-console-row">
                <button
                  type="button"
                  className="aani-console-row__open"
                  data-testid={`permission-account-${account.userId}`}
                  data-name-row="true"
                  onClick={() => openSections(account)}
                >
                  <ConsoleAvatar url={account.avatarUrl} />
                  <div className="aani-console-row__main">
                    <span
                      className={`${account.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row aani-console-row__name min-w-0`}
                      data-name-row="true"
                    >
                      <FitSingleLineName
                        text={displayAccountName(account.fullName, account.username, account.email)}
                        className={`min-w-0 max-w-full${account.is_verified === true ? ' user-identity-name' : ''}`}
                        contentClassName="aani-console-row__name-text"
                        keepBadgeInline={account.is_verified === true}
                      >
                        {displayAccountName(account.fullName, account.username, account.email)}
                      </FitSingleLineName>
                      {account.is_verified === true ? (
                        <span className="user-identity-badge">
                          <VerifiedBadge />
                        </span>
                      ) : null}
                    </span>
                    <span className="aani-console-row__meta">{displayUsername(account.username)}</span>
                    {account.username === null && account.fullName === null ? (
                      <span className="aani-console-row__meta">حساب مسجّل بلا ملف شخصي</span>
                    ) : null}
                    <span className="aani-console-row__meta">
                      {new Intl.NumberFormat('ar').format(account.permissions.length)} صلاحية فعلية
                      {account.protected ? ' — حساب معتمد محمي' : ''}
                    </span>
                  </div>
                  <StatusPill>{capabilityLabel(account.capability)}</StatusPill>
                </button>
                <button
                  type="button"
                  className="aani-console-row__menu"
                  aria-label={`أقسام صلاحيات ${displayAccountName(account.fullName, account.username, account.email)}`}
                  data-testid={`permission-menu-${account.userId}`}
                  onClick={() => openSections(account)}
                >
                  <MoreHorizontal size={18} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {data && data.total > CONSOLE_PAGE_SIZE ? (
        <Pagination page={page} total={data.total} loading={loading} onChange={setPage} />
      ) : null}

      <Notice>{DELEGATION_RULES_REASON}</Notice>

      {/* قائمة الأقسام: كل أقسام الصلاحيات في النظام. */}
      <ConsoleSheet
        open={menuFor !== null}
        title={
          menuFor ? (
            <FitSingleLineName
              text={displayAccountName(menuFor.fullName, menuFor.username, menuFor.email)}
              className="min-w-0 max-w-full"
              contentClassName="text-[16px] font-bold"
            >
              {displayAccountName(menuFor.fullName, menuFor.username, menuFor.email)}
            </FitSingleLineName>
          ) : 'أقسام الصلاحيات'
        }
        onClose={() => setMenuFor(null)}
      >
        {menuFor ? (
          <>
            <Notice>أقسام الصلاحيات في النظام. اختر قسماً لعرض صلاحياته الفردية ومنحها أو سحبها.</Notice>
            <ul className="aani-console-rowlist">
              {[...PERMISSION_SECTIONS, CINEMATIC_ENTRY_SECTION].map((section) => (
                <li key={section.id}>
                  <button
                    type="button"
                    className="aani-console-row"
                    data-testid={`permission-section-${section.id}`}
                    onClick={() => openSection(menuFor, section)}
                  >
                    <div className="aani-console-row__main">
                      <span className="aani-console-row__name">{section.label}</span>
                      <span className="aani-console-row__meta">{section.description}</span>
                      <span className="aani-console-permission__count">
                        {section.id === CINEMATIC_ENTRY_SECTION.id
                          ? 'استحقاق مستقل — لا يمنح أي صلاحية إدارية'
                          : (
                            <>
                              {new Intl.NumberFormat('ar').format(
                                groupGrantedCount(section, menuFor.permissions),
                              )}{' '}
                              من {new Intl.NumberFormat('ar').format(section.permissions.length)} ممنوحة
                              {sectionDelegable(section) ? '' : ' — لا تُمنح من اللوحة'}
                            </>
                          )}
                      </span>
                    </div>
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </ConsoleSheet>

      {/* صلاحيات قسم واحد: مربع اختيار مستقل لكل صلاحية. */}
      <ConsoleSheet
        open={selected !== null && currentSection !== null}
        title={
          selected ? (
            <FitSingleLineName
              text={`${displayAccountName(selected.fullName, selected.username, selected.email)} — ${currentSection?.label ?? ''}`}
              className="min-w-0 max-w-full"
              contentClassName="text-[16px] font-bold"
            >
              {`${displayAccountName(selected.fullName, selected.username, selected.email)} — ${currentSection?.label ?? ''}`}
            </FitSingleLineName>
          ) : 'الصلاحيات'
        }
        onClose={() => {
          setSelected(null);
          setSectionId(null);
        }}
      >
        {selected && currentSection ? (
          <>
            <ConsoleButton
              variant="ghost"
              onClick={() => {
                setSelected(null);
                setSectionId(null);
                setMenuFor(selected);
              }}
            >
              <ChevronLeft size={14} aria-hidden="true" />
              كل الأقسام
            </ConsoleButton>

            <Notice>
              {capabilityLabel(selected.capability)} — الصلاحيات المعروضة هي ما يحسبه الخادم
              (`_aani_admin_effective_permissions`). كل صلاحية مستقلة: منح واحدة لا يمسّ الأخرى.
            </Notice>

            {selectedProtected ? (
              <Notice tone="strong">
                هذا حساب معتمد محمي: لا تُمنح صلاحياته ولا تُسحب من اللوحة، ويرفض الخادم أي تعديل.
              </Notice>
            ) : null}

            {sectionLocked ? (
              <Notice tone="strong">
                {currentSection.id === 'treasury'
                  ? 'صلاحيات الخزينة محصورة في الحساب المالي المعتمد ولا تُمنح من اللوحة؛ تُعرض هنا لتغطية كل أقسام النظام فقط.'
                  : 'إدارة الأدوار لا تُفوَّض: يملكها الحساب الإداري المعتمد افتراضاً ولا تُمنح لغيره، وتُعرض هنا للتوضيح فقط.'}
              </Notice>
            ) : null}

            {currentSection.id === CINEMATIC_ENTRY_SECTION.id ? (
              <>
                <Notice>
                  استحقاق مستقل تماماً عن صلاحيات admin.*: جدول مستقل ودوال خادمية
                  مستقلة. منحه لا يمنح الحساب أي صلاحية إدارية، وسحبه لا يمسّ أي صلاحية.
                </Notice>
                {selectedProtected ? (
                  <Notice tone="strong">
                    هذا حساب معتمد محمي: تُمنح استحقاقاته وتُسحب بالخادم وحده.
                  </Notice>
                ) : null}
                <label className="aani-console-permission">
                  <input
                    type="checkbox"
                    className="aani-console-checkbox"
                    data-testid="cinematic-entry-toggle"
                    aria-label="منح الأنيميشن"
                    checked={cinematicEntry === true}
                    disabled={cinematicEntryLoading || cinematicEntrySaving || cinematicEntry === null}
                    onChange={(event) => void saveCinematicEntry(event.target.checked)}
                  />
                  <span className="aani-console-permission__main">
                    <span className="aani-console-permission__label">منح الأنيميشن</span>
                    <span className="aani-console-permission__description">
                      {cinematicEntryLoading || cinematicEntry === null
                        ? 'جارٍ قراءة حالة الاستحقاق من الخادم…'
                        : cinematicEntry
                          ? 'الأنيميشن ممنوح لهذا الحساب.'
                          : 'الأنيميشن غير ممنوح: الواجهة الأصلية بلا حركة.'}
                    </span>
                  </span>
                </label>
                {cinematicEntryResult ? <ResultLine>{cinematicEntryResult}</ResultLine> : null}
                <Notice>سبب التعديل المحفوظ في السجل: {SAVE_REASON}.</Notice>
              </>
            ) : (
              <>
                {currentSection.permissions.map((permission) => {
                  const definition = ADMIN_PERMISSION_BY_KEY.get(permission);
                  const enabled = draft.includes(permission);
                  return (
                    <label key={permission} className="aani-console-permission">
                      <input
                        type="checkbox"
                        className="aani-console-checkbox"
                        data-testid={`permission-toggle-${permission}`}
                        aria-label={definition?.label ?? permission}
                        checked={enabled}
                        disabled={saving || selectedProtected || sectionLocked}
                        onChange={(event) => toggle(permission, event.target.checked)}
                      />
                      <span className="aani-console-permission__main">
                        <span className="aani-console-permission__label">
                          {definition?.label ?? permission}
                        </span>
                        <span className="aani-console-permission__description">
                          {definition?.description ?? 'صلاحية من الكتالوج المعتمد.'}
                        </span>
                        <span className="aani-console-permission__description">
                          {permission} — {enabled ? 'ممنوحة' : 'غير ممنوحة'}
                        </span>
                      </span>
                    </label>
                  );
                })}

                <ConsoleButton block disabled={saving || selectedProtected} onClick={() => void submit()}>
                  حفظ الصلاحيات
                </ConsoleButton>

                {result ? <ResultLine>{result}</ResultLine> : null}

                <Notice>سبب التعديل المحفوظ في السجل: {SAVE_REASON}.</Notice>
              </>
            )}
          </>
        ) : null}
      </ConsoleSheet>
    </div>
  );
}
