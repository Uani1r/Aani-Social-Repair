/*
 * Test-only harness for the home stories strip layout:
 *   - the real UnifiedTopBar in natural flow (home layout) with the stories slot;
 *   - the real StoriesStrip portaled into #unified-stories-slot;
 *   - fixed profiles/stories covering long Arabic names, a single-word name,
 *     a long English name and a verified account.
 *
 * No Supabase, network or secret: vite.test.config.ts replaces
 * src/lib/supabase with the in-memory stub and SignedMedia with its stub.
 */
import { createRoot } from 'react-dom/client';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import UnifiedTopBar from '@/components/shell/UnifiedTopBar';
import StoriesStrip from '@/components/stories/StoriesStrip';
import type { StoriesByUser, StoryAuthor, StoryRow } from '@/components/stories/types';
import type { Profile } from '@/lib/types';
import '@/index.css';

const CURRENT_USER_ID = 'user-me';

const CURRENT_PROFILE: Profile = {
  id: CURRENT_USER_ID,
  username: 'me_username',
  full_name: 'صاحب الحساب',
  display_name: 'صاحب الحساب',
  avatar_url: '/story-media-test/square-1x1.svg',
  bio: '',
  is_verified: false,
};

type FixtureAuthor = {
  username: string;
  fullName: string;
  verified?: boolean;
};

const FOLLOWING: Record<string, FixtureAuthor> = {
  'author-long-ar': {
    username: 'mohammed_abbas_k',
    fullName: 'محمد عباس عبدالكاظم',
  },
  'author-single': {
    username: 'sara_single',
    fullName: 'سارة',
  },
  'author-long-en': {
    username: 'john_smith_verified',
    fullName: 'John Alexander Smith',
    verified: true,
  },
};

function authorFor(id: string): StoryAuthor {
  const fixture = FOLLOWING[id];
  return {
    id,
    username: fixture.username,
    full_name: fixture.fullName,
    display_name: fixture.fullName,
    avatar_url: '/story-media-test/square-1x1.svg',
    is_verified: fixture.verified === true,
  };
}

function storyRow(id: string, userId: string): StoryRow {
  return {
    id,
    user_id: userId,
    media_url: null,
    media_type: 'photo',
    thumbnail_url: null,
    caption: null,
    is_close_friends: false,
    duration_seconds: 60,
    timed_texts: [],
    created_at: new Date(Date.now() - 60_000).toISOString(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    filter_key: null,
    original_story_id: null,
    author: authorFor(userId),
  };
}

const ORDERED_USER_IDS = Object.keys(FOLLOWING);
const GROUPED_STORIES: StoriesByUser = Object.fromEntries(
  ORDERED_USER_IDS.map(id => [id, [storyRow(`story-${id}`, id)]]),
);

function StoriesSlotPortal({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSlot(document.getElementById('unified-stories-slot'));
  }, []);
  return slot ? createPortal(children, slot) : null;
}

function Harness() {
  const [, setRenderTick] = useState(0);
  useEffect(() => {
    const target = window as Window & { __rerenderStoriesStrip?: () => void };
    target.__rerenderStoriesStrip = () => setRenderTick(tick => tick + 1);
    return () => {
      delete target.__rerenderStoriesStrip;
    };
  }, []);
  return (
    <div dir="rtl">
      <UnifiedTopBar
        hidden={false}
        naturalFlow
        unreadCount={0}
        showNearbyButton
        onOpenNearby={() => undefined}
        showStories
        showSettingsButton={false}
        onOpenSettings={() => undefined}
        onOpenNotifications={() => undefined}
        onOpenCreatePost={() => undefined}
      />
      <StoriesSlotPortal>
        <StoriesStrip
          userId={CURRENT_USER_ID}
          currentProfile={CURRENT_PROFILE}
          groupedStories={GROUPED_STORIES}
          seenStoryIds={[]}
          orderedUserIds={ORDERED_USER_IDS}
          uploading={false}
          uploadProgress={0}
          onOpenMyStories={() => undefined}
          onOpenPicker={() => undefined}
          onOpenStoryGroup={() => undefined}
        />
      </StoriesSlotPortal>
      <main className="main-content" style={{ minHeight: '1200px' }} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
