/*
 * Test-only harness for the profile post views counter.
 *
 * Renders the real ProfileMediaGrid from src/components/profile/ProfileContentPreview.tsx
 * with a deterministic in-memory PostViewsService (no network, no Supabase) so the
 * browser test can assert when a view is recorded, when it is not, that badges
 * appear only for the owner's original posts, and that reorder mode records
 * nothing.
 */
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';

import {
  ProfileMediaGrid,
  type ReorderBinding,
} from '@/components/profile/ProfileContentPreview';
import type { PostViewsService } from '@/features/post-views/services/postViews';
import type { Post } from '@/lib/types';
// الأنماط الحقيقية للتطبيق: الشارة تستخدم أدوات Tailwind نفسها المستخدمة في الإنتاج.
import '@/index.css';

const OWNER_ID = 'a0000000-0000-4000-8000-00000000000a';
const VISITOR_ID = 'b0000000-0000-4000-8000-00000000000b';

const MEDIA_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

type LogEntry =
  | { type: 'fetch'; postIds: string[] }
  | { type: 'record'; postId: string };

declare global {
  interface Window {
    __postViewLog?: LogEntry[];
  }
}

function post(id: string, userId: string, overrides: Partial<Post> = {}): Post {
  return {
    id,
    user_id: userId,
    content: '',
    post_metadata: [],
    media_url: MEDIA_PIXEL,
    media_urls: [],
    type: 'photo',
    display_order: 0,
    destination: 'feed',
    visibility: 'public',
    hide_likes: false,
    hide_comments: false,
    comment_privacy: 'public',
    created_at: '2026-11-01T00:00:00.000Z',
    likes_count: 0,
    comments_count: 0,
    reposts_count: 0,
    shares_count: 0,
    ...overrides,
  } as unknown as Post;
}

const IN_VIEW_POSTS: Post[] = [
  post('p-one', OWNER_ID),
  post('p-two', OWNER_ID),
  // إعادة نشر: تظهر في الشبكة لكنها ليست منشوراً أصلياً لصاحب الملف.
  post('p-repost', VISITOR_ID, { reposter_id: OWNER_ID } as Partial<Post>),
  // منشور حساب آخر (مثل تبويب المنشورات المشار فيها).
  post('p-other', VISITOR_ID),
];

const BELOW_FOLD_POST = post('p-below', OWNER_ID);

const params = new URLSearchParams(window.location.search);
const viewerMode = params.get('viewer') === 'owner' ? 'owner' : 'visitor';
const mode = params.get('mode') === 'reorder' ? 'reorder' : 'normal';
const viewerId = viewerMode === 'owner' ? OWNER_ID : VISITOR_ID;
// خيار صاحب الملف: مطفأ افتراضياً، ويفعّل بالاستعلام show=1.
const initialShowPostViews = params.get('show') === '1';

const counts: Record<string, number> = {
  'p-one': 7,
  'p-two': 3,
  'p-repost': 11,
  'p-other': 5,
  'p-below': 2,
};
const recordedKeys = new Set<string>();
const log: LogEntry[] = [];
window.__postViewLog = log;

const service: PostViewsService = {
  fetchCounts: async postIds => {
    log.push({ type: 'fetch', postIds });
    const result: Record<string, number> = {};
    for (const postId of postIds) {
      if (postId in counts) result[postId] = counts[postId];
    }
    return result;
  },
  recordView: async postId => {
    log.push({ type: 'record', postId });
    const key = `${viewerId}:${postId}`;
    if (!recordedKeys.has(key)) {
      recordedKeys.add(key);
      counts[postId] = (counts[postId] ?? 0) + 1;
    }
    return { ok: true, viewCount: counts[postId] ?? 0 };
  },
};

function ReorderHarness() {
  const [draggingKey] = useState<string | null>(null);
  const [dropTargetKey] = useState<string | null>(null);
  const binding: ReorderBinding = useMemo(() => ({
    kind: 'posts',
    draggingKey,
    dropTargetKey,
    disabled: false,
    begin: () => undefined,
    move: () => undefined,
    end: () => undefined,
    cancel: () => undefined,
    consumeDragClick: () => false,
  }), [draggingKey, dropTargetKey]);

  return (
    <div dir="rtl" style={{ width: 420 }} data-testid="harness-ready">
      <ProfileMediaGrid
        posts={IN_VIEW_POSTS}
        reorder={binding}
        canReorder={item => item.user_id === OWNER_ID && !item.reposter_id}
      />
    </div>
  );
}

function NormalHarness() {
  const [showPostViews, setShowPostViews] = useState(initialShowPostViews);

  return (
    <div dir="rtl" style={{ width: 420 }} data-testid="harness-ready">
      <button
        type="button"
        data-testid="toggle-show-views"
        onClick={() => setShowPostViews(value => !value)}
      >
        toggle show views
      </button>
      <ProfileMediaGrid
        posts={IN_VIEW_POSTS}
        postViews={{
          enabled: true,
          viewerId,
          profileUserId: OWNER_ID,
          showPostViews,
          service,
        }}
      />
      {/* منشور أصلي آخر بعيد عن الشاشة: لا يتحقق شرط الظهور فلا تُسجَّل مشاهدته. */}
      <div style={{ height: 1600 }} aria-hidden="true" />
      <ProfileMediaGrid
        posts={[BELOW_FOLD_POST]}
        postViews={{
          enabled: true,
          viewerId,
          profileUserId: OWNER_ID,
          showPostViews,
          service,
        }}
      />
    </div>
  );
}

const root = document.getElementById('root')!;

function showHarnessError(message: string) {
  root.innerHTML = '';
  const panel = document.createElement('pre');
  panel.setAttribute('data-testid', 'harness-error');
  panel.style.whiteSpace = 'pre-wrap';
  panel.style.color = '#ff6b6b';
  panel.textContent = `harness failed to mount:\n${message}`;
  root.appendChild(panel);
}

window.addEventListener('error', event => {
  showHarnessError(`${event.message} (${event.filename}:${event.lineno})`);
});
window.addEventListener('unhandledrejection', event => {
  const reason = event.reason instanceof Error ? `${event.reason.stack ?? event.reason.message}` : String(event.reason);
  showHarnessError(`unhandled rejection: ${reason}`);
});

try {
  createRoot(root).render(mode === 'reorder' ? <ReorderHarness /> : <NormalHarness />);
} catch (error) {
  showHarnessError(error instanceof Error ? `${error.stack ?? error.message}` : String(error));
}
