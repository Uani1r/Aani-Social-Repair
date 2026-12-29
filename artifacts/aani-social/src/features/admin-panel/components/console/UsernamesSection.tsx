/**
 * قسم «اليوزرات» في لوحة الإدارة.
 *
 * يعرض الأسماء المميزة الـ36 وحدها كما يعيدها الخادم (`aani_admin_premium_usernames`)،
 * بترتيبها a-z ثم 0-9، مع عدّاداتها المستقلة، وصندوق «حجز يوزر جديد»، ونافذة منح
 * تبحث خادمياً بـusername الحالي فقط ثم تؤكّد قبل التنفيذ.
 *
 * ما لا يفعله هذا المكوّن عمداً:
 *   * لا يحفظ قوائم الحماية المخفية (A/B/C) ولا يعرضها — مصدرها الخادم وحده.
 *   * لا يقرأ `username_registry` ولا `username_registry_audit` مباشرة (لا REST).
 *   * لا يحدّد المالك ولا الصلاحية ولا حالة الاسم: كلها من استجابة الخادم.
 *   * لا يقرّر النجاح من نفسه: كل تغيير يعيد القراءة من الخادم.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  ConsoleButton,
  ConsoleInput,
  ConsoleModal,
  EmptyState,
  LoadingLine,
  Notice,
  ResultLine,
  SearchField,
  StatusPill,
} from './ui';
import {
  adminGrantPremiumUsername,
  adminPremiumUsernames,
  adminReserveUsername,
  adminSearchUsernameOwners,
  type AdminPremiumUsernames,
  type AdminUsernameOwnerRow,
} from '../../services/rpc';
import { normalizeUsernameInput } from '@/lib/usernameRules';

const TITLE = 'اليوزرات';
const DESCRIPTION = 'إدارة اليوزرات المحجوزة والمميزة ومنحها للمستخدمين.';

function formatCount(value: number | null): string {
  if (typeof value !== 'number') return '—';
  // أرقام لاتينية صريحة مع لغة عربية: عرض موحّد بين المتصفحات (Chromium/WebKit).
  return new Intl.NumberFormat('ar-u-nu-latn').format(value);
}

export default function UsernamesSection() {
  const [data, setData] = useState<AdminPremiumUsernames | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copyNote, setCopyNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await adminPremiumUsernames();
    if (result.ok) {
      setData(result.data);
      setLoadError(null);
    } else {
      setData(null);
      setLoadError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * نسخ الكود: نص محدود وآمن (العنوان والوصف والعدّادات فقط) — لا قوائم محمية،
   * ولا بيانات مستخدمين، ولا UUID ولا بريد، ولا أسرار، ولا منطق خادمي.
   */
  const copyCode = useCallback(async () => {
    setCopyNote(null);
    const summary = [
      TITLE,
      DESCRIPTION,
      `إجمالي الأسماء: ${data ? data.total : '—'}`,
      `الممنوحة: ${data ? data.granted : '—'}`,
      `المتاحة للمنح: ${data ? data.available : '—'}`,
    ].join('\n');
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!clipboard || typeof clipboard.writeText !== 'function') {
      setCopyNote('تعذّر النسخ على هذا الجهاز.');
      return;
    }
    try {
      await clipboard.writeText(summary);
      setCopyNote('تم نسخ ملخص القسم.');
    } catch {
      setCopyNote('تعذّر النسخ على هذا الجهاز.');
    }
  }, [data]);

  // ——— حجز يوزر جديد ———
  const [reserveInput, setReserveInput] = useState('');
  const [reserveBusy, setReserveBusy] = useState(false);
  const [reserveMessage, setReserveMessage] = useState<string | null>(null);
  const [reserveFailed, setReserveFailed] = useState(false);

  const submitReserve = useCallback(async () => {
    if (reserveBusy) return;
    setReserveBusy(true);
    setReserveMessage(null);
    setReserveFailed(false);
    const result = await adminReserveUsername(reserveInput);
    if (result.ok) {
      setReserveInput('');
      setReserveMessage(`تم حجز اليوزر @${result.data.username} بنجاح.`);
      await load();
    } else {
      setReserveFailed(true);
      setReserveMessage(`رفض الخادم: ${result.error}`);
    }
    setReserveBusy(false);
  }, [load, reserveBusy, reserveInput]);

  // ——— منح اسم مميز ———
  const [grantUsername, setGrantUsername] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [owners, setOwners] = useState<AdminUsernameOwnerRow[] | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedOwner, setSelectedOwner] = useState<string | null>(null);
  const [grantBusy, setGrantBusy] = useState(false);
  const [grantError, setGrantError] = useState<string | null>(null);
  const [sectionMessage, setSectionMessage] = useState<string | null>(null);
  const [sectionFailed, setSectionFailed] = useState(false);

  const closeGrant = useCallback(() => {
    if (grantBusy) return;
    setGrantUsername(null);
    setSearchTerm('');
    setOwners(null);
    setSearchError(null);
    setSelectedOwner(null);
    setGrantError(null);
  }, [grantBusy]);

  const openGrant = useCallback((username: string) => {
    setGrantUsername(username);
    setSearchTerm('');
    setOwners(null);
    setSearchError(null);
    setSelectedOwner(null);
    setGrantError(null);
    setSectionMessage(null);
    setSectionFailed(false);
  }, []);

  const runSearch = useCallback(async () => {
    if (searchBusy) return;
    const query = normalizeUsernameInput(searchTerm);
    setSearchError(null);
    setOwners(null);
    if (!query) {
      setSearchError('أدخل اسم المستخدم الحالي للبحث.');
      return;
    }
    setSearchBusy(true);
    const result = await adminSearchUsernameOwners(query);
    if (result.ok) {
      setOwners(result.data);
    } else {
      setSearchError(result.error);
    }
    setSearchBusy(false);
  }, [searchBusy, searchTerm]);

  const confirmGrant = useCallback(async () => {
    if (grantBusy || !grantUsername || !selectedOwner) return;
    setGrantBusy(true);
    setGrantError(null);
    const result = await adminGrantPremiumUsername({
      username: grantUsername,
      targetUsername: selectedOwner,
    });
    if (result.ok) {
      const target = result.data.targetUsername;
      setSectionFailed(false);
      setSectionMessage(
        result.data.changed
          ? `تم منح اليوزر @${result.data.username} للحساب @${target}.`
          : `اليوزر @${result.data.username} ممنوح للحساب @${target} بالفعل.`,
      );
      setGrantUsername(null);
      setSelectedOwner(null);
      await load();
    } else {
      setGrantError(result.error);
    }
    setGrantBusy(false);
  }, [grantBusy, grantUsername, load, selectedOwner]);

  const rows = data?.rows ?? [];

  return (
    <div className="aani-console-section aani-console-usernames" data-testid="usernames-section">
      <header className="aani-console-usernames__head">
        <div>
          <h2 className="aani-console-section-head__title">{TITLE}</h2>
          <p className="aani-console-notice">{DESCRIPTION}</p>
        </div>
        <ConsoleButton variant="secondary" testId="usernames-copy-code" onClick={() => void copyCode()}>
          نسخ الكود
        </ConsoleButton>
      </header>
      {copyNote ? <ResultLine>{copyNote}</ResultLine> : null}

      {loadError ? (
        <Notice tone="strong">تعذّر تحميل أسماء اليوزرات من الخادم: {loadError}</Notice>
      ) : null}
      {sectionMessage ? (
        <p className="aani-console-result" data-testid="usernames-section-message" data-failed={sectionFailed ? '1' : '0'}>
          {sectionMessage}
        </p>
      ) : null}

      {loading && !data ? (
        <LoadingLine />
      ) : (
        <>
          {/* العدّادات المستقلة للأسماء المميزة الـ36 (لا تخلط مع الحجوزات اليدوية). */}
          <div className="aani-console-grid" data-testid="usernames-counters">
            <div className="aani-console-stat">
              <span className="aani-console-stat__label">إجمالي الأسماء</span>
              <span className="aani-console-stat__value" data-testid="usernames-total">
                {formatCount(data?.total ?? null)}
              </span>
            </div>
            <div className="aani-console-stat">
              <span className="aani-console-stat__label">الممنوحة</span>
              <span className="aani-console-stat__value" data-testid="usernames-granted">
                {formatCount(data?.granted ?? null)}
              </span>
            </div>
            <div className="aani-console-stat">
              <span className="aani-console-stat__label">المتاحة للمنح</span>
              <span className="aani-console-stat__value" data-testid="usernames-available">
                {formatCount(data?.available ?? null)}
              </span>
            </div>
          </div>

          {/* صندوق حجز يوزر جديد — أعلى قائمة الأسماء الـ36. */}
          <section className="aani-console-card aani-console-usernames__reserve" data-testid="usernames-reserve">
            <h3 className="aani-console-card__title">حجز يوزر جديد</h3>
            <p className="aani-console-notice">
              أضف يوزراً جديداً لحجزه ومنع المستخدمين من استخدامه مستقبلاً.
            </p>
            <div className="aani-console-usernames__reserve-row">
              <div className="aani-console-usernames__field">
                <span className="aani-console-usernames__at" aria-hidden="true">@</span>
                <ConsoleInput
                  value={reserveInput}
                  onChange={(value) => {
                    setReserveInput(value);
                    setReserveMessage(null);
                    setReserveFailed(false);
                  }}
                  placeholder="اسم المستخدم"
                  ltr
                  ariaLabel="اسم المستخدم المراد حجزه"
                />
              </div>
              <button
                type="button"
                className="aani-console-button aani-console-usernames__reserve-button"
                data-testid="usernames-reserve-submit"
                disabled={reserveBusy}
                onClick={() => void submitReserve()}
              >
                {reserveBusy ? 'جارٍ الحجز…' : 'حجز اليوزر'}
              </button>
            </div>
            {reserveMessage ? (
              <p
                className="aani-console-result"
                data-testid="usernames-reserve-message"
                data-failed={reserveFailed ? '1' : '0'}
              >
                {reserveMessage}
              </p>
            ) : null}
          </section>

          {/* قائمة الأسماء الـ36 الرأسية بالترتيب المحدد — من الخادم وحده. */}
          {rows.length === 0 ? (
            <EmptyState>لا توجد أسماء مميزة معروضة الآن.</EmptyState>
          ) : (
            <ul className="aani-console-rowlist" data-testid="usernames-list">
              {rows.map((row) => (
                <li key={row.username} className="aani-console-row" data-testid="usernames-row">
                  <div className="aani-console-usernames__name">
                    <span className="aani-console-row__name" data-testid="usernames-row-username">
                      @{row.username}
                    </span>
                    {row.granted && row.ownerUsername ? (
                      <span className="aani-console-row__meta" data-testid="usernames-row-owner">
                        المالك الحالي: @{row.ownerUsername}
                      </span>
                    ) : null}
                  </div>
                  <div className="aani-console-usernames__action">
                    {row.granted ? (
                      <StatusPill>
                        <span data-testid="usernames-row-granted">اليوزر ممنوح</span>
                      </StatusPill>
                    ) : (
                      <button
                        type="button"
                        className="aani-console-button aani-console-usernames__grant-button"
                        data-testid={`usernames-grant-${row.username}`}
                        onClick={() => openGrant(row.username)}
                      >
                        منح
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <Notice>
            القائمة من الخادم وحده: 36 اسماً مميزاً مرتبة a-z ثم 0-9، والعدّادات مستقلة عن الحجوزات
            اليدوية. المنح والحجز يتحققان خادمياً (admin.users.manage) ويُسجَّلان في سجل التدقيق.
          </Notice>
        </>
      )}

      <ConsoleModal
        open={grantUsername !== null}
        title={grantUsername ? `منح اليوزر @${grantUsername}` : 'منح يوزر'}
        onClose={closeGrant}
      >
        {grantUsername && selectedOwner === null ? (
          <div className="aani-console-usernames__search">
            <p className="aani-console-notice">
              ابحث باسم المستخدم الحالي للحساب المستهدف، ثم اختره لتأكيد المنح.
            </p>
            <form
              className="aani-console-usernames__search-row"
              onSubmit={(event) => {
                event.preventDefault();
                void runSearch();
              }}
            >
              <SearchField
                value={searchTerm}
                onChange={(value) => {
                  setSearchTerm(value);
                  setSearchError(null);
                }}
                placeholder="اسم المستخدم الحالي"
                ariaLabel="بحث عن حساب باسم المستخدم"
              />
              <ConsoleButton
                variant="secondary"
                disabled={searchBusy}
                testId="usernames-search-submit"
                onClick={() => void runSearch()}
              >
                {searchBusy ? 'جارٍ البحث…' : 'بحث'}
              </ConsoleButton>
            </form>
            {searchError ? (
              <Notice tone="strong">{searchError}</Notice>
            ) : null}
            {owners !== null ? (
              owners.length === 0 ? (
                <EmptyState>لا حسابات مطابقة بهذا اسم المستخدم.</EmptyState>
              ) : (
                <ul className="aani-console-rowlist" data-testid="usernames-search-results">
                  {owners.map((owner) => (
                    <li key={owner.username}>
                      <button
                        type="button"
                        className="aani-console-row"
                        data-testid={`usernames-owner-${owner.username}`}
                        onClick={() => {
                          setSelectedOwner(owner.username);
                          setGrantError(null);
                        }}
                      >
                        <span className="aani-console-row__main">
                          <span className="aani-console-row__name">@{owner.username}</span>
                        </span>
                        <span className="aani-console-pill">اختيار</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : null}
          </div>
        ) : null}

        {grantUsername && selectedOwner !== null ? (
          <div className="aani-console-usernames__confirm">
            <p className="aani-console-result" data-testid="usernames-confirm-summary">
              سيُمنح اليوزر @{grantUsername} للحساب @{selectedOwner}.
            </p>
            {grantError ? (
              <Notice tone="strong">{grantError}</Notice>
            ) : null}
            <div className="aani-console-inline">
              <ConsoleButton
                variant="primary"
                disabled={grantBusy}
                testId="usernames-confirm-grant"
                onClick={() => void confirmGrant()}
              >
                {grantBusy ? 'جارٍ المنح…' : 'تأكيد المنح'}
              </ConsoleButton>
              <ConsoleButton
                variant="ghost"
                disabled={grantBusy}
                onClick={() => {
                  setSelectedOwner(null);
                  setGrantError(null);
                }}
              >
                رجوع
              </ConsoleButton>
            </div>
          </div>
        ) : null}
      </ConsoleModal>
    </div>
  );
}
