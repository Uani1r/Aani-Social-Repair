// جدولة تحديث لوحة مشاهدي الستوري:
// - polling 15 ثانية فقط عند SUBSCRIBED والصفحة ظاهرة، و4 ثوانٍ كاحتياط.
// - إيقاف polling عند إخفاء الصفحة، وتحديث واحد عند العودة.
// - مسار refresh موحد (polling/Realtime/visibility/reconnect) بتحميل واحد نشط
//   وطلب trailing واحد على الأكثر.
// - إعادة بناء القناة عند reconnect فقط إذا لم تكن joined/joining.
// - تنظيف كامل عند إغلاق اللوحة أو تبديل القصة أو إزالة المكون.

export const STORY_VIEWER_POLL_SUBSCRIBED_MS = 15000;
export const STORY_VIEWER_POLL_FALLBACK_MS = 4000;

export type StoryViewerRealtimeStatus = string;

// يطابق RealtimeRemoveChannelResponse في @supabase/supabase-js 2.118.0.
// الإزالة ناجحة فقط عند 'ok'؛ أي قيمة أخرى (error/timed out/غير متوقعة) فشل.
export type StoryViewerRemoveChannelResponse = 'ok' | 'timed out' | 'error' | (string & {});

export interface StoryViewerChannelLike {
  state?: string;
  on: (
    event: 'postgres_changes',
    filter: { event: string; schema: string; table: string; filter: string },
    callback: () => void,
  ) => StoryViewerChannelLike;
  subscribe: (callback?: (status: StoryViewerRealtimeStatus) => void) => StoryViewerChannelLike;
}

export interface StoryViewerSupabaseLike {
  channel: (name: string) => StoryViewerChannelLike;
  removeChannel: (channel: StoryViewerChannelLike) => Promise<StoryViewerRemoveChannelResponse>;
}

export interface StoryViewerVisibilityDocument {
  visibilityState: string;
  addEventListener: (type: 'visibilitychange', listener: () => void) => void;
  removeEventListener: (type: 'visibilitychange', listener: () => void) => void;
}

export interface StoryViewerTimerFns {
  setInterval: (handler: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
}

export interface StoryViewerRefreshSchedulerOptions {
  storyId: string;
  requestRef: { current: number };
  loadEntries: (storyId: string, requestId: number) => Promise<unknown>;
  supabaseClient: StoryViewerSupabaseLike;
  registerReconnect: (listener: () => void) => () => void;
  onSuccess?: (meta: { initial: boolean }) => void;
  onError?: (error: unknown, meta: { initial: boolean }) => void;
  onInitialSettled?: () => void;
  onChannelChange?: (channel: StoryViewerChannelLike | null) => void;
  documentRef?: StoryViewerVisibilityDocument | null;
  timers?: StoryViewerTimerFns;
  queueMicrotask?: (callback: () => void) => void;
}

export interface StoryViewerRefreshScheduler {
  start: () => void;
  dispose: () => void;
}

const defaultTimers: StoryViewerTimerFns = {
  setInterval: (handler, ms) => globalThis.setInterval(handler, ms),
  clearInterval: handle => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

export function createStoryViewerRefreshScheduler(
  options: StoryViewerRefreshSchedulerOptions,
): StoryViewerRefreshScheduler {
  const {
    storyId,
    requestRef,
    loadEntries,
    supabaseClient,
    registerReconnect,
    onSuccess,
    onError,
    onInitialSettled,
    onChannelChange,
    queueMicrotask: scheduleMicrotask = (callback: () => void) => globalThis.queueMicrotask(callback),
  } = options;
  const timers = options.timers ?? defaultTimers;
  const doc = options.documentRef ?? (typeof document !== 'undefined' ? document : null);

  let started = false;
  let disposed = false;
  // جيل دورة الحياة: يزداد عند التنظيف فتُهمل كل callbacks/النتائج القديمة.
  let lifecycleGeneration = 0;
  // جيل القناة: يزداد عند كل إنشاء/إبطال للقناة الحالية.
  let channelGeneration = 0;
  let channel: StoryViewerChannelLike | null = null;
  let channelCounter = 0;
  let subscribed = false;
  let rebuilding = false;
  let offReconnect: (() => void) | null = null;

  // single-flight + trailing واحد.
  let inFlight = false;
  let trailingRequested = false;
  // يدمج المصادر المتزامنة في نفس دورة JavaScript (دون تحميل نشط) في طلب واحد.
  let pendingTrigger: { initial: boolean } | null = null;
  let pendingTriggerScheduled = false;

  let pollTimer: unknown = null;

  const pendingRemovals = new Map<StoryViewerChannelLike, Promise<StoryViewerRemoveChannelResponse>>();
  const removeChannelOnce = (target: StoryViewerChannelLike): Promise<StoryViewerRemoveChannelResponse> => {
    const pending = pendingRemovals.get(target);
    if (pending) return pending;
    let removal: Promise<StoryViewerRemoveChannelResponse>;
    try {
      removal = Promise.resolve(supabaseClient.removeChannel(target));
    } catch (error) {
      removal = Promise.reject(error);
    }
    const tracked = removal.finally(() => {
      pendingRemovals.delete(target);
    });
    pendingRemovals.set(target, tracked);
    return tracked;
  };

  const stopPolling = () => {
    if (pollTimer !== null) {
      timers.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPolling = () => {
    stopPolling();
    if (disposed || !doc || doc.visibilityState !== 'visible') return;
    const interval = subscribed ? STORY_VIEWER_POLL_SUBSCRIBED_MS : STORY_VIEWER_POLL_FALLBACK_MS;
    pollTimer = timers.setInterval(() => {
      if (disposed || !doc || doc.visibilityState !== 'visible') return;
      triggerRefresh(false);
    }, interval);
  };

  const restartPolling = () => {
    if (disposed || !doc || doc.visibilityState !== 'visible') {
      stopPolling();
      return;
    }
    startPolling();
  };

  const setSubscribed = (next: boolean) => {
    if (subscribed === next) return;
    subscribed = next;
    restartPolling();
  };

  const runRefresh = async (initial: boolean): Promise<void> => {
    const lifecycle = lifecycleGeneration;
    const requestId = ++requestRef.current;
    const isCurrent = () =>
      !disposed && lifecycle === lifecycleGeneration && requestId === requestRef.current;
    try {
      const rows = await loadEntries(storyId, requestId);
      if (!isCurrent()) return;
      if (rows === null) return;
      onSuccess?.({ initial });
    } catch (error) {
      if (!isCurrent()) return;
      onError?.(error, { initial });
    } finally {
      if (initial && !disposed && lifecycle === lifecycleGeneration) onInitialSettled?.();
    }
  };

  const startLoad = (initial: boolean): void => {
    if (disposed || inFlight) return;
    inFlight = true;
    void runRefresh(initial).finally(() => {
      inFlight = false;
      if (disposed) {
        trailingRequested = false;
        pendingTrigger = null;
        return;
      }
      if (trailingRequested) {
        trailingRequested = false;
        // trailing يُنفذ بعد انتهاء النشط؛ لا تحميلين متزامنين أبداً.
        triggerRefresh(false);
      }
    });
  };

  const triggerRefresh = (initial: boolean, immediate = false): void => {
    if (disposed) return;
    if (inFlight) {
      // أي حدث أثناء تحميل نشط لا يُسقط؛ نكتفي بطلب trailing واحد.
      trailingRequested = true;
      return;
    }
    if (immediate) {
      startLoad(initial);
      return;
    }
    // عند عدم وجود تحميل نشط: نجمع المصادر المتزامنة في نفس الدورة في طلب واحد.
    if (pendingTrigger) {
      if (initial) pendingTrigger.initial = true;
      return;
    }
    pendingTrigger = { initial };
    if (!pendingTriggerScheduled) {
      pendingTriggerScheduled = true;
      scheduleMicrotask(() => {
        pendingTriggerScheduled = false;
        const pending = pendingTrigger;
        pendingTrigger = null;
        if (!pending || disposed) return;
        if (inFlight) {
          trailingRequested = true;
          return;
        }
        startLoad(pending.initial);
      });
    }
  };

  const buildChannel = (): void => {
    if (disposed) return;
    const myChannelGeneration = ++channelGeneration;
    const myLifecycle = lifecycleGeneration;
    const next = supabaseClient.channel(`story-viewers:${storyId}:${++channelCounter}`);
    channel = next;
    onChannelChange?.(next);
    const isCurrent = () =>
      !disposed
      && myLifecycle === lifecycleGeneration
      && myChannelGeneration === channelGeneration
      && channel === next;
    const onRealtimeEvent = () => {
      if (!isCurrent()) return;
      triggerRefresh(false);
    };
    next
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'story_views',
        filter: `story_id=eq.${storyId}`,
      }, onRealtimeEvent)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'story_likes',
        filter: `story_id=eq.${storyId}`,
      }, onRealtimeEvent);
    next.subscribe(status => {
      if (!isCurrent()) return;
      // الاشتراك لا يُعتبر ناجحاً إلا بوصول SUBSCRIBED صراحة.
      setSubscribed(status === 'SUBSCRIBED');
    });
  };

  const rebuildChannel = async (): Promise<void> => {
    if (disposed || rebuilding) return;
    const existing = channel;
    if (existing) {
      const state = existing.state;
      // لا نزيل قناة سليمة أو في طور الاتصال لمجرد وصول reconnect.
      if (state === 'joined' || state === 'joining') return;
    }
    rebuilding = true;
    const myLifecycle = lifecycleGeneration;
    // أبطل جيل القناة القديمة فوراً حتى لا تؤثر callbacks القناة القديمة.
    channelGeneration += 1;
    setSubscribed(false);
    try {
      if (existing) {
        let removedOk = false;
        try {
          const result = await removeChannelOnce(existing);
          removedOk = result === 'ok';
        } catch {
          removedOk = false;
        }
        // أثناء انتظار الإزالة قد تُغلق اللوحة أو تُبدّل القصة؛ لا نبني شيئاً.
        if (disposed || myLifecycle !== lifecycleGeneration) return;
        if (!removedOk) {
          // فشل الإزالة: نُبقي القناة القديمة مرجعاً ونُبقيها معطلة عبر generation،
          // ونُبقي polling الاحتياطي 4 ثوانٍ بلا قناة بديلة.
          return;
        }
        if (channel === existing) {
          channel = null;
          onChannelChange?.(null);
        }
      }
      if (disposed || myLifecycle !== lifecycleGeneration) return;
      buildChannel();
    } finally {
      rebuilding = false;
    }
  };

  const handleVisibilityChange = () => {
    if (disposed) return;
    if (doc && doc.visibilityState === 'visible') {
      startPolling();
      triggerRefresh(false);
    } else {
      stopPolling();
    }
  };

  const handleReconnect = () => {
    if (disposed) return;
    const state = channel?.state;
    if (state !== 'joined' && state !== 'joining') {
      void rebuildChannel();
    }
    triggerRefresh(false);
  };

  const start = () => {
    if (disposed || started) return;
    started = true;
    if (doc) doc.addEventListener('visibilitychange', handleVisibilityChange);
    offReconnect = registerReconnect(handleReconnect);
    buildChannel();
    startPolling();
    // التحميل الأولي يبدأ فوراً؛ أحداث Realtime اللاحقة أثناءه تصبح trailing.
    triggerRefresh(true, true);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    lifecycleGeneration += 1;
    channelGeneration += 1;
    trailingRequested = false;
    pendingTrigger = null;
    requestRef.current += 1;
    stopPolling();
    if (doc) doc.removeEventListener('visibilitychange', handleVisibilityChange);
    if (offReconnect) {
      const unsubscribe = offReconnect;
      offReconnect = null;
      unsubscribe();
    }
    const existing = channel;
    channel = null;
    if (existing) {
      onChannelChange?.(null);
      void removeChannelOnce(existing).catch(() => undefined);
    }
  };

  return { start, dispose };
}
