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
  onSubscribed?: () => void;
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

  // اشترك فقط في الأحداث التي تؤثر فعلياً في عدادات وتفاعلات المنشورات.
  // posts: تحديث العدادات يصل عبر UPDATE.
  // likes/comments/reposts/bookmarks: التغيير المؤثر هو INSERT أو DELETE.
  const realtimeSubscriptions = [
    { table: "posts", event: "UPDATE" },
    { table: "likes", event: "INSERT" },
    { table: "likes", event: "DELETE" },
    { table: "comments", event: "INSERT" },
    { table: "comments", event: "DELETE" },
    { table: "reposts", event: "INSERT" },
    { table: "reposts", event: "DELETE" },
    { table: "bookmarks", event: "INSERT" },
    { table: "bookmarks", event: "DELETE" },
  ] as const;
  realtimeSubscriptions.forEach(({ table, event }) => {
    channel = channel.on(
      "postgres_changes",
      { event, schema: "public", table },
      (payload) =>
        processor.handleChange(
          payload as unknown as ChangePayload,
          table,
        ),
    );
  });

  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") {
      deps.onSubscribed?.();
      return;
    }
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
    let channelGeneration = 0;
    let failedAttempts = 0;
    let retryTimer: TimerHandle | null = null;
    let current: ReturnType<typeof buildChannel> | null = null;
    // يشير إلى أن القناة الحالية فشلت إزالتها ويجب إعادة محاولة dispose عليها.
    let disposeFailed = false;
    const REBUILD_BASE_DELAY_MS = 1000;
    const REBUILD_MAX_DELAY_MS = 30000;
    const REBUILD_JITTER_RATIO = 0.2;

    const clearRetryTimer = (): void => {
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const scheduleRetry = (delayMs: number): void => {
      if (disposed) return;
      // مؤقت إعادة محاولة واحد فقط: ألغِ المؤقت السابق قبل إنشاء جديد.
      clearRetryTimer();
      const scheduledGeneration = channelGeneration;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (disposed || scheduledGeneration !== channelGeneration) return;
        void rebuildChannel();
      }, Math.max(1, Math.round(delayMs)));
    };

    const scheduleRebuildRetry = (): void => {
      if (disposed) return;
      failedAttempts += 1;
      const exponentialDelay =
        REBUILD_BASE_DELAY_MS * 2 ** (failedAttempts - 1);

      const jitter = 1 + (Math.random() * 2 - 1) * REBUILD_JITTER_RATIO;

      const backoffDelay = Math.min(
        Math.round(exponentialDelay * jitter),
        REBUILD_MAX_DELAY_MS,
      );
      const cooldownRemaining = Math.max(
        0,
        REBUILD_COOLDOWN_MS - (Date.now() - lastRebuildAt),
      );
      // لا نسمح بتجاوز cooldown 5000ms even when backoff is shorter.
      scheduleRetry(Math.max(backoffDelay, cooldownRemaining));
    };

    const buildNewChannel = (): void => {
      if (disposed) return;
      disposeFailed = false;
      const myGeneration = channelGeneration;
      let built: ReturnType<typeof buildChannel> | null = null;
      built = buildChannel(
        userId,
        () => {
          // تجاهل callbacks القديمة التي لا تطابق القناة الحالية.
          if (disposed || myGeneration !== channelGeneration) return;
          void rebuildChannel();
        },
        {
          onSubscribed: () => {
            // نجاح اشتراك القناة الحالية فقط يلغي المؤقت ويعيد ضبط backoff.
            if (disposed || myGeneration !== channelGeneration) return;
            failedAttempts = 0;
            clearRetryTimer();
          },
        },
      );
      current = built;
    };

    const rebuildChannel = async (): Promise<void> => {
      if (disposed) return;
      // لا نسمح ببدء عملية إعادة بناء متزامنة.
      if (rebuilding) {
        rebuildQueued = true;
        return;
      }
      const active = current;
      if (active) {
        // لا نعيد بناء قناة ما زالت متصلة أو في طور الاتصال،
        // إلا إذا فشلت إزالتها (disposeFailed) فعندها must retry dispose.
        const channelState: string = active.channel.state;
        if (
          !disposeFailed &&
          (channelState === "joined" || channelState === "joining")
        ) {
          return;
        }
      }
      const now = Date.now();
      const cooldownRemaining = REBUILD_COOLDOWN_MS - (now - lastRebuildAt);
      if (cooldownRemaining > 0) {
        // cooldown: مؤقت واحد فقط، دون محاولة فورية.
        if (retryTimer === null) {
          scheduleRetry(cooldownRemaining);
        }
        return;
      }
      rebuilding = true;
      lastRebuildAt = Date.now();
      // أبطل callbacks القناة القديمة قبل انتظار الإزالة.
      channelGeneration += 1;
      const myGeneration = channelGeneration;
      let removalFailed = false;
      let buildFailed = false;
      try {
        if (active) {
          let removalSucceeded = false;
          try {
            removalSucceeded = await active.dispose();
          } catch {
            removalSucceeded = false;
          }
          if (disposed || myGeneration !== channelGeneration) return;
          // إذا فشلت الإزالة لا ننشئ قناة بديلة، ولا نعتبر القناة القديمة أزيلت.
          if (!removalSucceeded) {
            removalFailed = true;
            // القناة الحالية ما زالت بحاجة إلى إعادة محاولة إزالة.
            disposeFailed = true;
            rebuildQueued = false;
            scheduleRebuildRetry();
            return;
          }
          // perhaps switched account during removal.
          if (disposed || myGeneration !== channelGeneration) return;
          if (current === active) {
            current = null;
          }
          // الإزالة نجحت: امسح حالة فشل الإزالة قبل بناء القناة البديلة.
          disposeFailed = false;
        }
        if (disposed || myGeneration !== channelGeneration) return;
        // إنشاء القناة البديلة بعد نجاح الإزالة فقط.
        try {
          buildNewChannel();
        } catch {
          buildFailed = true;
          rebuildQueued = false;
          scheduleRebuildRetry();
          return;
        }
      } finally {
        rebuilding = false;
        // الطلب المحفوظ لا يؤدي إلى إعادة محاولة فورية بعد فشل.
        if (
          rebuildQueued &&
          !disposed &&
          !removalFailed &&
          !buildFailed
        ) {
          rebuildQueued = false;
          void rebuildChannel();
        }
      }
    };

    // إنشاء القناة الأولية.
    channelGeneration += 1;
    buildNewChannel();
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
      disposeFailed = false;
      channelGeneration += 1;
      clearRetryTimer();
      offReconnect();
      const active = current;
      current = null;
      if (active) {
        void active.dispose().catch(() => undefined);
      }
    };
  }, [userId]);
}
