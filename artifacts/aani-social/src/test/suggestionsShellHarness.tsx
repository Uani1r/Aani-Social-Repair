/*
 * Test-only harness that mounts the real Shell (top bar bell, bottom nav, the
 * real overlay-back stack and right-edge profile swipe), the real
 * NotificationsModal and Wouter routes /feed and /profile/:userId.
 *
 * The Supabase client is the App runtime in-memory fixture selected by
 * window.__aaniTestAuth; window.__aaniSuggestionsShellFixture supplies the
 * aani_get_user_suggestions RPC rows and the notification rows. No network,
 * no Supabase project and no secret.
 */
import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, Route, Switch, useLocation } from 'wouter';

import NotificationsModal from '@/components/NotificationsModal';
import Shell from '@/components/Shell';
import type { Profile } from '@/lib/types';
import '@/index.css';

const CURRENT_USER_ID = 'a0000000-0000-4000-8000-00000000000a';

const CURRENT_PROFILE: Profile = {
  id: CURRENT_USER_ID,
  username: 'account_a',
  full_name: 'Account A',
  display_name: 'Account A',
  avatar_url: null,
  bio: '',
  is_verified: false,
};

function FeedRoute() {
  return (
    <div data-testid="feed-route" style={{ minHeight: '1400px', padding: '24px' }}>
      <p data-testid="feed-marker" style={{ color: 'white' }}>الرئيسية</p>
    </div>
  );
}

function ProfileRoute() {
  const [path] = useLocation();
  return (
    <div data-testid="profile-route" style={{ minHeight: '1400px', padding: '24px' }}>
      <p data-testid="profile-marker" style={{ color: 'white' }}>ملف شخصي</p>
      <p data-testid="profile-path" style={{ color: 'white' }}>{path}</p>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <WouterRouter>
    <Shell
      userId={CURRENT_USER_ID}
      profile={CURRENT_PROFILE}
      onProfileUpdate={() => undefined}
      onSignOut={() => undefined}
      onOpenComments={() => undefined}
      onOpenStory={() => undefined}
      NotificationsModalComponent={NotificationsModal}
    >
      <Switch>
        <Route path="/profile/:userId"><ProfileRoute /></Route>
        <Route path="/feed"><FeedRoute /></Route>
        <Route path="/before"><FeedRoute /></Route>
        <Route path="/"><FeedRoute /></Route>
      </Switch>
    </Shell>
  </WouterRouter>,
);
