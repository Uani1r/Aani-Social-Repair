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
  return <FakeFeedPosts />;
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
