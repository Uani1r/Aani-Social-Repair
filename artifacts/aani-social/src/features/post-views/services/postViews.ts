import { supabase, supabaseConfigured } from '@/lib/supabase';
import type { Post } from '@/lib/types';

/** شرط الظهور: 50% من مربع المنشور على الأقل. */
export const POST_VIEW_MIN_RATIO = 0.5;

/** مدة بقاء الظهور المطلوبة قبل اعتبار المنشور مشاهداً. */
export const POST_VIEW_DWELL_MS = 1000;

export type PostIdentity = Pick<Post, 'id' | 'user_id' | 'reposter_id'>;

export type PostViewRecordResult = {
  ok: boolean;
  /** العدد الحقيقي من قاعدة البيانات بعد نجاح التسجيل (لا زيادة محلية). */
  viewCount?: number;
};

export type PostViewsService = {
  fetchCounts: (postIds: string[]) => Promise<Record<string, number> | null>;
  recordView: (postId: string) => Promise<PostViewRecordResult>;
};

type TimerApi = {
  set: (callback: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

const defaultTimerApi: TimerApi = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const parseViewCount = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.floor(value));
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
};

/** هل يُظهر صاحب الحساب شارة المشاهدات؟ الشرط الصارم: true فقط. */
export function shouldShowPostViews(value: boolean | null | undefined): boolean {
  return value === true;
}

/**
 * المنشور الأصلي المنشور لصاحب الملف: بلا إعادة نشر (reposter_id غائب) ومن
 * صاحب الملف نفسه. تُستبعد إعادات النشر والمنشورات المشار فيها.
 */
export function isEligibleProfilePost(
  post: PostIdentity,
  profileUserId: string | null | undefined,
): boolean {
  if (!profileUserId || !post.id) return false;
  return post.user_id === profileUserId && !post.reposter_id;
}

/** هل يُسجّل لهذا المشاهد مشاهدة على هذا المنشور؟ صاحب المنشور مستثنى. */
export function canRecordPostView(
  post: PostIdentity,
  viewerId: string | null | undefined,
  profileUserId?: string | null,
): boolean {
  if (!viewerId) return false;
  if (profileUserId && !isEligibleProfilePost(post, profileUserId)) return false;
  return post.user_id !== viewerId;
}

/** هل يحقق مربع المنشور شرط الظهور (متقاطع وبنسبة 50% على الأقل)؟ */
export function isPostVisibleEnough(
  entry: Pick<IntersectionObserverEntry, 'isIntersecting' | 'intersectionRatio'>,
): boolean {
  return entry.isIntersecting && entry.intersectionRatio >= POST_VIEW_MIN_RATIO;
}

export type PostViewTracker = {
  updateVisibility: (
    postId: string,
    entry: Pick<IntersectionObserverEntry, 'isIntersecting' | 'intersectionRatio'>,
  ) => void;
  dispose: () => void;
  isRecorded: (postId: string) => boolean;
  hasPendingTimer: (postId: string) => boolean;
};

/**
 * متتبّع خالص لشروط تسجيل المشاهدة:
 * - يبدأ مؤقتاً مدته POST_VIEW_DWELL_MS عند بلوغ 50% ظهوراً.
 * - يلغي المؤقت إذا خرج المنشور عن الشرط قبل انتهاء المدة.
 * - لا يكرر التسجيل لحساب واحد على منشور واحد، ولا يرسل طلباً متزامناً مكرراً.
 * - عند فشل التسجيل لا يُعلَّم المنشور مسجَّلاً ولا يُبلَّغ المكوّن بأي زيادة.
 */
export function createPostViewTracker(options: {
  canRecord: (postId: string) => boolean;
  requestRecord: (postId: string) => Promise<PostViewRecordResult>;
  onRecorded?: (postId: string, viewCount?: number) => void;
  dwellMs?: number;
  timers?: TimerApi;
}): PostViewTracker {
  const dwellMs = options.dwellMs ?? POST_VIEW_DWELL_MS;
  const timers = options.timers ?? defaultTimerApi;
  const recorded = new Set<string>();
  const inFlight = new Set<string>();
  const pending = new Map<string, unknown>();

  const clearPending = (postId: string) => {
    const handle = pending.get(postId);
    if (handle === undefined) return;
    pending.delete(postId);
    timers.clear(handle);
  };

  const record = async (postId: string) => {
    if (recorded.has(postId) || inFlight.has(postId)) return;
    if (!options.canRecord(postId)) return;
    inFlight.add(postId);
    try {
      const result = await options.requestRecord(postId);
      if (!result.ok) return;
      recorded.add(postId);
      options.onRecorded?.(postId, result.viewCount);
    } catch {
      // فشل الطلب: يبقى المنشور غير مسجَّل كي يمكن إعادة المحاولة لاحقاً.
    } finally {
      inFlight.delete(postId);
    }
  };

  return {
    updateVisibility(postId, entry) {
      if (!postId) return;
      if (!options.canRecord(postId)) {
        clearPending(postId);
        return;
      }
      if (!isPostVisibleEnough(entry)) {
        clearPending(postId);
        return;
      }
      if (recorded.has(postId) || inFlight.has(postId) || pending.has(postId)) return;
      const handle = timers.set(() => {
        pending.delete(postId);
        void record(postId);
      }, dwellMs);
      pending.set(postId, handle);
    },
    dispose() {
      for (const handle of pending.values()) timers.clear(handle);
      pending.clear();
    },
    isRecorded: postId => recorded.has(postId),
    hasPendingTimer: postId => pending.has(postId),
  };
}

/** قراءة أعداد المشاهدات للمنشورات المسموح للمشاهد برؤيتها. */
export async function fetchPostViewCounts(
  postIds: string[],
): Promise<Record<string, number> | null> {
  const ids = Array.from(new Set(postIds.filter(id => typeof id === 'string' && id)));
  if (!ids.length) return {};
  if (!supabaseConfigured) return {};

  try {
    const { data, error } = await supabase.rpc('aani_get_post_view_counts', {
      p_post_ids: ids,
    });
    if (error) {
      console.warn('[post-views] تعذر جلب أعداد المشاهدات:', error.message ?? error);
      return null;
    }

    const counts: Record<string, number> = {};
    if (Array.isArray(data)) {
      for (const row of data) {
        if (!row || typeof row !== 'object') continue;
        const record = row as Record<string, unknown>;
        const postId = record.post_id;
        const count = parseViewCount(record.view_count);
        if (typeof postId === 'string' && postId && count !== null) {
          counts[postId] = count;
        }
      }
    }
    return counts;
  } catch (error) {
    console.warn('[post-views] تعذر جلب أعداد المشاهدات:', error);
    return null;
  }
}

/** تسجيل مشاهدة واحدة وإرجاع العدد الحقيقي من قاعدة البيانات. */
export async function recordPostView(postId: string): Promise<PostViewRecordResult> {
  if (!postId || !supabaseConfigured) return { ok: false };

  try {
    const { data, error } = await supabase.rpc('aani_record_post_view', {
      p_post_id: postId,
    });
    if (error) {
      console.warn('[post-views] تعذر تسجيل المشاهدة:', error.message ?? error);
      return { ok: false };
    }
    const viewCount = parseViewCount(data);
    return viewCount === null ? { ok: true } : { ok: true, viewCount };
  } catch (error) {
    console.warn('[post-views] تعذر تسجيل المشاهدة:', error);
    return { ok: false };
  }
}

export const supabasePostViewsService: PostViewsService = {
  fetchCounts: fetchPostViewCounts,
  recordView: recordPostView,
};
