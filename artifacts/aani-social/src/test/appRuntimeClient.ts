/**
 * عميل Supabase وهمي في الذاكرة لاختبار تشغيل التطبيق في المتصفح.
 *
 * الغرض: تشغيل `App` الحقيقي (البوابة، Shell، الصفحات) بجلسة
 * محكومة داخل الاختبار، بلا أي شبكة وبلا أي سر أو مشروع Supabase. يُنشأ فقط
 * عندما تضع صفحة الاختبار `window.__aaniTestAuth`، وإلا بقي `supabaseStub`
 * على حاله (عميل غير مهيأ) لبقية اختبارات المتصفح.
 *
 * لا يُنفّذ هنا أي منطق خادم: كل الإجابات ثابتة ومحسوبة في الذاكرة:
 *   - `auth.getSession/getUser` → الجلسة الحالية (أو null بعد الخروج).
 *   - `auth.onAuthStateChange` → يُبلّغ عند تبديل الحساب أو تسجيل الخروج.
 *   - `from('profiles')` → صف الملف، أو خطأ عند `profileFails`.
 *   - بقية الجداول → قائمة فارغة، فلا تُظهر الصفحات محتوى وهمياً.
 *   - `rpc` → حالتان فقط معروفتان (التعطيل والتفضيلات وإكمال التسجيل)،
 *     وبقية الدوال null، فلا تُخترع بيانات.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type AppRuntimeAccountId = 'account-a' | 'account-b';

export type AppRuntimeConfig = {
  account: AppRuntimeAccountId;
  /** فشل قراءة صف الملف: يُختبر مسار profile_error بدل الانهيار. */
  profileFails: boolean;
  /** حساب جديد لم يكمل التسجيل: يُختبر مسار onboarding (بوابة الإكمال). */
  onboardingIncomplete?: boolean;
  /** حالة MFA: مطلوبة (aal1 مع عامل مؤكد → شاشة التحدي)، معلّقة (طلب لا يُحسم → بوابة تنتظر)، unavailable (فشل قراءة)، أو switch (الحساب A مسموح والحساب B معلّق). */
  mfaFixture?: 'required' | 'pending' | 'error' | 'switch';
  /** حالة التعطيل: حساب معلّق، أو تحقق معلّق (بوابة تنتظر)، أو فشل تحقق، أو تعطيل مؤكد ثم فشل/إلغاء في الطلبات التالية. */
  suspensionFixture?: 'suspended' | 'pending' | 'error' | 'suspended-then-fail' | 'suspended-then-clear';
  /** تفضيل خط الحساب في aani_my_preferences: يُختبر الافتراضي القديم والتفضيلات القديمة. */
  fontFixture?: 'alexandria' | 'cairo' | 'tajawal';
  /** هارنس حقول الملف الجديدة (يُفعَّل بمعطى الصفحة profileFields=1). */
  profileFieldsFixture?: boolean;
  /** فشل جلب رسائل المحادثة: يُختبر أنّ عطل التحميل لا يُسقط التطبيق. */
  failMessages: boolean;
  /** أسماء طويلة ومختلطة لمحادثات الرسائل: اختبار عرض الاسم الكامل. */
  namesFixture?: boolean;
  /** خمسة ريلز بمقاطع محلية لقياس انتقال الريلز (اختبار الأداء وحده). */
  reelsFixture?: boolean;
  /** إعدادات إعلان اختبارية بين الريلز (اختبار الإعلان وحده). */
  reelsAdsFixture?: boolean;
  /** قصص اختبارية لحسابين A/B (ظهور قصة B في شريط A وتحديثه الفوري). */
  storiesFixture?: boolean;
  /**
   * اختبار التشغيل البارد الحقيقي لجلسة Supabase: تُحفظ الجلسة في مخزن
   * localStorage المستمر (بنفس مفتاح Supabase) وتُستعاد منه بعد إغلاق الصفحة.
   */
  persistentSession?: boolean;
  /** في التشغيل البارد: تُقرأ الجلسة من التخزين فقط، بلا إنشاء من إعداد الصفحة. */
  restoreSessionFromStorageOnly?: boolean;
  /** يجعل استعلام profiles يمرّ بطلب شبكة حقيقي (probe) ليفشل فعلياً بلا اتصال. */
  offlineNetworkProbe?: boolean;
  /** يبدأ العميل بلا جلسة (زائر) مع إبقاء أدوات تبديل الحساب متاحة للاختبار. */
  signedOutInitially?: boolean;
  /** يستخدم عميل @supabase/supabase-js الحقيقي في auth.getSession (التشغيل البارد). */
  realSupabaseAuth?: boolean;
};

type Account = { id: string; email: string; username: string; fullName: string };

/**
 * أسماء اختبار عرض الاسم الكامل في الرسائل: عربية وإنجليزية ومختلطة وطويلة جداً.
 * تُستخدم فقط مع `namesFixture`، فلا تغيّر بيانات الاختبارات الأخرى.
 */
const NAMES_FIXTURE_CURRENT = {
  fullName: 'سارة عبد الرحمن محمد عبد الله الطويلة',
  username: 'account_a_long_name',
};
const NAMES_FIXTURE_CONTACTS = [
  { id: 'c0000000-0000-4000-8000-000000000001', username: 'long_ar', fullName: 'عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر', verified: true },
  { id: 'c0000000-0000-4000-8000-000000000002', username: 'maximilian', fullName: 'Maximilian Alexander Montgomery', verified: true },
  { id: 'c0000000-0000-4000-8000-000000000003', username: 'ali_2000', fullName: 'علي Ali محمد 2000', verified: false },
  { id: 'c0000000-0000-4000-8000-000000000004', username: 'fatima', fullName: 'فاطمة الزهراء', verified: true },
  {
    id: 'c0000000-0000-4000-8000-000000000005',
    username: 'extreme_long',
    // أقصى طول مسموح للاسم (نحو 94 محرفاً بلا مسافة) — الاسم يبقى سطراً واحداً.
    fullName: 'عبدالرحمنمحمدعبداللهالجبوريالأكبرالطويلجداًجداًعبدالرحمنمحمدعبداللهالجبوريالأكبرالطويلجداًجداً',
    verified: false,
  },
];

/** أسماء حالة `namesFixture`: يُستوردها اختبار عرض الاسم (Playwright) للمقارنة. */
export const NAMES_FIXTURE = {
  current: NAMES_FIXTURE_CURRENT,
  contacts: NAMES_FIXTURE_CONTACTS,
};

/** خمسة ريلز ثابتة لقياس أداء الانتقال بين الريلز (بلا شبكة: الفيديو محلي في الاختبار). */
export function reelsFixtureRows(ownerId: string): AnyRecord[] {
  return Array.from({ length: 5 }, (_, index) => {
    const id = `ree${String(index + 1).repeat(5)}-1111-4111-8111-111111111111`;
    const url = `https://media.test.invalid/reels/reel-${index + 1}.webm`;
    return {
      id,
      user_id: ownerId,
      content: `ريل تجريبي ${index + 1}`,
      media_url: url,
      media_urls: [url],
      type: 'reel',
      destination: 'reels',
      visibility: 'public',
      hide_likes: false,
      hide_comments: false,
      comment_privacy: 'public',
      display_order: index + 1,
      created_at: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString(),
    };
  });
}

const ACCOUNTS: Record<AppRuntimeAccountId, Account> = {
  'account-a': {
    id: 'a0000000-0000-4000-8000-00000000000a',
    email: 'account-a@example.test',
    username: 'account_a',
    fullName: 'Account A',
  },
  'account-b': {
    id: 'a0000000-0000-4000-8000-00000000000b',
    email: 'account-b@example.test',
    username: 'account_b',
    fullName: 'Account B',
  },
};

type AnyRecord = Record<string, any>;

/**
 * نتيجة استعلام وهمية. `count` يلزم استعلامات `{ count: 'exact' }` (عدّاد
 * الإشعارات في Shell): صفر صفوف تعني صفراً، لا قيمة مخترعة.
 */
type StubError = {
  message: string;
  code?: string;
};

type StubResult = {
  data: unknown;
  error: StubError | null;
  count?: number;
};

type AuthListener = (event: string, session: unknown) => void;

/** معطيات ثابتة لاستجابات RPC البديلة (لا شبكة ولا بيانات حقيقية). */
type RpcFixtures = {
  namesFixture: boolean;
  currentUserId: string;
  reelsAdsFixture: boolean;
  onboardingIncomplete: boolean;
  suspensionFixture?: 'suspended' | 'pending' | 'error' | 'suspended-then-fail' | 'suspended-then-clear';
  fontPreference: string;
};

export type AppRuntimeControl = {
  signIn: (account: AppRuntimeAccountId) => void;
  signOut: () => Promise<void>;
  getAccountId: () => string;
  /** يبثّ حدث postgres_changes محلياً لقنوات الجدول (اختبار Realtime بلا شبكة). */
  emitPostgresChange: (
    table: string,
    payload?: { eventType?: string; new?: AnyRecord; old?: AnyRecord },
  ) => void;
};

const SESSION_LIFETIME_SECONDS = 60 * 60 * 24 * 30;

function sessionFor(account: Account) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: SESSION_LIFETIME_SECONDS,
    expires_at: nowSeconds + SESSION_LIFETIME_SECONDS,
    user: {
      id: account.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: account.email,
      email_confirmed_at: '2026-01-01T00:00:00.000Z',
      phone: '',
      confirmed_at: '2026-01-01T00:00:00.000Z',
      last_sign_in_at: '2026-01-01T00:00:00.000Z',
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: { full_name: account.fullName, username: account.username },
      identities: [],
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
      is_anonymous: false,
    },
  };
}

function profileRowFor(account: Account) {
  // اسم مستخدم اختباري طويل (`__aaniProfileUsernameFixture`): يُستبدل اسم
  // الحساب في صف الملف وحده، فيُختبر قصّ الاسم الطويل داخل شريط الرأس.
  const fixtureUsername = typeof window !== 'undefined'
    ? (window as unknown as { __aaniProfileUsernameFixture?: unknown }).__aaniProfileUsernameFixture
    : undefined;
  return {
    id: account.id,
    username: typeof fixtureUsername === 'string'
      ? fixtureUsername
      : account.username,
    full_name: account.fullName,
    display_name: account.fullName,
    avatar_url: null,
    cover_url: null,
    cover_position_x: 50,
    cover_position_y: 50,
    bio: '',
    website: null,
    gender: null,
    is_private: false,
    is_nearby_visible: false,
    is_deactivated: false,
    is_verified: false,
    show_city: false,
    show_job: false,
    show_birth_date: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

/**
 * كل دوال PostgREST القابلة للتسلسل التي يستخدمها التطبيق فعلاً أثناء الإقلاع
 * وتحميل القشرة (ومنها `.not()` في عدّاد الإشعارات في Shell، و`.or()`،
 * و`.contains()`، و`.ilike()`، و`.neq()`، و`.limit()`). ناقص أي واحدة منها
 * يجعل الاستعلام يرمي `is not a function` داخل أثر الإقلاع فيظهر الحاجز العام.
 */
const CHAINABLE_QUERY_METHODS = [
  'select',
  'insert',
  'update',
  'upsert',
  'delete',
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'like',
  'ilike',
  'is',
  'in',
  'contains',
  'containedBy',
  'overlaps',
  'textSearch',
  'match',
  'not',
  'or',
  'filter',
  'order',
  'limit',
  'range',
  'abortSignal',
  'throwOnError',
  'returns',
  'overrideTypes',
  'csv',
  'geojson',
  'explain',
] as const;

/**
 * يسجّل تحديثات profiles في نافذة الاختبار (`__aaniProfileUpdates`): اختبار
 * الخطوط يثبت أن اختيار Alexandria المحلي لا يُرسل تحديثاً إلى الحساب، وأن
 * الخطوط المدعومة في قاعدة البيانات ترسل تحديثها.
 */
function trackProfileUpdate(builder: AnyRecord): AnyRecord {
  const originalUpdate = builder.update as (payload: unknown) => AnyRecord;
  builder.update = (payload: unknown) => {
    if (typeof window !== 'undefined') {
      const holder = window as unknown as { __aaniProfileUpdates?: unknown[] };
      if (!Array.isArray(holder.__aaniProfileUpdates)) holder.__aaniProfileUpdates = [];
      holder.__aaniProfileUpdates.push(payload);
    }
    return originalUpdate(payload);
  };
  return builder;
}

/**
 * عدّاد استعلامات للاختبار وحده (`__aaniRuntimeQueries`): يُثبت أن السحب
 * للتحديث أعاد الجلب فعلاً من الجداول المطلوبة — لا يُغيّر أي نتيجة.
 */
function recordRuntimeQuery(table: string): void {
  if (typeof window === 'undefined') return;
  const holder = window as unknown as { __aaniRuntimeQueries?: Record<string, number> };
  if (!holder.__aaniRuntimeQueries) holder.__aaniRuntimeQueries = {};
  holder.__aaniRuntimeQueries[table] = (holder.__aaniRuntimeQueries[table] ?? 0) + 1;
}

/**
 * فشل اختباري للاستعلام التالي على جدول بعينه (`__aaniFailNextQuery`): يُستخدم
 * مرة واحدة فقط لاختبار مسار الفشل (إخفاء المؤشر بعد فشل الجلب).
 */
function takeNextQueryFailure(table: string): StubError | null {
  if (typeof window === 'undefined') return null;
  const holder = window as unknown as { __aaniFailNextQuery?: string };
  if (holder.__aaniFailNextQuery !== table) return null;
  delete holder.__aaniFailNextQuery;
  return { message: 'test: query failed', code: 'PGRST301' };
}

/**
 * بيانات اختبار الرئيسية (`__aaniFeedFixture`): صفوف جدول posts للرئيسية، قابلة
 * للتغيير بين جلب وآخر لإثبات أن السحب للتحديث يجلب فعلاً ويطبّق النتيجة الجديدة
 * على القائمة المعروضة. لا تؤثر في أي جدول آخر ولا في أي اختبار لا يضبطها.
 */
function readFeedFixture(): AnyRecord[] | null {
  if (typeof window === 'undefined') return null;
  const holder = window as unknown as { __aaniFeedFixture?: unknown };
  if (!Array.isArray(holder.__aaniFeedFixture)) return null;
  return holder.__aaniFeedFixture as AnyRecord[];
}

/**
 * بيانات اختبار «الأشخاص القريبون» (`__aaniNearbyFixture`): موقع محفوظ حديث،
 * محافظة/قضاء، وقائمة أشخاص ثابتة. تُستخدم فقط عند ضبطها في نافذة الاختبار،
 * فلا تغيّر نتيجة أي اختبار آخر.
 */
type NearbyFixture = {
  location?: AnyRecord | null;
  governorates?: AnyRecord[];
  districts?: AnyRecord[];
  people?: AnyRecord[];
};

function readNearbyFixture(): NearbyFixture | null {
  if (typeof window === 'undefined') return null;
  const fixture = (window as unknown as { __aaniNearbyFixture?: unknown }).__aaniNearbyFixture;
  if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) return null;
  return fixture as NearbyFixture;
}

/**
 * بيانات اختبار «الاقتراحات» داخل Shell الحقيقي (بادئة `__aaniSuggestionsShellFixture`):
 * صفوف fixture تجريبية في الذاكرة تُعيدها دالة `aani_get_user_suggestions` البديلة،
 * وإشعارات/ملفات اختبارية لبقية التبويبات. هذا ليس اتصالاً بقاعدة الإنتاج ولا
 * تنفيذاً حقيقياً لدالة aani_get_user_suggestions في PostgreSQL.
 * لا تُفعّل إلا عند ضبطها، فلا تتغير نتيجة أي اختبار آخر.
 */
type SuggestionsShellFixture = {
  rows?: AnyRecord[];
  notifications?: AnyRecord[];
  profiles?: AnyRecord[];
  posts?: AnyRecord[];
  /**
   * هارنس اختبار الإشعارات وحده: يُبقي إشعارات الرسائل/المكالمات القديمة التي
   * تستبعدها القائمة العامة عمداً، لاختبار الرجوع من المحادثة والمكالمة.
   */
  notificationsIncludeLegacyTypes?: boolean;
};

function readSuggestionsShellFixture(): SuggestionsShellFixture | null {
  if (typeof window === 'undefined') return null;
  const fixture = (window as unknown as { __aaniSuggestionsShellFixture?: unknown }).__aaniSuggestionsShellFixture;
  if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) return null;
  return fixture as SuggestionsShellFixture;
}

/**
 * هارنس حقول الملف الجديدة (الهاتف/الموقع/الرقم التأسيسي) اختبار المتصفح وحده:
 * `window.__aaniProfileFieldsFixture = { profiles: { [id]: row }, readFails?: boolean }`.
 * يخزّن التحديثات في localStorage (مفتاح العوالم) فتبقى بعد إعادة التحميل،
 * ويتيح محاكاة فشل aani_public_profile عبر علم في localStorage أو في المعطى.
 */
type ProfileFieldsFixture = {
  profiles?: Record<string, AnyRecord>;
  readFails?: boolean;
};

const PROFILE_FIELDS_OVERRIDES_KEY = 'aani-profile-fields-overrides';
const PROFILE_FIELDS_FAIL_KEY = 'aani-profile-fields-fail-read';

function readProfileFieldsFixture(): ProfileFieldsFixture | null {
  if (typeof window === 'undefined') return null;
  const fixture = (window as unknown as { __aaniProfileFieldsFixture?: unknown }).__aaniProfileFieldsFixture;
  if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) return null;
  return fixture as ProfileFieldsFixture;
}

function readProfileFieldsOverrides(): Record<string, AnyRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const parsed = JSON.parse(window.localStorage.getItem(PROFILE_FIELDS_OVERRIDES_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeProfileFieldsOverrides(overrides: Record<string, AnyRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROFILE_FIELDS_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {
    // تعذر التخزين في الاختبار لا يُسقط الصفحة.
  }
}

type ProfileFieldsReadMode = 'ok' | 'error' | 'incomplete';

function profileFieldsReadMode(fixture: ProfileFieldsFixture): ProfileFieldsReadMode {
  if (fixture.readFails === true) return 'error';
  if (typeof window === 'undefined') return 'ok';
  try {
    const mode = window.localStorage.getItem(PROFILE_FIELDS_FAIL_KEY);
    if (mode === '1') return 'error';
    if (mode === 'incomplete') return 'incomplete';
    return 'ok';
  } catch {
    return 'ok';
  }
}

function mergedProfileFields(fixture: ProfileFieldsFixture): Record<string, AnyRecord> {
  const base = fixture.profiles ?? {};
  const overrides = readProfileFieldsOverrides();
  const merged: Record<string, AnyRecord> = {};
  for (const key of Object.keys(base)) {
    merged[key] = { ...base[key], ...(overrides[key] ?? {}) };
  }
  for (const key of Object.keys(overrides)) {
    if (!merged[key]) merged[key] = { ...overrides[key] };
  }
  return merged;
}

function profileFieldsTargetId(currentId: string, profiles: Record<string, AnyRecord>): string {
  if (typeof window === 'undefined') return currentId;
  const match = /^\/profile\/([^/?#]+)/.exec(window.location.pathname);
  if (match) {
    try {
      const decoded = decodeURIComponent(match[1]);
      if (profiles[decoded]) return decoded;
    } catch {
      // مسار غير مشفّر صالح: يبقى الحساب الحالي.
    }
  }
  return currentId;
}

// الحقول المشروطة لا تعود من استعلام profiles العام (PUBLIC_PROFILE_COLUMNS):
// مصدرها الوحيد aani_public_profile، فتُحذف من صف REST المحاكى.
const CONDITIONAL_ONLY_KEYS = new Set([
  'city', 'location', 'birth_date', 'job', 'website', 'phone_number', 'founder_number',
]);

function publicProfileRowFromFixture(raw: AnyRecord): AnyRecord {
  const row: AnyRecord = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!CONDITIONAL_ONLY_KEYS.has(key)) row[key] = value;
  }
  return row;
}

function profileFieldsFixtureBuilder(
  fixture: ProfileFieldsFixture,
  currentId: string,
): AnyRecord {
  const profiles = mergedProfileFields(fixture);
  const targetId = profileFieldsTargetId(currentId, profiles);
  const rawRow = profiles[targetId] ?? profileRowFor(currentAccountFromId(currentId)) ?? {};
  const publicRow = publicProfileRowFromFixture(rawRow);
  let updatedPayload: AnyRecord | null = null;

  const builder: AnyRecord = {};
  for (const method of CHAINABLE_QUERY_METHODS) builder[method] = () => builder;
  builder.select = () => builder;
  builder.eq = () => builder;
  builder.returns = () => builder;
  builder.update = (payload: AnyRecord) => {
    updatedPayload = payload && typeof payload === 'object' ? payload : {};
    const overrides = readProfileFieldsOverrides();
    overrides[targetId] = { ...(overrides[targetId] ?? {}), ...(updatedPayload as AnyRecord) };
    writeProfileFieldsOverrides(overrides);
    return builder;
  };
  const single = (): Promise<StubResult> => Promise.resolve({
    data: updatedPayload
      ? { ...publicRow, ...updatedPayload, id: targetId }
      : publicRow,
    error: null,
  });
  builder.single = single;
  builder.maybeSingle = single;
  const listResult = (): StubResult => ({
    data: [publicRow],
    error: null,
    count: 1,
  });
  builder.then = (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(listResult()).then(resolve, reject);
  builder.catch = (reject: (reason: unknown) => unknown) => Promise.resolve(listResult()).catch(reject);
  builder.finally = (run: () => void) => Promise.resolve(listResult()).finally(run);
  return builder;
}

function currentAccountFromId(currentId: string): Account {
  const match = Object.values(ACCOUNTS).find(account => account.id === currentId);
  if (match) return match;
  return { id: currentId, email: '', username: '', fullName: '' };
}

/**
 * هارنس اختبار الحظر: جداول في الذاكرة تُجيب استعلامات الشاشات الحقيقية
 * (الملف الشخصي، البحث، المحادثة، قائمة المحظورين) ودوال الحظر. لا شبكة.
 */
type BlockFixture = {
  path?: string;
  account?: AppRuntimeAccountId;
  profiles?: AnyRecord[];
  messages?: AnyRecord[];
  posts?: AnyRecord[];
  stories?: AnyRecord[];
  follows?: AnyRecord[];
  followRequests?: AnyRecord[];
  notifications?: AnyRecord[];
  inboxSummaries?: AnyRecord[];
  blockedIds?: string[];
  blockedList?: AnyRecord[];
  blocks?: AnyRecord[];
  blockStateByOther?: Record<string, string>;
  /** فشل RPC حالة الحظر (aani_get_block_state) لمحاكاة تعذر التحقق. */
  blockStateError?: boolean;
  /** حالة الاشتراك التي يُرجعها أول N قناة (CHANNEL_ERROR فمثلاً) قبل SUBSCRIBED. */
  channelStatus?: string;
  channelFailureCount?: number;
  /** فشل RPC إرسال إشارة المكالمة (aani_send_call_signal). */
  callSignalError?: boolean;
};

function readBlockFixture(): BlockFixture | null {
  if (typeof window === 'undefined') return null;
  const fixture = (window as unknown as { __aaniBlockFixture?: unknown }).__aaniBlockFixture;
  if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) return null;
  return fixture as BlockFixture;
}

/**
 * بيانات اختبار التعليقات والإعجابات وروابط الملفات الشخصية
 * (`__aaniInteractionsFixture`): صفوف مصغّرة لجداول التفاعلات فقط، بنفس
 * مُصفّي الاستعلامات المستخدم في اختبار الحظر. لا شبكة ولا قاعدة.
 */
type InteractionsFixture = {
  profiles?: AnyRecord[];
  posts?: AnyRecord[];
  comments?: AnyRecord[];
  likes?: AnyRecord[];
  commentLikes?: AnyRecord[];
  commentDislikes?: AnyRecord[];
  follows?: AnyRecord[];
  followRequests?: AnyRecord[];
};

function readInteractionsFixture(): InteractionsFixture | null {
  if (typeof window === 'undefined') return null;
  const fixture = (window as unknown as { __aaniInteractionsFixture?: unknown }).__aaniInteractionsFixture;
  if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) return null;
  return fixture as InteractionsFixture;
}

/**
 * هارنس اختبار تبويب «المنشورات الكتابية» وحده
 * (`window.__aaniProfileTextPostsFixture = { fail?, delayMs?, stuck? }`):
 * يتحكم فقط في استعلام posts الذي يحمل `.eq('type', 'text')` ضمن
 * __aaniInteractionsFixture (فشل، تأخير، أو إعادة الصفحة الأولى دائماً)،
 * فلا يؤثر في بقية الاستعلامات ولا في أي اختبار آخر.
 */
type ProfileTextPostsFixture = {
  fail?: boolean;
  delayMs?: number;
  stuck?: boolean;
};

function readProfileTextPostsFixture(): ProfileTextPostsFixture | null {
  if (typeof window === 'undefined') return null;
  const fixture = (window as unknown as { __aaniProfileTextPostsFixture?: unknown }).__aaniProfileTextPostsFixture;
  if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) return null;
  return fixture as ProfileTextPostsFixture;
}

function blockFixtureBuilder(
  rows: AnyRecord[],
  options: { textPostsFixture?: ProfileTextPostsFixture | null } = {},
): AnyRecord {
  let filtered = [...rows];
  let limit: number | null = null;
  let from = 0;
  let to = Number.MAX_SAFE_INTEGER;
  let textTypeQuery = false;
  const builder: AnyRecord = {};
  for (const method of CHAINABLE_QUERY_METHODS) builder[method] = () => builder;
  builder.select = () => builder;
  builder.eq = (column: string, value: unknown) => {
    if (column === 'type' && value === 'text') textTypeQuery = true;
    filtered = filtered.filter(row => row?.[column] === undefined || String(row?.[column]) === String(value));
    return builder;
  };
  builder.neq = (column: string, value: unknown) => {
    filtered = filtered.filter(row => String(row?.[column]) !== String(value));
    return builder;
  };
  builder.in = (column: string, values: unknown) => {
    const allowed = new Set((Array.isArray(values) ? values : []).map(String));
    filtered = filtered.filter(row => allowed.has(String(row?.[column])));
    return builder;
  };
  builder.is = (column: string, value: unknown) => {
    filtered = filtered.filter(row => (value === null ? row?.[column] == null : String(row?.[column]) === String(value)));
    return builder;
  };
  builder.gt = (column: string, value: unknown) => {
    filtered = filtered.filter(row => String(row?.[column] ?? '') > String(value));
    return builder;
  };
  builder.lt = (column: string, value: unknown) => {
    filtered = filtered.filter(row => String(row?.[column] ?? '') < String(value));
    return builder;
  };
  builder.limit = (value: number) => {
    limit = Number(value) > 0 ? Number(value) : null;
    return builder;
  };
  builder.range = (start: number, end: number) => {
    from = start;
    to = end;
    return builder;
  };
  const resolveList = (): AnyRecord[] => {
    if (limit !== null) return filtered.slice(0, limit);
    return filtered.slice(from, to + 1);
  };
  const resolveResult = (): StubResult => {
    if (textTypeQuery && options.textPostsFixture?.fail) {
      return { data: null, error: { message: 'test: profile text posts query failed', code: 'PGRST301' }, count: 0 };
    }
    if (textTypeQuery && options.textPostsFixture?.stuck) {
      // يُعید نفس الصفحة الأولى دائماً: يكشف حماية عدم تقدم الترقيم.
      return { data: filtered.slice(0, 40), error: null, count: filtered.length };
    }
    return { data: resolveList(), error: null, count: filtered.length };
  };
  const resultPromise = (): Promise<StubResult> => {
    const result = resolveResult();
    const delay = textTypeQuery && options.textPostsFixture?.delayMs ? options.textPostsFixture.delayMs : 0;
    if (delay > 0) {
      return new Promise<StubResult>((resolve) => {
        window.setTimeout(() => resolve(result), delay);
      });
    }
    return Promise.resolve(result);
  };
  builder.then = (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
    resultPromise().then(resolve, reject);
  builder.catch = (reject: (reason: unknown) => unknown) => resultPromise().catch(reject);
  builder.finally = (run: () => void) => resultPromise().finally(run);
  builder.single = () => Promise.resolve({ data: resolveList()[0] ?? null, error: null });
  builder.maybeSingle = () => builder.single();
  return builder;
}

/**
 * بنّاء إشعارات اختبار «الاقتراحات/الإشعارات» في Shell الحقيقي
 * (`__aaniSuggestionsShellFixture.notifications`): يحترم الفلاتر والترتيب
 * والترقيم `.range` كما يفعل PostgREST، فتُختبر صفحات القائمة الحقيقية
 * (الصفحة الأولى ثم «المزيد») واستعادة الجلسة في المتصفح. ولا اتصال بقاعدة
 * الإنتاج ولا شبكة. يُسجَّل كل نطاق تطلبه قائمة الإشعارات (الاستعلام الذي يحمل
 * عمود content) في `window.__aaniNotificationsShellPages` للاختبار وحده.
 */
function suggestionsShellNotificationsBuilder(
  rows: AnyRecord[],
  options: { keepLegacyTypes?: boolean } = {},
): AnyRecord {
  let filtered = [...rows];
  let ordered = [...filtered];
  const orders: { column: string; ascending: boolean }[] = [];
  let from = 0;
  let to = Number.MAX_SAFE_INTEGER;
  let limit: number | null = null;
  let columns = '';
  // تتبع تحديثات الحالة الفردية للاختبار التكاملي: يُسجَّل كل update ويُفشل
  // عمداً عند معرف محدد في `__aaniFailNotificationUpdateId`.
  let updateCalled = false;
  let updatePayload: AnyRecord | null = null;
  let updateId: string | null = null;
  let updateIds: string[] | null = null;

  const applySort = () => {
    if (orders.length === 0) {
      ordered = [...filtered];
      return;
    }
    ordered = [...filtered].sort((a, b) => {
      for (const order of orders) {
        const av = a[order.column];
        const bv = b[order.column];
        const cmp = typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av ?? '').localeCompare(String(bv ?? ''));
        if (cmp !== 0) return order.ascending ? cmp : -cmp;
      }
      return 0;
    });
  };
  const syncFilter = (next: AnyRecord[]) => {
    filtered = next;
    applySort();
  };
  const resolveList = (): AnyRecord[] => {
    if (limit !== null) return ordered.slice(0, limit);
    return ordered.slice(from, to + 1);
  };
  const resolveResult = (): StubResult => {
    if (updateCalled) {
      if (typeof window !== 'undefined') {
        const holder = window as unknown as {
          __aaniNotificationUpdates?: Array<Record<string, unknown>>;
          __aaniFailNotificationUpdateId?: string;
          __aaniFailNotificationReadFallback?: boolean;
        };
        if (!Array.isArray(holder.__aaniNotificationUpdates)) holder.__aaniNotificationUpdates = [];
        holder.__aaniNotificationUpdates.push({
          id: updateId,
          ids: updateIds,
          payload: updatePayload,
        });
        if (
          holder.__aaniFailNotificationReadFallback
          && updatePayload?.is_read === true
        ) {
          return {
            data: null,
            error: {
              message: 'test notification read fallback failed',
              code: 'P0001',
            },
          };
        }
        if (holder.__aaniFailNotificationUpdateId && updateId === holder.__aaniFailNotificationUpdateId) {
          return { data: null, error: { message: 'test notification update failed', code: 'P0001' } };
        }
      }
      return { data: [], error: null, count: 0 };
    }
    return {
      data: resolveList(),
      error: null,
      count: filtered.length,
    };
  };

  const builder: AnyRecord = {};
  for (const method of CHAINABLE_QUERY_METHODS) builder[method] = () => builder;
  builder.select = (selected?: unknown) => {
    if (typeof selected === 'string') columns = selected;
    return builder;
  };
  builder.update = (payload?: unknown) => {
    updateCalled = true;
    updatePayload = payload && typeof payload === 'object' ? (payload as AnyRecord) : {};
    return builder;
  };
  builder.eq = (column: string, value: unknown) => {
    if (updateCalled && column === 'id') updateId = String(value);
    // صف لا يحمل العمود أصلاً (بيانات fixture قديمة) لا يُستبعد بفلتره.
    syncFilter(filtered.filter(row => row?.[column] === undefined || String(row?.[column]) === String(value)));
    return builder;
  };
  builder.neq = (column: string, value: unknown) => {
    syncFilter(filtered.filter(row => String(row?.[column]) !== String(value)));
    return builder;
  };
  builder.in = (column: string, values: unknown) => {
    const normalizedValues = Array.isArray(values) ? values.map(String) : [];
    // تسجيل قائمة المعرّفات الفعلية التي يحدّدها تحديث القراءة الاحتياطي.
    if (updateCalled && column === 'id') {
      updateIds = normalizedValues;
    }
    const allowed = new Set(normalizedValues);
    syncFilter(filtered.filter(row => allowed.has(String(row?.[column]))));
    return builder;
  };
  builder.not = (column: string, operator: string, value: unknown) => {
    if (operator !== 'in') return builder;
    const raw = String(value ?? '');
    // وضع هارنس الإشعارات: لا يستبعد أنواع الرسائل/المكالمات القديمة كي تُختبر
    // وجهتا المحادثة والمكالمة كما يفعله PostgREST الحقيقي بلا استبعاد.
    if (options.keepLegacyTypes && column === 'type' && raw.includes('"message"')) return builder;
    const excluded = new Set(
      raw.replace(/[()"]/g, '').split(',').map(item => item.trim()).filter(Boolean),
    );
    syncFilter(filtered.filter(row => !excluded.has(String(row?.[column]))));
    return builder;
  };
  builder.order = (column: string, options?: { ascending?: boolean }) => {
    orders.push({ column, ascending: options?.ascending !== false });
    applySort();
    return builder;
  };
  builder.range = (start: number, end: number) => {
    from = start;
    to = end;
    // نطاقات قائمة الإشعارات وحدها (استعلام يحمل عمود المحتوى) تُسجَّل للاختبار.
    if (columns.includes('content') && typeof window !== 'undefined') {
      const holder = window as unknown as { __aaniNotificationsShellPages?: Array<{ from: number; to: number }> };
      if (!Array.isArray(holder.__aaniNotificationsShellPages)) holder.__aaniNotificationsShellPages = [];
      holder.__aaniNotificationsShellPages.push({ from: start, to: end });
    }
    return builder;
  };
  builder.limit = (value: number) => {
    limit = Number(value) > 0 ? Number(value) : null;
    return builder;
  };
  builder.then = (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(resolveResult()).then(resolve, reject);
  builder.catch = (reject: (reason: unknown) => unknown) => Promise.resolve(resolveResult()).catch(reject);
  builder.finally = (run: () => void) => Promise.resolve(resolveResult()).finally(run);
  builder.single = () => Promise.resolve({ data: (resolveList()[0] ?? null), error: null });
  builder.maybeSingle = () => builder.single();
  return builder;
}

/**
 * بنّاء جدول posts لهارنس الإشعارات وحده (`__aaniSuggestionsShellFixture.posts`):
 * يكفي لاستعلام `select('type').eq('id', ...).maybeSingle()` الذي يحدد هل
 * المنشور ريلز فتُفتح وجهة `/reels` بدل `/post`.
 */
function suggestionsShellPostsBuilder(rows: AnyRecord[]): AnyRecord {
  let filtered = [...rows];
  const builder: AnyRecord = {};
  for (const method of CHAINABLE_QUERY_METHODS) builder[method] = () => builder;
  builder.select = () => builder;
  builder.eq = (column: string, value: unknown) => {
    filtered = filtered.filter(row => String(row?.[column]) === String(value));
    return builder;
  };
  const result = (): StubResult => ({ data: filtered, error: null, count: filtered.length });
  const single = () => Promise.resolve({ data: filtered[0] ?? null, error: null });
  builder.single = single;
  builder.maybeSingle = single;
  builder.then = (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(result()).then(resolve, reject);
  builder.catch = (reject: (reason: unknown) => unknown) => Promise.resolve(result()).catch(reject);
  builder.finally = (run: () => void) => Promise.resolve(result()).finally(run);
  return builder;
}

/** يسجّل نداءات العميل التجريبي للاقتراحات في نافذة الاختبار. */
function recordSuggestionsShellRpc(params: Record<string, unknown> | undefined): void {
  if (typeof window === 'undefined') return;
  const holder = window as unknown as { __aaniSuggestionsShellCalls?: Array<Record<string, unknown>> };
  if (!Array.isArray(holder.__aaniSuggestionsShellCalls)) holder.__aaniSuggestionsShellCalls = [];
  holder.__aaniSuggestionsShellCalls.push({
    limit: Number(params?.p_limit) || 0,
    offset: Number(params?.p_offset) || 0,
    seed: typeof params?.p_seed === 'string' ? params.p_seed : '',
  });
}

/**
 * تأخير اختباري لاستعلام posts (`__aaniFeedDelays`): أزمنة بالمللي ثانية تُسحب
 * بالترتيب، كل استعلام posts يأخذ التالي. لاختبار تداخل الطلبات ووصول القديم بعد
 * الأحدث؛ بلا قائمة تأخير لا تأخير.
 */
function takeFeedDelay(): number {
  if (typeof window === 'undefined') return 0;
  const holder = window as unknown as { __aaniFeedDelays?: unknown };
  if (!Array.isArray(holder.__aaniFeedDelays)) return 0;
  const next = holder.__aaniFeedDelays.shift();
  return typeof next === 'number' && next > 0 ? next : 0;
}

/**
 * تأخير اختباري ثابت لاستعلام posts (`__aaniPostsDelayMs`): يُبقي القائمة في
 * حالة التحميل مدة معيّنة، لاختبار هيكل التحميل (Skeleton) قبل وصول المحتوى.
 * لا يؤثر في الاختبارات التي لا تضبطه.
 */
function readPostsDelayMs(): number {
  if (typeof window === 'undefined') return 0;
  const holder = window as unknown as { __aaniPostsDelayMs?: unknown };
  const value = holder.__aaniPostsDelayMs;
  return typeof value === 'number' && value > 0 ? value : 0;
}

/** بنّاء استعلام لجدول posts من بيانات الاختبار (مع تأخير اختياري). */
function feedFixtureBuilder(rows: AnyRecord[]): AnyRecord {
  const listResult: StubResult = { data: rows, error: null, count: rows.length };
  const rowResult: StubResult = { data: rows[0] ?? null, error: null };
  const builder = makeBuilder(listResult, rowResult);
  const delay = takeFeedDelay();
  if (delay <= 0) return builder;
  const gated = new Promise<StubResult>((resolve) => {
    window.setTimeout(() => resolve(listResult), delay);
  });
  const gatedRow = new Promise<StubResult>((resolve) => {
    window.setTimeout(() => resolve(rowResult), delay);
  });
  builder.then = (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
    gated.then(resolve, reject);
  builder.catch = (reject: (reason: unknown) => unknown) => gated.catch(reject);
  builder.finally = (run: () => void) => gated.finally(run);
  builder.single = () => gatedRow;
  builder.maybeSingle = () => gatedRow;
  return builder;
}

/**
 * ترتيب اختباري لـget_personalized_feed (`__aaniPersonalizedFeedFixture`): صفوف
 * (post_id, reposter_id, reposted_at, rank_position) تُعاد من الـRPC كما هي، فتُختبر
 * مسار الترتيب الشخصي الحقيقي بتغيير الترتيب بين جلب وآخر. بلا قائمة يبقى الـRPC
 * فارغاً كما كان (المسار الزمني).
 */
function readPersonalizedFeedFixture(): AnyRecord[] | null {
  if (typeof window === 'undefined') return null;
  const holder = window as unknown as { __aaniPersonalizedFeedFixture?: unknown };
  if (!Array.isArray(holder.__aaniPersonalizedFeedFixture)) return null;
  return holder.__aaniPersonalizedFeedFixture as AnyRecord[];
}

/**
 * فشل اختباري مستمر لجدول بعينه (`__aaniFailTable`): كل استعلام على الجدول يفشل
 * حتى يُمسح، لاختبار فشل الجلب مراراً وإعادة المحاولة بعده.
 */
function takeTableFailure(table: string): StubError | null {
  if (typeof window === 'undefined') return null;
  const holder = window as unknown as { __aaniFailTable?: string };
  if (holder.__aaniFailTable !== table) return null;
  return { message: 'test: query failed', code: 'PGRST301' };
}

/**
 * بنّاء سجل الهدايا المستلمة (`__aaniReceivedGiftsFixture`): يُستخدم في اختبار
 * سجل وسم الشعبية وحده. يدعم تصفية المستلم والترتيب حسب created_at والترقيم
 * `.range` كما يفعل fetchReceivedGifts، فلا تتغيّر دالة الجلب الإنتاجية.
 */
function receivedGiftTransactionsBuilder(rows: AnyRecord[]): AnyRecord {
  let filtered = [...rows];
  let ordered: AnyRecord[] = [...filtered];
  let from = 0;
  let to = Number.MAX_SAFE_INTEGER;
  let limit: number | null = null;
  const orders: { column: string; ascending: boolean }[] = [];
  const builder: AnyRecord = {};
  for (const method of CHAINABLE_QUERY_METHODS) {
    builder[method] = () => builder;
  }
  builder.select = () => builder;
  builder.eq = (column: string, value: unknown) => {
    if (column === 'recipient_id') {
      filtered = filtered.filter((row) => String(row.recipient_id) === String(value));
      ordered = [...filtered];
    }
    return builder;
  };
  const applySort = () => {
    if (orders.length === 0) return;
    ordered = [...ordered].sort((a, b) => {
      for (const o of orders) {
        const av = a[o.column];
        const bv = b[o.column];
        let cmp = 0;
        if (typeof av === 'number' && typeof bv === 'number') {
          cmp = av - bv;
        } else {
          cmp = String(av ?? '').localeCompare(String(bv ?? ''));
        }
        if (cmp !== 0) return o.ascending ? cmp : -cmp;
      }
      return 0;
    });
  };
  builder.order = (column: string, options?: { ascending?: boolean }) => {
    orders.push({ column, ascending: options?.ascending === true });
    applySort();
    return builder;
  };
  builder.limit = (n: number) => {
    limit = typeof n === 'number' ? n : null;
    return builder;
  };
  builder.range = (start: number, end: number) => {
    from = start;
    to = end;
    return builder;
  };
  const resolveResult = (): StubResult => {
    applySort();
    let slice = ordered;
    if (limit !== null) slice = slice.slice(0, limit);
    else slice = slice.slice(from, to + 1);
    return {
      data: slice,
      error: null,
      count: filtered.length,
    };
  };
  builder.then = (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(resolveResult()).then(resolve, reject);
  builder.catch = (reject: (reason: unknown) => unknown) => Promise.resolve(resolveResult()).catch(reject);
  builder.finally = (run: () => void) => Promise.resolve(resolveResult()).finally(run);
  builder.single = () => Promise.resolve({ data: (resolveResult().data as unknown[] | null)?.[0] ?? null, error: null });
  builder.maybeSingle = () => builder.single();
  return builder;
}

/** بنّاء استعلام يُسلّم نتيجة ثابتة: chainable، وthenable، وsingle/maybeSingle. */
function makeBuilder(listResult: StubResult, rowResult: StubResult): AnyRecord {
  const builder: AnyRecord = {};
  // كل دوال التصفية والترتيب والتسلسل تعيد البنّاء نفسه: الاستعلام يُبنى ثم
  // يُنتظر، ولا تُنفّذ أي كتابة ولا تُخترع أي بيانات.
  for (const method of CHAINABLE_QUERY_METHODS) {
    builder[method] = () => builder;
  }
  Object.assign(builder, {
    single: () => Promise.resolve(rowResult),
    maybeSingle: () => Promise.resolve(rowResult),
    then: (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(listResult).then(resolve, reject),
    catch: (reject: (reason: unknown) => unknown) => Promise.resolve(listResult).catch(reject),
    finally: (run: () => void) => Promise.resolve(listResult).finally(run),
  });
  return builder;
}

/**
 * بنّاء استعلام يُجري طلب شبكة حقيقياً (fetch) قبل إرجاع الصف. أثناء
 * `context.setOffline(true)` يفشل الطلب فعلياً فيُعيد خطأ شبكة بدل الصف.
 */
function makeNetworkProbedBuilder(listResult: StubResult, rowResult: StubResult): AnyRecord {
  const builder: AnyRecord = {};
  for (const method of CHAINABLE_QUERY_METHODS) {
    builder[method] = () => builder;
  }
  const probe = async (): Promise<StubResult> => {
    if (typeof window !== 'undefined') {
      const holder = window as unknown as { __aaniProfileProbeAttempts?: number };
      holder.__aaniProfileProbeAttempts = (holder.__aaniProfileProbeAttempts ?? 0) + 1;
    }
    const onlineAtStart = typeof navigator !== 'undefined' ? navigator.onLine : true;
    try {
      const response = await fetch(`/app-runtime-test.html?__aani_offline_probe=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`probe status ${response.status}`);
      if (!onlineAtStart || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        throw new TypeError('Load failed: browser is offline');
      }
      const delayMs = typeof window !== 'undefined'
        ? Number((window as unknown as { __aaniProfileProbeDelayMs?: unknown }).__aaniProfileProbeDelayMs) || 0
        : 0;
      if (delayMs > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, delayMs));
      }
      recordOfflineProbe({ ok: true, online: typeof navigator !== 'undefined' ? navigator.onLine : true });
      return rowResult;
    } catch (error) {
      const errorName = error instanceof Error ? error.name : typeof error;
      const errorMessage = error instanceof Error ? error.message : String(error);
      recordOfflineProbe({
        ok: false,
        online: typeof navigator !== 'undefined' ? navigator.onLine : true,
        errorName,
        errorMessage,
      });
      return {
        data: null,
        error: {
          message: errorMessage || 'Load failed: browser is offline',
          code: 'NETWORK_OFFLINE',
        },
        count: 0,
      };
    }
  };
  const probeList = async (): Promise<StubResult> => {
    const result = await probe();
    return result.error ? { data: null, error: result.error, count: 0 } : listResult;
  };
  Object.assign(builder, {
    single: () => probe(),
    maybeSingle: () => probe(),
    then: (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
      probeList().then(resolve, reject),
    catch: (reject: (reason: unknown) => unknown) => probeList().catch(reject),
    finally: (run: () => void) => probeList().finally(run),
  });
  return builder;
}

/** بنّاء يُسلّم نتيجة تحمل خطأ معيّن (يُستخدم فقط لاختبار عطل التحميل من دون رفض غير معالَج). */
function makeErrorResultBuilder(error: StubError): AnyRecord {
  const result: StubResult = { data: null, error, count: 0 };
  const builder: AnyRecord = {};
  for (const method of CHAINABLE_QUERY_METHODS) {
    builder[method] = () => builder;
  }
  Object.assign(builder, {
    then: (resolve: (value: StubResult) => unknown) => {
      resolve(result);
      return Promise.resolve(result);
    },
    catch: (_reject: unknown) => Promise.resolve(result),
    finally: (_run: unknown) => Promise.resolve(result),
  });
  return builder;
}

/**
 * عنوان ومفتاح المشروع الوهمي للاختبار. مفتاح تخزين جلسة supabase-js
 * الافتراضي هو `sb-<project-ref>-auth-token`، أي `sb-supabase-auth-token`
 * لهذا العنوان — نفس الصيغة التي يكتبها العميل الحقيقي في localStorage.
 */
const TEST_SUPABASE_URL = 'https://supabase.test.invalid';
const TEST_SUPABASE_KEY = 'test-publishable-key';
export const APP_RUNTIME_SESSION_STORAGE_KEY =
  `sb-${new URL(TEST_SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

type StoredSession = ReturnType<typeof sessionFor> | null;

function readPersistentSession(): StoredSession {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(APP_RUNTIME_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (!parsed || typeof parsed !== 'object' || !parsed.user || typeof parsed.user.id !== 'string') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writePersistentSession(session: StoredSession): void {
  if (typeof window === 'undefined') return;
  try {
    if (session) window.localStorage.setItem(APP_RUNTIME_SESSION_STORAGE_KEY, JSON.stringify(session));
    else window.localStorage.removeItem(APP_RUNTIME_SESSION_STORAGE_KEY);
  } catch {
    // تعذر التخزين في الاختبار لا يُسقط العميل.
  }
}

function recordPersistentSessionRestore(
  session: StoredSession,
  library: '@supabase/supabase-js' | 'app-runtime-stub',
): void {
  if (typeof window === 'undefined' || !session) return;
  const holder = window as unknown as {
    __aaniGetSessionRestored?: {
      key: string;
      userId: string;
      fromStorage: boolean;
      onlineAtRead: boolean;
      library: '@supabase/supabase-js' | 'app-runtime-stub';
      expiresAt: number | null;
    };
  };
  holder.__aaniGetSessionRestored = {
    key: APP_RUNTIME_SESSION_STORAGE_KEY,
    userId: session.user.id,
    fromStorage: true,
    onlineAtRead: typeof navigator !== 'undefined' ? navigator.onLine : true,
    library,
    expiresAt: typeof session.expires_at === 'number' ? session.expires_at : null,
  };
}

/**
 * معطى سباق اختبار useAppSession: يؤخر نتيجة getSession (نجاحاً أو فشلاً)
 * بعد التقاط جلستها لحظة النداء، لتصل بعد حدث مصادقة أحدث.
 */
type SessionRaceFixture = { delayMs?: number; reject?: boolean };

function readSessionRaceFixture(): SessionRaceFixture | null {
  if (typeof window === 'undefined') return null;
  const holder = window as unknown as { __aaniGetSessionRace?: unknown };
  const fixture = holder.__aaniGetSessionRace;
  if (!fixture || typeof fixture !== 'object') return null;
  // تُستهلك مرة واحدة: تخصيص التأخير لنداء استعادة جلسة التطبيق الأول وحده،
  // فلا تتأثر به نداءات MFA/الشل اللاحقة.
  holder.__aaniGetSessionRace = undefined;
  const record = fixture as { delayMs?: unknown; reject?: unknown };
  return {
    delayMs: typeof record.delayMs === 'number' ? record.delayMs : undefined,
    reject: record.reject === true,
  };
}

type OfflineProbeResult = {
  ok: boolean;
  online: boolean;
  errorName?: string;
  errorMessage?: string;
};

function recordOfflineProbe(result: OfflineProbeResult): void {
  if (typeof window === 'undefined') return;
  const holder = window as unknown as { __aaniProfileProbeResults?: OfflineProbeResult[] };
  if (!Array.isArray(holder.__aaniProfileProbeResults)) holder.__aaniProfileProbeResults = [];
  holder.__aaniProfileProbeResults.push(result);
}

/** استجابة الدوال المعروفة؛ أي دالة أخرى **null** بدل بيانات مخترعة. */
const suspensionCallsByUser = new Map<string, number>();

function suspendedPayload(userId: string): StubResult {
  return {
    data: {
      suspended: true,
      suspension: {
        id: '55555555-5555-4555-8555-555555555555',
        user_id: userId,
        state: 'active',
        start_at: '2026-01-02T00:00:00.000Z',
        end_at: null,
        reason: 'test: suspension fixture',
        admin_id: '99999999-9999-4999-8999-999999999999',
        admin_username: 'test_admin',
        effective_state: 'active',
        created_at: '2026-01-02T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
      appeal: null,
      canAppeal: true,
    },
    error: null,
  };
}

function rpcResult(name: string, fixtures: RpcFixtures, params?: Record<string, unknown>): StubResult | Promise<StubResult> {
  const {
    namesFixture,
    currentUserId,
    reelsAdsFixture,
    onboardingIncomplete,
    suspensionFixture,
    fontPreference,
  } = fixtures;
  if (reelsAdsFixture && name === 'aani_ads_client_config') {
    return {
      data: {
        ok: true,
        global_enabled: true,
        placements: {
          reels: {
            enabled: true,
            max_ads_per_user_per_day: 1,
            insert_after_items: 2,
            min_interval_items: 2,
            used_today: 0,
          },
        },
      },
      error: null,
    };
  }
  if (reelsAdsFixture && name === 'aani_ads_reserve_impression') {
    return { data: { allowed: true, impression_id: 'test-ad-impression' }, error: null };
  }
  if (reelsAdsFixture && name === 'aani_ads_confirm_impression') {
    return { data: { confirmed: true }, error: null };
  }
  if (reelsAdsFixture && name === 'aani_ads_cancel_impression') {
    return { data: { cancelled: true }, error: null };
  }
  if (namesFixture && name === 'aani_get_messages_inbox_summaries') {
    return {
      data: NAMES_FIXTURE_CONTACTS.map((contact, index) => ({
        contact_id: contact.id,
        unread_count: 0,
        last_message: {
          id: `name-fixture-message-${index + 1}`,
          sender_id: currentUserId,
          recipient_id: contact.id,
          content: 'آخر رسالة تجريبية لعرض الاسم الكامل',
          created_at: new Date(Date.UTC(2026, 0, 1, 0, index + 1)).toISOString(),
          delivered_at: new Date(Date.UTC(2026, 0, 1, 0, index + 1)).toISOString(),
          read_at: null,
        },
      })),
      error: null,
    };
  }
  if (name === 'aani_admin_my_suspension') {
    // تحقق معلّق: وعد لا يُحسم أبداً → useMySuspension في حالة loading،
    // وبوابة التعطيل 'waiting' التي لا تمنع فتح واجهات التطبيق.
    if (suspensionFixture === 'pending') return new Promise<StubResult>(() => undefined);
    // فشل التحقق بسبب الشبكة: الحالة error، ولا تُعرض شاشة حظر.
    if (suspensionFixture === 'error') {
      return { data: null, error: { message: 'test: suspension verification failed' } };
    }
    if (suspensionFixture === 'suspended-then-clear') {
      // لا يُلغى التعطيل إلا بعد أن يطلب الاختبار ذلك صراحةً (بعد تأكيد ظهور
      // شاشة التعطيل)؛ فإعادة التحقق التلقائية لا ترفع الحظر قبل الاختبار.
      const recovered = typeof window !== 'undefined'
        && (window as unknown as { __aaniSuspensionRecover?: unknown }).__aaniSuspensionRecover === true;
      return recovered
        ? { data: { suspended: false, suspension: null, appeal: null }, error: null }
        : suspendedPayload(currentUserId);
    }
    if (suspensionFixture === 'suspended-then-fail') {
      const call = (suspensionCallsByUser.get(currentUserId) ?? 0) + 1;
      suspensionCallsByUser.set(currentUserId, call);
      if (call === 1) return suspendedPayload(currentUserId);
      return { data: null, error: { message: 'test: network lost during refresh' } };
    }
    // حساب معلّق مؤكَّد من الخادم مع بيانات التعطيل (شاشة التعطيل بعد الترحيب).
    if (suspensionFixture === 'suspended') return suspendedPayload(currentUserId);
    return { data: { suspended: false, suspension: null, appeal: null }, error: null };
  }
  if (name === 'aani_my_preferences') {
    return {
      data: {
        notification_settings: null,
        appearance_preference: 'dark',
        language_preference: 'ar',
        hd_uploads: false,
        data_saver: false,
        font_preference: fontPreference,
        is_deactivated: false,
      },
      error: null,
    };
  }
  if (name === 'aani_my_onboarding_state') {
    if (onboardingIncomplete) {
      return {
        data: {
          onboarding_completed_at: null,
          terms_accepted_at: null,
          terms_version: null,
          username: null,
        },
        error: null,
      };
    }
    return {
      data: {
        onboarding_completed_at: '2026-01-01T00:00:00.000Z',
        terms_accepted_at: '2026-01-01T00:00:00.000Z',
        terms_version: 'aani-terms-2026-11',
        username: null,
      },
      error: null,
    };
  }
  if (name === 'aani_nearby_people_by_location') {
    const fixture = readNearbyFixture();
    return { data: fixture?.people ?? [], error: null };
  }
  if (name === 'aani_public_profile') {
    const profileFieldsFixture = readProfileFieldsFixture();
    if (profileFieldsFixture) {
      const readMode = profileFieldsReadMode(profileFieldsFixture);
      if (readMode === 'error') {
        return { data: null, error: { message: 'test: aani_public_profile failed', code: 'PGRST301' } };
      }
      const profiles = mergedProfileFields(profileFieldsFixture);
      const targetId = typeof params?.p_user_id === 'string' ? params.p_user_id : currentUserId;
      const raw = profiles[targetId];
      if (!raw) return { data: [], error: null };
      const isOwner = targetId === currentUserId;
      const visible = (flagKey: string, defaultValue: boolean) => (
        isOwner || (raw[flagKey] === undefined ? defaultValue : raw[flagKey] === true)
      );
      const founder = typeof raw.founder_number === 'number'
        ? raw.founder_number
        : null;
      const row: Record<string, unknown> = {
        id: targetId,
        username: raw.username ?? null,
        created_at: typeof raw.created_at === 'string' ? raw.created_at : null,
        city: visible('show_city', true) ? raw.city ?? null : null,
        location: visible('show_city', true) ? raw.location ?? null : null,
        birth_date: visible('show_birth_date', false) ? raw.birth_date ?? null : null,
        job: visible('show_job', false) ? raw.job ?? null : null,
        website: visible('show_website', true) ? raw.website ?? null : null,
        phone_number: visible('show_phone', false) ? raw.phone_number ?? null : null,
        // الرقم التأسيسي متاح لكل مستخدم مصادق عليه بلا اعتماد على العلم،
        // والصفر قيمة صحيحة لا null.
        founder_number: founder,
      };
      if (readMode === 'incomplete') {
        // استجابة ناقصة (مفقود website): يجب أن يرفضها العميل كفشل قراءة
        // لا أن يحول الغياب إلى null ويكتبه فوق القيمة المحفوظة.
        delete row.website;
      }
      return { data: [row], error: null };
    }
    return {
      data: [{
        id: currentUserId,
        username: null,
        created_at: '2026-01-01T00:00:00.000Z',
        city: null,
        location: null,
        birth_date: null,
        job: null,
        founder_number: 0,
      }],
      error: null,
    };
  }
  // استحقاق حركة الدخول السينمائية (`__aaniCinematicEntryFixture`): لا استحقاق
  // افتراضياً، و'granted' يمنحه، و'error' يحاكي فشل القراءة (الواجهة الأصلية).
  if (name === 'aani_profile_cinematic_entry_eligible') {
    const fixture = typeof window !== 'undefined'
      ? (window as unknown as { __aaniCinematicEntryFixture?: unknown }).__aaniCinematicEntryFixture
      : undefined;
    if (fixture === 'error') {
      return { data: null, error: { message: 'test: cinematic entry read failed' } };
    }
    return { data: fixture === 'granted', error: null };
  }
  // شعبية اختبارية (`__aaniPopularityFixture`): رقم يُعاد من RPC الشعبية وحده،
  // فلا يظهر وسم الشعبية بقيمة صفرية إن لم يُطلب اختبارُه.
  if (name === 'aani_user_popularity') {
    const fixturePopularity = typeof window !== 'undefined'
      ? (window as unknown as { __aaniPopularityFixture?: unknown }).__aaniPopularityFixture
      : undefined;
    if (typeof fixturePopularity === 'number') return { data: fixturePopularity, error: null };
  }
  // صلاحية الهدايا المجانية في اختبار نافذة الهدايا وحده (`__aaniFreeGiftsFixture`).
  if (name === 'aani_can_send_gifts_free') {
    const freeFixture = typeof window !== 'undefined'
      ? (window as unknown as { __aaniFreeGiftsFixture?: unknown }).__aaniFreeGiftsFixture === true
      : false;
    return { data: freeFixture, error: null };
  }
  // قراءة سجل هدايا «وسم الشعبية» (خصوصية). افتراضياً مقروء (بيئة الاختبار)،
  // ويمكن تعطيله عبر __aaniCanReadReceivedGiftsFixture = false أو
  // __aaniHideReceivedGiftHistoryFixture = true.
  if (name === 'aani_can_read_received_gifts') {
    if (typeof window !== 'undefined') {
      const explicit = (window as unknown as { __aaniCanReadReceivedGiftsFixture?: unknown }).__aaniCanReadReceivedGiftsFixture;
      if (typeof explicit === 'boolean') return { data: explicit, error: null };
      const hidden = (window as unknown as { __aaniHideReceivedGiftHistoryFixture?: unknown }).__aaniHideReceivedGiftHistoryFixture === true;
      if (hidden) return { data: false, error: null };
    }
    return { data: true, error: null };
  }
  // ميزة «زوار الملف»: صلاحية الميزة وقائمة الزوار وتسجيل الزيارة (اختبار المتصفح).
  const visitorsFixture = typeof window !== 'undefined'
    ? (window as unknown as {
      __aaniProfileVisitorsFixture?: { allowed?: boolean; rows?: AnyRecord[]; error?: boolean };
    }).__aaniProfileVisitorsFixture
    : undefined;
  if (name === 'aani_admin_has_permission' && params?.p_permission === 'profile.visitors.read') {
    return { data: visitorsFixture?.allowed === true, error: null };
  }
  if (name === 'aani_record_profile_visit') {
    if (typeof window !== 'undefined') {
      const holder = window as unknown as { __aaniRecordedProfileVisits?: string[] };
      if (!Array.isArray(holder.__aaniRecordedProfileVisits)) holder.__aaniRecordedProfileVisits = [];
      holder.__aaniRecordedProfileVisits.push(String(params?.p_profile_owner_id ?? ''));
    }
    return { data: { ok: true }, error: null };
  }
  if (name === 'aani_profile_visitors' && visitorsFixture) {
    if (visitorsFixture.error === true) {
      return { data: { ok: false, error: 'test: visitors load failed' }, error: null };
    }
    const all = Array.isArray(visitorsFixture.rows) ? visitorsFixture.rows : [];
    const limit = Number(params?.p_limit ?? 30);
    const offset = Number(params?.p_offset ?? 0);
    return {
      data: { ok: true, total: all.length, limit, offset, rows: all.slice(offset, offset + limit) },
      error: null,
    };
  }
  return { data: null, error: null };
}

/** صفوف قصص اختبارية قابلة للتغيير من الاختبار (`window.__aaniStoryRows`). */
function readStoryRows(): AnyRecord[] {
  if (typeof window === 'undefined') return [];
  const holder = window as unknown as { __aaniStoryRows?: unknown };
  if (!Array.isArray(holder.__aaniStoryRows)) return [];
  const now = Date.now();
  return (holder.__aaniStoryRows as AnyRecord[]).filter((row) => {
    const expiresAt = typeof row?.expires_at === 'string' ? Date.parse(row.expires_at) : Number.NaN;
    return !Number.isFinite(expiresAt) || expiresAt > now;
  });
}

type PostgresChangeHandler = {
  table: string;
  callback: (payload: unknown) => void;
};

type BroadcastChangeHandler = {
  topic: string;
  event: string;
  callback: (message: unknown) => void;
};

const broadcastHandlers = new Set<BroadcastChangeHandler>();

function emitBroadcast(topic: string, event: string, payload: unknown): void {
  for (const handler of [...broadcastHandlers]) {
    if (handler.topic === topic && handler.event === event) {
      handler.callback({ payload, event, topic });
    }
  }
}

if (typeof window !== 'undefined') {
  (window as unknown as {
    __aaniSupportEmitBroadcast?: (topic: string, event: string, payload: unknown) => void;
  }).__aaniSupportEmitBroadcast = emitBroadcast;
}

function makeChannel(handlers: Set<PostgresChangeHandler>, topic = ''): AnyRecord {
  const channel: AnyRecord = {};
  const localHandlers = new Set<PostgresChangeHandler>();
  const localBroadcastHandlers = new Set<BroadcastChangeHandler>();
  Object.assign(channel, {
    on: (eventName: string, configOrCallback: unknown, maybeCallback?: unknown) => {
      if (eventName === 'postgres_changes' && typeof maybeCallback === 'function') {
        const config = (configOrCallback && typeof configOrCallback === 'object')
          ? configOrCallback as { table?: unknown }
          : {};
        const entry: PostgresChangeHandler = {
          table: typeof config.table === 'string' ? config.table : '',
          callback: maybeCallback as (payload: unknown) => void,
        };
        handlers.add(entry);
        localHandlers.add(entry);
      }
      if (eventName === 'broadcast' && typeof maybeCallback === 'function') {
        const config = (configOrCallback && typeof configOrCallback === 'object')
          ? configOrCallback as { event?: unknown }
          : {};
        const entry: BroadcastChangeHandler = {
          topic,
          event: typeof config.event === 'string' ? config.event : '',
          callback: maybeCallback as (message: unknown) => void,
        };
        broadcastHandlers.add(entry);
        localBroadcastHandlers.add(entry);
      }
      return channel;
    },
    subscribe: (callback?: (status: string) => void) => {
      if (typeof callback === 'function') {
        const fixture = readBlockFixture();
        const holder = (typeof window !== 'undefined' ? window : null) as unknown as { __aaniChannelAttempts?: number } | null;
        const attempt = holder ? (holder.__aaniChannelAttempts ?? 0) + 1 : 1;
        if (holder) holder.__aaniChannelAttempts = attempt;
        const failures = Number(fixture?.channelFailureCount ?? 0);
        const failing = Boolean(fixture?.channelStatus) && attempt <= failures;
        const status = failing ? String(fixture?.channelStatus) : 'SUBSCRIBED';
        Promise.resolve().then(() => callback(status));
      }
      return channel;
    },
    unsubscribe: () => {
      localHandlers.forEach(entry => handlers.delete(entry));
      localHandlers.clear();
      localBroadcastHandlers.forEach(entry => broadcastHandlers.delete(entry));
      localBroadcastHandlers.clear();
      return Promise.resolve('ok');
    },
    __releaseHandlers: () => {
      localHandlers.forEach(entry => handlers.delete(entry));
      localHandlers.clear();
      localBroadcastHandlers.forEach(entry => broadcastHandlers.delete(entry));
      localBroadcastHandlers.clear();
    },
    track: () => Promise.resolve('ok'),
    untrack: () => Promise.resolve('ok'),
    send: () => Promise.resolve('ok'),
    presenceState: () => ({}),
  });
  return channel;
}

function makeStorageBucket(): AnyRecord {
  return {
    upload: () => Promise.resolve({ data: { path: 'test/object' }, error: null }),
    remove: () => Promise.resolve({ data: [], error: null }),
    list: () => Promise.resolve({ data: [], error: null }),
    download: () => Promise.resolve({ data: null, error: { message: 'test: no download' } }),
    getPublicUrl: () => ({ data: { publicUrl: 'https://storage.test.invalid/object' } }),
    createSignedUrl: () => {
      const signFails = typeof window !== 'undefined'
        && (window as unknown as { __aaniStorageSignFails?: unknown }).__aaniStorageSignFails === true;
      return Promise.resolve(signFails
        ? { data: null, error: { message: 'test: storage sign failed' } }
        : { data: { signedUrl: 'https://storage.test.invalid/signed' }, error: null });
    },
    createSignedUrls: () => Promise.resolve({ data: [], error: null }),
  };
}

export function createAppRuntimeClient(config: AppRuntimeConfig): SupabaseClient {
  let currentAccount: Account = ACCOUNTS[config.account];
  let signedOut = config.signedOutInitially === true;
  const listeners = new Set<AuthListener>();
  // In-memory likes for interaction hydration in browser tests (no network).
  let likesRows: { post_id: string; user_id: string }[] = [];
  const persistentSession = config.persistentSession === true;
  const restoreOnly = config.restoreSessionFromStorageOnly === true;
  if (persistentSession) {
    if (!restoreOnly && !readPersistentSession()) {
      writePersistentSession(sessionFor(currentAccount));
    }
  }

  function likesBuilder(): AnyRecord {
    const state: {
      mode: 'none' | 'insert' | 'delete' | 'select';
      payload: unknown;
      postId: string | null;
      userId: string | null;
      postIds: string[] | null;
    } = { mode: 'none', payload: null, postId: null, userId: null, postIds: null };

    const builder: AnyRecord = {};
    builder.insert = (payload: unknown) => { state.mode = 'insert'; state.payload = payload; return builder; };
    builder.delete = () => { state.mode = 'delete'; return builder; };
    builder.select = () => { state.mode = 'select'; return builder; };
    builder.eq = (col: string, val: unknown) => {
      if (col === 'post_id') state.postId = String(val);
      if (col === 'user_id') state.userId = String(val);
      return builder;
    };
    builder.in = (col: string, vals: unknown) => {
      if (col === 'post_id' && Array.isArray(vals)) state.postIds = vals.map(String);
      return builder;
    };
    for (const method of CHAINABLE_QUERY_METHODS) {
      if (!builder[method]) builder[method] = () => builder;
    }
    const resolveResult = (): StubResult => {
      if (state.mode === 'insert') {
        const row = Array.isArray(state.payload) ? state.payload[0] : state.payload;
        const r = row as { post_id?: string; user_id?: string };
        const pid = String(r?.post_id ?? '');
        const uid = String(r?.user_id ?? '');
        if (pid && uid && !likesRows.some((x) => x.post_id === pid && x.user_id === uid)) {
          likesRows.push({ post_id: pid, user_id: uid });
        }
        return { data: [row], error: null };
      }
      if (state.mode === 'delete') {
        likesRows = likesRows.filter((r) => !(state.postId && r.post_id === state.postId && state.userId && r.user_id === state.userId));
        return { data: [], error: null };
      }
      let rows = likesRows;
      if (state.postIds) rows = rows.filter((r) => state.postIds!.includes(r.post_id));
      if (state.postId) rows = rows.filter((r) => r.post_id === state.postId);
      if (state.userId) rows = rows.filter((r) => r.user_id === state.userId);
      return { data: rows, error: null };
    };
    builder.then = (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(resolveResult()).then(resolve, reject);
    builder.catch = (reject: (reason: unknown) => unknown) => Promise.resolve(resolveResult()).catch(reject);
    builder.finally = (run: () => void) => Promise.resolve(resolveResult()).finally(run);
    builder.single = () => Promise.resolve({ data: (resolveResult().data as unknown[] | null)?.[0] ?? null, error: null });
    builder.maybeSingle = () => builder.single();
    return builder;
  }

  const currentSession = () => {
    if (signedOut) return null;
    if (!persistentSession) return sessionFor(currentAccount);
    const stored = readPersistentSession();
    if (stored) return stored;
    if (restoreOnly) return null;
    return sessionFor(currentAccount);
  };
  const currentUser = () => (signedOut ? null : sessionFor(currentAccount).user);
  const sessionRestoreFails = () => typeof window !== 'undefined'
    && (window as unknown as { __aaniSessionRestoreFail?: unknown }).__aaniSessionRestoreFail === true;
  // معطى switch: طلب MFA للحساب B لا يُحسم أبداً (A مسموح) — يُحسب للحساب
  // الحالي لحظة النداء، فلا يُجمّد على حساب A بعد تبديل الجلسة.
  const mfaPending = () => config.mfaFixture === 'pending'
    || (config.mfaFixture === 'switch' && currentAccount.id === ACCOUNTS['account-b'].id);

  const notify = (event: string) => {
    const session = currentSession();
    listeners.forEach(listener => {
      try {
        listener(event, session);
      } catch {
        // مستمع الاختبار لا يُسقط العميل.
      }
    });
  };

  const channelHandlers = new Set<PostgresChangeHandler>();
  const channels = new Set<AnyRecord>();
  // العميل الحقيقي لمصادقة @supabase/supabase-js: يُنشأ عند أول getSession
  // (بعد تركيب التطبيق وقطع الاتصال في الاختبار) ويقرأ الجلسة من نفس مفتاح
  // التخزين الدائم الذي يكتبه supabase-js، بلا تجديد رمز (autoRefreshToken=false)
  // ولا طلب شبكة حين تكون الجلسة المحفوظة غير منتهية.
  let realAuthClient: SupabaseClient | null = null;
  const getRealAuth = () => {
    if (!realAuthClient) {
      realAuthClient = createClient(TEST_SUPABASE_URL, TEST_SUPABASE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storage: typeof window !== 'undefined' ? window.localStorage : undefined,
          storageKey: APP_RUNTIME_SESSION_STORAGE_KEY,
          flowType: 'pkce',
        },
      });
    }
    return realAuthClient.auth;
  };

  const client: AnyRecord = {
    auth: {
      getSession: async () => {
        if (sessionRestoreFails()) {
          throw new TypeError('Failed to fetch session');
        }
        if (config.realSupabaseAuth) {
          const result = await getRealAuth().getSession();
          const restored = (result.data?.session ?? null) as unknown as StoredSession;
          if (restored?.user?.id) {
            const matched = (Object.values(ACCOUNTS) as Account[])
              .find(account => account.id === restored.user.id);
            if (matched) {
              currentAccount = matched;
              signedOut = false;
            }
          }
          if (persistentSession) recordPersistentSessionRestore(restored, '@supabase/supabase-js');
          return result;
        }
        const race = readSessionRaceFixture();
        const session = currentSession();
        if (race && typeof race.delayMs === 'number' && race.delayMs > 0) {
          return new Promise((resolve, reject) => {
            window.setTimeout(() => {
              if (race.reject) {
                reject(new TypeError('Failed to fetch session'));
                return;
              }
              if (persistentSession) recordPersistentSessionRestore(session, 'app-runtime-stub');
              resolve({ data: { session }, error: null });
            }, race.delayMs);
          });
        }
        if (race?.reject) throw new TypeError('Failed to fetch session');
        if (persistentSession) recordPersistentSessionRestore(session, 'app-runtime-stub');
        return { data: { session }, error: null };
      },
      // app_metadata.mfa_enabled يأتي من الخادم وحده: هنا مع معطى MFA فقط.
      getUser: () => {
        const user = currentUser();
        if (!user) return Promise.resolve({ data: { user: null }, error: null });
        const appMetadata = {
          ...((user as { app_metadata?: Record<string, unknown> }).app_metadata ?? {}),
          ...(config.mfaFixture === 'required' || config.mfaFixture === 'pending'
            ? { mfa_enabled: true }
            : {}),
        };
        return Promise.resolve({ data: { user: { ...user, app_metadata: appMetadata } }, error: null });
      },
      refreshSession: () => Promise.resolve({ data: { session: currentSession() }, error: null }),
      setSession: () => Promise.resolve({ data: { session: currentSession() }, error: null }),
      onAuthStateChange: (listener: AuthListener) => {
        listeners.add(listener);
        if (typeof window !== 'undefined') {
          (window as unknown as { __aaniAuthListenerCount?: number }).__aaniAuthListenerCount = listeners.size;
        }
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                listeners.delete(listener);
                if (typeof window !== 'undefined') {
                  (window as unknown as { __aaniAuthListenerCount?: number }).__aaniAuthListenerCount = listeners.size;
                }
              },
            },
          },
        };
      },
      signOut: () => {
        signedOut = true;
        if (persistentSession) writePersistentSession(null);
        notify('SIGNED_OUT');
        return Promise.resolve({ error: null });
      },
      mfa: {
        // طلب لا يُحسم أبداً: تبقى حالة MFA 'resolving' (البوابة لا تُحسم).
        // في معطى switch: الحساب A يُحسم مسموحاً (بلا mfa_enabled)، والحساب B
        // يبقى معلّقاً — لاختبار تبديل حساب لا يُعتمد فيه قرار الحساب السابق.
        getAuthenticatorAssuranceLevel: () => {
          if (mfaPending()) return new Promise(() => undefined);
          if (config.mfaFixture === 'error') {
            return Promise.resolve({ data: null, error: { message: 'test: mfa unavailable' } });
          }
          if (config.mfaFixture === 'required') {
            return Promise.resolve({
              data: { currentLevel: 'aal1', nextLevel: 'aal2', currentAuthenticationMethods: [] },
              error: null,
            });
          }
          return Promise.resolve({
            data: { currentLevel: 'aal1', nextLevel: null, currentAuthenticationMethods: [] },
            error: null,
          });
        },
        listFactors: () => {
          if (mfaPending()) return new Promise(() => undefined);
          if (config.mfaFixture === 'required') {
            const factor = {
              id: 'factor-totp-aani-test',
              factor_type: 'totp',
              status: 'verified',
              friendly_name: 'Aani Test',
              created_at: '2026-01-01T00:00:00.000Z',
            };
            return Promise.resolve({
              data: { all: [factor], totp: [factor], phone: [] },
              error: null,
            });
          }
          return Promise.resolve({ data: { all: [], totp: [], phone: [] }, error: null });
        },
        challenge: () => Promise.resolve({ data: null, error: null }),
        verify: () => Promise.resolve({ data: null, error: null }),
      },
    },
    from: (table: string) => {
      recordRuntimeQuery(table);
      const blockFixture = readBlockFixture();
      if (blockFixture) {
        const tableRows = (() => {
          switch (table) {
            case 'profiles': return blockFixture.profiles ?? [];
            case 'messages': return blockFixture.messages ?? [];
            case 'posts': return blockFixture.posts ?? [];
            case 'stories': return blockFixture.stories ?? [];
            case 'follows': return blockFixture.follows ?? [];
            case 'follow_requests': return blockFixture.followRequests ?? [];
            case 'notifications': return blockFixture.notifications ?? [];
            case 'user_blocks': return blockFixture.blocks ?? [];
            default: return [];
          }
        })();
        const built = blockFixtureBuilder(tableRows);
        return table === 'profiles' ? trackProfileUpdate(built) : built;
      }
      const interactionsFixture = readInteractionsFixture();
      if (interactionsFixture) {
        const rowsForTable = (() => {
          switch (table) {
            case 'profiles': return interactionsFixture.profiles ?? null;
            case 'posts': return interactionsFixture.posts ?? null;
            case 'comments': return interactionsFixture.comments ?? null;
            case 'likes': return interactionsFixture.likes ?? null;
            case 'comment_likes': return interactionsFixture.commentLikes ?? null;
            case 'comment_dislikes': return interactionsFixture.commentDislikes ?? null;
            case 'follows': return interactionsFixture.follows ?? null;
            case 'follow_requests': return interactionsFixture.followRequests ?? null;
            default: return null;
          }
        })();
        if (rowsForTable) {
          const built = blockFixtureBuilder(
            rowsForTable,
            table === 'posts' ? { textPostsFixture: readProfileTextPostsFixture() } : undefined,
          );
          return table === 'profiles' ? trackProfileUpdate(built) : built;
        }
      }
      const failure = takeNextQueryFailure(table) ?? takeTableFailure(table);
      if (failure) {
        const failed = makeBuilder(
          { data: null, error: failure, count: 0 },
          { data: null, error: failure },
        );
        return table === 'profiles' ? trackProfileUpdate(failed) : failed;
      }
      const nearbyFixture = readNearbyFixture();
      if (nearbyFixture) {
        if (table === 'user_nearby_locations') {
          const row = nearbyFixture.location ?? null;
          return makeBuilder(
            { data: row ? [row] : [], error: null, count: row ? 1 : 0 },
            { data: row, error: null },
          );
        }
        if (table === 'iq_governorates') {
          const rows = nearbyFixture.governorates ?? [];
          return makeBuilder(
            { data: rows, error: null, count: rows.length },
            { data: rows[0] ?? null, error: null },
          );
        }
        if (table === 'iq_districts') {
          const rows = nearbyFixture.districts ?? [];
          return makeBuilder(
            { data: rows, error: null, count: rows.length },
            { data: rows[0] ?? null, error: null },
          );
        }
      }
      const suggestionsShellFixture = readSuggestionsShellFixture();
      if (suggestionsShellFixture) {
        if (table === 'notifications') {
          const rows = suggestionsShellFixture.notifications ?? [];
          return suggestionsShellNotificationsBuilder(rows, {
            keepLegacyTypes: suggestionsShellFixture.notificationsIncludeLegacyTypes === true,
          });
        }
        if (table === 'posts' && Array.isArray(suggestionsShellFixture.posts)) {
          return suggestionsShellPostsBuilder(suggestionsShellFixture.posts);
        }
        if (table === 'profiles') {
          const rows = suggestionsShellFixture.profiles
            ?? [profileRowFor(currentAccount)];
          return trackProfileUpdate(makeBuilder(
            { data: rows, error: null, count: rows.length },
            { data: rows[0] ?? null, error: null },
          ));
        }
      }
      if (table === 'profiles') {
        const profileFieldsFixture = readProfileFieldsFixture();
        if (profileFieldsFixture) {
          return trackProfileUpdate(profileFieldsFixtureBuilder(profileFieldsFixture, currentAccount.id));
        }
        if (config.storiesFixture) {
          const currentRow = profileRowFor(currentAccount);
          const rows = [profileRowFor(ACCOUNTS['account-a']), profileRowFor(ACCOUNTS['account-b'])];
          return trackProfileUpdate(makeBuilder(
            { data: rows, error: null, count: rows.length },
            { data: currentRow, error: null },
          ));
        }
        if (config.offlineNetworkProbe) {
          const probedRow = profileRowFor(currentAccount);
          return trackProfileUpdate(makeNetworkProbedBuilder(
            { data: [probedRow], error: null, count: 1 },
            { data: probedRow, error: null },
          ));
        }
        // مرسلو هدايا السجل في اختبار سجل وسم الشعبية وحده (`__aaniGiftSendersFixture`).
        const giftSendersFixture = typeof window !== 'undefined'
          ? (window as unknown as { __aaniGiftSendersFixture?: unknown }).__aaniGiftSendersFixture
          : undefined;
        if (Array.isArray(giftSendersFixture)) {
          const senders = giftSendersFixture as AnyRecord[];
          return trackProfileUpdate(makeBuilder(
            { data: senders, error: null, count: senders.length },
            { data: senders[0] ?? null, error: null },
          ));
        }
        if (config.reelsFixture) {
          const row = profileRowFor(currentAccount);
          return trackProfileUpdate(makeBuilder(
            { data: [row], error: null, count: 1 },
            { data: row, error: null },
          ));
        }
        const row: StubResult = config.profileFails
          ? { data: null, error: { message: 'test: profile read failed', code: 'PGRST301' } }
          : { data: profileRowFor(currentAccount), error: null };
        if (config.profileFails) {
          return trackProfileUpdate(makeBuilder({ data: null, error: row.error, count: 0 }, row));
        }
        if (config.namesFixture) {
          const currentRow = {
            ...(row.data as Record<string, unknown>),
            full_name: NAMES_FIXTURE_CURRENT.fullName,
            display_name: NAMES_FIXTURE_CURRENT.fullName,
            username: NAMES_FIXTURE_CURRENT.username,
          };
          const rows = [
            currentRow,
            ...NAMES_FIXTURE_CONTACTS.map((contact) => ({
              ...profileRowFor(currentAccount),
              id: contact.id,
              username: contact.username,
              full_name: contact.fullName,
              display_name: contact.fullName,
              is_verified: contact.verified,
            })),
          ];
          return trackProfileUpdate(makeBuilder(
            { data: rows, error: null, count: rows.length },
            { data: currentRow, error: null },
          ));
        }
        return trackProfileUpdate(makeBuilder(
          { data: [row.data], error: null, count: 1 },
          row,
        ));
      }
      if (table === 'follows' && config.storiesFixture) {
        // A يتابع B وB يتابع A (متابعة متبادلة لاختبار القصص).
        const rows = [
          { follower_id: ACCOUNTS['account-a'].id, following_id: ACCOUNTS['account-b'].id },
          { follower_id: ACCOUNTS['account-b'].id, following_id: ACCOUNTS['account-a'].id },
        ];
        return makeBuilder({ data: rows, error: null, count: rows.length }, { data: rows[0], error: null });
      }
      if (table === 'stories' && config.storiesFixture) {
        const rows = readStoryRows();
        return makeBuilder({ data: rows, error: null, count: rows.length }, { data: rows[0] ?? null, error: null });
      }
      if (table === 'posts' && config.reelsFixture) {
        const rows = reelsFixtureRows(currentAccount.id);
        const postsDelay = readPostsDelayMs();
        if (postsDelay > 0) {
          const listResult: StubResult = { data: rows, error: null, count: rows.length };
          const rowResult: StubResult = { data: rows[0], error: null };
          const listGated = new Promise<StubResult>((resolve) => {
            window.setTimeout(() => resolve(listResult), postsDelay);
          });
          const rowGated = new Promise<StubResult>((resolve) => {
            window.setTimeout(() => resolve(rowResult), postsDelay);
          });
          const builder = makeBuilder(listResult, rowResult);
          builder.then = (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
            listGated.then(resolve, reject);
          builder.catch = (reject: (reason: unknown) => unknown) => listGated.catch(reject);
          builder.finally = (run: () => void) => listGated.finally(run);
          builder.single = () => rowGated;
          builder.maybeSingle = () => rowGated;
          return builder;
        }
        return makeBuilder(
          { data: rows, error: null, count: rows.length },
          { data: rows[0], error: null },
        );
      }
      if (table === 'posts') {
        const feedRows = readFeedFixture();
        if (feedRows) return feedFixtureBuilder(feedRows);
      }
      if (table === 'messages' && config.failMessages) {
        return makeErrorResultBuilder({ message: 'test: messages load failed' });
      }
      if (table === 'likes') return likesBuilder();
      // سجل هدايا اختباري (`__aaniReceivedGiftsFixture`): لاختبار سجل وسم
      // الشعبية وحده (الترتيب والترقيم وبيانات المرسل كما في fetchReceivedGifts).
      if (table === 'gift_transactions') {
        const receivedFixture = typeof window !== 'undefined'
          ? (window as unknown as { __aaniReceivedGiftsFixture?: unknown }).__aaniReceivedGiftsFixture
          : undefined;
        if (Array.isArray(receivedFixture)) {
          return receivedGiftTransactionsBuilder(receivedFixture as AnyRecord[]);
        }
      }
      // كتالوج هدايا اختباري (`__aaniGiftsFixture`): يُستخدم في اختبار نافذة
      // الهدايا وحده، ويُعاد بترتيب الخادم (السعر تصاعدياً ثم الأقدم إنشاءً).
      // يدعم جلب سجل واحد بـ id (maybeSingle) للهدية المميزة.
      if (table === 'gifts') {
        const giftsFixture = typeof window !== 'undefined'
          ? (window as unknown as { __aaniGiftsFixture?: unknown }).__aaniGiftsFixture
          : undefined;
        if (Array.isArray(giftsFixture)) {
          const allRows = giftsFixture as AnyRecord[];
          let filtered = [...allRows];
          const builder: AnyRecord = {};
          for (const method of CHAINABLE_QUERY_METHODS) {
            builder[method] = () => builder;
          }
          builder.select = () => builder;
          builder.eq = (column: string, value: unknown) => {
            if (column === 'id') {
              filtered = filtered.filter((row) => String(row.id) === String(value));
            }
            return builder;
          };
          const resolveList = (): AnyRecord[] =>
            [...filtered].sort((a, b) =>
              Number(a.price) - Number(b.price)
              || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
          const resolveResult = (): StubResult => ({
            data: resolveList(),
            error: null,
            count: filtered.length,
          });
          builder.then = (resolve: (value: StubResult) => unknown, reject?: (reason: unknown) => unknown) =>
            Promise.resolve(resolveResult()).then(resolve, reject);
          builder.catch = (reject: (reason: unknown) => unknown) => Promise.resolve(resolveResult()).catch(reject);
          builder.finally = (run: () => void) => Promise.resolve(resolveResult()).finally(run);
          builder.single = () => Promise.resolve({ data: resolveList()[0] ?? null, error: null });
          builder.maybeSingle = () => builder.single();
          return builder;
        }
      }
      // محفظة اختبارية (`__aaniGiftWalletFixture`): رصيد يسمح باختيار هدية ثمنها 100.
      if (table === 'user_wallets') {
        const walletFixture = typeof window !== 'undefined'
          ? (window as unknown as { __aaniGiftWalletFixture?: unknown }).__aaniGiftWalletFixture
          : undefined;
        if (walletFixture && typeof walletFixture === 'object') {
          return makeBuilder(
            { data: [walletFixture], error: null, count: 1 },
            { data: walletFixture, error: null },
          );
        }
      }
      // بقية الجداول: قائمة فارغة أو صف غائب — لا محتوى وهمي في الخلاصة.
      return makeBuilder({ data: [], error: null, count: 0 }, { data: null, error: null });
    },
    rpc: (name: string, params?: Record<string, unknown>) => {
      const blockFixture = readBlockFixture();
      if (blockFixture) {
        const targetId = String(params?.p_other_user_id ?? params?.p_blocked_user_id ?? '');
        if (name === 'aani_get_block_state') {
          if (blockFixture.blockStateError) {
            return Promise.resolve({ data: null, error: { message: 'block state unavailable', code: 'P0001' } });
          }
          return Promise.resolve({
            data: blockFixture.blockStateByOther?.[targetId] ?? 'none',
            error: null,
          });
        }
        if (name === 'aani_send_call_signal') {
          if (blockFixture.callSignalError) {
            return Promise.resolve({ data: null, error: { message: 'تعذر إرسال إشارة المكالمة.', code: 'P0001' } });
          }
          return Promise.resolve({ data: null, error: null });
        }
        if (name === 'aani_get_blocked_user_ids') {
          return Promise.resolve({ data: blockFixture.blockedIds ?? [], error: null });
        }
        if (name === 'aani_list_blocked_users') {
          return Promise.resolve({ data: blockFixture.blockedList ?? [], error: null });
        }
        if (name === 'aani_block_user') {
          blockFixture.blockedIds = Array.from(new Set([...(blockFixture.blockedIds ?? []), targetId]));
          blockFixture.blockStateByOther = { ...(blockFixture.blockStateByOther ?? {}), [targetId]: 'blocked' };
          const profile = (blockFixture.profiles ?? []).find(row => String(row.id) === targetId);
          if (profile && !(blockFixture.blockedList ?? []).some(row => String(row.id) === targetId)) {
            blockFixture.blockedList = [...(blockFixture.blockedList ?? []), profile];
          }
          return Promise.resolve({ data: null, error: null });
        }
        if (name === 'aani_unblock_user') {
          blockFixture.blockedIds = (blockFixture.blockedIds ?? []).filter(id => id !== targetId);
          blockFixture.blockStateByOther = { ...(blockFixture.blockStateByOther ?? {}), [targetId]: 'none' };
          blockFixture.blockedList = (blockFixture.blockedList ?? []).filter(row => String(row.id) !== targetId);
          return Promise.resolve({ data: null, error: null });
        }
        if (name === 'aani_get_messages_inbox_summaries') {
          return Promise.resolve({ data: blockFixture.inboxSummaries ?? [], error: null });
        }
        if (name === 'aani_conversation_partner_suspended') {
          return Promise.resolve({ data: false, error: null });
        }
      }
      if (name === 'mark_all_notifications_as_read') {
        const readControl = typeof window !== 'undefined'
          ? (window as unknown as {
            __aaniNotificationsReadControl?: {
              rpcCalls?: number;
              defer?: boolean;
              fail?: boolean;
              release?: () => void;
            };
          }).__aaniNotificationsReadControl
          : undefined;
        if (readControl) {
          readControl.rpcCalls = (readControl.rpcCalls ?? 0) + 1;
          if (readControl.defer) {
            return new Promise<StubResult>(resolve => {
              readControl.release = () => resolve({
                data: null,
                error: readControl.fail ? { message: 'test read rpc failed', code: 'P0001' } : null,
              });
            });
          }
          if (readControl.fail) {
            return Promise.resolve({ data: null, error: { message: 'test read rpc failed', code: 'P0001' } });
          }
        }
        return Promise.resolve({ data: null, error: null });
      }
      const suggestionsShellFixture = readSuggestionsShellFixture();
      if (suggestionsShellFixture && name === 'aani_get_user_suggestions') {
        recordSuggestionsShellRpc(params);
        const limit = Math.max(1, Math.min(50, Number(params?.p_limit) || 20));
        const offset = Math.max(0, Math.trunc(Number(params?.p_offset) || 0));
        const rows = suggestionsShellFixture.rows ?? [];
        return Promise.resolve({ data: rows.slice(offset, offset + limit), error: null });
      }
      if (name === 'get_personalized_feed') {
        const rankedRows = readPersonalizedFeedFixture();
        if (rankedRows) return Promise.resolve({ data: rankedRows, error: null });
      }
      if (config.storiesFixture && name === 'aani_can_view_story') {
        return Promise.resolve({ data: true, error: null });
      }
      return Promise.resolve(rpcResult(name, {
        namesFixture: config.namesFixture === true,
        currentUserId: currentAccount.id,
        reelsAdsFixture: config.reelsAdsFixture === true,
        onboardingIncomplete: config.onboardingIncomplete === true,
        suspensionFixture: config.suspensionFixture,
        fontPreference: config.fontFixture ?? 'alexandria',
      }, params));
    },
    channel: (topic?: unknown, options?: unknown) => {
      const created = makeChannel(channelHandlers, typeof topic === 'string' ? topic : '');
      if (typeof window !== 'undefined') {
        const holder = window as unknown as { __aaniChannelLog?: { topic: string; private: boolean }[] };
        if (!Array.isArray(holder.__aaniChannelLog)) holder.__aaniChannelLog = [];
        const config = (options && typeof options === 'object')
          ? (options as { config?: { private?: unknown } }).config
          : undefined;
        holder.__aaniChannelLog.push({
          topic: typeof topic === 'string' ? topic : '',
          private: config?.private === true,
        });
      }
      channels.add(created);
      return created;
    },
    removeChannel: (channel?: AnyRecord) => {
      if (channel) {
        channels.delete(channel);
        if (typeof channel.__releaseHandlers === 'function') channel.__releaseHandlers();
      }
      return Promise.resolve('ok');
    },
    removeAllChannels: () => Promise.resolve([]),
    getChannels: () => [],
    functions: {
      invoke: () => Promise.resolve({ data: { ok: true }, error: null }),
    },
    storage: {
      from: () => makeStorageBucket(),
    },
    realtime: {
      setAuth: () => Promise.resolve(),
      connect: () => undefined,
      disconnect: () => Promise.resolve(),
    },
  };

  // أدوات الاختبار: تبديل الجلسة دون إعادة تحميل الصفحة.
  const control: AppRuntimeControl = {
    signIn: (account: AppRuntimeAccountId) => {
      currentAccount = ACCOUNTS[account];
      signedOut = false;
      if (persistentSession) writePersistentSession(sessionFor(currentAccount));
      notify('SIGNED_IN');
    },
    signOut: () => {
      signedOut = true;
      if (persistentSession) writePersistentSession(null);
      notify('SIGNED_OUT');
      return Promise.resolve();
    },
    getAccountId: () => (signedOut ? '' : currentAccount.id),
    emitPostgresChange: (table, payload = {}) => {
      const event = {
        eventType: payload.eventType ?? 'INSERT',
        table,
        schema: 'public',
        new: payload.new ?? {},
        old: payload.old ?? {},
      };
      channelHandlers.forEach((handler) => {
        if (handler.table === table) {
          try {
            handler.callback(event);
          } catch {
            // مستمع مكسور لا يمنع بقية المستمعين.
          }
        }
      });
    },
  };
  (window as unknown as { __aaniTestAuthControl: AppRuntimeControl }).__aaniTestAuthControl = control;

  return client as unknown as SupabaseClient;
}
