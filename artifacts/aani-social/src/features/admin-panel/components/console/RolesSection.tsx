/**
 * القسم 6 — الأدوار والصلاحيات.
 *
 * يعرض الحسابات الإدارية المعتمدة من الخادم (نطاقها وصلاحياتها الفعلية)، وثماني
 * مجموعات صلاحيات كل واحدة تُخطَّط إلى مفاتيح `permissions/catalog.ts` الحقيقية.
 * «حفظ الصلاحيات» يستدعي دالتي المنح/السحب القائمتين فعلاً؛ وهما معطّلتان
 * خادمياً اليوم، فيُعرض رفض الخادم كما هو — لا نجاح وهمي، ولا تغيير محلي.
 * لا يمكن تفويض صلاحية مالية، ولا إدارة الأدوار، ولا منح الذات.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { AdminConsoleAccount } from '../../console/types';
import type { AdminPermissionKey } from '../../types';
import { ADMIN_PERMISSION_BY_KEY } from '../../permissions/catalog';
import {
  DELEGATION_DISABLED_REASON,
  ROLE_PERMISSION_GROUPS,
  capabilityLabel,
  displayName,
  displayUsername,
  groupEnabled,
} from '../../console/format';
import { consoleAdminAccounts } from '../../services/console';
import { grantPermission, revokePermission } from '../../services/rpc';
import {
  ConsoleAvatar,
  ConsoleButton,
  ConsoleSheet,
  EmptyState,
  LoadingLine,
  Notice,
  ResultLine,
  SearchField,
  StatusPill,
  Toggle,
} from './ui';

const SAVE_REASON = 'تعديل صلاحيات من لوحة الإدارة';

export default function RolesSection() {
  const [accounts, setAccounts] = useState<AdminConsoleAccount[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [selected, setSelected] = useState<AdminConsoleAccount | null>(null);
  const [draft, setDraft] = useState<AdminPermissionKey[]>([]);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const response = await consoleAdminAccounts();
    if (response.ok) {
      setAccounts(response.data);
    } else {
      setAccounts(null);
      setError(response.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openAccount = useCallback((account: AdminConsoleAccount) => {
    setResult(null);
    setDraft(
      account.permissions.filter((permission): permission is AdminPermissionKey =>
        ADMIN_PERMISSION_BY_KEY.has(permission as AdminPermissionKey),
      ),
    );
    setSelected(account);
  }, []);

  const filtered = useMemo(() => {
    const list = accounts ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (account) =>
        (account.username ?? '').toLowerCase().includes(term) ||
        (account.fullName ?? '').toLowerCase().includes(term),
    );
  }, [accounts, search]);

  const toggleGroup = useCallback((permissions: ReadonlyArray<AdminPermissionKey>, next: boolean) => {
    setDraft((current) => {
      const without = current.filter((permission) => !permissions.includes(permission));
      return next ? [...without, ...permissions] : without;
    });
  }, []);

  const submit = useCallback(async () => {
    if (!selected) return;
    const initial = new Set(selected.permissions);
    const changes: { permission: AdminPermissionKey; grant: boolean }[] = [];
    for (const group of ROLE_PERMISSION_GROUPS) {
      for (const permission of group.permissions) {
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
        refusals.push(`${ADMIN_PERMISSION_BY_KEY.get(change.permission)?.label ?? change.permission}: ${response.error}`);
      }
    }
    setSaving(false);
    setResult(
      refusals.length > 0
        ? `رفض الخادم حفظ الصلاحيات: ${refusals.join(' — ')}`
        : 'تم تحديث الصلاحيات خادمياً وأُضيف السجل إلى التدقيق.',
    );
    // القراءة بعد المحاولة تُظهر حالة الخادم الحقيقية، لا حالة التبديل المحلية.
    setLoading(true);
    const refreshed = await consoleAdminAccounts();
    if (refreshed.ok) {
      setAccounts(refreshed.data);
      const same = refreshed.data.find((account) => account.userId === selected.userId);
      if (same) {
        setSelected(same);
        setDraft(
          same.permissions.filter((permission): permission is AdminPermissionKey =>
            ADMIN_PERMISSION_BY_KEY.has(permission as AdminPermissionKey),
          ),
        );
      }
    } else {
      setAccounts(null);
      setError(refreshed.error);
    }
    setLoading(false);
  }, [draft, selected]);

  return (
    <div className="aani-console-section">
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث في الحسابات الإدارية"
        ariaLabel="بحث الحسابات الإدارية"
      />

      <div className="aani-console-pagination">
        <span className="aani-console-pagination__label">
          {accounts ? `${new Intl.NumberFormat('ar').format(filtered.length)} حساب معتمد` : 'جارٍ تحميل الحسابات…'}
        </span>
        <ConsoleButton variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
      </div>

      {error ? <Notice tone="strong">تعذّر تحميل الحسابات الإدارية: {error}</Notice> : null}
      {loading && !accounts ? <LoadingLine text="جارٍ تحميل الحسابات الإدارية…" /> : null}
      {!loading && filtered.length === 0 && !error ? (
        <EmptyState>لا حسابات مطابقة. القائمة تأتي من جدول الحسابات المعتمدة وحده.</EmptyState>
      ) : null}

      {filtered.length > 0 ? (
        <ul className="aani-console-rowlist">
          {filtered.map((account) => (
            <li key={account.userId}>
              <button type="button" className="aani-console-row" onClick={() => openAccount(account)}>
                <ConsoleAvatar url={account.avatarUrl} />
                <div className="aani-console-row__main">
                  <span className="aani-console-row__name">
                    {displayName(account.fullName, account.username)}
                  </span>
                  <span className="aani-console-row__meta">{displayUsername(account.username)}</span>
                  <span className="aani-console-row__meta">
                    {new Intl.NumberFormat('ar').format(account.permissions.length)} صلاحية فعلية
                  </span>
                </div>
                <StatusPill>{capabilityLabel(account.capability)}</StatusPill>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <Notice>{DELEGATION_DISABLED_REASON}</Notice>

      <ConsoleSheet
        open={selected !== null}
        title={selected ? displayName(selected.fullName, selected.username) : 'الصلاحيات'}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <>
            <Notice>
              {capabilityLabel(selected.capability)} — الصلاحيات المعروضة هي ما يعيده الخادم
              (`_aani_admin_default_permissions`). لا تُضاف صلاحيات مالية إلى حساب إداري، ولا صلاحيات
              مجتمعية إلى حساب مالي.
            </Notice>

            {ROLE_PERMISSION_GROUPS.map((group) => {
              const enabled = groupEnabled(group, draft);
              return (
                <div key={group.id} className="aani-console-permission">
                  <div className="aani-console-permission__main">
                    <span className="aani-console-permission__label">{group.label}</span>
                    <span className="aani-console-permission__description">{group.description}</span>
                    <span className="aani-console-permission__description">
                      {enabled ? 'ممنوحة' : 'غير ممنوحة'} —{' '}
                      {group.permissions
                        .map((permission) => ADMIN_PERMISSION_BY_KEY.get(permission)?.key ?? permission)
                        .join(', ')}
                    </span>
                  </div>
                  <Toggle
                    checked={enabled}
                    label={group.label}
                    disabled={saving}
                    onChange={(next) => toggleGroup(group.permissions, next)}
                  />
                </div>
              );
            })}

            <Notice>سبب التعديل المحفوظ في السجل: {SAVE_REASON}.</Notice>

            <ConsoleButton block disabled={saving} onClick={() => void submit()}>
              حفظ الصلاحيات
            </ConsoleButton>

            {result ? <ResultLine>{result}</ResultLine> : null}

            <Notice>
              لا تغيير في نطاق الحساب الأساسي ولا إضافة دور رابع. المالية لا تُفوّض، وإدارة الأدوار
              لا تُفوّض، ولا يمنح المفوّض نفسه صلاحية.
            </Notice>
          </>
        ) : null}
      </ConsoleSheet>
    </div>
  );
}
