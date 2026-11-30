/**
 * بيانات وصفيّة اختبار قسم الحسابات (Playwright) — لا شبكة ولا Supabase.
 *
 * نفس الدالة `aani_admin_list_users` تُحاكى هنا بمنطق مطابق للموجودة في الترحيل
 * 20271203000000: بحث بالاسم واسم المستخدم والبريد، تصفية، ترتيب، وحدود صفحة
 * 1..50 مع total على كل النتائج لا على الصفحة. يستوردها الـharness في المتصفح
 * ويستوردها الاختبار في Node، فيُقارَن ما تعرضه الواجهة بما يعيده «الخادم».
 */

export interface AdminAccountsFixtureRow {
  id: string;
  username: string;
  full_name: string;
  avatar_url: string | null;
  city: string;
  email: string;
  is_deactivated: boolean;
  is_verified: boolean;
  created_at: string;
  suspended: boolean;
}

export const ADMIN_ACCOUNTS_PAGE_SIZE = 20;

export type AdminAccountsFilter = 'all' | 'verified' | 'unverified' | 'suspended' | 'deactivated';
export type AdminAccountsSort = 'newest' | 'oldest' | 'name';

export interface AdminAccountsQuery {
  search?: string | null;
  filter?: AdminAccountsFilter | null;
  sort?: AdminAccountsSort | null;
  limit?: number | null;
  offset?: number | null;
}

export interface AdminAccountsPage {
  total: number;
  limit: number;
  offset: number;
  filter: AdminAccountsFilter;
  sort: AdminAccountsSort;
  rows: AdminAccountsFixtureRow[];
}

/**
 * 25 حساباً: 21 موثّقاً (الصفحة 2 في تصفية «موثّق» فيها صف واحد)، وواحد
 * موقوف إدارياً، واثنان معطّلان ذاتياً، والبقية غير موثّقة. الأسماء تختلف عن
 * ترتيب الإنشاء حتى يظهر أثر الترتيب فعلاً.
 */
export function createAdminAccountsFixture(): AdminAccountsFixtureRow[] {
  return Array.from({ length: 25 }, (_, index) => {
    const n = index + 1;
    const pad = String(n).padStart(2, '0');
    return {
      id: `a0000000-0000-4000-8000-0000000000${pad}`,
      username: `user_${pad}`,
      full_name: n % 2 === 0 ? `Item ${pad}` : `Account ${pad}`,
      avatar_url: null,
      city: n % 5 === 0 ? 'بغداد' : 'البصرة',
      email: `account.${pad}@example.com`,
      is_deactivated: n > 23,
      is_verified: n <= 21,
      created_at: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(),
      suspended: n === 3,
    };
  });
}

/** نفس مفتاح ترتيب الاسم في الخادم: full_name ثم username. */
export function adminAccountsNameKey(row: AdminAccountsFixtureRow): string {
  return (row.full_name || '').trim() || row.username || '';
}

/** تطبيع وسائط الاستدعاء كما يفعل الخادم (حدود 1..50، إزاحة ≥ 0). */
export function adminAccountsQuery(query: AdminAccountsQuery): {
  limit: number;
  offset: number;
  search: string;
  filter: AdminAccountsFilter;
  sort: AdminAccountsSort;
} {
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? ADMIN_ACCOUNTS_PAGE_SIZE), 1), 50);
  const offset = Math.max(Math.trunc(query.offset ?? 0), 0);
  const search = (query.search ?? '').trim().toLowerCase();
  const filter = (query.filter ?? 'all') as AdminAccountsFilter;
  const sort = (query.sort ?? 'newest') as AdminAccountsSort;
  return { limit, offset, search, filter, sort };
}

/** يحاكي `aani_admin_list_users` على الصفوف المعطاة. */
export function adminAccountsPage(
  rows: AdminAccountsFixtureRow[],
  query: AdminAccountsQuery = {},
): AdminAccountsPage {
  const { limit, offset, search, filter, sort } = adminAccountsQuery(query);

  const matched = rows.filter((row) => {
    if (!search) return true;
    return [row.username, row.full_name, row.email]
      .join(' ')
      .toLowerCase()
      .includes(search);
  });

  const filtered = matched.filter((row) => {
    if (filter === 'verified') return row.is_verified;
    if (filter === 'unverified') return !row.is_verified;
    if (filter === 'suspended') return row.suspended;
    if (filter === 'deactivated') return row.is_deactivated;
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sort === 'name') {
      const left = adminAccountsNameKey(a);
      const right = adminAccountsNameKey(b);
      if (left < right) return -1;
      if (left > right) return 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    }
    if (sort === 'oldest') {
      const byDate = a.created_at.localeCompare(b.created_at);
      return byDate !== 0 ? byDate : a.id < b.id ? -1 : 1;
    }
    const byDate = b.created_at.localeCompare(a.created_at);
    return byDate !== 0 ? byDate : a.id < b.id ? -1 : 1;
  });

  return {
    total: filtered.length,
    limit,
    offset,
    filter,
    sort,
    rows: sorted.slice(offset, offset + limit),
  };
}
