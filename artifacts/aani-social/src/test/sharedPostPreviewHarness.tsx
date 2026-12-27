/*
 * Test-only harness for the message-variant shared post card.
 *
 * Mounts the real SharedPostPreview inside the same message-row wrappers that
 * MessagesPage uses, with an isolated in-memory Supabase client
 * (sharedPostFixtureClient.ts). The page query chooses which fixture posts are
 * shown; buttons unmount and remount the thread to model leaving and returning
 * to the conversation. No Supabase project, network or secret is involved.
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, useLocation } from 'wouter';

import SharedPostPreview from '@/components/SharedPostPreview';
import '@/index.css';

function RouteLocation() {
  const [location] = useLocation();
  return (
    <div id="route-location" data-route-location={location} dir="ltr">
      {location}
    </div>
  );
}

function Harness() {
  const params = new URLSearchParams(window.location.search);
  const ids = (params.get('ids') || 'reel-fixture')
    .split(',')
    .map(id => id.trim())
    .filter(Boolean);
  const [visible, setVisible] = useState(true);
  const [round, setRound] = useState(0);

  return (
    <WouterRouter>
      <div style={{ minHeight: '100vh', padding: 16, background: '#09090b' }}>
        <div id="thread" dir="rtl" style={{ width: 390, maxWidth: '100%', margin: '0 auto' }}>
          {visible && ids.map(id => (
            <div
              key={`${round}-${id}`}
              className="messages-message-row"
              data-message-id={`message-${id}`}
              style={{ marginBottom: 12 }}
            >
              <div className="messages-message-body" style={{ width: '100%' }}>
                <div className="messages-rich-message messages-shared-post-message">
                  <SharedPostPreview postId={id} content={`[post:${id}] ملاحظة اختبار`} />
                </div>
              </div>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 16 }}>
          <button id="leave-thread" type="button" onClick={() => setVisible(false)}>مغادرة</button>
          <button
            id="return-thread"
            type="button"
            onClick={() => {
              setRound(value => value + 1);
              setVisible(true);
            }}
          >
            عودة
          </button>
        </div>
        <RouteLocation />
      </div>
    </WouterRouter>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
