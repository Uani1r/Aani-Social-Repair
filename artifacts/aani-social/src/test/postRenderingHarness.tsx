/*
 * Test-only harness for post and media rendering after Keep-Alive was removed.
 *
 * The regression guarded here: pages that stayed mounted behind `display: none`
 * came back empty — text posts, images, videos and reels disappeared after
 * moving between tabs. With the pre-Keep-Alive lifecycle a page is unmounted
 * when its route is left and mounted again when it is returned to, so the post
 * and its media render from scratch every time.
 *
 * The harness mounts the real components behind a real Wouter Switch/Route:
 *   - FeedPostCard for a text post, an image post and a video post,
 *   - ReelSlide for a reel.
 * A browser test can then prove they render, navigate away through the tab
 * links, and render again on return — the case that used to come back empty.
 *
 * Fixture media points at absolute https addresses on the reserved
 * `.invalid` domain: nothing is ever fetched, so the proof is that the elements
 * are rendered at all (img, video), not that a video plays here.
 *
 * No Supabase project, no network, no secret: vite.test.config.ts replaces
 * src/lib/supabase with the unconfigured stub (and SignedMedia/mediaPreload
 * with their local stubs), so every data and signing path falls back locally.
 */
import { createRoot } from 'react-dom/client';
import { Link, Route, Router as WouterRouter, Switch } from 'wouter';

import FeedPostCard from '@/components/FeedPostCard';
import PostCard from '@/components/PostCard';
import ReelSlide from '@/components/ReelSlide';
import Shell from '@/components/shell/Shell';
import type { Post, Profile } from '@/lib/types';
// الأنماط الحقيقية للتطبيق: بطاقات التغذية وشاشة الريلز تُعرض بنفس قواعدها.
import '@/index.css';

const OWNER_ID = 'a0000000-0000-4000-8000-00000000000a';

// روابط مطلقة على نطاق محجوز للاختبار: لا طلب شبكة ناجح ولا محتوى حقيقي.
const IMAGE_URL = 'https://media.test.invalid/post-image.jpg';
const VIDEO_URL = 'https://media.test.invalid/post-video.mp4';
const REEL_URL = 'https://media.test.invalid/reel-video.mp4';

const longNames = new URLSearchParams(window.location.search).get('longNames') === '1';
export const LONG_AUTHOR_NAME = 'مريم عبد الحسين محمد الصالحي الطويلة';
const AUTHOR = {
  id: OWNER_ID,
  username: longNames ? 'maryam_long_post_author' : 'account_a',
  full_name: longNames ? LONG_AUTHOR_NAME : 'Account A',
  display_name: longNames ? LONG_AUTHOR_NAME : 'Account A',
  avatar_url: null,
  bio: '',
  is_private: false,
};

const TEXT_POST_TEXT = 'منشور نصي: النص يظهر بعد التنقل';

function post(id: string, overrides: Partial<Post>): Post {
  return {
    id,
    user_id: OWNER_ID,
    content: '',
    // getPostCoverUrl reads post_metadata with .find, so it has to be an array.
    post_metadata: [],
    media_url: null,
    media_urls: [],
    type: 'text',
    display_order: 0,
    destination: 'feed',
    visibility: 'public',
    hide_likes: false,
    hide_comments: false,
    comment_privacy: 'public',
    created_at: '2026-11-01T00:00:00.000Z',
    likes_count: 0,
    comments_count: 0,
    reposts_count: 0,
    shares_count: 0,
    author: AUTHOR,
    ...overrides,
  } as unknown as Post;
}

const TEXT_POST = post('post-text', { type: 'text', content: TEXT_POST_TEXT });
const IMAGE_POST = post('post-image', {
  type: 'photo',
  content: 'منشور صورة: الصورة تظهر بعد التنقل',
  media_url: IMAGE_URL,
  media_urls: [IMAGE_URL],
});
const VIDEO_POST = post('post-video', {
  type: 'reel',
  content: 'منشور فيديو: الفيديو يظهر بعد التنقل',
  media_url: VIDEO_URL,
  media_urls: [VIDEO_URL],
});
const REEL_POST = post('post-reel', {
  type: 'reel',
  content: 'ريل: الفيديو يظهر بعد التنقل',
  media_url: REEL_URL,
  media_urls: [REEL_URL],
  destination: 'reels',
});

const AUDIO_URL = 'https://media.test.invalid/sound-source.mp4';
const AUDIO_PREVIEW_URL = 'https://media.test.invalid/sound-preview.m4a';
const SOUND_TITLE = 'الصوت الأصلي - Account A';
const SOUND = {
  id: 'sound-1',
  title: SOUND_TITLE,
  source_video_url: AUDIO_URL,
  preview_url: AUDIO_PREVIEW_URL,
};
const SOUND_IMAGE_POST = post('post-sound-image', {
  type: 'photo',
  content: 'منشور صورة بصوت: الوصف بعد التفاعل',
  media_url: IMAGE_URL,
  media_urls: [IMAGE_URL],
  post_metadata: [{ kind: 'location', label: 'بغداد', href: 'https://maps.test.invalid/baghdad' }],
  sound_id: SOUND.id,
  audio_title: SOUND_TITLE,
  audio_url: AUDIO_URL,
  sound_trim_start: 1,
  sound_trim_end: 5,
  sound: SOUND,
});
const SOUND_VIDEO_POST = post('post-sound-video', {
  type: 'reel',
  content: 'منشور فيديو بصوت: الوصف بعد التفاعل',
  media_url: VIDEO_URL,
  media_urls: [VIDEO_URL],
  sound_id: SOUND.id,
  audio_title: SOUND_TITLE,
  audio_url: AUDIO_URL,
  sound_trim_start: 1,
  sound_trim_end: 5,
  sound: SOUND,
});
const SOUND_REEL_POST = post('post-sound-reel', {
  type: 'reel',
  content: 'ريل بصوت: الوصف بعد التفاعل',
  media_url: REEL_URL,
  media_urls: [REEL_URL],
  destination: 'reels',
  post_metadata: [{ kind: 'location', label: 'بغداد', href: 'https://maps.test.invalid/baghdad' }],
  sound_id: SOUND.id,
  audio_title: SOUND_TITLE,
  audio_url: AUDIO_URL,
  sound_trim_start: 1,
  sound_trim_end: 5,
  sound: SOUND,
});
const SOUND_REEL_EMPTY_POST = post('post-sound-reel-empty', {
  type: 'reel',
  content: '',
  media_url: REEL_URL,
  media_urls: [REEL_URL],
  destination: 'reels',
  post_metadata: [],
  sound_id: SOUND.id,
  audio_title: SOUND_TITLE,
  audio_url: AUDIO_URL,
  sound: SOUND,
});

const CURRENT_PROFILE: Profile = {
  id: 'user-me',
  username: 'me',
  full_name: 'صاحب الحساب',
  display_name: 'صاحب الحساب',
  avatar_url: null,
  bio: '',
};

type SoundUseEvent = Record<string, unknown>;
const soundUseEvents: SoundUseEvent[] = [];
(window as unknown as { __aaniSoundUseEvents?: SoundUseEvent[] }).__aaniSoundUseEvents = soundUseEvents;
window.addEventListener('aani:use-sound', (event) => {
  const detail = (event as CustomEvent<SoundUseEvent>).detail;
  soundUseEvents.push(detail && typeof detail === 'object' ? { ...detail } : {});
});

function SoundSurface() {
  const surface = new URLSearchParams(window.location.search).get('surface') || 'feed';
  const content = surface === 'video'
    ? <FeedPostCard post={SOUND_VIDEO_POST} currentUserId={OWNER_ID} onRefresh={noop} onOpenComments={noopWithId} />
    : surface === 'postcard'
      ? <PostCard post={SOUND_IMAGE_POST} currentUserId={OWNER_ID} />
      : surface === 'reels'
      ? (
        <div className="reels-container" data-testid="sound-reels-holder">
          <ReelSlide post={SOUND_REEL_POST} currentUserId={OWNER_ID} onOpenComments={noopWithId} onRefresh={noop} showCreatedAt captionSheet />
        </div>
      )
      : surface === 'reels-empty'
        ? (
          <div className="reels-container" data-testid="sound-reels-holder">
            <ReelSlide post={SOUND_REEL_EMPTY_POST} currentUserId={OWNER_ID} onOpenComments={noopWithId} onRefresh={noop} showCreatedAt captionSheet />
          </div>
        )
        : <FeedPostCard post={SOUND_IMAGE_POST} currentUserId={OWNER_ID} onRefresh={noop} onOpenComments={noopWithId} />;
  const NoopNotifications = () => null;
  return (
    <Shell
      profile={CURRENT_PROFILE}
      onProfileUpdate={noop}
      userId={CURRENT_PROFILE.id}
      onSignOut={noop}
      onOpenComments={noopWithId}
      onOpenStory={noop}
      NotificationsModalComponent={NoopNotifications}
      headerStories={null}
    >
      <div data-testid="sound-surface" dir="rtl" className="mx-auto w-full max-w-lg p-3 pt-24">
        {content}
      </div>
    </Shell>
  );
}

const noop = () => undefined;
const noopWithId = (_postId: string) => undefined;

function FeedRendering() {
  return (
    <div data-testid="feed-rendering" dir="rtl" className="mx-auto w-full max-w-lg space-y-3 p-3 pt-16">
      {[TEXT_POST, IMAGE_POST, VIDEO_POST].map(item => (
        <FeedPostCard
          key={item.id}
          post={item}
          currentUserId={OWNER_ID}
          onRefresh={noop}
          onOpenComments={noopWithId}
        />
      ))}
    </div>
  );
}

function ReelsRendering() {
  return (
    <div data-testid="reels-rendering" className="reels-container">
      <ReelSlide
        post={REEL_POST}
        currentUserId={OWNER_ID}
        onOpenComments={noopWithId}
        onRefresh={noop}
        videoPreload="metadata"
        showCreatedAt
        captionSheet
      />
    </div>
  );
}

function OtherRendering() {
  return (
    <div data-testid="other-rendering" dir="rtl" className="card p-6">
      <p>صفحة أخرى</p>
    </div>
  );
}

// شريط تنقّل عائم فوق كل الشاشات: شاشة الريلز حاوية `fixed` (كما في التطبيق)،
// فالشريط فوقها (z-index أعلى) ليبقى قابلاً للنقر بعد التنقل.
function Nav() {
  return (
    <nav
      id="rendering-nav"
      dir="rtl"
      className="fixed right-0 top-0 z-[9999] flex gap-2 bg-zinc-900 p-2 text-sm text-white"
    >
      <Link href="/rendering/feed">الرئيسية</Link>
      <Link href="/rendering/reels">الريلز</Link>
      <Link href="/rendering/other">صفحة أخرى</Link>
    </nav>
  );
}

function Harness() {
  const soundRoute = window.location.pathname === '/rendering/sound';
  return (
    <WouterRouter>
      {!soundRoute && <Nav />}
      <Switch>
        <Route path="/rendering/feed"><FeedRendering /></Route>
        <Route path="/rendering/reels"><ReelsRendering /></Route>
        <Route path="/rendering/other"><OtherRendering /></Route>
        <Route path="/rendering/sound"><SoundSurface /></Route>
        {/* الصفحة الافتراضية: فتح صفحة الـharness مباشرة يعرض التغذية. */}
        <Route><FeedRendering /></Route>
      </Switch>
    </WouterRouter>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
