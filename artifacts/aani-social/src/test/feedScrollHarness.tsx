/*
 * Test-only harness for the home feed top bar and stories strip scroll fix.
 *
 * It mounts the real Shell (which renders the real UnifiedTopBar and the real
 * StoriesBar that portals StoriesStrip into `#unified-stories-slot`) with a tall
 * fake feed list, so a browser test can scroll for real and check:
 *   - top bar and stories strip hide together on a short scroll down;
 *   - they stay hidden while continuing down or scrolling up mid-list;
 *   - they come back only at the top of the feed;
 *   - the spacer collapses with them (no empty gap) and expands at the top;
 *   - the stories strip stays mounted (same DOM node) across hide/show;
 *   - a nested independent scroll container is followed too (query scroll=container);
 *   - pull-to-refresh still fires at the top.
 *
 * No Supabase project, network or secret: vite.test.config.ts replaces
 * src/lib/supabase with the unconfigured stub, so data paths fall back locally.
 */
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { Router as WouterRouter, useLocation } from 'wouter';

import Shell from '@/components/shell/Shell';
import StoriesBar from '@/components/StoriesBar';
import { registerContentRefreshRequest } from '@/lib/contentRefresh';
import type { Profile } from '@/lib/types';
import '@/index.css';

const CURRENT_USER_ID = 'user-me';

const CURRENT_PROFILE: Profile = {
  id: CURRENT_USER_ID,
  username: 'me',
  full_name: 'صاحب الحساب',
  display_name: 'صاحب الحساب',
  avatar_url: null,
  bio: '',
};

const POST_COUNT = 14;

const containerScroll = new URLSearchParams(window.location.search).get('scroll') === 'container';

type HarnessState = {
  refreshes: number;
};

const state: HarnessState = (() => {
  const existing = (window as unknown as { __feedScrollHarness?: HarnessState }).__feedScrollHarness;
  if (existing) return existing;
  const created: HarnessState = { refreshes: 0 };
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
  if (!containerScroll) return <FakeFeedPosts />;
  return (
    <div
      id="feed-scroll-container"
      style={{ height: 480, overflowY: 'auto' }}
    >
      <FakeFeedPosts />
    </div>
  );
}

function HarnessNotificationsModal() {
  return null;
}

function HarnessBody() {
  const [path, setLocation] = useLocation();
  const [ready, setReady] = useState(false);

  // مسار الرئيسية الحقيقي: Shell يفحص '/' و'/feed' فقط.
  useEffect(() => {
    if (path !== '/feed') setLocation('/feed', { replace: true });
    else setReady(true);
  }, [path, setLocation]);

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
      <FakeFeedContent />
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(
  <WouterRouter>
    <HarnessBody />
  </WouterRouter>,
);
