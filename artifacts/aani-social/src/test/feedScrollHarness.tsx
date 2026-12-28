/*
 * Test-only harness for the home feed top bar and stories strip scroll fix.
 *
 * It mounts the real Shell (which renders the real UnifiedTopBar in natural flow
 * and the real StoriesBar that portals StoriesStrip into
 * `#unified-stories-slot`) with a tall fake feed list, so a browser test can
 * scroll for real and check:
 *   - the top bar and stories strip are in the page flow, not fixed above posts;
 *   - their position moves with scrollTop and stops when scrolling stops;
 *   - they return gradually when scrolling back to the top;
 *   - there is no `is-hidden`, no collapsing spacer and no gap above the first post;
 *   - the stories strip stays mounted (same DOM node) across scrolling;
 *   - pull-to-refresh still fires at the top.
 *
 * No Supabase project, network or secret: vite.test.config.ts replaces
 * src/lib/supabase with the in-memory unconfigured/runtime stub, so no network
 * is reached.
 */
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { Router as WouterRouter, useLocation } from 'wouter';

import Shell from '@/components/shell/Shell';
import FeedReelViewer from '@/components/FeedReelViewer';
import StoriesBar from '@/components/StoriesBar';
import { registerContentRefreshRequest } from '@/lib/contentRefresh';
import type { Post, Profile } from '@/lib/types';
import '@/index.css';

const CURRENT_USER_ID = 'user-me';
const VIEWER_PARAMS = new URLSearchParams(window.location.search);
const SHOW_FEED_REEL_VIEWER = VIEWER_PARAMS.get('viewer') === '1';

const CURRENT_PROFILE: Profile = {
  id: CURRENT_USER_ID,
  username: 'me',
  full_name: 'صاحب الحساب',
  display_name: 'صاحب الحساب',
  avatar_url: null,
  bio: '',
};

const VIEWER_POSTS = Array.from({ length: 4 }, (_, index) => ({
  id: `feed-viewer-reel-${index + 1}`,
  user_id: 'viewer-author',
  content: `ريل الرئيسية التجريبي ${index + 1}`,
  post_metadata: [],
  media_url: `https://media.test.invalid/feed-viewer-${index + 1}.mp4`,
  media_urls: [`https://media.test.invalid/feed-viewer-${index + 1}.mp4`],
  type: 'video',
  destination: 'feed',
  visibility: 'public',
  display_order: index + 1,
  created_at: '2026-12-01T00:00:00.000Z',
  likes_count: 0,
  comments_count: 0,
  reposts_count: 0,
  shares_count: 0,
  hide_likes: false,
  hide_comments: false,
  comment_privacy: 'public',
  author: {
    id: 'viewer-author',
    username: 'viewer_author',
    full_name: 'صاحب ريلز الرئيسية',
    display_name: 'صاحب ريلز الرئيسية',
    avatar_url: null,
    bio: '',
    is_verified: false,
  },
})) as unknown as Post[];

// فتح عارض ريلز الرئيسية على منشور محدَّد عبر ?initialIndex=N (الافتراضي 0).
const INITIAL_VIEWER_INDEX = (() => {
  const raw = Number.parseInt(VIEWER_PARAMS.get('initialIndex') ?? '0', 10);
  if (!Number.isFinite(raw)) return 0;
  return Math.min(VIEWER_POSTS.length - 1, Math.max(0, raw));
})();

const POST_COUNT = 14;

type HarnessState = {
  refreshes: number;
  openViewer: (index: number) => void;
  closeViewer: () => void;
  navigate: (nextPath: string) => void;
};

const state: HarnessState = (() => {
  const existing = (window as unknown as { __feedScrollHarness?: HarnessState }).__feedScrollHarness;
  if (existing) return existing;
  const created: HarnessState = {
    refreshes: 0,
    openViewer: () => undefined,
    closeViewer: () => undefined,
    navigate: () => undefined,
  };
  (window as unknown as { __feedScrollHarness?: HarnessState }).__feedScrollHarness = created;
  return created;
})();

window.addEventListener('aani:content-refresh', event => {
  state.refreshes += 1;
  // يُنهي طلب التحديث فوراً كي لا يبقى مؤشر السحب معلقاً.
  registerContentRefreshRequest(event, Promise.resolve());
});

function FakeFeedPosts() {
  return (
    <div id="feed-posts">
      {Array.from({ length: POST_COUNT }, (_, index) => (
        <article
          key={index}
          data-feed-post={index}
          className="post-card"
          style={{ height: 420, boxSizing: 'border-box' }}
        >
          منشور تجريبي {index + 1}
        </article>
      ))}
    </div>
  );
}

function FakeFeedContent() {
  return <FakeFeedPosts />;
}

// حاوية ريلز حقيقية الشكل لاختبار تبدّل المصدر مع بقاء الشريط السفلي.
function FakeReelsContent() {
  return (
    <div
      id="harness-reels-scroll"
      className="reels-container"
      data-reels-page-scroller="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 20,
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        scrollSnapType: 'y mandatory',
        touchAction: 'pan-y',
      }}
    >
      {Array.from({ length: 3 }, (_, index) => (
        <div
          key={index}
          className="reel-slide"
          data-harness-reel={index}
          style={{ height: '100vh', scrollSnapAlign: 'start', background: '#000' }}
        >
          ريل تجريبي {index + 1}
        </div>
      ))}
    </div>
  );
}

function HarnessNotificationsModal() {
  return null;
}

function HarnessBody() {
  const [path, setLocation] = useLocation();
  const [ready, setReady] = useState(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(
    SHOW_FEED_REEL_VIEWER ? INITIAL_VIEWER_INDEX : null,
  );

  // مسار الرئيسية الحقيقي: Shell يفحص '/' و'/feed' و'/reels'؛ نسمح بالتنقل
  // بينها لاختبار تبدّل المصدر وتنظيف المستمعات.
  useEffect(() => {
    if (path !== '/feed' && path !== '/reels') setLocation('/feed', { replace: true });
    else setReady(true);
  }, [path, setLocation]);

  // أدوات الاختبار فقط: فتح/إغلاق العارض وتغيير المسار بلا إعادة تحميل.
  useEffect(() => {
    const open = (index: number) => {
      const clamped = Math.min(VIEWER_POSTS.length - 1, Math.max(0, Math.trunc(index)));
      setViewerIndex(clamped);
    };
    const close = () => setViewerIndex(null);
    const navigate = (nextPath: string) => setLocation(nextPath, { replace: true });
    state.openViewer = open;
    state.closeViewer = close;
    state.navigate = navigate;
    return () => {
      state.openViewer = () => undefined;
      state.closeViewer = () => undefined;
      state.navigate = () => undefined;
    };
  }, [setLocation]);

  return (
    <Shell
      profile={CURRENT_PROFILE}
      onProfileUpdate={() => undefined}
      userId={CURRENT_USER_ID}
      onSignOut={() => undefined}
      onOpenComments={() => undefined}
      onOpenStory={() => undefined}
      NotificationsModalComponent={HarnessNotificationsModal}
      headerStories={ready ? (
        <StoriesBar
          userId={CURRENT_USER_ID}
          currentProfile={CURRENT_PROFILE}
          pendingReshare={null}
          onReshareHandled={() => undefined}
          pendingProfileStoryOwnerId={null}
          pendingStoryId={null}
          onProfileStoryHandled={() => undefined}
        />
      ) : null}
    >
      {path === '/reels' ? <FakeReelsContent /> : <FakeFeedContent />}
      {ready && viewerIndex !== null ? (
        <FeedReelViewer
          key={`viewer-${viewerIndex}`}
          posts={VIEWER_POSTS}
          initialIndex={viewerIndex}
          initialPostId={VIEWER_POSTS[viewerIndex].id}
          initialPlaybackTime={0}
          currentUserId={CURRENT_USER_ID}
          onOpenComments={() => undefined}
          onRefresh={() => undefined}
          onClose={() => undefined}
        />
      ) : null}
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(
  <WouterRouter>
    <HarnessBody />
  </WouterRouter>,
);
