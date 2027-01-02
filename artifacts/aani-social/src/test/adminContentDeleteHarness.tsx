import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';

import CommentItem from '@/components/CommentItem';
import StoryHeader from '@/components/story/StoryHeader';
import type { CommentWithDetails } from '@/lib/interactions';
import type { StoryRow } from '@/components/stories/types';
import '@/index.css';

const params = new URLSearchParams(window.location.search);
const canAdminDelete = params.get('canAdminDelete') === '1';

const state = { storyDeleted: 0, commentDeleted: 0 };
(window as unknown as { __adminContentDeleteHarness: typeof state }).__adminContentDeleteHarness = state;

const AUTHOR_ID = 'a0000000-0000-4000-8000-000000000005';
const ADMIN_ID = 'a0000000-0000-4000-8000-000000000002';

const story = {
  id: 'story-admin-delete-test',
  user_id: AUTHOR_ID,
  media_url: null,
  media_type: 'text',
  caption: 'قصة اختبار',
  is_close_friends: false,
  duration_seconds: 5,
  timed_texts: [],
  created_at: '2026-12-25T00:00:00.000Z',
  expires_at: null,
  filter_key: null,
  original_story_id: null,
  author: {
    id: AUTHOR_ID,
    username: 'owner',
    full_name: 'صاحب القصة',
    display_name: 'صاحب القصة',
    avatar_url: null,
    is_verified: false,
  },
} as unknown as StoryRow;

const comment = {
  id: 'comment-admin-delete-test',
  post_id: 'post-admin-delete-test',
  user_id: AUTHOR_ID,
  parent_id: null,
  content: 'تعليق اختبار',
  image_url: null,
  created_at: '2026-12-25T00:00:00.000Z',
  likes_count: 0,
  dislikes_count: 0,
  is_liked: false,
  is_disliked: false,
  is_pinned: false,
  replies: [],
  profiles: {
    id: AUTHOR_ID,
    username: 'owner',
    full_name: 'صاحب التعليق',
    display_name: 'صاحب التعليق',
    avatar_url: null,
    is_verified: false,
  },
} as unknown as CommentWithDetails;

const noop = () => undefined;

function Harness() {
  const [storyMenuOpen, setStoryMenuOpen] = useState(false);
  return (
    <div dir="rtl" className="min-h-screen bg-zinc-950 p-4 text-white">
      <div data-testid="story-harness" className="relative mb-4 h-44">
        <StoryHeader
          currentStory={story}
          originalStoryAuthor={null}
          userId={ADMIN_ID}
          showUI
          showMenu={storyMenuOpen}
          onMenuChange={setStoryMenuOpen}
          onReportStory={() => setStoryMenuOpen(false)}
          onDeleteStory={() => {
            state.storyDeleted += 1;
            setStoryMenuOpen(false);
          }}
          canAdminDeleteStory={canAdminDelete}
          onCloseViewer={noop}
        />
      </div>
      <div data-testid="comment-harness" className="relative">
        <CommentItem
          comment={comment}
          currentUserId={ADMIN_ID}
          postOwnerId={ADMIN_ID}
          onReply={noop}
          onToggleLike={noop}
          onToggleDislike={noop}
          onEdit={async () => true}
          onDelete={() => { state.commentDeleted += 1; }}
          onCopy={noop}
          onReport={noop}
          onHide={noop}
          onTogglePin={noop}
          onBlock={noop}
          onToggleRestriction={noop}
          canAdminDelete={canAdminDelete}
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
