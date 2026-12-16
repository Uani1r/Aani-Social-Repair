/*
 * Test-only harness: mounts the real MessagesPage with an authenticated
 * in-memory Supabase session (supabaseConfigured = true) so the real data,
 * Realtime and membership code paths run. No network, no secret.
 *
 * The page (messages-auth-test.html) sets window.__aaniTestAuth before the
 * modules load, which makes supabaseStub install createAppRuntimeClient.
 */
import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useState } from 'react';
import { Router as WouterRouter, useLocation } from 'wouter';

import MessagesPage from '@/pages/MessagesPage';
// الأنماط الحقيقية للتطبيق: صفحة الرسائل تعرض بأسلوبها الفعلي في التطبيق
// (‏`index.css` تُحمَّل في App.tsx)، فلا يُقاس الاسم على صفحة بلا أنماط.
import '@/index.css';

const CURRENT_USER_ID = 'a0000000-0000-4000-8000-00000000000a'; // account-a

type View = 'list' | 'conversation';

function selectedIdFromPath(path: string): string | undefined {
  if (path === '/messages') return undefined;
  const match = path.match(/^\/messages\/([^/]+)$/);
  return match ? match[1] : undefined;
}

function logEvent(event: string): void {
  const log: string[] = (window as any).__messagesAuthLog ?? [];
  log.push(`${event}@${window.location.pathname}#${window.history.length}`);
  (window as any).__messagesAuthLog = log;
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

  useEffect(() => {
    setSelectedId(selectedIdFromPath(path));
  }, [path]);

  useEffect(() => {
    setLocation('/messages');
  }, []);

  useEffect(() => {
    if (path === '/messages') {
      setView('list');
      setSelectedId(undefined);
    } else if (path.startsWith('/messages/') && path !== '/messages') {
      setView('conversation');
      setSelectedId(selectedIdFromPath(path));
    }
  }, [path]);

  const enterConversation = useCallback((id: string) => {
    logEvent(`enter-conversation-${id}`);
    setView('conversation');
    setSelectedId(id);
    setLocation(`/messages/${encodeURIComponent(id)}`);
  }, [setLocation]);

  const openDirectLink = useCallback((id: string) => {
    logEvent(`open-direct-link-${id}`);
    setView('conversation');
    setSelectedId(id);
    if (view === 'list') {
      setLocation(`/messages/${encodeURIComponent(id)}`, { replace: true });
    } else {
      setLocation(`/messages/${encodeURIComponent(id)}`);
    }
  }, [setLocation, view]);

  return (
    <div
      id="messages-auth-harness"
      style={{ width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' }}
    >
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
      </div>

      <div id="status">
        <div id="current-url">الرابط: {window.location.pathname}</div>
        <div id="history-length">طول السجل: {window.history.length}</div>
        <div id="supabase-configured">supabaseConfigured: true</div>
        <div id="log">السجل: {(window as any).__messagesAuthLog?.join(' | ') || '(فارغ)'}</div>
      </div>

      <MessagesPage
        currentUserId={CURRENT_USER_ID}
        selectedId={selectedId}
        onReshareStory={() => {}}
        onOpenStories={() => {}}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
