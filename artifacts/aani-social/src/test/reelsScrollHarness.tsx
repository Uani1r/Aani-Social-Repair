/*
 * Test-only harness for the reels vertical scroll behaviour.
 *
 * It mounts real ReelSlide components inside the real `.reels-container`
 * (the same fixed full-screen scroller ReelsPage renders) with a full-height
 * ad placeholder between reels. Every slide is a real `.reel-slide`, so the
 * browser test can check computed snap styles, slide heights and alignment,
 * that no empty black gap appears between reels, and that only the visible
 * reel's video is playing.
 *
 * Media playback is stubbed at HTMLMediaElement.prototype so no real video is
 * needed: play()/pause() are recorded and `paused` follows them. No network,
 * no Supabase project and no secret are involved.
 */
import { createRoot } from 'react-dom/client';
import { Fragment, useEffect, useState } from 'react';
import { Router as WouterRouter, useLocation } from 'wouter';

import ReelSlide from '@/components/ReelSlide';
import Shell from '@/components/shell/Shell';
import type { Post, Profile } from '@/lib/types';
import '@/index.css';

const OWNER_ID = 'a0000000-0000-4000-8000-00000000000a';

const CURRENT_PROFILE: Profile = {
  id: 'user-me',
  username: 'me',
  full_name: 'صاحب الحساب',
  display_name: 'صاحب الحساب',
  avatar_url: null,
  bio: '',
};

const AUTHOR = {
  id: OWNER_ID,
  username: 'account_a',
  full_name: 'Account A',
  display_name: 'Account A',
  avatar_url: null,
  bio: '',
  is_private: false,
};

const REEL_IDS = [
  'ree11111-1111-4111-8111-111111111111',
  'ree22222-2222-4222-8222-222222222222',
  'ree33333-3333-4333-8333-333333333333',
  'ree44444-4444-4444-8444-444444444444',
];

type MediaLog = {
  plays: string[];
  pauses: string[];
  playing: Set<string>;
};

const mediaLog: MediaLog = {
  plays: [],
  pauses: [],
  playing: new Set<string>(),
};

const playingElements = new WeakSet<HTMLMediaElement>();
const mediaKey = (media: HTMLMediaElement): string =>
  media.getAttribute('data-aani-video-id') || '';

try {
  const pausedGetter = function (this: HTMLMediaElement) {
    return !playingElements.has(this);
  };
  Object.defineProperty(HTMLMediaElement.prototype, 'paused', {
    configurable: true,
    get: pausedGetter,
  });
  HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
    const key = mediaKey(this);
    playingElements.add(this);
    if (key) {
      mediaLog.plays.push(key);
      mediaLog.playing.add(key);
    }
    return Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = function pause(this: HTMLMediaElement) {
    const key = mediaKey(this);
    playingElements.delete(this);
    if (key) {
      if (mediaLog.playing.delete(key)) mediaLog.pauses.push(key);
    }
  };
} catch {
  // If the prototype cannot be stubbed the tests still measure layout/CSS;
  // media playback assertions are skipped by the browser test.
}

function resetMediaLog(): void {
  mediaLog.plays.length = 0;
  mediaLog.pauses.length = 0;
  mediaLog.playing.clear();
  document.querySelectorAll<HTMLMediaElement>('video, audio').forEach(media => {
    playingElements.delete(media);
  });
}

const harnessState = {
  getPlays: () => [...mediaLog.plays],
  getPauses: () => [...mediaLog.pauses],
  getPlaying: () => [...mediaLog.playing],
  resetLog: resetMediaLog,
};

(window as unknown as { __reelsScrollHarness?: typeof harnessState }).__reelsScrollHarness =
  harnessState;

function reelPost(index: number): Post {
  const id = REEL_IDS[index] ?? REEL_IDS[0];
  const url = `https://media.test.invalid/reel-${index + 1}.mp4`;
  return {
    id,
    user_id: OWNER_ID,
    content: `ريل تجريبي ${index + 1}`,
    post_metadata: [],
    media_url: url,
    media_urls: [url],
    type: 'reel',
    display_order: index + 1,
    destination: 'reels',
    created_at: '2026-12-01T00:00:00.000Z',
    likes_count: 0,
    comments_count: 0,
    reposts_count: 0,
    shares_count: 0,
    author: AUTHOR,
  } as unknown as Post;
}

const noop = () => undefined;
const noopWithId = (_postId: string) => undefined;

const reels = [0, 1, 2, 3].map(reelPost);

function ReelSlides() {
  return <div id="reels-scroll-test" className="reels-container" data-reels-page-scroller="true">
      {reels.map((post, index) => (
        <Fragment key={post.id}>
          <ReelSlide
            post={post}
            currentUserId={OWNER_ID}
            onOpenComments={noopWithId}
            onRefresh={noop}
            videoPreload={index < 2 ? 'metadata' : 'none'}
            showCreatedAt
            captionSheet
          />
          {index === 1 ? (
            <div
              className="reel-slide flex items-center justify-center bg-black text-white"
              data-ad-placement="reels"
              data-reel-ad-placeholder="true"
              role="group"
              aria-label="إعلان"
            >
              إعلان
            </div>
          ) : null}
        </Fragment>
      ))}
    </div>;
}

function HarnessGate() {
  const [path, setLocation] = useLocation();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (path !== '/reels') setLocation('/reels', { replace: true });
    else setReady(true);
  }, [path, setLocation]);
  const noop = () => undefined;
  return (
    <Shell
      profile={CURRENT_PROFILE}
      onProfileUpdate={noop}
      userId={CURRENT_PROFILE.id}
      onSignOut={noop}
      onOpenComments={noop}
      onOpenStory={noop}
      NotificationsModalComponent={() => null}
      headerStories={null}
    >
      {ready ? <ReelSlides /> : null}
    </Shell>
  );
}

function ReelsHarness() {
  return (
    <WouterRouter>
      <HarnessGate />
    </WouterRouter>
  );
}

createRoot(document.getElementById('root')!).render(<ReelsHarness />);
