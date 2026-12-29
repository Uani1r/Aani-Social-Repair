import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { consoleListUsers } from '../../services/console';
import { consoleHideFollowLists, consoleUnhideFollowLists, consoleFollowListHiddenStatus } from '../../services/console';
import { displayName, displayUsername } from '../../console/format';
import { ConsoleAvatar, ConsoleButton, ConsoleInput, EmptyState, LoadingLine, Notice, ResultLine, SearchField, StatusPill, useServerAction } from './ui';

interface RowState {
  id: string;
  username: string | null;
  full_name: string | null;
  display_name?: string | null;
  avatar_url: string | null;
  hidden: boolean | null;
  loadingStatus: boolean;
}

export default function HideFollowListsSection() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<RowState[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inFlight, setInFlight] = useState<string | null>(null);
  const action = useServerAction();

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await consoleListUsers(query, 20, 0);
    if (!result.ok) {
      setRows([]);
      setError(result.error);
      setLoading(false);
      return;
    }
    const baseRows: RowState[] = (result.data.rows || []).map((row: any) => ({
      id: row.id,
      username: row.username ?? null,
      full_name: row.full_name ?? null,
      display_name: row.display_name ?? null,
      avatar_url: row.avatar_url ?? null,
      hidden: null,
      loadingStatus: true,
    }));
    setRows(baseRows);
    // قراءة حالة الإخفاء لكل حساب (خادمية)
    await Promise.all(baseRows.map(async (r) => {
      const status = await consoleFollowListHiddenStatus(r.id);
      setRows((current) => current.map((x) => x.id === r.id ? { ...x, hidden: status.ok ? status.data : null, loadingStatus: false } : x));
    }));
    setLoading(false);
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = useCallback(async (row: RowState) => {
    if (inFlight) return;
    setInFlight(row.id);
    action.reset();
    const isHidden = row.hidden === true;
    const ok = await action.run(
      () => isHidden ? consoleUnhideFollowLists(row.id) : consoleHideFollowLists(row.id),
      isHidden ? 'أُلغي إخفاء المتابعين، والعملية مسجّلة في سجل التدقيق.' : 'أُخفيت قوائم المتابعين، والعملية مسجّلة في سجل التدقيق.',
    );
    if (ok) {
      setRows((current) => current.map((x) => x.id === row.id ? { ...x, hidden: !isHidden } : x));
    }
    setInFlight(null);
  }, [action, inFlight]);

  return (
    <div className="aani-console-section">
      <h2 className="aani-console-section__title">إخفاء المتابعين</h2>
      <SearchField value={search} onChange={setSearch} placeholder="بحث بالاسم أو اسم المستخدم أو اسم العرض" ariaLabel="بحث الحسابات" />
      <div className="aani-console-pagination">
        <ConsoleButton variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" />
          تحديث
        </ConsoleButton>
      </div>
      {error ? <Notice tone="strong">تعذّر تحميل الحسابات: {error}</Notice> : null}
      {loading && rows.length === 0 ? <LoadingLine text="جارٍ تحميل الحسابات…" /> : null}
      {!loading && rows.length === 0 && !error ? <EmptyState>لا حسابات مطابقة.</EmptyState> : null}
      {rows.length > 0 ? (
        <ul className="aani-console-rowlist">
          {rows.map((row) => (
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
                  disabled={loading || inFlight === row.id || row.loadingStatus}
                  onClick={() => void toggle(row)}
                >
                  {row.hidden === true ? 'إلغاء إخفاء المتابعين' : 'إخفاء متابعين'}
                </ConsoleButton>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {action.message ? <ResultLine>{action.message}</ResultLine> : null}
      <Notice>البحث والتنفيذ خادميان بصلاحية admin.users.manage، ويُسجَّلان في سجل التدقيق.</Notice>
    </div>
  );
}
