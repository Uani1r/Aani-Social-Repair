import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { consoleSearchFollowListAccounts, consoleHideFollowLists, consoleUnhideFollowLists } from '../../services/console';
import type { ConsoleFollowListAccount } from '../../services/console';
import { displayName, displayUsername } from '../../console/format';
import { ConsoleAvatar, ConsoleButton, ConsoleInput, EmptyState, LoadingLine, Notice, ResultLine, SearchField, StatusPill } from './ui';

interface RowState {
  id: string;
  username: string | null;
  full_name: string | null;
  display_name: string | null;
  avatar_url: string | null;
  hidden: boolean | null;
}

export default function HideFollowListsSection() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<RowState[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inFlight, setInFlight] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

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

  const load = useCallback(async (searchText: string) => {
    const seq = ++requestSeqRef.current;
    if (!searchText) {
      setRows([]);
      setError(null);
      setHasSearched(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setHasSearched(true);
    const result = await consoleSearchFollowListAccounts(searchText, 20);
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
      hidden: row.is_hidden,
    }));
    setRows(baseRows);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(query);
  }, [query, load]);

  const toggle = useCallback(async (row: RowState) => {
    if (inFlight) return;
    if (row.hidden !== true && row.hidden !== false) {
      setError('حالة الإخفاء غير صالحة؛ لا يمكن تنفيذ العملية.');
      return;
    }
    setInFlight(row.id);
    setResultMessage(null);
    const isHidden = row.hidden === true;
    const result = isHidden
      ? await consoleUnhideFollowLists(row.id)
      : await consoleHideFollowLists(row.id);
    if (!result.ok) {
      setResultMessage(`رفض الخادم: ${result.error}`);
      setInFlight(null);
      return;
    }
    const newHidden = result.data.hidden;
    setRows(current =>
      current.map(x => (x.id === row.id ? { ...x, hidden: newHidden } : x)),
    );
    setResultMessage(
      newHidden
        ? 'أُخفيت قوائم المتابعين، والعملية مسجّلة في سجل التدقيق.'
        : 'أُلغي إخفاء المتابعين، والعملية مسجّلة في سجل التدقيق.',
    );
    setInFlight(null);
  }, [inFlight]);

  const showPrompt = !hasSearched && !loading && rows.length === 0 && !error;

  return (
    <div className="aani-console-section">
      <h2 className="aani-console-section__title">إخفاء المتابعين</h2>
      <SearchField value={search} onChange={setSearch} placeholder="بحث بالاسم أو اسم المستخدم أو اسم العرض" ariaLabel="بحث الحسابات" />
      {showPrompt ? <Notice>أدخل اسماً أو يوزرّاً للبحث.</Notice> : null}
      <div className="aani-console-pagination">
        <ConsoleButton variant="ghost" disabled={loading || !query} onClick={() => void load(query)}>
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
            return (
              <li key={row.id}>
                <div className="aani-console-row">
                  <ConsoleAvatar url={row.avatar_url} />
                  <div className="aani-console-row__main">
                    <span className="aani-console-row__name">{displayName(row.full_name ?? row.display_name ?? null, row.username)}</span>
                    <span className="aani-console-row__meta">{displayUsername(row.username)}</span>
                  </div>
                  {row.hidden === true ? <StatusPill>مخفية</StatusPill> : null}
                  <ConsoleButton
                    variant={row.hidden === true ? 'ghost' : 'primary'}
                    disabled={loading || inFlight === row.id || !known}
                    onClick={() => void toggle(row)}
                  >
                    {row.hidden === true ? 'إلغاء إخفاء المتابعين' : 'إخفاء متابعين'}
                  </ConsoleButton>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {resultMessage ? <ResultLine>{resultMessage}</ResultLine> : null}
      <Notice>البحث والتنفيذ خادميان بصلاحية admin.users.manage، ويُسجَّلان في سجل التدقيق.</Notice>
    </div>
  );
}
