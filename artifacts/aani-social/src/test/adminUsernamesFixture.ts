/**
 * «خادم» محاكى لاختبار المتصفح في قسم «اليوزرات» — بلا Supabase ولا شبكة.
 *
 * يحاكي عقد RPC نفسه (aani_admin_premium_usernames، aani_admin_search_username_owners،
 * aani_admin_reserve_username، aani_admin_grant_premium_username) في الذاكرة،
 * فتتغيّر حالة القائمة بعد كل حجز أو منح كما يغيّرها الخادم الحقيقي:
 *   * الأسماء المميزة الـ36 أولاً بترتيبها a-z ثم 0-9 ولها kind='premium'.
 *   * الحجوزات الإدارية اليدوية بعدها بترتيب created_at ASC ولها kind='manual_reserved'.
 *   * total = 36 + الحجوزات اليدوية، وgranted/available للأسماء المميزة وحدها.
 *
 * ملاحظة: قائمة الـ36 في محاكي اختبار وحدها. قوائم الحماية المخفية (A/B/C)
 * لا يعرفها العميل ولا تظهر هنا.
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

export interface ManualReservedRowState {
  username: string;
  /** ترتيب الحجز: الأصغر أولاً، والأحدث في نهاية القائمة. */
  createdAtMs: number;
  /** المالك بعد منح الحجز اليدوي، أو null إن بقي غير ممنوح. */
  ownerUsername: string | null;
}

export interface UsernamesServerState {
  premium: PremiumRowState[];
  accounts: string[];
  /** الحجوزات الإدارية اليدوية المعروضة بعد الأسماء المميزة. */
  manualReserved: ManualReservedRowState[];
  nextCreatedAtMs: number;
}

const USERNAME_PATTERN = /^[a-z0-9_.]{1,32}$/;

function normalize(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^@+/, '').trim().toLowerCase();
}

/** حالة الخادم الابتدائية: 36 اسماً، و'a' ممنوح، وmhmd حجز يدوي قائم. */
export function createUsernamesServerState(): UsernamesServerState {
  return {
    premium: PREMIUM_USERNAMES.map((username) => ({
      username,
      ownerUsername: username === 'a' ? 'a' : null,
    })),
    accounts: ['a', 'adminuser', 'target_one', 'target_two', 'fresh.name'],
    manualReserved: [{ username: 'mhmd', createdAtMs: 1, ownerUsername: null }],
    nextCreatedAtMs: 2,
  };
}

export function premiumListPayload(state: UsernamesServerState) {
  const premiumRows = state.premium.map((row) => ({
    kind: 'premium' as const,
    username: row.username,
    granted: row.ownerUsername !== null,
    ownerUsername: row.ownerUsername,
  }));
  const manualRows = [...state.manualReserved]
    .sort((a, b) => a.createdAtMs - b.createdAtMs || a.username.localeCompare(b.username))
    .map((row) => (
      row.ownerUsername === null
        ? {
          kind: 'manual_reserved' as const,
          username: row.username,
          granted: false as const,
          ownerUsername: null,
        }
        : {
          kind: 'manual_reserved' as const,
          username: row.username,
          granted: true as const,
          ownerUsername: row.ownerUsername,
        }
    ));
  const granted = premiumRows.filter((row) => row.granted).length;
  const rows = [...premiumRows, ...manualRows];
  return {
    data: {
      ok: true,
      total: rows.length,
      granted,
      available: premiumRows.length - granted,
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
  if (state.manualReserved.some((row) => row.username === name)) {
    return { data: { ok: false, error: 'اسم المستخدم هذا مستخدم بالفعل' }, error: null };
  }
  // الحجز اليدوي يُضاف في نهاية القائمة بحسب وقت الحجز.
  state.manualReserved.push({ username: name, createdAtMs: state.nextCreatedAtMs, ownerUsername: null });
  state.nextCreatedAtMs += 1;
  return { data: { ok: true, username: name, state: 'reserved' }, error: null };
}

export function grantPayload(
  state: UsernamesServerState,
  rawName: unknown,
  rawTarget: unknown,
) {
  const name = normalize(rawName);
  const target = normalize(rawTarget);
  const isPremium = PREMIUM_USERNAMES.includes(name);
  const manualRow = state.manualReserved.find((entry) => entry.username === name);
  if (!isPremium && !manualRow) {
    return { data: { ok: false, error: 'هذا الاسم ليس من الأسماء المميزة ولا حجزاً إدارياً يدوياً معتمداً.' }, error: null };
  }
  if (!target || !state.accounts.includes(target)) {
    return { data: { ok: false, error: 'لا يوجد حساب بهذا اسم المستخدم.' }, error: null };
  }
  if (!isPremium) {
    if (manualRow?.ownerUsername === target) {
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
    if (manualRow && manualRow.ownerUsername !== null) {
      return { data: { ok: false, error: 'هذا الاسم المميز ممنوح لحساب آخر.' }, error: null };
    }
    const targetOwnsPremium = state.premium.some((entry) => entry.ownerUsername === target);
    if (targetOwnsPremium) {
      return { data: { ok: false, error: 'هذا الحساب يملك اسماً مميزاً آخر.' }, error: null };
    }
    if (manualRow) manualRow.ownerUsername = target;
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
