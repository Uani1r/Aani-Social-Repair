/*
 * Test-only harness for the «الاقتراحات» restore after visiting a profile:
 *   - the real NotificationsModal with the real overlay-back stack and Wouter;
 *   - the same `aani:restore-overlay` listener as Shell, reopening the modal
 *     on the saved suggestions session;
 *   - a small route stub: home button opens the notifications fresh, and
 *     /profile/:id is the visited profile with the same right-edge swipe
 *     handler as Shell.
 *
 * No network: the in-memory suggestions fixture client answers locally (see
 * window.__aaniSuggestionsRestoreFixture in the HTML page).
 */
import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, useLocation } from 'wouter';

import NotificationsModal from '@/components/NotificationsModal';
import { goBackOrPush } from '@/lib/overlayBack';
import '@/index.css';

const CURRENT_USER_ID = 'a0000000-0000-4000-8000-00000000000a';
const NOTIFICATION_SETTINGS = { messages: true, followers: true, interactions: true, stories: true };

function Harness() {
  const [path, navigate] = useLocation();
  const [showNotifs, setShowNotifs] = useState(false);
  const [restoreSuggestions, setRestoreSuggestions] = useState(false);
  const edgeBackRef = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);

  // نفس مستمع Shell: إعادة فتح الإشعارات على سياق الاقتراحات المحفوظ.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: string }>).detail;
      if (detail?.type === 'notifications-suggestions') {
        setRestoreSuggestions(true);
        setShowNotifs(true);
      }
    };
    window.addEventListener('aani:restore-overlay', handler);
    return () => window.removeEventListener('aani:restore-overlay', handler);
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
          <p data-testid="home-path" style={{ color: 'white' }}>{path}</p>
          {path === '/before' ? (
            <button
              type="button"
              data-testid="return-home"
              onClick={() => navigate('/')}
              style={{ padding: '12px 18px', background: '#181818', color: 'white', border: 0, borderRadius: 8 }}
            >
              العودة للرئيسية
            </button>
          ) : (
            <button
              type="button"
              data-testid="go-before"
              onClick={() => navigate('/before')}
              style={{ padding: '12px 18px', background: '#181818', color: 'white', border: 0, borderRadius: 8 }}
            >
              صفحة سابقة
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setRestoreSuggestions(false);
              setShowNotifs(true);
            }}
            style={{ padding: '12px 18px', background: '#181818', color: 'white', border: 0, borderRadius: 8 }}
          >
            افتح الإشعارات
          </button>
        </main>
      )}
      <NotificationsModal
        isOpen={showNotifs}
        onClose={() => {
          setShowNotifs(false);
          setRestoreSuggestions(false);
        }}
        restoreSuggestionsSession={restoreSuggestions}
        currentUserId={CURRENT_USER_ID}
        onOpenComments={() => undefined}
        onOpenStory={() => undefined}
        notificationSettings={NOTIFICATION_SETTINGS}
        language="ar"
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <WouterRouter>
    <Harness />
  </WouterRouter>,
);
