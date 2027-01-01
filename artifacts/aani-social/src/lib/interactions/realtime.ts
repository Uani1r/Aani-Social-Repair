import { useEffect } from "react";
import type {
  RealtimeChannel,
  RealtimePostgresChangesPayload,
} from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "../supabase";
import { registerRealtimeReconnect } from "../realtimeReconnect";
import { hydratePostIds, hydrateSavesCount } from "./hydration";
import { patchCache } from "./store";
import type { InteractionSnapshot, RawRow } from "./types";

const REBUILD_COOLDOWN_MS = 5000;
export const POST_HYDRATION_FLUSH_MS = 450;

type TimerHandle = ReturnType<typeof setTimeout>;

interface ChangePayload {
  eventType?: string;
  new?: unknown;
  old?: unknown;
}

function nonEmptyRecord(value: unknown): RawRow | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as RawRow;
  return Object.keys(record).length > 0 ? record : null;
}

export interface RealtimeChangeDeps {
  userId: string;
  hydratePostIds: typeof hydratePostIds;
  hydrateSavesCount: typeof hydrateSavesCount;
  patchCache: typeof patchCache;
  dispatchEvent?: (event: Event) => void;
  setTimer?: (handler: () => void, timeout: number) => TimerHandle;
  clearTimer?: (handle: TimerHandle) => void;
}

export interface RealtimeChangeProcessor {
  handleChange: (payload: ChangePayload, table: string) => void;
  dispose: () => void;
}

/**
 * معالجة أحداث Realtime لجدول واحد لكل حدث:
 * - posts: تحديث عدّادات المنشور المتأثر ثم مزامنة تفاعلاته.
 * - reposts: إشعار قائمة الملف الشخصي فقط (aani:repost-changed) ومزامنة
 *   تفاعلات المنشور المتأثر — لا إعادة جلب للرئيسية أو الريلز.
 * - likes/comments: مزامنة تفاعلات المنشور المتأثر فقط.
 * - bookmarks: تحديث عدد الحفظ وإشعار المحفوظات ثم مزامنة المنشور المتأثر.
 *
 * المزامنة تُجمَّع في مؤقت واحد (450ms) فلا تتكرر الطلبات عند تتابع الأحداث.
 */
export function createRealtimeChangeProcessor(
  deps: RealtimeChangeDeps,
): RealtimeChangeProcessor {
  const dirtyPosts = new Set<string>();
  let flushTimer: TimerHandle | null = null;
  let disposed = false;

  const dispatch =
    deps.dispatchEvent ??
    ((event: Event) => {
      if (typeof window !== "undefined") window.dispatchEvent(event);
    });
  const setTimer =
    deps.setTimer ??
    ((handler: () => void, timeout: number) => setTimeout(handler, timeout));
  const clearTimer = deps.clearTimer ?? ((handle: TimerHandle) => clearTimeout(handle));

  const flushHydration = () => {
    flushTimer = null;
    const ids = Array.from(dirtyPosts);
    dirtyPosts.clear();

    if (ids.length > 0) {
      void deps.hydratePostIds(ids, deps.userId, { force: true });
    }
  };

  const scheduleHydration = (postId: string) => {
    if (disposed) return;
    dirtyPosts.add(postId);
    if (flushTimer !== null) return;

    flushTimer = setTimer(() => {
      if (disposed) return;
      flushHydration();
    }, POST_HYDRATION_FLUSH_MS);
  };

  const handleChange = (payload: ChangePayload, table: string) => {
    if (disposed) return;

    const eventType = typeof payload.eventType === "string"
      ? payload.eventType.toUpperCase()
      : "";
    const record = eventType === "DELETE"
      ? nonEmptyRecord(payload.old)
      : eventType === "INSERT" || eventType === "UPDATE"
        ? nonEmptyRecord(payload.new)
        : nonEmptyRecord(payload.new) ?? nonEmptyRecord(payload.old);

    // في DELETE قد يكون old صفاً بالمفتاح الأساسي فقط (RLS)، فلا يشترط وجود
    // post_id لمعالجة reposts؛ لكن لا بد من كائن حدث غير فارغ.
    if (!record) return;

    const postId = String(
      table === "posts" ? record.id ?? "" : record.post_id ?? "",
    );

    if (table === "posts") {
      if (!postId) return;
      const counts: Partial<Pick<InteractionSnapshot, "likes" | "comments" | "reposts" | "shares">> = {};
      if (typeof record.likes_count === "number") counts.likes = record.likes_count;
      if (typeof record.comments_count === "number") counts.comments = record.comments_count;
      if (typeof record.reposts_count === "number") counts.reposts = record.reposts_count;
      if (typeof record.shares_count === "number") counts.shares = record.shares_count;
      if (Object.keys(counts).length > 0) {
        deps.patchCache(postId, deps.userId, counts);
      }
      scheduleHydration(postId);
      return;
    }

    if (table === "reposts") {
      // حدث Realtime من جدول reposts (نشر شخص آخر أو إلغاء إعادة نشر) يحدّث
      // قائمة الملف الشخصي وحدها (aani:repost-changed) وتفاعلات المنشور المتأثر
      // إن كان post_id متاحاً. في DELETE قد يحمل old المفتاح الأساسي وحده،
      // فيُرسل الحدث العام دون post_id ولا تُجبَر مزامنة بمعرّف غير موجود.
      dispatch(
        new CustomEvent(
          "aani:repost-changed",
          { detail: postId ? { postId } : {} },
        ),
      );
      if (postId) scheduleHydration(postId);
      return;
    }

    if (!postId) return;

    if (table === "likes" || table === "comments") {
      scheduleHydration(postId);
      return;
    }

    if (table === "bookmarks") {
      void deps.hydrateSavesCount([postId], deps.userId);
      dispatch(
        new CustomEvent("aani:saved-posts-changed", {
          detail: { userId: deps.userId, postId },
        }),
      );
      scheduleHydration(postId);
    }
  };

  return {
    handleChange,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (flushTimer !== null) {
        clearTimer(flushTimer);
        flushTimer = null;
      }
      dirtyPosts.clear();
    },
  };
}

export interface BuildChannelDeps {
  channelFactory?: (name: string) => RealtimeChannel;
  removeChannel?: (channel: RealtimeChannel) => Promise<unknown>;
  hydratePostIds?: typeof hydratePostIds;
  hydrateSavesCount?: typeof hydrateSavesCount;
  patchCache?: typeof patchCache;
  dispatchEvent?: (event: Event) => void;
  setTimer?: (handler: () => void, timeout: number) => TimerHandle;
  clearTimer?: (handle: TimerHandle) => void;
}

export function buildChannel(
  userId: string,
  onBroken: () => void,
  deps: BuildChannelDeps = {},
): { channel: RealtimeChannel; dispose: () => Promise<boolean> } {
  const createChannel =
    deps.channelFactory ?? ((name: string) => supabase.channel(name));
  const removeChannel =
    deps.removeChannel ??
    ((channel: RealtimeChannel) => supabase.removeChannel(channel));
  const processor = createRealtimeChangeProcessor({
    userId,
    hydratePostIds: deps.hydratePostIds ?? hydratePostIds,
    hydrateSavesCount: deps.hydrateSavesCount ?? hydrateSavesCount,
    patchCache: deps.patchCache ?? patchCache,
    dispatchEvent: deps.dispatchEvent,
    setTimer: deps.setTimer,
    clearTimer: deps.clearTimer,
  });

  let channel: RealtimeChannel = createChannel(`aani-interactions-${userId}`);

  // post_feedback وpost_shares أُزيلتا من الاشتراك لتوفير اتصالات Realtime المجانية:
  // عدّاداتهما تصلك عبر تحديثات جدول posts نفسه، والتغذية الراجعة الخاصة
  // بالمستخدم ومؤشر "شاركتُ" لا يحتاجان تحديثاً حياً لحظياً.
  // saved_posts هو جدول قديم اختياري؛ bookmarks هو المرجع القانوني.
  (["posts", "likes", "comments", "reposts", "bookmarks"] as const).forEach(
    (table) => {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        (payload) =>
          processor.handleChange(
            payload as unknown as ChangePayload,
            table,
          ),
      );
    },
  );

  channel.subscribe((status) => {
    // نتجاهل الخطأ صامتاً (بلا نافذة خطأ) ونعيد بناء القناة تلقائياً.
    if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
      onBroken();
    }
  });

  let processorDisposed = false;
  let disposePromise: Promise<boolean> | null = null;
  const dispose = (): Promise<boolean> => {
    // كل الاستدعاءات المتزامنة أثناء المحاولة نفسها
    // تشترك في الوعد نفسه.
    if (disposePromise) {
      return disposePromise;
    }
    // تنظيف المعالج مرة واحدة فقط.
    if (!processorDisposed) {
      processorDisposed = true;
      processor.dispose();
    }
    const attempt = (async (): Promise<boolean> => {
      try {
        const result = await removeChannel(channel);
        return result === "ok";
      } catch {
        return false;
      }
    })();
    let trackedAttempt: Promise<boolean>;
    trackedAttempt = attempt.then(success => {
      // بعد الفشل فقط نسمح بمحاولة جديدة لاحقاً.
      // لا نمسح وعد محاولة أحدث.
      if (!success && disposePromise === trackedAttempt) {
        disposePromise = null;
      }
      return success;
    });
    disposePromise = trackedAttempt;
    return trackedAttempt;
  };
  return {
    channel,
    dispose,
  };
}

export function useInteractionRealtime(
  userId: string | null | undefined,
): void {
  useEffect(() => {
    if (!supabaseConfigured || !userId) return;
    let disposed = false;
    let rebuilding = false;
    let rebuildQueued = false;
    let lastRebuildAt = 0;
    let current: ReturnType<typeof buildChannel> | null = null;
    const rebuildChannel = async (): Promise<void> => {
      if (disposed) return;
      // لا نسمح ببدء عملية إعادة بناء متزامنة.
      if (rebuilding) {
        rebuildQueued = true;
        return;
      }
      const active = current;
      if (!active) {
        rebuildQueued = true;
        return;
      }
      // لا نعيد بناء قناة ما زالت متصلة أو في طور الاتصال.
      const channelState: string = active.channel.state;
      if (channelState === "joined" || channelState === "joining") {
        return;
      }
      const now = Date.now();
      if (now - lastRebuildAt < REBUILD_COOLDOWN_MS) {
        return;
      }
      rebuilding = true;
      lastRebuildAt = now;
      try {
        // ننتظر إزالة القناة القديمة قبل إنشاء القناة الجديدة.
        const removalSucceeded = await active.dispose();
        // إذا فشلت الإزالة لا ننشئ قناة بديلة، ولا نعيد المحاولة فوراً.
        if (!removalSucceeded) {
          rebuildQueued = false;
          return;
        }
        // ربما غادر المستخدم المكون أثناء انتظار إزالة القناة.
        if (disposed || current !== active) {
          return;
        }
        current = buildChannel(userId, () => {
          void rebuildChannel();
        });
      } finally {
        rebuilding = false;
        // إذا وصلت إشارة إعادة بناء أثناء العملية،
        // نعيد تقييم الحالة بعد انتهاء العملية الحالية.
        if (rebuildQueued && !disposed) {
          rebuildQueued = false;
          void rebuildChannel();
        }
      }
    };
    // تعريف rebuildChannel أصبح قبل إنشاء القناة الأولية،
    // فلا توجد إحالة إلى متغير لم يدخل نطاق التهيئة بعد.
    current = buildChannel(userId, () => {
      void rebuildChannel();
    });
    // معالجة أي طلب إعادة بناء وصل أثناء إنشاء القناة الأولية.
    if (rebuildQueued) {
      rebuildQueued = false;
      void rebuildChannel();
    }
    const offReconnect = registerRealtimeReconnect(() => {
      void rebuildChannel();
    });
    return () => {
      disposed = true;
      rebuildQueued = false;
      offReconnect();
      const active = current;
      current = null;
      if (active) {
        void active.dispose();
      }
    };
  }, [userId]);
}
