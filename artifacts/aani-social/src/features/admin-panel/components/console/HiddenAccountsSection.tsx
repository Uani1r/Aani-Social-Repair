import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { consoleSearchHiddenAccounts, consoleHideAccount, consoleUnhideAccount } from '../../services/console';
import type { ConsoleFollowListAccount } from '../../services/console';
import { displayName, displayUsername } from '../../console/format';
import { ConsoleAvatar, ConsoleButton, EmptyState, LoadingLine, Notice, ResultLine, SearchField, StatusPill } from './ui';

/**
 * قسم «إخفاء الحسابات» — مستقل عن «إخفاء المتابعين» وعن التعطيل المؤقت.
 *
 * الإخفاء قرار إداري صريح: لا يُخفى أي حساب إلا بضغط الإداري، والحالة تُقرأ
 * من الخادم وحده (`aani_admin_search_hidden_accounts`)، ولا تتغيّر في الواجهة
 * إلا بحالة Boolean أثبتها الخادم بعد hide/unhide. كل الدوال محمية خادمياً
 * بصلاحية admin.users.manage.
 */

interface RowState {
  id: string;
  username: string | null;
  full_name: string | null;
  display_name: string | null;
  avatar_url: string | null;
  /** حالة الإخفاء كما أثبتها الخادم؛ null = غير مثبتة بعد. */
  hidden: boolean | null;
}

export default function HiddenAccountsSection() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<RowState[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inFlightIds, setInFlightIds] = useState<ReadonlySet<string>>(new Set());
  const [hasSearched, setHasSearched] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);
  // الطلبات الجارية للحساب نفسه: الفحص متزامن فلا يُرسل طلبان لنفس الحساب.
  const inFlightIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const markInFlight = useCallback((id: string, active: boolean) => {
    if (active) inFlightIdsRef.current.add(id);
    else inFlightIdsRef.current.delete(id);
    setInFlightIds(new Set(inFlightIdsRef.current));
  }, []);

  const load = useCallback(async (searchText: string) => {
    const seq = ++requestSeqRef.current;
    if (!searchText) {
      setRows([]);
      setError(null);
      setHasSearched(false);
      setLoading(false);
      setInFlightIds(new Set());
      inFlightIdsRef.current.clear();
      return;
    }
    setLoading(true);
    setError(null);
    setHasSearched(true);
    setRows([]);
    const result = await consoleSearchHiddenAccounts(searchText, 20);
    if (!mountedRef.current || seq !== requestSeqRef.current) return;
    if (!result.ok) {
      setRows([]);
      setError(result.error);
      setLoading(false);
      return;
    }
    const baseRows: RowState[] = result.data.map((row: ConsoleFollowListAccount) => ({
      id: row.id,
      username: row.username,
      full_name: row.full_name,
      display_name: row.display_name,
      avatar_url: row.avatar_url,
      hidden: typeof row.is_hidden === 'boolean' ? row.is_hidden : null,
    }));
    setRows(baseRows);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(query);
  }, [query, load]);

  const toggle = useCallback(async (row: RowState) => {
    if (inFlightIdsRef.current.has(row.id)) return;
    if (row.hidden !== true && row.hidden !== false) {
      setError('حالة الإخفاء غير مؤكدة من الخادم؛ لا يمكن تنفيذ العملية.');
      return;
    }
    const seq = requestSeqRef.current;
    const wasHidden = row.hidden === true;
    markInFlight(row.id, true);
    setResultMessage(null);
    setError(null);
    const result = wasHidden
      ? await consoleUnhideAccount(row.id)
      : await consoleHideAccount(row.id);
    markInFlight(row.id, false);
    if (!mountedRef.current) return;
    if (seq !== requestSeqRef.current) return;
    if (!result.ok) {
      // فشل hide/unhide: لا تغيير في الحالة المحلية.
      setResultMessage(`رفض الخادم: ${result.error}`);
      return;
    }
    const verifiedHidden = result.data.hidden;
    if (verifiedHidden !== true && verifiedHidden !== false) {
      setResultMessage('لم يثبت الخادم نتيجة العملية.');
      return;
    }
    setRows(current =>
      current.map(x => (x.id === row.id ? { ...x, hidden: verifiedHidden } : x)),
    );
    setResultMessage(
      verifiedHidden
        ? 'أُخفي الحساب عن بقية المستخدمين، والعملية مسجّلة في سجل التدقيق.'
        : 'أُلغي إخفاء الحساب وعاد الظهور وفق إعداداته، والعملية مسجّلة في سجل التدقيق.',
    );
  }, [markInFlight]);

  const showPrompt = !hasSearched && !loading && rows.length === 0 && !error;

  return (
    <div className="aani-console-section" data-testid="hidden-accounts-section">
      <h2 className="aani-console-section__title">إخفاء الحسابات</h2>
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="بحث بالاسم أو اسم المستخدم أو اسم العرض"
        ariaLabel="بحث الحسابات لإخفائها"
      />
      {showPrompt ? <Notice>أدخل اسماً أو يوزرّاً للبحث.</Notice> : null}
      <div className="aani-console-pagination">
        <ConsoleButton
          variant="ghost"
          disabled={loading || !query}
          testId="hidden-accounts-refresh"
          onClick={() => {
            // «تحديث» يعيد قراءة الحالة الفعلية من الخادم لا من حالة محلية.
            void load(query);
          }}
        >
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
      </div>
      {error ? <Notice tone="strong">تعذّر تحميل الحسابات: {error}</Notice> : null}
      {loading && rows.length === 0 ? <LoadingLine text="جارٍ تحميل الحسابات…" /> : null}
      {!loading && hasSearched && rows.length === 0 && !error ? <EmptyState>لا حسابات مطابقة.</EmptyState> : null}
      {rows.length > 0 ? (
        <ul className="aani-console-rowlist">
          {rows.map((row) => {
            const known = row.hidden === true || row.hidden === false;
            const busy = inFlightIds.has(row.id);
            return (
              <li key={row.id}>
                <div className="aani-console-row" data-testid={`hidden-account-row-${row.id}`}>
                  <ConsoleAvatar url={row.avatar_url} />
                  <div className="aani-console-row__main">
                    <span className="aani-console-row__name">{displayName(row.full_name ?? row.display_name ?? null, row.username)}</span>
                    <span className="aani-console-row__meta">{displayUsername(row.username)}</span>
                  </div>
                  {row.hidden === true ? <StatusPill>مخفي</StatusPill> : null}
                  <ConsoleButton
                    variant={row.hidden === true ? 'ghost' : 'primary'}
                    disabled={loading || busy || !known}
                    testId={`hidden-account-toggle-${row.id}`}
                    onClick={() => void toggle(row)}
                  >
                    {row.hidden === true
                      ? 'إلغاء الإخفاء'
                      : known
                        ? 'إخفاء'
                        : 'الحالة غير مؤكدة'}
                  </ConsoleButton>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {resultMessage ? <ResultLine>{resultMessage}</ResultLine> : null}
      <Notice>
        البحث والإخفاء وإلغاؤه خادمية بصلاحية admin.users.manage، ولا تُخفى الحسابات إلا بقرار إداري صريح.
      </Notice>
    </div>
  );
}
