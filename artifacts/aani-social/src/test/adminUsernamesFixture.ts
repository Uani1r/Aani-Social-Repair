/**
 * «خادم» محاكى لاختبار المتصفح في قسم «اليوزرات» — بلا Supabase ولا شبكة.
 *
 * يحاكي عقد RPC نفسه (aani_admin_premium_usernames، aani_admin_search_username_owners،
 * aani_admin_reserve_username، aani_admin_grant_premium_username) في الذاكرة،
 * فتتغيّر حالة القائمة بعد كل حجز أو منح كما يغيّرها الخادم الحقيقي.
 *
 * ملاحظة: هذه قائمة الأسماء المميزة الـ36 (المعروضة في اللوحة) في محاكي اختبار
 * وحدها. قوائم الحماية المخفية (A/B/C) لا يعرفها العميل ولا تظهر هنا.
 */

export const PREMIUM_USERNAMES: ReadonlyArray<string> = Object.freeze([
  'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm',
  'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
]);

export interface PremiumRowState {
  username: string;
  ownerUsername: string | null;
}

export interface UsernamesServerState {
  premium: PremiumRowState[];
  accounts: string[];
  /** الحجوزات اليدوية: لا تظهر في قائمة الـ36 (المخصصة للأسماء المميزة وحدها). */
  hiddenReserved: Set<string>;
}

const USERNAME_PATTERN = /^[a-z0-9_.]{1,32}$/;

function normalize(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^@+/, '').trim().toLowerCase();
}

/** حالة الخادم الابتدائية: 36 اسماً، و' a' ممنوح لحسابه، والبقية متاحة. */
export function createUsernamesServerState(): UsernamesServerState {
  return {
    premium: PREMIUM_USERNAMES.map((username) => ({
      username,
      ownerUsername: username === 'a' ? 'a' : null,
    })),
    accounts: ['a', 'adminuser', 'target_one', 'target_two', 'fresh.name'],
    hiddenReserved: new Set<string>(),
  };
}

export function premiumListPayload(state: UsernamesServerState) {
  const rows = state.premium.map((row) => ({
    username: row.username,
    granted: row.ownerUsername !== null,
    ownerUsername: row.ownerUsername,
  }));
  const granted = rows.filter((row) => row.granted).length;
  return {
    data: {
      ok: true,
      total: rows.length,
      granted,
      available: rows.length - granted,
      rows,
    },
    error: null,
  };
}

export function searchPayload(state: UsernamesServerState, rawQuery: unknown, rawLimit: unknown) {
  const query = normalize(rawQuery);
  const limit = Math.min(Math.max(Number(rawLimit ?? 10) || 10, 1), 20);
  if (!query) return { data: { ok: true, rows: [] }, error: null };
  const rows = state.accounts
    .filter((username) => username.slice(0, query.length) === query)
    .sort()
    .slice(0, limit)
    .map((username) => ({ username }));
  return { data: { ok: true, rows }, error: null };
}

export function reservePayload(state: UsernamesServerState, rawName: unknown) {
  if (typeof rawName !== 'string' || rawName.trim() === '') {
    return { data: { ok: false, error: 'أدخل اسم مستخدم.' }, error: null };
  }
  const name = normalize(rawName);
  if (!name || !USERNAME_PATTERN.test(name)) {
    return { data: { ok: false, error: 'اسم المستخدم غير صالح.' }, error: null };
  }
  if (PREMIUM_USERNAMES.includes(name)) {
    return { data: { ok: false, error: 'هذا الاسم من الأسماء المميزة.' }, error: null };
  }
  if (state.accounts.includes(name)) {
    return { data: { ok: false, error: 'اسم المستخدم هذا مستخدم بالفعل' }, error: null };
  }
  // الحجز اليدوي يُسجَّل في مجموعة الحجوزات؛ لا يعرضه محاكي القائمة (الـ36 وحدها).
  if (state.hiddenReserved.has(name)) {
    return { data: { ok: false, error: 'اسم المستخدم هذا مستخدم بالفعل' }, error: null };
  }
  state.hiddenReserved.add(name);
  return { data: { ok: true, username: name, state: 'reserved' }, error: null };
}

export function grantPayload(
  state: UsernamesServerState,
  rawName: unknown,
  rawTarget: unknown,
) {
  const name = normalize(rawName);
  const target = normalize(rawTarget);
  if (!PREMIUM_USERNAMES.includes(name)) {
    return { data: { ok: false, error: 'هذا الاسم ليس من الأسماء المميزة.' }, error: null };
  }
  if (!target || !state.accounts.includes(target)) {
    return { data: { ok: false, error: 'لا يوجد حساب بهذا اسم المستخدم.' }, error: null };
  }
  const row = state.premium.find((entry) => entry.username === name);
  if (!row) {
    return { data: { ok: false, error: 'لا يوجد حساب بهذا اسم المستخدم.' }, error: null };
  }
  if (row.ownerUsername === target) {
    return {
      data: {
        ok: true,
        username: name,
        targetUsername: target,
        previousUsername: target,
        changed: false,
      },
      error: null,
    };
  }
  if (row.ownerUsername !== null && row.ownerUsername !== target) {
    return { data: { ok: false, error: 'هذا الاسم المميز ممنوح لحساب آخر.' }, error: null };
  }
  const ownsAnother = state.premium.some(
    (entry) => entry.ownerUsername === target && entry.username !== name,
  );
  if (ownsAnother) {
    return { data: { ok: false, error: 'هذا الحساب يملك اسماً مميزاً آخر.' }, error: null };
  }
  row.ownerUsername = target;
  return {
    data: {
      ok: true,
      username: name,
      targetUsername: target,
      previousUsername: target,
      changed: true,
    },
    error: null,
  };
}
