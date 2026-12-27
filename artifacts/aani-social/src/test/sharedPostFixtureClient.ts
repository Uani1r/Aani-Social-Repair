/**
 * عميل Supabase وهمي معزول لاختبارات بطاقة المشاركة في الرسائل.
 *
 * يعمل فقط عندما تضع صفحة shared-post-preview-test.html العلم
 * `window.__aaniSharedPostFixture`، فلا يتأثر أي اختبار متصفح آخر. البيانات
 * كلها ثابتة في الذاكرة، وتأخير الاستجابة أو الفشل يُضبطان من الاختبار عبر
 * نفس العلم، بلا شبكة ولا مشروع Supabase.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type SharedPostFixtureFlags = {
  /** تأخير استجابة جدول posts بالمللي ثانية. */
  delayMs?: number;
  /** تأخير استجابة جدول profiles بالمللي ثانية. */
  profileDelayMs?: number;
  /** إفشال جلب المنشور (يُعاد خطأ بدل الصف). */
  failPosts?: boolean;
  /** إفشال جلب الملف الشخصي. */
  failProfiles?: boolean;
  /** لاحقة رابط الوسائط لتمييز بيانات جديدة بعد انتهاء الكاش. */
  mediaVersion?: string;
};

export type SharedPostFixtureCall = {
  table: string;
  id: string;
  at: number;
};

const AUTHOR_ID = 'b0000000-0000-4000-8000-00000000000b';
const BASE_MEDIA = 'https://media.test.invalid/shared-post-fixture';

export const SHARED_POST_FIXTURE_MEDIA = {
  image: `${BASE_MEDIA}/image.svg`,
  video: `${BASE_MEDIA}/reel.webm`,
};

type FixturePost = {
  id: string;
  user_id: string;
  content: string;
  post_metadata: unknown[];
  media_url: string | null;
  media_urls: string[];
  type: string;
};

function fixturePosts(flags: SharedPostFixtureFlags): Record<string, FixturePost> {
  const version = typeof flags.mediaVersion === 'string' && flags.mediaVersion
    ? `?v=${encodeURIComponent(flags.mediaVersion)}`
    : '';
  const imageUrl = `${SHARED_POST_FIXTURE_MEDIA.image}${version}`;
  const videoUrl = `${SHARED_POST_FIXTURE_MEDIA.video}${version}`;

  const post = (id: string, overrides: Partial<FixturePost>): FixturePost => ({
    id,
    user_id: AUTHOR_ID,
    content: '',
    post_metadata: [],
    media_url: null,
    media_urls: [],
    type: 'text',
    ...overrides,
  });

  return {
    'reel-fixture': post('reel-fixture', {
      type: 'reel',
      content: 'ريل اختبار معزول',
      media_url: videoUrl,
      media_urls: [videoUrl],
    }),
    'image-fixture': post('image-fixture', {
      type: 'photo',
      content: 'منشور صورة اختبار معزول',
      media_url: imageUrl,
      media_urls: [imageUrl],
    }),
    'text-fixture': post('text-fixture', {
      type: 'text',
      content: 'منشور نصي اختبار معزول',
    }),
  };
}

const PROFILES: Record<string, Record<string, unknown>> = {
  [AUTHOR_ID]: {
    id: AUTHOR_ID,
    username: 'fixture_author',
    full_name: 'كاتب الاختبار',
    display_name: 'كاتب الاختبار',
    avatar_url: null,
    gender: 'male',
    is_verified: false,
  },
};

function readFlags(): SharedPostFixtureFlags {
  if (typeof window === 'undefined') return {};
  const flags = (window as unknown as { __aaniSharedPostFixture?: SharedPostFixtureFlags }).__aaniSharedPostFixture;
  return flags ?? {};
}

function wait(ms: number): Promise<void> {
  if (!(ms > 0)) return Promise.resolve();
  return new Promise(resolve => setTimeout(resolve, ms));
}

function recordCall(table: string, id: string): void {
  if (typeof window === 'undefined') return;
  const holder = window as unknown as { __aaniSharedPostFetchLog?: SharedPostFixtureCall[] };
  if (!Array.isArray(holder.__aaniSharedPostFetchLog)) holder.__aaniSharedPostFetchLog = [];
  holder.__aaniSharedPostFetchLog.push({ table, id, at: Date.now() });
}

type QueryState = {
  filters: Record<string, string>;
};

function createBuilder(table: string, state: QueryState) {
  const finish = async () => {
    const flags = readFlags();
    const delay = table === 'posts' ? (flags.delayMs ?? 0) : (flags.profileDelayMs ?? 0);
    await wait(delay);
    const id = state.filters.id ?? '';
    recordCall(table, id);
    if (table === 'posts') {
      if (flags.failPosts) {
        return { data: null, error: { message: 'fixture posts failure' } };
      }
      const row = fixturePosts(flags)[id];
      return { data: row ? { ...row } : null, error: null };
    }
    if (table === 'profiles') {
      if (flags.failProfiles) {
        return { data: null, error: { message: 'fixture profiles failure' } };
      }
      const row = PROFILES[id];
      return { data: row ? { ...row } : null, error: null };
    }
    return { data: null, error: null };
  };

  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: (column: string, value: unknown) => {
      state.filters[column] = String(value);
      return builder;
    },
    maybeSingle: finish,
    single: finish,
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      finish().then(resolve, reject),
  };
  return builder;
}

export function createSharedPostFixtureClient(): SupabaseClient {
  return {
    from: (table: string) => createBuilder(table, { filters: {} }),
  } as unknown as SupabaseClient;
}
