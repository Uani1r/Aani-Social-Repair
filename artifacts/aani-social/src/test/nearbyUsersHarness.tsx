/*
 * Test-only harness for the nearby people sheet:
 *   - the real NearbyUsersSheet with the real overlay-back stack and Wouter route;
 *   - a small route stub: home button opens the sheet, /profile/:id is the
 *     visited profile with the same right-edge swipe handler as Shell;
 *   - the same aani:restore-overlay listener as Shell, so returning from a
 *     profile restores the exact nearby list session.
 *
 * No network: app-runtime-test style fixture goes through appRuntimeClient's
 * in-memory client (window.__aaniTestAuth / window.__aaniNearbyFixture).
 */
import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, useLocation } from 'wouter';

import NearbyUsersSheet from '@/components/NearbyUsersSheet';
import { goBackOrPush } from '@/lib/overlayBack';
import type { Profile } from '@/lib/types';
import '@/index.css';

const CURRENT_USER_ID = 'user-me';

const INITIAL_PROFILE: Profile = {
  id: CURRENT_USER_ID,
  username: 'me_username',
  full_name: 'صاحب الحساب',
  display_name: 'صاحب الحساب',
  avatar_url: null,
  bio: '',
  is_verified: false,
  is_nearby_visible: true,
};

function Harness() {
  const [path] = useLocation();
  const [nearbyView, setNearbyView] = useState<{ restoreSession?: boolean } | null>(null);
  const [profile, setProfile] = useState<Profile | null>(INITIAL_PROFILE);
  const edgeBackRef = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: string }>).detail;
      if (detail?.type === 'nearby-users') {
        setNearbyView(previous => previous ?? { restoreSession: true });
      }
    };
    window.addEventListener('aani:restore-overlay', handler);
    return () => window.removeEventListener('aani:restore-overlay', handler);
  }, []);

  useEffect(() => {
    const target = window as Window & {
      __aaniNearbyHarness?: {
        setProfileVisible: (visible: boolean) => void;
        setProfileNull: () => void;
      };
    };
    target.__aaniNearbyHarness = {
      setProfileVisible: (visible: boolean) => {
        setProfile(previous => previous ? { ...previous, is_nearby_visible: visible } : null);
      },
      setProfileNull: () => setProfile(null),
    };
    return () => {
      delete target.__aaniNearbyHarness;
    };
  }, []);

  const isProfileSubView = path !== '/profile' && path.startsWith('/profile/');

  const handleSwipeStart = (event: ReactTouchEvent) => {
    edgeBackRef.current = null;
    if (!isProfileSubView) return;
    if (document.body.classList.contains('aani-immersive')) return;
    const touch = event.touches[0];
    if (!touch) return;
    if (touch.clientX < window.innerWidth - 56) return;
    edgeBackRef.current = { x: touch.clientX, y: touch.clientY, dx: 0, dy: 0 };
  };

  const handleSwipeMove = (event: ReactTouchEvent) => {
    const start = edgeBackRef.current;
    const touch = event.touches[0];
    if (!start || !touch) return;
    start.dx = touch.clientX - start.x;
    start.dy = touch.clientY - start.y;
  };

  const handleSwipeEnd = () => {
    const start = edgeBackRef.current;
    edgeBackRef.current = null;
    if (!start) return;
    if (start.dx <= -70 && Math.abs(start.dx) > Math.abs(start.dy)) goBackOrPush('/profile');
  };

  return (
    <div dir="rtl">
      {isProfileSubView ? (
        <main
          className="main-content"
          data-testid="profile-route"
          style={{ minHeight: '1200px', padding: '24px' }}
          onTouchStart={handleSwipeStart}
          onTouchMove={handleSwipeMove}
          onTouchEnd={handleSwipeEnd}
          onTouchCancel={handleSwipeEnd}
        >
          <h1 style={{ color: 'white' }}>ملف شخصي</h1>
          <p data-testid="profile-path" style={{ color: 'white' }}>{path}</p>
        </main>
      ) : (
        <main className="main-content" data-testid="home-route" style={{ minHeight: '1200px', padding: '24px' }}>
          <p data-testid="home-marker" style={{ color: 'white' }}>الرئيسية</p>
          <button
            type="button"
            onClick={() => setNearbyView({ restoreSession: false })}
            style={{ padding: '12px 18px', background: '#181818', color: 'white', border: 0, borderRadius: 8 }}
          >
            افتح الأشخاص القريبين
          </button>
        </main>
      )}
      {nearbyView && (
        <NearbyUsersSheet
          open
          restoreSession={nearbyView.restoreSession === true}
          onClose={() => setNearbyView(null)}
          currentUserId={CURRENT_USER_ID}
          currentProfile={profile}
          onProfileUpdate={setProfile}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <WouterRouter>
    <Harness />
  </WouterRouter>,
);
