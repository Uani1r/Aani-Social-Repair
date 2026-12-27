/**
 * عميل Supabase وهمي معزول لاختبار استعادة قائمة «الاقتراحات» بعد زيارة حساب.
 *
 * يعمل فقط عندما تضع صفحة الاختبار العلم
 * `window.__aaniSuggestionsRestoreFixture`، فلا يتأثر أي اختبار متصفح آخر.
 * البيانات ثابتة في الذاكرة: 30 اقتراحاً (صفحتان) وإشعار متابعة واحد، ويُسجَّل
 * كل نداء RPC للاقتراحات في `window.__aaniSuggestionsRestoreLog` كي يثبت
 * الاختبار أن الرجوع لا يفتح جلسة اقتراحات جديدة ولا يجلب صفحة أولى.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const SUGGESTIONS_RESTORE_FIXTURE_COUNT = 30;

const ACTOR_ID = 'b0000000-0000-4000-8000-00000000000c';

export type SuggestionsRestoreLog = {
  suggestionCalls: Array<{ limit: number; offset: number; seed: string }>;
};

function logEntry(): SuggestionsRestoreLog {
  if (typeof window === 'undefined') return { suggestionCalls: [] };
  const holder = window as unknown as { __aaniSuggestionsRestoreLog?: SuggestionsRestoreLog };
  if (!holder.__aaniSuggestionsRestoreLog) holder.__aaniSuggestionsRestoreLog = { suggestionCalls: [] };
  return holder.__aaniSuggestionsRestoreLog;
}

export function suggestionFixtureRows(): Array<Record<string, unknown>> {
  return Array.from({ length: SUGGESTIONS_RESTORE_FIXTURE_COUNT }, (_, index) => {
    const position = index + 1;
    return {
      id: `s-${String(position).padStart(2, '0')}`,
      username: `suggested_${position}`,
      full_name: `حساب مقترح ${position}`,
      display_name: `حساب مقترح ${position}`,
      avatar_url: null,
      is_verified: false,
      is_private: false,
      follows_me: false,
      mutual_count: 0,
      reason: 'discovery',
      reason_name: 'حساب مقترح لك',
    };
  });
}

const NOTIFICATION_ROW = {
  id: 'n-1',
  content: 'بدأ بمتابعتك',
  type: 'follow',
  is_read: false,
  created_at: '2026-12-27T10:00:00.000Z',
  content_kind: null,
  metadata: null,
  reference_id: null,
  entity_id: null,
  actor_id: ACTOR_ID,
  comment_id: null,
};

const PROFILES: Record<string, Record<string, unknown>> = {
  [ACTOR_ID]: {
    id: ACTOR_ID,
    username: 'follower_actor',
    full_name: 'متابع تجريبي',
    display_name: 'متابع تجريبي',
    avatar_url: null,
    gender: 'male',
    is_verified: false,
  },
};

type QueryState = {
  table: string;
  columns: string;
  range: [number, number] | null;
  inIds: string[];
  update: Record<string, unknown> | null;
};

function createBuilder(state: QueryState) {
  const finish = async () => {
    if (state.update) return { data: null, error: null };
    if (state.table === 'notifications') {
      // الاستعلام الأول يطلب أعمدة العرض، والثاني أعمدة المرجع/الفاعل.
      if (state.columns.includes('reference_id')) {
        return { data: [NOTIFICATION_ROW], error: null };
      }
      return { data: [NOTIFICATION_ROW], error: null };
    }
    if (state.table === 'profiles') {
      const rows = state.inIds
        .map(id => PROFILES[id])
        .filter((row): row is Record<string, unknown> => Boolean(row));
      return { data: rows, error: null };
    }
    if (state.table === 'comments') return { data: [], error: null };
    if (state.table === 'follow_requests') return { data: [], error: null };
    return { data: [], error: null };
  };

  const builder: Record<string, unknown> = {
    select: (columns: string) => {
      state.columns = String(columns ?? '');
      return builder;
    },
    update: (patch: Record<string, unknown>) => {
      state.update = patch;
      return builder;
    },
    eq: () => builder,
    not: () => builder,
    neq: () => builder,
    order: () => builder,
    range: (from: number, to: number) => {
      state.range = [from, to];
      return builder;
    },
    in: (_column: string, ids: string[]) => {
      state.inIds = Array.isArray(ids) ? ids : [];
      return builder;
    },
    returns: () => builder,
    maybeSingle: finish,
    single: finish,
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      finish().then(resolve, reject),
  };
  return builder;
}

export function createSuggestionsRestoreFixtureClient(): SupabaseClient {
  return {
    from: (table: string) => createBuilder({ table, columns: '', range: null, inIds: [], update: null }),
    rpc: (name: string, params?: Record<string, unknown>) => {
      if (name === 'aani_get_user_suggestions') {
        const limit = Math.max(1, Math.min(50, Number(params?.p_limit) || 20));
        const offset = Math.max(0, Math.trunc(Number(params?.p_offset) || 0));
        const seed = typeof params?.p_seed === 'string' ? params.p_seed : '';
        logEntry().suggestionCalls.push({ limit, offset, seed });
        return Promise.resolve({
          data: suggestionFixtureRows().slice(offset, offset + limit),
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    },
    channel: () => {
      const channel = {
        on: () => channel,
        subscribe: () => channel,
        unsubscribe: () => Promise.resolve('ok'),
      };
      return channel;
    },
    removeChannel: () => Promise.resolve('ok'),
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
    storage: {
      from: () => ({
        createSignedUrl: () => Promise.resolve({ data: null, error: { message: 'fixture' } }),
      }),
    },
  } as unknown as SupabaseClient;
}
