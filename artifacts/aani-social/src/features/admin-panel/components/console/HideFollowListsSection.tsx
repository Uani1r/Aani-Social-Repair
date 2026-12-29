import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { consoleSearchFollowListAccounts, consoleHideFollowLists, consoleUnhideFollowLists } from '../../services/console';
import type { ConsoleFollowListAccount } from '../../services/console';
import { displayName, displayUsername } from '../../console/format';
import { ConsoleAvatar, ConsoleButton, EmptyState, LoadingLine, Notice, ResultLine, SearchField, StatusPill } from './ui';

interface RowState {
  id: string;
  username: string | null;
  full_name: string | null;
  display_name: string | null;
  avatar_url: string | null;
  /**
   * حالة الإخفاء كما أثبتها الخادم. null = لم تثبت بعد (لا تُعرض حالة افتراضية،
   * ولا يُرسل إجراء حتى تصبح Boolean صريحاً).
   */
  hidden: boolean | null;
}

export default function HideFollowListsSection() {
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
  // مجموعة الطلبات الجارية للحساب نفسه: الفحص متزامن (لا يعتمد على حالة React)
  // فلا يُرسل طلبان لنفس الحساب ولو نُقر مرتين قبل إعادة الرسم.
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
    // كل بحث يزيد التسلسل: نتيجة بحث قديم لا تستبدل نتيجة أحدث.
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
    // لا تُعرض صفوف بحث سابق أثناء جلب النتيجة الجديدة (لا حساب خارج النتيجة الحالية).
    setRows([]);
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
      hidden: typeof row.is_hidden === 'boolean' ? row.is_hidden : null,
    }));
    setRows(baseRows);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(query);
  }, [query, load]);

  const toggle = useCallback(async (row: RowState) => {
    // لا طلبان متزامنان للحساب نفسه.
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
      ? await consoleUnhideFollowLists(row.id)
      : await consoleHideFollowLists(row.id);
    markInFlight(row.id, false);
    // انتهى المكوّن أثناء الطلب: لا حالة React بعد unmount.
    if (!mountedRef.current) return;
    // بدأ بحث أحدث: النتيجة تخص نتيجة بحث قديمة فلا تُطبَّق على الصفوف الحالية.
    if (seq !== requestSeqRef.current) return;
    if (!result.ok) {
      // فشل hide/unhide: لا تغيير في الحالة المحلية.
      setResultMessage(`رفض الخادم: ${result.error}`);
      return;
    }
    const verifiedHidden = result.data.hidden;
    // لا نجاح ولا تغيير حالة إلا بحالة Boolean أثبتها الخادم.
    if (verifiedHidden !== true && verifiedHidden !== false) {
      setResultMessage('لم يثبت الخادم نتيجة العملية.');
      return;
    }
    setRows(current =>
      current.map(x => (x.id === row.id ? { ...x, hidden: verifiedHidden } : x)),
    );
    setResultMessage(
      verifiedHidden
        ? 'أُخفيت قوائم المتابعين، والعملية مسجّلة في سجل التدقيق.'
        : 'أُلغي إخفاء المتابعين، والعملية مسجّلة في سجل التدقيق.',
    );
  }, [markInFlight]);

  const showPrompt = !hasSearched && !loading && rows.length === 0 && !error;

  return (
    <div className="aani-console-section">
      <h2 className="aani-console-section__title">إخفاء المتابعين</h2>
      <SearchField value={search} onChange={setSearch} placeholder="بحث بالاسم أو اسم المستخدم أو اسم العرض" ariaLabel="بحث الحسابات" />
      {showPrompt ? <Notice>أدخل اسماً أو يوزرّاً للبحث.</Notice> : null}
      <div className="aani-console-pagination">
        <ConsoleButton
          variant="ghost"
          disabled={loading || !query}
          onClick={() => {
            // «تحديث» يعيد قراءة الحالة من الخادم (لا من حالة محلية).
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
                <div className="aani-console-row" data-testid={`hide-follow-row-${row.id}`}>
                  <ConsoleAvatar url={row.avatar_url} />
                  <div className="aani-console-row__main">
                    <span className="aani-console-row__name">{displayName(row.full_name ?? row.display_name ?? null, row.username)}</span>
                    <span className="aani-console-row__meta">{displayUsername(row.username)}</span>
                  </div>
                  {row.hidden === true ? <StatusPill>مخفية</StatusPill> : null}
                  <ConsoleButton
                    variant={row.hidden === true ? 'ghost' : 'primary'}
                    disabled={loading || busy || !known}
                    onClick={() => void toggle(row)}
                  >
                    {row.hidden === true
                      ? 'إلغاء إخفاء المتابعين'
                      : known
                        ? 'إخفاء متابعين'
                        : 'الحالة غير مؤكدة'}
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
