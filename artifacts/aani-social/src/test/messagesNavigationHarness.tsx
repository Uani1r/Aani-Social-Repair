/*
 * Test-only harness for the message conversation navigation fix.
 *
 * It mounts the real MessagesPage inside a Wouter router and exposes test
 * controls to simulate: entering a conversation from the list, pressing the
 * real back button inside the conversation, leaving the app to /feed, and
 * opening a direct conversation link (/messages/:id) in the same tab.
 *
 * It never talks to Supabase: src/lib/supabase is swapped by vite.test.config.ts
 * with an unconfigured stub (supabaseConfigured = false), so all data paths fall
 * back and no network is reached. Only the navigation behaviour (setLocation /
 * history.back / replaceState / popstate) is exercised through the browser.
 *
 * Events are recorded in window.__messagesNavLog for assertions.
 */
import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useState } from 'react';
import { Router as WouterRouter, useLocation } from 'wouter';

import MessagesPage from '@/pages/MessagesPage';

const CURRENT_USER_ID = 'user-1';

type View = 'list' | 'conversation' | 'feed';

function selectedIdFromPath(path: string): string | undefined {
  if (path === '/messages') return undefined;
  const match = path.match(/^\/messages\/([^/]+)$/);
  return match ? match[1] : undefined;
}

function logEvent(event: string): void {
  const log: string[] = (window as any).__messagesNavLog ?? [];
  log.push(`${event}@${window.location.pathname}#${window.history.length}`);
  (window as any).__messagesNavLog = log;
}

function Harness() {
  return (
    <WouterRouter>
      <HarnessBody />
    </WouterRouter>
  );
}

function HarnessBody() {
  const [path, setLocation] = useLocation();
  const [view, setView] = useState<View>('list');
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);

  // Keep selectedId in sync with the Wouter path so MessagesPage renders
  // the conversation thread when the URL is /messages/:id.
  useEffect(() => {
    setSelectedId(selectedIdFromPath(path));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // ابدأ المسار من /messages بحيث يكون عنوان الصفحة صحيحاً عند التحميل الأول.
  useEffect(() => {
    setLocation('/messages');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // مزامنة case العرض مع المسار الفعلي، بما في ذلك التغييرات التي originate
  // من زر الرجوع داخل MessagesPage (عبر setLocation / history.back).
  useEffect(() => {
    if (path === '/messages') {
      setView('list');
      setSelectedId(undefined);
    } else if (path.startsWith('/messages/') && path !== '/messages') {
      setView('conversation');
      setSelectedId(selectedIdFromPath(path));
    } else if (path === '/feed') {
      setView('feed');
      setSelectedId(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const enterConversation = useCallback((id: string) => {
    logEvent(`enter-conversation-${id}`);
    setView('conversation');
    setSelectedId(id);
    setLocation(`/messages/${encodeURIComponent(id)}`);
  }, [setLocation]);

  const leaveToFeed = useCallback(() => {
    logEvent('leave-to-feed');
    setView('feed');
    setSelectedId(undefined);
    setLocation('/feed');
  }, [setLocation]);

  const openDirectLink = useCallback((id: string) => {
    logEvent(`open-direct-link-${id}`);
    setView('conversation');
    setSelectedId(id);
    if (view === 'list' || view === 'feed') {
      // رابط مباشر من خارج المحادثة (إشعار/رابط خارجي/التبويب نفسه) → يُستبدل المدخل الحالي.
      setLocation(`/messages/${encodeURIComponent(id)}`, { replace: true });
    } else {
      // تنقل داخلي بين محادثتين → يُضاف مدخل جديد إلى السجل حتى يظل مصدر العودة محفوظاً.
      setLocation(`/messages/${encodeURIComponent(id)}`);
    }
  }, [setLocation, view]);

  return (
    <div id="messages-nav-harness">
      <div id="nav-controls">
        {view === 'list' && (
          <>
            <button id="enter-conversation-alice" onClick={() => enterConversation('alice')}>
              دخول محادثة أليس
            </button>
            <button id="enter-conversation-bob" onClick={() => enterConversation('bob')}>
              دخول محادثة بوب
            </button>
          </>
        )}
        <button id="open-direct-link-bob" onClick={() => openDirectLink('bob')}>
          فتح رابط محادثة مباشر (بوب)
        </button>
        <button id="leave-to-feed" onClick={leaveToFeed}>
          مغادرة التطبيق إلى /feed
        </button>
      </div>

      <div id="status">
        <div id="current-url">الرابط: {window.location.pathname}</div>
        <div id="history-length">طول السجل: {window.history.length}</div>
        <div id="log">السجل: {(window as any).__messagesNavLog?.join(' | ') || '(فارغ)'}</div>
      </div>

      <MessagesPage
        key={selectedId ?? 'list'}
        currentUserId={CURRENT_USER_ID}
        selectedId={selectedId}
        onReshareStory={() => {}}
        onOpenStories={() => {}}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
