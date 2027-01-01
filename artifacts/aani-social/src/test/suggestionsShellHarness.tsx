/*
 * Test-only harness that mounts the real Shell (top bar bell, bottom nav, the
 * real overlay-back stack and right-edge profile swipe), the real
 * NotificationsModal, the real ProfilePage on /profile/:userId, and Wouter
 * routes /feed and /profile/:userId.
 *
 * The Supabase client is the App runtime in-memory fixture selected by
 * window.__aaniTestAuth; window.__aaniSuggestionsShellFixture supplies the
 * aani_get_user_suggestions RPC rows and the notification rows. This is NOT a
 * connection to Supabase or the production database: the fixture answers the
 * aani_get_user_suggestions call in memory. No network, no Supabase project,
 * no real RPC and no secret.
 */
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, Route, Switch, useLocation } from 'wouter';

import NotificationsModal from '@/components/NotificationsModal';
import Shell from '@/components/Shell';
import type { NotificationsModalProps } from '@/components/shell/types';
import ProfilePage from '@/pages/ProfilePage';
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
  const match = path.match(/^\/profile\/([^/?#]+)/);
  const targetUserId = decodeURIComponent(match?.[1] ?? '');
  return (
    <div data-testid="profile-route">
      <ProfilePage
        targetUserId={targetUserId}
        currentUserId={CURRENT_USER_ID}
        profile={CURRENT_PROFILE}
        onProfileUpdate={() => undefined}
        onOpenComments={() => undefined}
      />
      <span data-testid="profile-path" style={{ display: 'none' }}>{path}</span>
    </div>
  );
}

// وجهتا الريلز والمحادثة/المكالمة: صفحتان حقيقيتان في التطبيق، يكتفي الهارنس
// بعلامة مسار تُثبت الوصول إليها ثم الرجوع منها إلى الإشعارات.
function ReelsRoute() {
  return <div data-testid="reels-route" style={{ minHeight: '1400px', padding: '24px', color: 'white' }}>الريلز</div>;
}

function MessagesRoute() {
  const [path] = useLocation();
  return (
    <div data-testid="messages-route" style={{ minHeight: '1400px', padding: '24px', color: 'white' }}>
      المحادثة
      <span data-testid="messages-path" style={{ display: 'none' }}>{path}</span>
    </div>
  );
}

// هارنس الاختبار يمرّر خيار إظهار إشعارات الرسائل/المكالمات القديمة كي تُختبر
// وجهتا المحادثة والمكالمة؛ التطبيق الحقيقي يمرّر NotificationsModal مباشرة.
function HarnessNotificationsModal(props: NotificationsModalProps) {
  return <NotificationsModal {...props} includeLegacyMessageCallNotifications />;
}

function HarnessShell() {
  const [profile, setProfile] = useState<Profile>(CURRENT_PROFILE);
  // اختبار سلوكي لقناة Shell: تغيير إعدادات الإشعارات يعيد تصيير Shell بلا
  // إنشاء قناة إشعارات جديدة (المستمع يقرأ أحدث قيمة من مرجع).
  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ messagesEnabled?: boolean }>).detail;
      if (!detail || typeof detail.messagesEnabled !== 'boolean') return;
      setProfile((previous: Profile) => ({
        ...previous,
        notification_settings: {
          ...(previous.notification_settings ?? {}),
          messages: detail.messagesEnabled,
        } as Profile['notification_settings'],
      }));
    };
    window.addEventListener('aani:test-notification-settings', onChange);
    return () => window.removeEventListener('aani:test-notification-settings', onChange);
  }, []);
  return (
    <Shell
      userId={CURRENT_USER_ID}
      profile={profile}
      onProfileUpdate={() => undefined}
      onSignOut={() => undefined}
      onOpenComments={() => undefined}
      onOpenStory={() => undefined}
      NotificationsModalComponent={HarnessNotificationsModal}
    >
      <Switch>
        <Route path="/profile/:userId"><ProfileRoute /></Route>
        <Route path="/reels"><ReelsRoute /></Route>
        <Route path="/messages/:userId"><MessagesRoute /></Route>
        <Route path="/feed"><FeedRoute /></Route>
        <Route path="/before"><FeedRoute /></Route>
        <Route path="/"><FeedRoute /></Route>
      </Switch>
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(
  <WouterRouter>
    <HarnessShell />
  </WouterRouter>,
);
