/*
 * Test-only harness mounting the real ProfilePage, SearchPage and MessagesPage
 * over the in-memory App runtime client (window.__aaniTestAuth) and the block
 * fixture (window.__aaniBlockFixture). No network, no Supabase project.
 */
import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, Route, Switch, useLocation } from 'wouter';
import { Toaster } from 'sonner';

import ProfilePage from '@/pages/ProfilePage';
import SearchPage from '@/pages/SearchPage';
import MessagesPage from '@/pages/MessagesPage';
import NotificationsModal from '@/components/NotificationsModal';
import CallManager, { startCallNow } from '@/components/CallManager';
import type { Profile } from '@/lib/types';
import '@/index.css';

const ID_A = 'a0000000-0000-4000-8000-00000000000a';
const ID_B = 'a0000000-0000-4000-8000-00000000000b';

const account = (window as unknown as { __aaniTestAuth?: { account?: string } }).__aaniTestAuth?.account;
const CURRENT_USER_ID = account === 'account-b' ? ID_B : ID_A;

const CURRENT_PROFILE: Profile = {
  id: CURRENT_USER_ID,
  username: account === 'account-b' ? 'account_b' : 'account_a',
  full_name: account === 'account-b' ? 'Account B' : 'Account A',
  display_name: account === 'account-b' ? 'Account B' : 'Account A',
  avatar_url: null,
  bio: '',
  is_verified: false,
};

const PEER_PROFILE: Profile = {
  id: CURRENT_USER_ID === ID_B ? ID_A : ID_B,
  username: CURRENT_USER_ID === ID_B ? 'account_a' : 'account_b',
  full_name: CURRENT_USER_ID === ID_B ? 'Account A' : 'Account B',
  display_name: CURRENT_USER_ID === ID_B ? 'Account A' : 'Account B',
  avatar_url: null,
  bio: '',
  is_verified: false,
};

function ProfileRoute() {
  const [path] = useLocation();
  const match = path.match(/^\/profile\/([^/?#]+)/);
  const targetUserId = match ? decodeURIComponent(match[1]) : undefined;
  return (
    <div data-testid="profile-route">
      <ProfilePage
        targetUserId={targetUserId ?? CURRENT_USER_ID}
        currentUserId={CURRENT_USER_ID}
        profile={CURRENT_PROFILE}
        onProfileUpdate={() => undefined}
        onOpenComments={() => undefined}
      />
    </div>
  );
}

function MessagesRoute() {
  const [path] = useLocation();
  const match = path.match(/^\/messages\/([^/?#]+)/);
  const selectedId = match ? decodeURIComponent(match[1]) : undefined;
  return (
    <div data-testid="messages-route">
      <MessagesPage
        currentUserId={CURRENT_USER_ID}
        selectedId={selectedId}
        onReshareStory={() => undefined}
        onOpenStories={() => undefined}
      />
    </div>
  );
}

function SearchRoute() {
  return <SearchPage userId={CURRENT_USER_ID} />;
}

function HomeRoute() {
  return <div data-testid="home-route" style={{ minHeight: '400px', color: 'white' }}>الرئيسية</div>;
}

function NotificationsRoute() {
  return (
    <NotificationsModal
      isOpen
      onClose={() => undefined}
      currentUserId={CURRENT_USER_ID}
      onOpenComments={() => undefined}
      onOpenStory={() => undefined}
    />
  );
}

function CallRoute() {
  return (
    <div style={{ minHeight: '400px', color: 'white' }}>
      <button
        type="button"
        data-testid="start-call-audio"
        onClick={() => startCallNow('audio', PEER_PROFILE)}
      >
        بدء مكالمة صوتية
      </button>
      <CallManager currentUserId={CURRENT_USER_ID} currentProfile={CURRENT_PROFILE} contact={PEER_PROFILE} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <>
    <Toaster />
    <WouterRouter>
      <Switch>
        <Route path="/profile/:userId"><ProfileRoute /></Route>
        <Route path="/profile"><ProfileRoute /></Route>
        <Route path="/messages/:userId"><MessagesRoute /></Route>
        <Route path="/messages"><MessagesRoute /></Route>
        <Route path="/search"><SearchRoute /></Route>
        <Route path="/notifications"><NotificationsRoute /></Route>
        <Route path="/call"><CallRoute /></Route>
        <Route path="/"><HomeRoute /></Route>
      </Switch>
    </WouterRouter>
  </>,
);
