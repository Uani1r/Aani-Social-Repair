/**
 * دورة ظهور القصص لحسابين مستقلين A وB — وحدة نقية بلا شبكة.
 *
 * قاعدة وهمية تنفّذ فعلياً select/eq/in/gt/order المستخدمة في fetchViewerStories،
 * فتثبت:
 *  1. A يتابع B، وB ينشر قصة نشطة → تظهر ضمن مجموعات A مع صاحبها.
 *  2. القصة المنتهية لا تدخل المجموعات.
 *  3. قصة الحساب نفسه تظهر في مجموعته (قصتك).
 *  4. فشل استعلام follows ليس نجاحاً وهمياً بقصص الحساب الحالي فقط.
 *  5. فشل تضمين الصوت الاختياري يعيد الاستعلام الاحتياطي ولا يُسقط القصة.
 *  6. فشل profiles لا يُسقط القصة (تبقى بصاحب null).
 *  7. تكرار نفس القصة في النتيجة لا ينتج قصة مكررة في المجموعة.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';

import { fetchViewerStories, STORY_COLUMNS } from './storiesData';

const ACCOUNT_A = 'a0000000-0000-4000-8000-00000000000a';
const ACCOUNT_B = 'b0000000-0000-4000-8000-00000000000b';

type Row = Record<string, unknown>;

type FakeDb = {
  tables: Record<string, Row[]>;
  errors: {
    follows?: { message: string; code?: string };
    stories?: { message: string; code?: string };
    storiesFirstSelect?: { message: string; code?: string };
    profiles?: { message: string; code?: string };
  };
  queries: string[];
};

function makeRow(overrides: Row = {}): Row {
  return {
    id: '51000000-0000-4000-8000-000000000001',
    user_id: ACCOUNT_B,
    media_url: '/icons/icon-192.png',
    media_type: 'photo',
    thumbnail_url: null,
    caption: 'قصة B',
    is_close_friends: false,
    duration_seconds: 60,
    timed_texts: [],
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    filter_key: null,
    original_story_id: null,
    share_type: 'original',
    sound_id: null,
    sound_trim_start: null,
    sound_trim_end: null,
    ...overrides,
  };
}

function builderFor(db: FakeDb, table: string, state: {
  columns: string;
  filters: Array<(row: Row) => boolean>;
  orderBy?: { column: string; ascending: boolean };
}) {
  const builder: Record<string, unknown> = {};
  Object.assign(builder, {
    select: (columns: string) => {
      state.columns = columns;
      db.queries.push(`${table}:${columns}`);
      return builder;
    },
    eq: (column: string, value: unknown) => {
      state.filters.push(row => row[column] === value);
      return builder;
    },
    in: (column: string, values: unknown[]) => {
      state.filters.push(row => values.includes(row[column]));
      return builder;
    },
    gt: (column: string, value: unknown) => {
      state.filters.push(row => {
        const rowValue = row[column];
        if (typeof rowValue === 'string' && typeof value === 'string'
          && !Number.isNaN(Date.parse(rowValue)) && !Number.isNaN(Date.parse(value))) {
          return Date.parse(rowValue) > Date.parse(value);
        }
        return rowValue > value;
      });
      return builder;
    },
    order: (column: string, options?: { ascending?: boolean }) => {
      state.orderBy = { column, ascending: options?.ascending !== false };
      return builder;
    },
  });

  const applyError = () => {
    if (table === 'follows' && db.errors.follows) {
      return { data: null, error: db.errors.follows };
    }
    if (table === 'profiles' && db.errors.profiles) {
      return { data: null, error: db.errors.profiles };
    }
    if (table === 'stories') {
      if (db.errors.storiesFirstSelect && state.columns.includes('sounds(')) {
        const error = db.errors.storiesFirstSelect;
        db.errors.storiesFirstSelect = undefined;
        return { data: null, error };
      }
      if (db.errors.stories) return { data: null, error: db.errors.stories };
    }
    let rows = (db.tables[table] ?? []).filter(row => state.filters.every(filter => filter(row)));
    if (state.orderBy) {
      const { column, ascending } = state.orderBy;
      rows = [...rows].sort((left, right) => {
        const comparison = String(left[column]).localeCompare(String(right[column]));
        return ascending ? comparison : -comparison;
      });
    }
    // select('*') لا يتضمن تضمين sounds؛ الصفوف الوهمية بلا sounds أصلاً.
    if (!state.columns.includes('*')) {
      // يكفي للاختبار أن نعيد الصفوف كما هي؛ normalizeStoryRow يقرأ الحقول.
    }
    return { data: rows, error: null };
  };

  const listResult = () => applyError();

  Object.assign(builder, {
    maybeSingle: async () => {
      const result = listResult();
      if (result.error) return { data: null, error: result.error };
      return { data: (result.data as Row[])[0] ?? null, error: null };
    },
    single: async () => {
      const result = listResult();
      if (result.error) return { data: null, error: result.error };
      return { data: (result.data as Row[])[0] ?? null, error: null };
    },
    then: (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(listResult()).then(resolve, reject),
    catch: (reject: (reason: unknown) => unknown) => Promise.resolve(listResult()).catch(reject),
    finally: (run: () => void) => Promise.resolve(listResult()).finally(run),
  });

  return builder;
}

function createFakeClient(db: FakeDb): Pick<SupabaseClient, 'from'> {
  return {
    from: (table: string) => builderFor(db, table, { columns: '*', filters: [] }) as never,
  };
}

function baseDb(): FakeDb {
  return {
    tables: {
      profiles: [
        { id: ACCOUNT_A, username: 'account_a', full_name: 'A', display_name: 'A', avatar_url: null, gender: null, is_verified: false },
        { id: ACCOUNT_B, username: 'account_b', full_name: 'B', display_name: 'B', avatar_url: null, gender: null, is_verified: false },
      ],
      follows: [{ follower_id: ACCOUNT_A, following_id: ACCOUNT_B }],
      stories: [makeRow()],
    },
    errors: {},
    queries: [],
  };
}

test('A يتابع B: قصة B النشطة تظهر في مجموعات A مع صاحبها', async () => {
  const db = baseDb();
  const result = await fetchViewerStories(createFakeClient(db), ACCOUNT_A);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.followedIds, [ACCOUNT_B]);
  assert.equal(result.groups[ACCOUNT_B]?.length, 1);
  assert.equal(result.groups[ACCOUNT_B][0].id, '51000000-0000-4000-8000-000000000001');
  assert.equal(result.groups[ACCOUNT_B][0].caption, 'قصة B');
  assert.equal(result.groups[ACCOUNT_B][0].author?.username, 'account_b');
  assert.equal(db.queries.some(query => query.startsWith('stories:') && query.includes('sounds(')), true);
});

test('القصة المنتهية لا تدخل مجموعات A وتظهر قصة الحساب نفسه في قصتك', async () => {
  const db = baseDb();
  db.tables.stories.push(
    makeRow({
      id: '51000000-0000-4000-8000-000000000002',
      user_id: ACCOUNT_B,
      created_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
      expires_at: new Date(Date.now() - 60 * 1000).toISOString(),
    }),
    makeRow({
      id: '51000000-0000-4000-8000-000000000003',
      user_id: ACCOUNT_A,
      caption: 'قصتي',
    }),
  );
  const result = await fetchViewerStories(createFakeClient(db), ACCOUNT_A);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.groups[ACCOUNT_B].map(story => story.id), ['51000000-0000-4000-8000-000000000001']);
  assert.deepEqual(result.groups[ACCOUNT_A].map(story => story.id), ['51000000-0000-4000-8000-000000000003']);
  assert.equal(result.groups[ACCOUNT_A][0].author?.username, 'account_a');
});

test('فشل استعلام follows يعيد ok=false بلا نجاح وهمي بقصص الحساب الحالي فقط', async () => {
  const db = baseDb();
  db.tables.stories.push(makeRow({
    id: '51000000-0000-4000-8000-000000000003',
    user_id: ACCOUNT_A,
    caption: 'قصتي',
  }));
  db.errors.follows = { message: 'permission denied for table follows', code: '42501' };
  const result = await fetchViewerStories(createFakeClient(db), ACCOUNT_A);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.stage, 'follows');
    assert.match(result.error, /permission denied/);
  }
});

test('فشل الصوت الاختياري في الاستعلام الأول يعيد select(*) وتظهر القصة', async () => {
  const db = baseDb();
  db.errors.storiesFirstSelect = {
    message: "Could not find a relationship between 'stories' and 'sounds' in the schema cache",
    code: 'PGRST200',
  };
  const result = await fetchViewerStories(createFakeClient(db), ACCOUNT_A);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.groups[ACCOUNT_B]?.length, 1);
  assert.equal(db.queries.some(query => query === 'stories:*'), true);
});

test('فشل استعلام profiles لا يُسقط القصة ويُبلّغ authorsError', async () => {
  const db = baseDb();
  db.errors.profiles = { message: 'profiles read failed' };
  const result = await fetchViewerStories(createFakeClient(db), ACCOUNT_A);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.groups[ACCOUNT_B]?.length, 1);
  assert.equal(result.groups[ACCOUNT_B][0].author, null);
  assert.match(result.authorsError ?? '', /profiles read failed/);
});

test('فشل استعلام stories بعد الاستعلام الاحتياطي يعيد فشلاً واضحاً لا قائمة فارغة', async () => {
  const db = baseDb();
  db.errors.stories = { message: 'story query failed' };
  const result = await fetchViewerStories(createFakeClient(db), ACCOUNT_A);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.stage, 'stories');
    assert.match(result.error, /story query failed/);
  }
});

test('تكرار الصف نفسه في نتيجة القصص لا يكرر القصة في المجموعة', async () => {
  const db = baseDb();
  db.tables.stories.push(makeRow());
  const result = await fetchViewerStories(createFakeClient(db), ACCOUNT_A);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.groups[ACCOUNT_B]?.length, 1);
  assert.equal(STORY_COLUMNS.includes('sounds(source_video_url)'), true);
});
