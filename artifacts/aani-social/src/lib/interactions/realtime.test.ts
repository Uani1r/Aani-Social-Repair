import assert from 'node:assert/strict';
import test from 'node:test';

import type { RealtimeChannel } from '@supabase/supabase-js';
import { toast } from 'sonner';
import { requestContentRefresh } from '../contentRefresh';
import { registerPostsListEvents } from '../postsListEvents';
import {
  clearPendingReelsBatch,
  getPendingReelsBatch,
  setPendingReelsBatch,
  shouldClearPostsOnFetchError,
  shouldDeferReelsBatch,
} from '../reelsBatches';
import { supabase } from '../supabase';
import type { Post } from '../types';
import { decoratePost, hydratePostIds, hydratePostRows } from './hydration';
import { toggleBookmark, toggleLike, toggleRepost } from './mutations';
import { buildChannel, POST_HYDRATION_FLUSH_MS } from './realtime';
import { markPending, patchCache, readCache, writeLocalFlag } from './store';
import type { InteractionSnapshot, RawRow } from './types';

type Listener = (event: Event) => void;

function createFakeTimers() {
  const entries = new Map<number, { fn: () => void; cleared: boolean }>();
  let nextId = 0;
  return {
    setTimer: (fn: () => void) => {
      const id = ++nextId;
      entries.set(id, { fn, cleared: false });
      return id;
    },
    clearTimer: (handle: unknown) => {
      const entry = entries.get(handle as number);
      if (entry) entry.cleared = true;
    },
    run: () => {
      const pending = Array.from(entries.entries());
      entries.clear();
      for (const [, entry] of pending) {
        if (!entry.cleared) entry.fn();
      }
    },
    activeCount: () => Array.from(entries.values()).filter(entry => !entry.cleared).length,
  };
}

class FakeEventTarget {
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: Event): boolean {
    for (const listener of Array.from(this.listeners.get(event.type) ?? [])) {
      listener(event);
    }
    return true;
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

type ChannelCallback = (payload: unknown) => void;

interface FakeChannel {
  channel: RealtimeChannel;
  listeners: Map<string, ChannelCallback>;
  subscribeCallback: ((status: string) => void) | null;
}

function createFakeChannel(): FakeChannel {
  const listeners = new Map<string, ChannelCallback>();
  const fake: {
    state: string;
    on: (type: string, filter: { table: string }, callback: ChannelCallback) => unknown;
    subscribe: (callback: (status: string) => void) => unknown;
  } = {
    state: 'joined',
    on(_type, filter, callback) {
      listeners.set(filter.table, callback);
      return fake;
    },
    subscribe(callback) {
      result.subscribeCallback = callback;
      return fake;
    },
  };
  const result: FakeChannel = {
    channel: fake as unknown as RealtimeChannel,
    listeners,
    subscribeCallback: null,
  };
  return result;
}

interface TimerEntry {
  id: number;
  fn: () => void;
  ms: number;
  cleared: boolean;
}

interface ChangePayload {
  new?: RawRow;
  old?: RawRow;
  eventType?: string;
}

function createHarness(userId: string) {
  const fakeChannel = createFakeChannel();
  const events: Event[] = [];
  const hydrateCalls: Array<{
    ids: string[];
    userId: string;
    options?: { force?: boolean };
  }> = [];
  const savesCalls: Array<{ ids: string[]; userId: string }> = [];
  const patches: Array<{
    postId: string;
    userId: string;
    patch: Partial<InteractionSnapshot>;
  }> = [];
  const removed: RealtimeChannel[] = [];
  const timers: TimerEntry[] = [];
  let timerId = 0;
  let onHydrated: ((ids: string[], userId: string) => void) | undefined;

  const applyPatch = (
    postId: string,
    uid: string,
    patch: Partial<InteractionSnapshot>,
  ) => {
    patches.push({ postId, userId: uid, patch });
  };

  const built = buildChannel(
    userId,
    () => {},
    {
      channelFactory: () => fakeChannel.channel,
      removeChannel: async channel => {
        removed.push(channel);
        return 'ok';
      },
      hydratePostIds: async (ids, uid, options) => {
        hydrateCalls.push({ ids: [...ids], userId: uid, options });
        onHydrated?.(ids, uid);
      },
      hydrateSavesCount: async (ids, uid) => {
        savesCalls.push({ ids: [...ids], userId: uid });
      },
      patchCache: applyPatch,
      dispatchEvent: event => {
        events.push(event);
      },
      setTimer: (fn, ms) => {
        const entry: TimerEntry = { id: ++timerId, fn, ms, cleared: false };
        timers.push(entry);
        return entry.id as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: handle => {
        const entry = timers.find(item => item.id === (handle as unknown as number));
        if (entry) entry.cleared = true;
      },
    },
  );

  const fire = (table: string, payload: ChangePayload) => {
    const callback = fakeChannel.listeners.get(table);
    assert.ok(callback, `expected a realtime listener for ${table}`);
    callback?.(payload);
  };

  const runTimers = () => {
    const pending = timers.splice(0);
    for (const entry of pending) {
      if (!entry.cleared) entry.fn();
    }
  };

  return {
    built,
    channel: fakeChannel.channel,
    events,
    patches,
    hydrateCalls,
    savesCalls,
    removed,
    timers,
    fire,
    runTimers,
    applyPatch,
    setOnHydrated: (fn: (ids: string[], userId: string) => void) => {
      onHydrated = fn;
    },
  };
}

function makePost(id: string, overrides: Partial<Post> = {}): Post {
  return {
    id,
    user_id: 'author-1',
    content: '',
    media_url: null,
    type: 'text',
    created_at: '2026-01-01T00:00:00.000Z',
    author: null,
    ...overrides,
  };
}

test('Feed: realtime repost INSERT/UPDATE/DELETE hydrates only the affected post and keeps list order and scroll', () => {
  const userId = 'feed-user';
  const harness = createHarness(userId);
  const feedEvents = new FakeEventTarget();
  const refreshCalls: unknown[][] = [];
  let feedOrder = ['p1', 'p2', 'p3'];
  let scrollTop = 420;

  const unregister = registerPostsListEvents({
    query: 'feed',
    target: feedEvents,
    refresh: async (...args) => {
      refreshCalls.push(args);
      // لو استُدعي refresh من حدث Realtime لاستُبدل الترتيب وأُعيد التمرير.
      feedOrder = ['p3', 'p2', 'p1'];
      scrollTop = 0;
    },
  });

  harness.fire('reposts', {
    eventType: 'INSERT',
    new: { post_id: 'p2', reposts_count: 5 },
  });
  harness.fire('reposts', {
    eventType: 'UPDATE',
    new: { post_id: 'p2', reposts_count: 6 },
  });
  harness.fire('reposts', {
    eventType: 'DELETE',
    new: {},
    old: { id: 'deleted-repost-row-id' },
  });

  assert.equal(refreshCalls.length, 0);
  assert.deepEqual(feedOrder, ['p1', 'p2', 'p3']);
  assert.equal(scrollTop, 420);
  assert.equal(harness.timers.length, 1);
  assert.equal(harness.timers[0]?.ms, POST_HYDRATION_FLUSH_MS);
  assert.equal(harness.events.length, 3);
  for (const [index, event] of harness.events.entries()) {
    assert.equal(event.type, 'aani:repost-changed');
    assert.equal(event.type === 'aani:content-refresh', false);
    assert.deepEqual(
      (event as CustomEvent<{ postId?: string }>).detail,
      index < 2 ? { postId: 'p2' } : {},
    );
  }
  assert.equal(harness.hydrateCalls.length, 0);
  assert.equal(harness.savesCalls.length, 0);
  assert.equal(harness.patches.length, 0);

  harness.runTimers();

  assert.deepEqual(harness.hydrateCalls, [
    { ids: ['p2'], userId, options: { force: true } },
  ]);
  unregister();
});

test('DELETE reposts with primary-key-only old dispatches aani:repost-changed without postId, refreshes profile after debounce, and does not hydrate or refresh feed/reels', () => {
  const userId = 'delete-reposts-user';
  const harness = createHarness(userId);
  const feedEvents = new FakeEventTarget();
  const reelEvents = new FakeEventTarget();
  const profileEvents = new FakeEventTarget();
  const timers = createFakeTimers();
  const calls = { feed: 0, reel: 0, profile: 0 };

  const unregisterFeed = registerPostsListEvents({
    query: 'feed',
    target: feedEvents,
    refresh: async () => {
      calls.feed += 1;
    },
  });
  const unregisterReel = registerPostsListEvents({
    query: 'reel',
    target: reelEvents,
    refresh: async () => {
      calls.reel += 1;
    },
  });
  const unregisterProfile = registerPostsListEvents({
    query: 'profile',
    target: profileEvents,
    refresh: async () => {
      calls.profile += 1;
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  harness.fire('reposts', {
    eventType: 'DELETE',
    new: {},
    old: { id: 'deleted-repost-row-id' },
  });

  assert.equal(harness.events.length, 1);
  assert.equal(harness.events[0]?.type, 'aani:repost-changed');
  assert.deepEqual(
    (harness.events[0] as CustomEvent<{ postId?: string }>).detail,
    {},
  );
  // لا post_id في old: لا مؤقّت hydration ولا استدعاء بمعرّف غير موجود.
  assert.equal(harness.timers.length, 0);
  harness.runTimers();
  assert.equal(harness.hydrateCalls.length, 0);

  assert.equal(feedEvents.listenerCount('aani:repost-changed'), 0);
  assert.equal(reelEvents.listenerCount('aani:repost-changed'), 0);
  assert.equal(profileEvents.listenerCount('aani:repost-changed'), 1);

  const dispatched = harness.events[0] as Event;
  feedEvents.dispatchEvent(dispatched);
  reelEvents.dispatchEvent(dispatched);
  profileEvents.dispatchEvent(dispatched);

  // الملف الشخصي يجمع الحدث ثم يحدّث بعد نافذة التجميع.
  assert.equal(calls.profile, 0);
  assert.equal(timers.activeCount(), 1);
  timers.run();
  assert.deepEqual(calls, { feed: 0, reel: 0, profile: 1 });
  assert.equal(harness.hydrateCalls.length, 0);

  unregisterFeed();
  unregisterReel();
  unregisterProfile();
});

test('DELETE posts with primary-key-only old uses old.id for hydration without requiring counters or replacing the list', () => {
  const userId = 'delete-posts-user';
  const harness = createHarness(userId);
  const feedEvents = new FakeEventTarget();
  const refreshCalls: unknown[][] = [];

  const unregister = registerPostsListEvents({
    query: 'feed',
    target: feedEvents,
    refresh: async (...args) => {
      refreshCalls.push(args);
    },
  });

  harness.fire('posts', {
    eventType: 'DELETE',
    new: {},
    old: { id: 'deleted-post-id' },
  });

  assert.equal(refreshCalls.length, 0);
  assert.equal(harness.events.length, 0);
  assert.equal(harness.patches.length, 0);
  assert.equal(harness.timers.length, 1);
  assert.equal(harness.timers[0]?.ms, POST_HYDRATION_FLUSH_MS);

  harness.runTimers();

  assert.deepEqual(harness.hydrateCalls, [
    { ids: ['deleted-post-id'], userId, options: { force: true } },
  ]);
  unregister();
});

test('Reels: realtime repost events do not replace the list or create pendingReelsBatch and keep activeIndex/scrollTop', () => {
  const userId = 'reels-user';
  const harness = createHarness(userId);
  const reelEvents = new FakeEventTarget();
  const refreshCalls: unknown[][] = [];
  let reelOrder = ['r1', 'r2', 'r3'];
  let activeIndex = 1;
  let scrollTop = 540;

  const unregister = registerPostsListEvents({
    query: 'reel',
    target: reelEvents,
    refresh: async (...args) => {
      refreshCalls.push(args);
      reelOrder = ['r3', 'r2', 'r1'];
      activeIndex = 0;
      scrollTop = 0;
    },
  });

  harness.fire('reposts', {
    eventType: 'INSERT',
    new: { post_id: 'r2' },
  });

  assert.equal(refreshCalls.length, 0);
  assert.deepEqual(reelOrder, ['r1', 'r2', 'r3']);
  assert.equal(activeIndex, 1);
  assert.equal(scrollTop, 540);
  assert.equal(getPendingReelsBatch('reel::reels-user'), undefined);
  assert.equal(reelEvents.listenerCount('aani:repost-changed'), 0);
  assert.equal(harness.events.some(event => event.type === 'aani:content-refresh'), false);

  harness.runTimers();

  assert.deepEqual(harness.hydrateCalls, [
    { ids: ['r2'], userId, options: { force: true } },
  ]);
  unregister();
});

test('Realtime likes and comments hydrate only the affected posts and update their counters without refreshing lists', () => {
  const userId = 'interaction-user';
  const harness = createHarness(userId);
  const feedEvents = new FakeEventTarget();
  const reelEvents = new FakeEventTarget();
  const refreshCalls: string[] = [];

  const unregisterFeed = registerPostsListEvents({
    query: 'feed',
    target: feedEvents,
    refresh: async () => {
      refreshCalls.push('feed');
    },
  });
  const unregisterReel = registerPostsListEvents({
    query: 'reel',
    target: reelEvents,
    refresh: async () => {
      refreshCalls.push('reel');
    },
  });

  harness.setOnHydrated((ids, uid) => {
    for (const id of ids) {
      harness.applyPatch(
        id,
        uid,
        id === 'like-post' ? { likes: 7, liked: true } : { comments: 4 },
      );
    }
  });

  harness.fire('likes', {
    eventType: 'INSERT',
    new: { post_id: 'like-post' },
  });
  harness.fire('comments', {
    eventType: 'INSERT',
    new: { post_id: 'comment-post' },
  });

  assert.equal(refreshCalls.length, 0);
  assert.equal(harness.events.length, 0);
  harness.runTimers();

  assert.deepEqual(harness.hydrateCalls, [
    {
      ids: ['like-post', 'comment-post'],
      userId,
      options: { force: true },
    },
  ]);
  assert.deepEqual(harness.patches, [
    { postId: 'like-post', userId, patch: { likes: 7, liked: true } },
    { postId: 'comment-post', userId, patch: { comments: 4 } },
  ]);
  unregisterFeed();
  unregisterReel();
});

test('Realtime posts updates counts for the affected post only and does not replace the list', () => {
  const userId = 'posts-user';
  const harness = createHarness(userId);
  const feedEvents = new FakeEventTarget();
  const refreshCalls: unknown[][] = [];

  const unregister = registerPostsListEvents({
    query: 'feed',
    target: feedEvents,
    refresh: async (...args) => {
      refreshCalls.push(args);
    },
  });

  harness.fire('posts', {
    eventType: 'UPDATE',
    new: {
      id: 'post-1',
      likes_count: 12,
      comments_count: 3,
      reposts_count: 2,
      shares_count: 5,
    },
  });

  assert.equal(refreshCalls.length, 0);
  assert.deepEqual(harness.patches, [
    {
      postId: 'post-1',
      userId,
      patch: { likes: 12, comments: 3, reposts: 2, shares: 5 },
    },
  ]);
  assert.equal(harness.events.length, 0);

  harness.runTimers();

  assert.deepEqual(harness.hydrateCalls, [
    { ids: ['post-1'], userId, options: { force: true } },
  ]);
  unregister();
});

test('Realtime bookmarks updates saves count and dispatches saved-posts-changed without refreshing feed or reels', () => {
  const userId = 'bookmark-user';
  const harness = createHarness(userId);
  const feedEvents = new FakeEventTarget();
  const reelEvents = new FakeEventTarget();
  const refreshCalls: string[] = [];
  let feedOrder = ['p1', 'p2'];
  let reelOrder = ['r1', 'r2'];
  let feedScrollTop = 100;
  let reelScrollTop = 200;

  const unregisterFeed = registerPostsListEvents({
    query: 'feed',
    target: feedEvents,
    refresh: async () => {
      refreshCalls.push('feed');
      feedOrder = ['p2', 'p1'];
      feedScrollTop = 0;
    },
  });
  const unregisterReel = registerPostsListEvents({
    query: 'reel',
    target: reelEvents,
    refresh: async () => {
      refreshCalls.push('reel');
      reelOrder = ['r2', 'r1'];
      reelScrollTop = 0;
    },
  });

  harness.fire('bookmarks', {
    eventType: 'INSERT',
    new: { post_id: 'bookmark-post', user_id: userId },
  });

  assert.deepEqual(harness.savesCalls, [
    { ids: ['bookmark-post'], userId },
  ]);
  assert.equal(harness.events.length, 1);
  assert.equal(harness.events[0]?.type, 'aani:saved-posts-changed');
  assert.deepEqual(
    (harness.events[0] as CustomEvent<{ userId: string; postId: string }>).detail,
    { userId, postId: 'bookmark-post' },
  );
  assert.equal(refreshCalls.length, 0);
  assert.deepEqual(feedOrder, ['p1', 'p2']);
  assert.deepEqual(reelOrder, ['r1', 'r2']);
  assert.equal(feedScrollTop, 100);
  assert.equal(reelScrollTop, 200);

  harness.runTimers();

  assert.deepEqual(harness.hydrateCalls, [
    { ids: ['bookmark-post'], userId, options: { force: true } },
  ]);
  unregisterFeed();
  unregisterReel();
});

test('Profile listens to repost-changed and refreshes, while feed and reels do not subscribe to it', () => {
  const feedEvents = new FakeEventTarget();
  const reelEvents = new FakeEventTarget();
  const profileEvents = new FakeEventTarget();
  const timers = createFakeTimers();
  const calls = { feed: 0, reel: 0, profile: 0 };
  const profileArgs: unknown[][] = [];

  const unregisterFeed = registerPostsListEvents({
    query: 'feed',
    target: feedEvents,
    refresh: async () => {
      calls.feed += 1;
    },
  });
  const unregisterReel = registerPostsListEvents({
    query: 'reel',
    target: reelEvents,
    refresh: async () => {
      calls.reel += 1;
    },
  });
  const unregisterProfile = registerPostsListEvents({
    query: 'profile',
    target: profileEvents,
    refresh: async (...args) => {
      calls.profile += 1;
      profileArgs.push(args);
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  assert.equal(feedEvents.listenerCount('aani:repost-changed'), 0);
  assert.equal(reelEvents.listenerCount('aani:repost-changed'), 0);
  assert.equal(profileEvents.listenerCount('aani:repost-changed'), 1);

  const repostEvent = new CustomEvent('aani:repost-changed', {
    detail: { postId: 'repost-post' },
  });
  feedEvents.dispatchEvent(repostEvent);
  reelEvents.dispatchEvent(repostEvent);
  profileEvents.dispatchEvent(repostEvent);

  assert.deepEqual(calls, { feed: 0, reel: 0, profile: 0 });
  assert.equal(timers.activeCount(), 1);
  timers.run();

  assert.deepEqual(calls, { feed: 0, reel: 0, profile: 1 });
  assert.deepEqual(profileArgs, [[true]]);

  unregisterFeed();
  unregisterReel();
  unregisterProfile();

  assert.equal(profileEvents.listenerCount('aani:repost-changed'), 0);
});

test('Profile coalesces local and realtime repost-changed events for the same post into one refresh', () => {
  const profileEvents = new FakeEventTarget();
  const timers = createFakeTimers();
  const calls: unknown[][] = [];

  const unregister = registerPostsListEvents({
    query: 'profile',
    target: profileEvents,
    refresh: async (...args) => {
      calls.push(args);
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  const repostEvent = new CustomEvent('aani:repost-changed', {
    detail: { postId: 'double-repost-post' },
  });
  profileEvents.dispatchEvent(repostEvent);
  profileEvents.dispatchEvent(repostEvent);

  assert.equal(calls.length, 0);
  assert.equal(timers.activeCount(), 1);
  timers.run();

  assert.deepEqual(calls, [[true]]);
  assert.equal(timers.activeCount(), 0);

  // حدث بعد انتهاء النافذة يُحدّث الملف الشخصي مرة جديدة.
  profileEvents.dispatchEvent(repostEvent);
  timers.run();
  assert.deepEqual(calls, [[true], [true]]);

  // إلغاء التسجيل مع مؤقّت معلّق يمنع أي تحديث بعده.
  profileEvents.dispatchEvent(repostEvent);
  assert.equal(timers.activeCount(), 1);
  unregister();
  timers.run();
  assert.deepEqual(calls, [[true], [true]]);
});

test('current-user toggleRepost dispatches aani:repost-changed with the post id after a stored repost', async () => {
  const userId = 'toggle-user';
  const postId = 'toggle-post';
  const events: Event[] = [];
  const previousWindow = (globalThis as { window?: unknown }).window;
  const originalFrom = supabase.from;
  const originalRpc = supabase.rpc;
  const originalToastSuccess = toast.success;
  toast.success = (() => 'test-toast') as typeof toast.success;

  (globalThis as { window?: unknown }).window = {
    dispatchEvent: (event: Event) => {
      events.push(event);
      return true;
    },
  } as unknown as Window;

  try {
    (supabase as unknown as { from: typeof supabase.from }).from = ((
      table: string,
    ) => {
      if (table !== 'reposts') {
        throw new Error(`unexpected table ${table}`);
      }
      return {
        insert: async () => ({ data: null, error: null }),
        delete: () => {
          const chain = {
            eq: () => chain,
            then: (resolve: (value: { data: null; error: null }) => void) =>
              resolve({ data: null, error: null }),
          };
          return chain;
        },
      };
    }) as typeof supabase.from;

    (supabase as unknown as { rpc: typeof supabase.rpc }).rpc = (async (
      name: string,
    ) => {
      if (name !== 'post_interaction_summaries') {
        return { data: [], error: null };
      }
      return {
        data: [
          {
            post_id: postId,
            likes_count: 1,
            comments_count: 0,
            reposts_count: 1,
            shares_count: 0,
            liked_by_me: false,
            saved_by_me: false,
            reposted_by_me: true,
            shared_by_me: false,
            feedback_by_me: null,
          },
        ],
        error: null,
      };
    }) as typeof supabase.rpc;

    const stored = await toggleRepost(
      makePost(postId, { reposts_count: 0, reposted_by_me: false }),
      userId,
    );
    assert.equal(stored, true);

    const repostEvent = events.find(event => event.type === 'aani:repost-changed');
    assert.ok(repostEvent, 'expected aani:repost-changed to be dispatched');
    assert.deepEqual(
      (repostEvent as CustomEvent<{ postId: string }>).detail,
      { postId },
    );
  } finally {
    toast.success = originalToastSuccess;
    (supabase as unknown as { from: typeof supabase.from }).from = originalFrom;
    (supabase as unknown as { rpc: typeof supabase.rpc }).rpc = originalRpc;
    (globalThis as { window?: unknown }).window = previousWindow;
  }
});

test('explicit aani:content-refresh applies an initial non-silent fetch, registers waitUntil, quiet explicit=false is silent, and Reels failure keeps its list', async () => {
  const previousWindow = (globalThis as { window?: unknown }).window;
  const fakeWindow = new FakeEventTarget();
  (globalThis as { window?: unknown }).window = fakeWindow as unknown as Window;

  const calls: unknown[][] = [];
  let resolveFirst: (() => void) | undefined;
  let waited: Promise<unknown> | undefined;

  const unregister = registerPostsListEvents({
    query: 'feed',
    target: fakeWindow,
    refresh: (silent, applyMode) => {
      calls.push([silent, applyMode]);
      if (calls.length === 1) {
        return new Promise<void>(resolve => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve();
    },
  });

  try {
    const pendingRequest = requestContentRefresh();
    assert.deepEqual(calls, [[false, 'initial']]);
    let completed = false;
    void pendingRequest.then(() => {
      completed = true;
    });
    await Promise.resolve();
    assert.equal(completed, false);
    resolveFirst?.();
    await pendingRequest;
    assert.equal(completed, true);

    const quietEvent = new CustomEvent('aani:content-refresh', {
      detail: {
        explicit: false,
        waitUntil: (request: Promise<unknown>) => {
          waited = request;
        },
      },
    });
    fakeWindow.dispatchEvent(quietEvent);

    assert.deepEqual(calls, [
      [false, 'initial'],
      [true, 'background'],
    ]);
    assert.ok(waited, 'expected waitUntil registration for the quiet path');

    // فشل جلب الرئيسية أو الريلز لا يُفرّغ القائمة المعروضة؛ الملف وحده يُفرَّغ.
    let visibleReels = ['reel-1', 'reel-2'];
    if (shouldClearPostsOnFetchError('reel')) visibleReels = [];
    assert.deepEqual(visibleReels, ['reel-1', 'reel-2']);
    let visibleFeed = ['feed-1', 'feed-2'];
    if (shouldClearPostsOnFetchError('feed')) visibleFeed = [];
    assert.deepEqual(visibleFeed, ['feed-1', 'feed-2']);
    assert.equal(shouldClearPostsOnFetchError('reel'), false);
    assert.equal(shouldClearPostsOnFetchError('feed'), false);
    assert.equal(shouldClearPostsOnFetchError('profile'), true);
  } finally {
    unregister();
    (globalThis as { window?: unknown }).window = previousWindow;
  }
});

test('explicit aani:content-refresh uses initial and applies a new Reels batch while watching', () => {
  const key = 'reel::explicit-reels-user';
  clearPendingReelsBatch(key);
  const target = new FakeEventTarget();
  const calls: unknown[][] = [];
  const incoming = ['reel-9', 'reel-8'];
  let visibleReels = ['reel-1', 'reel-2'];
  let batchReplaced = false;
  let waited: Promise<unknown> | undefined;

  const unregister = registerPostsListEvents({
    query: 'reel',
    target,
    refresh: (silent, applyMode) => {
      calls.push([silent, applyMode]);
      const shouldDefer = applyMode === 'background'
        && shouldDeferReelsBatch(visibleReels.length > 0);
      if (shouldDefer) {
        setPendingReelsBatch(key, incoming.map(id => ({ id })));
        return Promise.resolve();
      }
      if (visibleReels.join(',') !== incoming.join(',')) batchReplaced = true;
      visibleReels = incoming;
      return Promise.resolve();
    },
  });

  try {
    target.dispatchEvent(new CustomEvent('aani:content-refresh', {
      detail: {
        explicit: true,
        waitUntil: (request: Promise<unknown>) => {
          waited = request;
        },
      },
    }));

    assert.deepEqual(calls, [[false, 'initial']]);
    assert.equal(batchReplaced, true);
    assert.deepEqual(visibleReels, incoming);
    assert.equal(getPendingReelsBatch(key), undefined);
    assert.ok(waited);
  } finally {
    unregister();
    clearPendingReelsBatch(key);
  }
});

test('non-explicit aani:content-refresh uses background and keeps the Reels batch pending without replacing the visible list or resetting position', () => {
  const key = 'reel::background-reels-user';
  clearPendingReelsBatch(key);
  const target = new FakeEventTarget();
  const calls: unknown[][] = [];
  const incoming = ['reel-3', 'reel-2', 'reel-1'];
  let visibleReels = ['reel-1', 'reel-2'];
  let activeIndex = 1;
  let scrollTop = 540;
  let batchReplaced = false;

  const unregister = registerPostsListEvents({
    query: 'reel',
    target,
    refresh: (silent, applyMode) => {
      calls.push([silent, applyMode]);
      const shouldDefer = applyMode === 'background'
        && shouldDeferReelsBatch(visibleReels.length > 0);
      if (shouldDefer) {
        setPendingReelsBatch(key, incoming.map(id => ({ id })));
        return Promise.resolve();
      }
      batchReplaced = true;
      visibleReels = incoming;
      activeIndex = 0;
      scrollTop = 0;
      return Promise.resolve();
    },
  });

  try {
    target.dispatchEvent(new CustomEvent('aani:content-refresh', {
      detail: { explicit: false, waitUntil: () => {} },
    }));

    assert.deepEqual(calls, [[true, 'background']]);
    assert.equal(batchReplaced, false);
    assert.deepEqual(visibleReels, ['reel-1', 'reel-2']);
    assert.equal(activeIndex, 1);
    assert.equal(scrollTop, 540);
    assert.deepEqual(
      getPendingReelsBatch(key)?.map(post => post.id),
      incoming,
    );
  } finally {
    unregister();
    clearPendingReelsBatch(key);
  }
});

test('aani:post-created still refreshes the feed and reels listeners silently', () => {
  for (const query of ['feed', 'reel'] as const) {
    const target = new FakeEventTarget();
    const calls: unknown[][] = [];
    const unregister = registerPostsListEvents({
      query,
      target,
      refresh: async (...args) => {
        calls.push(args);
      },
    });

    target.dispatchEvent(new Event('aani:post-created'));

    assert.deepEqual(calls, [[true]]);
    unregister();
  }
});

test('hydration race: stale summaries cannot overwrite pending local like/repost values in the store or subsequent decoratePost', async () => {
  const userId = 'race-user';
  const pendingPostId = 'race-post-pending';
  const freshPostId = 'race-post-fresh';

  const pendingPost = makePost(pendingPostId, {
    likes_count: 1,
    reposts_count: 1,
    saves_count: 0,
    liked_by_me: false,
    reposted_by_me: false,
    saved_by_me: false,
  });
  const freshPost = makePost(freshPostId, {
    likes_count: 0,
    comments_count: 0,
    reposts_count: 0,
    shares_count: 0,
  });

  patchCache(pendingPostId, userId, {
    likes: 5,
    liked: true,
    reposts: 2,
    reposted: true,
    saves: 1,
    bookmarked: true,
  });
  writeLocalFlag(userId, pendingPostId, {
    likes: 5,
    liked: true,
    reposts: 2,
    reposted: true,
    saves: 1,
    bookmarked: true,
  });
  markPending(pendingPostId, userId, 1);

  const staleSummaries = new Map([
    [
      pendingPostId,
      {
        postId: pendingPostId,
        likes: 99,
        comments: 50,
        reposts: 99,
        shares: 3,
        saves: 9,
        liked: false,
        bookmarked: false,
        reposted: false,
        shared: false,
        feedback: null,
      },
    ],
    [
      freshPostId,
      {
        postId: freshPostId,
        likes: 9,
        comments: 4,
        reposts: 3,
        shares: 2,
        saves: 1,
        liked: false,
        bookmarked: false,
        reposted: false,
        shared: false,
        feedback: null,
      },
    ],
  ]);

  try {
    const rows = await hydratePostRows([pendingPost, freshPost], userId, {
      fetchSummaries: async () => staleSummaries,
    });

    const hydratedPending = rows.find(post => post.id === pendingPostId);
    assert.ok(hydratedPending);
    assert.equal(hydratedPending?.likes_count, 5);
    assert.equal(hydratedPending?.liked_by_me, true);
    assert.equal(hydratedPending?.reposts_count, 2);
    assert.equal(hydratedPending?.reposted_by_me, true);
    assert.equal(hydratedPending?.saves_count, 1);
    assert.equal(hydratedPending?.saved_by_me, true);

    const hydratedFresh = rows.find(post => post.id === freshPostId);
    assert.ok(hydratedFresh);
    assert.equal(hydratedFresh?.likes_count, 9);
    assert.equal(hydratedFresh?.comments_count, 4);
    assert.equal(hydratedFresh?.reposts_count, 3);

    const cached = readCache(pendingPostId, userId);
    assert.equal(cached?.likes, 5);
    assert.equal(cached?.reposts, 2);
    assert.equal(cached?.saves, 1);
    assert.equal(cached?.liked, true);
    assert.equal(cached?.bookmarked, true);
    assert.equal(cached?.reposted, true);

    // decoratePost اللاحق (كما في usePosts) يقرأ القيم المحلية لا ملخص الخادم القديم.
    const decorated = decoratePost(pendingPost, userId);
    assert.equal(decorated.likes_count, 5);
    assert.equal(decorated.liked_by_me, true);
    assert.equal(decorated.reposts_count, 2);
    assert.equal(decorated.reposted_by_me, true);
    assert.equal(decorated.saves_count, 1);
    assert.equal(decorated.saved_by_me, true);

    markPending(pendingPostId, userId, -1);
    const afterPending = decoratePost(pendingPost, userId);
    assert.equal(afterPending.likes_count, 5);
    assert.equal(afterPending.reposted_by_me, true);
  } finally {
    markPending(pendingPostId, userId, -1);
  }
});

test('hydratePostIds race: stale response cannot overwrite successful local like/repost/save and a newer server update is accepted', async () => {
  const userId = 'stale-race-user';
  const postId = 'stale-race-post';
  const post = makePost(postId, {
    likes_count: 0,
    reposts_count: 0,
    saves_count: 0,
    liked_by_me: false,
    reposted_by_me: false,
    saved_by_me: false,
  });
  const previousWindow = (globalThis as { window?: unknown }).window;
  const originalFrom = supabase.from;
  const originalRpc = supabase.rpc;
  const originalToastSuccess = toast.success;
  const originalToastWarning = toast.warning;
  toast.success = (() => 'test-toast') as typeof toast.success;
  toast.warning = (() => 'test-toast') as typeof toast.warning;
  (globalThis as { window?: unknown }).window = {
    dispatchEvent: () => true,
  } as unknown as Window;

  const serverState = {
    likes: 0,
    liked: false,
    reposts: 0,
    reposted: false,
    saves: 0,
    bookmarked: false,
  };
  let resolveStale: ((value: Map<string, {
    postId: string;
    likes: number;
    comments: number;
    reposts: number;
    shares: number;
    saves: number;
    liked: boolean;
    bookmarked: boolean;
    reposted: boolean;
    shared: boolean;
    feedback: null;
  }> | null) => void) | undefined;
  const staleResponse = new Promise<Map<string, {
    postId: string;
    likes: number;
    comments: number;
    reposts: number;
    shares: number;
    saves: number;
    liked: boolean;
    bookmarked: boolean;
    reposted: boolean;
    shared: boolean;
    feedback: null;
  }> | null>(resolve => {
    resolveStale = resolve;
  });

  try {
    (supabase as unknown as { from: typeof supabase.from }).from = ((
      table: string,
    ) => {
      const apply = (value: boolean) => {
        if (table === 'likes') {
          serverState.liked = value;
          serverState.likes = value ? 1 : 0;
        } else if (table === 'reposts') {
          serverState.reposted = value;
          serverState.reposts = value ? 1 : 0;
        } else if (table === 'bookmarks') {
          serverState.bookmarked = value;
          serverState.saves = value ? 1 : 0;
        }
        return { data: null, error: null };
      };
      return {
        insert: async () => apply(true),
        delete: () => {
          const result = apply(false);
          const chain = {
            eq: () => chain,
            then: (resolve: (value: { data: null; error: null }) => void) =>
              resolve(result),
          };
          return chain;
        },
      };
    }) as typeof supabase.from;

    (supabase as unknown as { rpc: typeof supabase.rpc }).rpc = (async (
      name: string,
    ) => {
      if (name !== 'post_interaction_summaries') {
        return { data: [], error: null };
      }
      return {
        data: [
          {
            post_id: postId,
            likes_count: serverState.likes,
            comments_count: 0,
            reposts_count: serverState.reposts,
            shares_count: 0,
            liked_by_me: serverState.liked,
            saved_by_me: serverState.bookmarked,
            reposted_by_me: serverState.reposted,
            shared_by_me: false,
            feedback_by_me: null,
          },
        ],
        error: null,
      };
    }) as typeof supabase.rpc;

    const staleSummaries = new Map([[postId, {
      postId,
      likes: 0,
      comments: 0,
      reposts: 0,
      shares: 0,
      saves: 0,
      liked: false,
      bookmarked: false,
      reposted: false,
      shared: false,
      feedback: null,
    }]]);

    // بدء طلب قديم: يلتقط إصدارات ما قبل التغيير المحلي ثم ينتظر الاستجابة.
    const staleRequest = hydratePostIds([postId], userId, {
      force: true,
      fetchSummaries: () => staleResponse,
    });
    await Promise.resolve();

    // عملية محلية ناجحة أثناء انتظار الاستجابة القديمة: إعجاب ثم إعادة نشر ثم حفظ.
    await toggleLike(post, userId);
    await toggleRepost(post, userId);
    await toggleBookmark(post, userId);

    const local = readCache(postId, userId);
    assert.equal(local?.likes, 1);
    assert.equal(local?.liked, true);
    assert.equal(local?.reposts, 1);
    assert.equal(local?.reposted, true);
    assert.equal(local?.saves, 1);
    assert.equal(local?.bookmarked, true);

    // استجابة الخادم القديمة (ما قبل العمليات المحلية) تصل بعد انتهائها.
    resolveStale?.(staleSummaries);
    await staleRequest;

    const afterStale = readCache(postId, userId);
    assert.equal(afterStale?.likes, 1);
    assert.equal(afterStale?.liked, true);
    assert.equal(afterStale?.reposts, 1);
    assert.equal(afterStale?.reposted, true);
    assert.equal(afterStale?.saves, 1);
    assert.equal(afterStale?.bookmarked, true);

    // تحديث خادم أحدث مستقل يُقبل (الحماية ليست أبدية).
    const newerSummaries = new Map([[postId, {
      postId,
      likes: 9,
      comments: 2,
      reposts: 4,
      shares: 1,
      saves: 5,
      liked: false,
      bookmarked: false,
      reposted: false,
      shared: false,
      feedback: null,
    }]]);
    await hydratePostIds([postId], userId, {
      force: true,
      fetchSummaries: async () => newerSummaries,
    });

    const afterNewer = readCache(postId, userId);
    assert.equal(afterNewer?.likes, 9);
    assert.equal(afterNewer?.liked, false);
    assert.equal(afterNewer?.reposts, 4);
    assert.equal(afterNewer?.reposted, false);
    assert.equal(afterNewer?.saves, 5);
    assert.equal(afterNewer?.bookmarked, false);
  } finally {
    toast.success = originalToastSuccess;
    toast.warning = originalToastWarning;
    (supabase as unknown as { from: typeof supabase.from }).from = originalFrom;
    (supabase as unknown as { rpc: typeof supabase.rpc }).rpc = originalRpc;
    (globalThis as { window?: unknown }).window = previousWindow;
  }
});

test('channel cleanup batches hydration into one flush and dispose clears the timer/set with no updates after dispose', () => {
  const userId = 'batch-user';
  const harness = createHarness(userId);

  harness.fire('likes', { new: { post_id: 'batch-1' } });
  harness.fire('comments', { new: { post_id: 'batch-2' } });
  harness.fire('likes', { new: { post_id: 'batch-1' } });

  assert.equal(harness.timers.length, 1);
  assert.equal(harness.timers[0]?.ms, POST_HYDRATION_FLUSH_MS);
  assert.equal(harness.hydrateCalls.length, 0);

  harness.runTimers();

  assert.deepEqual(harness.hydrateCalls, [
    {
      ids: ['batch-1', 'batch-2'],
      userId,
      options: { force: true },
    },
  ]);

  harness.fire('likes', { new: { post_id: 'batch-3' } });
  assert.equal(harness.timers.length, 1);
  assert.equal(harness.timers[0]?.cleared, false);

  harness.built.dispose();

  assert.equal(harness.removed.length, 1);
  assert.equal(harness.removed[0], harness.channel);
  assert.equal(harness.timers[0]?.cleared, true);

  harness.runTimers();
  assert.equal(harness.hydrateCalls.length, 1);

  harness.fire('likes', { new: { post_id: 'batch-4' } });
  assert.equal(harness.timers.length, 0);
  harness.runTimers();
  assert.equal(harness.hydrateCalls.length, 1);
});

function createDisposeTarget(
  removeChannel: (channel: RealtimeChannel) => Promise<unknown>,
) {
  const fake = createFakeChannel();
  const timers: Array<{ id: number; cleared: boolean }> = [];
  let timerId = 0;
  let clearTimerCalls = 0;
  const built = buildChannel('dispose-user', () => {}, {
    channelFactory: () => fake.channel,
    removeChannel,
    hydratePostIds: async () => {},
    hydrateSavesCount: async () => {},
    patchCache: () => {},
    dispatchEvent: () => {},
    setTimer: () => {
      const entry = { id: ++timerId, cleared: false };
      timers.push(entry);
      return entry.id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: handle => {
      clearTimerCalls += 1;
      const entry = timers.find(item => item.id === (handle as unknown as number));
      if (entry) entry.cleared = true;
    },
  });
  return { built, fake, timers, clearTimerCalls: () => clearTimerCalls };
}

test('buildChannel dispose keeps a successful removal and does not call removeChannel again', async () => {
  const calls: RealtimeChannel[] = [];
  const target = createDisposeTarget(async channel => {
    calls.push(channel);
    return 'ok';
  });

  assert.equal(await target.built.dispose(), true);
  assert.equal(await target.built.dispose(), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0], target.built.channel);
});

test('buildChannel dispose retries removeChannel after an error result and succeeds on the next attempt', async () => {
  const results = ['error', 'ok'];
  let calls = 0;
  const target = createDisposeTarget(async () => {
    calls += 1;
    return results.shift();
  });

  assert.equal(await target.built.dispose(), false);
  assert.equal(calls, 1);
  assert.equal(await target.built.dispose(), true);
  assert.equal(calls, 2);
  // النجاح يبقى محفوظاً فلا إزالة ثالثة.
  assert.equal(await target.built.dispose(), true);
  assert.equal(calls, 2);
});

test('buildChannel dispose retries removeChannel after a timed out result', async () => {
  const results = ['timed out', 'ok'];
  let calls = 0;
  const target = createDisposeTarget(async () => {
    calls += 1;
    return results.shift();
  });

  assert.equal(await target.built.dispose(), false);
  assert.equal(await target.built.dispose(), true);
  assert.equal(calls, 2);
});

test('buildChannel dispose retries removeChannel after a rejected promise without unhandled rejection', async () => {
  let calls = 0;
  const target = createDisposeTarget(async () => {
    calls += 1;
    if (calls === 1) {
      throw new Error('remove failed');
    }
    return 'ok';
  });

  assert.equal(await target.built.dispose(), false);
  assert.equal(await target.built.dispose(), true);
  assert.equal(calls, 2);
});

test('buildChannel dispose shares one in-flight removal promise and retries only after it fails', async () => {
  const resolvers: Array<(value: string) => void> = [];
  let calls = 0;
  const target = createDisposeTarget(channel => {
    calls += 1;
    assert.equal(channel, target.built.channel);
    return new Promise<string>(resolve => {
      resolvers.push(resolve);
    });
  });

  const first = target.built.dispose();
  const second = target.built.dispose();
  assert.equal(first, second);
  assert.equal(calls, 1);

  resolvers[0]?.('error');
  assert.equal(await first, false);
  assert.equal(calls, 1);

  const third = target.built.dispose();
  assert.notEqual(third, first);
  assert.equal(calls, 2);
  resolvers[1]?.('ok');
  assert.equal(await third, true);
  assert.equal(calls, 2);
});

test('buildChannel dispose cleans the processor once and keeps it disposed across removal retries', async () => {
  const results = ['error', 'ok'];
  const target = createDisposeTarget(async () => results.shift() ?? 'error');

  const callback = target.fake.listeners.get('likes');
  assert.ok(callback);
  callback?.({ eventType: 'INSERT', new: { post_id: 'dispose-post-1' } });
  assert.equal(target.timers.length, 1);
  assert.equal(target.timers[0]?.cleared, false);

  assert.equal(await target.built.dispose(), false);
  assert.equal(target.clearTimerCalls(), 1);
  assert.equal(target.timers[0]?.cleared, true);

  // المعالج disposed: أحداث جديدة بعد فشل الإزالة لا تجدول مؤقتات.
  callback?.({ eventType: 'INSERT', new: { post_id: 'dispose-post-2' } });
  assert.equal(target.timers.length, 1);

  // إعادة المحاولة لا تعيد تشغيل المعالج ولا تجدول مؤقتات جديدة.
  assert.equal(await target.built.dispose(), true);
  assert.equal(target.timers.length, 1);
  assert.equal(target.clearTimerCalls(), 1);
});
