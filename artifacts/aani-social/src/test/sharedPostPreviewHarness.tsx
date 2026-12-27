/*
 * Test-only harness for the message-variant shared post card.
 *
 * Mounts the real SharedPostPreview inside the same MessageSwipeReply and
 * message-row structure that MessagesPage uses (including is-mine/is-theirs
 * and the incoming sender-avatar slot), with an isolated in-memory Supabase
 * client (sharedPostFixtureClient.ts). The page query chooses which fixture
 * posts are shown and which rows belong to the current user (`mine=id,...`);
 * buttons unmount and remount the thread to model leaving and returning to the
 * conversation. No Supabase project, network or secret is involved.
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Router as WouterRouter, useLocation } from 'wouter';

import MessageSwipeReply from '@/components/MessageSwipeReply';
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

function listParam(params: URLSearchParams, name: string): Set<string> {
  return new Set(
    (params.get(name) || '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean),
  );
}

function Harness() {
  const params = new URLSearchParams(window.location.search);
  const ids = (params.get('ids') || 'reel-fixture')
    .split(',')
    .map(id => id.trim())
    .filter(Boolean);
  const mineIds = listParam(params, 'mine');
  const reactionIds = listParam(params, 'reactions');
  const [visible, setVisible] = useState(true);
  const [round, setRound] = useState(0);

  return (
    <WouterRouter>
      <div style={{ minHeight: '100vh', padding: 16, background: '#09090b' }}>
        <div id="thread" className="messages-thread-list" dir="rtl" style={{ width: 390, maxWidth: '100%', margin: '0 auto' }}>
          {visible && ids.map(id => {
            const isMine = mineIds.has(id);
            const hasReactions = reactionIds.has(id);
            return (
              <MessageSwipeReply
                key={`${round}-${id}`}
                isMine={isMine}
                onReply={() => {}}
                onContextMenu={event => event.preventDefault()}
              >
                <div
                  className={`messages-message-row${isMine ? ' is-mine' : ' is-theirs'}${hasReactions ? ' has-reactions' : ''}`}
                  data-message-id={`message-${id}`}
                >
                  <div className="messages-message-body">
                    <div className="messages-rich-message messages-shared-post-message">
                      <SharedPostPreview postId={id} content={`[post:${id}] ملاحظة اختبار`} />
                    </div>
                    {hasReactions && (
                      <div className="messages-reaction-badges" role="group" aria-label="تفاعلات الرسالة">
                        <button type="button" className={isMine ? 'is-mine' : ''} aria-label="❤️، 1 تفاعل">❤️</button>
                      </div>
                    )}
                  </div>
                  {!isMine && (
                    <span className="messages-sender-avatar" aria-hidden="true" />
                  )}
                </div>
              </MessageSwipeReply>
            );
          })}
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
