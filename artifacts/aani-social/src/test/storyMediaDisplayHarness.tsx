/*
 * Test-only harness for the story and highlight media display proof.
 *
 * It mounts the real StoryViewer, ProfileHighlightViewer and StoryCreationEditor
 * with real SignedImage/SignedVideo (the Vite test config only skips the
 * SignedMedia stub when AANI_TEST_REAL_SIGNED_MEDIA=1), real Tailwind CSS and
 * local media fixtures — no Supabase project, no ImageKit and no network.
 *
 * URL parameters:
 *   viewer=story|highlight|editor  which real component to mount
 *   media=<path or absolute URL>   local fixture or a storage URL for pending
 *   type=image|video               media type (default image)
 *   transform=0|1                  saved media-transform (x=10%, y=-5%, scale=1.25, rotate=15°)
 *   pending=1                      hold storage signing forever so SignedImage stays pending
 */
import { useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Router as WouterRouter } from 'wouter';

import { ProfileHighlightViewer, type ProfileHighlightCollection } from '@/components/ProfileHighlightsManager';
import StoryCreationEditor from '@/components/StoryCreationEditor';
import StoryViewer from '@/components/StoryViewer';
import type { StoryRow } from '@/components/stories/types';
import { DEFAULT_ADJUSTMENTS } from '@/lib/storyFilters';
import type { StoryDrawTool } from '@/lib/appShared';
import type { Profile } from '@/lib/types';
import { supabase } from '@/lib/supabase';
import '@/index.css';

const OWNER_ID = 'a0000000-0000-4000-8000-00000000000a';
const OWNER_NAME = 'صاحب القصة';

const params = new URLSearchParams(window.location.search);
const viewerMode = params.get('viewer') === 'highlight' || params.get('viewer') === 'editor'
  ? params.get('viewer') as 'highlight' | 'editor'
  : 'story';
const rawMedia = params.get('media') ?? '/story-media-test/portrait-9x16.svg';
const media = /^https?:\/\//i.test(rawMedia)
  ? rawMedia
  : new URL(rawMedia, window.location.origin).toString();
const isVideo = params.get('type') === 'video';
const hasTransform = params.get('transform') === '1';
const pending = params.get('pending') === '1';
const isReshare = params.get('reshare') === '1';
const durationSeconds = 120;

if (pending) {
  // Keep the real SignedImage in its pending state: the storage signer never
  // settles, so the pending placeholder is observable and measurable.
  const client = supabase as unknown as {
    storage: { from: (bucket: string) => { createSignedUrl: () => Promise<never> } };
  };
  client.storage.from = () => ({
    createSignedUrl: () => new Promise<never>(() => {}),
  });
}

const AUTHOR = {
  id: OWNER_ID,
  username: 'story_owner',
  full_name: OWNER_NAME,
  display_name: OWNER_NAME,
  avatar_url: null,
};
const ORIGINAL_AUTHOR = {
  id: 'a0000000-0000-4000-8000-00000000000b',
  username: 'original_owner',
  full_name: 'صاحب القصة الأصلية',
  display_name: 'صاحب القصة الأصلية',
  avatar_url: null,
  is_verified: false,
};
const noop = (..._args: unknown[]) => undefined;

function buildStory(): StoryRow {
  return {
    id: 'story-media-test',
    user_id: OWNER_ID,
    media_url: media,
    media_type: isVideo ? 'video' : 'photo',
    thumbnail_url: null,
    caption: null,
    is_close_friends: false,
    duration_seconds: durationSeconds,
    timed_texts: hasTransform
      ? [{
        id: 'story-media-transform',
        type: 'media-transform',
        startTime: 0,
        endTime: durationSeconds,
        x: 10,
        y: -5,
        scale: 1.25,
        rotation: 15,
      }]
      : [],
    created_at: '2026-12-25T00:00:00.000Z',
    expires_at: null,
    filter_key: null,
    original_story_id: isReshare ? 'story-original-test' : null,
    author: AUTHOR,
  };
}

function buildCollection(): ProfileHighlightCollection {
  return {
    id: 'highlight-collection-test',
    user_id: OWNER_ID,
    title: 'أبرز القصص',
    created_at: '2026-12-25T00:00:00.000Z',
    display_order: 0,
    stories: [{
      id: 'highlight-media-test',
      user_id: OWNER_ID,
      collection_id: 'highlight-collection-test',
      position: 0,
      media_url: media,
      media_type: isVideo ? 'video' : 'image',
      caption: null,
      source_story_id: null,
      is_close_friends: false,
      created_at: '2026-12-25T00:00:00.000Z',
      duration: durationSeconds,
      duration_seconds: durationSeconds,
    }],
  };
}

function StoryHarness() {
  const story = buildStory();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  return (
    <StoryViewer
      currentStory={story}
      activeStories={[story]}
      activeStoryIndex={0}
      progress={40}
      currentStoryFilter={{ css: 'none' }}
      currentStoryFilterOverlay={null}
      storyVideoRef={videoRef}
      currentTimeSec={0}
      showUI
      isPaused
      isStoryOwner
      isArchivedStory={false}
      originalStoryAuthor={isReshare ? ORIGINAL_AUTHOR : null}
      userId={OWNER_ID}
      showMenu={false}
      storyViewsOpen={false}
      storyViewsLoading={false}
      storyViewsError={false}
      storyViewsCount={0}
      storyViewers={[]}
      viewerActionBusyId={null}
      viewerReportTarget={null}
      viewerReportCategory="spam"
      viewerReportDetails=""
      viewerReportBusy={false}
      viewerRowMenuOpen={false}
      replyKeyboardInset={0}
      replyText=""
      isSendingReply={false}
      isLiked={false}
      isLikeSaving={false}
      onMenuChange={noop}
      onReportStory={noop}
      onDeleteStory={noop}
      onCloseViewer={noop}
      onNextStory={noop}
      onPreviousStory={noop}
      onPreviousUser={noop}
      onNextUser={noop}
      onToggleShowUI={noop}
      onPauseChange={noop}
      onVideoMetadata={noop}
      onVideoTimeUpdate={noop}
      onVideoEnded={noop}
      onMediaReady={noop}
      onOpenStoryViews={noop}
      onCloseStoryViews={noop}
      onSendReply={noop}
      onReplyTextChange={noop}
      onReplyFocusChange={noop}
      onToggleLike={noop}
      onReshareArchivedStory={noop}
      onViewerRowMenuOpenChange={noop}
      onOpenViewerReport={noop}
      onBlockStoryViewer={noop}
      onHideStoryFromViewer={noop}
      onToggleStoryViewerFollow={noop}
      onViewerReportSubmit={noop}
      onViewerReportCancel={noop}
      onViewerReportCategoryChange={noop}
      onViewerReportDetailsChange={noop}
    />
  );
}

function HighlightHarness() {
  const collection = buildCollection();
  return (
    <ProfileHighlightViewer
      collection={collection}
      collections={[collection]}
      onClose={noop}
      onCollectionUpdated={noop}
      onCollectionDeleted={noop}
      onHighlightDeleted={noop}
      currentUserId={OWNER_ID}
      ownerName={OWNER_NAME}
      ownerAvatarUrl={null}
      ownerVerified={false}
    />
  );
}

function EditorHarness() {
  const drawingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const profile = {
    id: OWNER_ID,
    username: 'story_owner',
    full_name: OWNER_NAME,
    display_name: OWNER_NAME,
    avatar_url: null,
  } as unknown as Profile;
  const offset = hasTransform
    ? { x: 0.1 * window.innerWidth, y: -0.05 * window.innerHeight }
    : { x: 0, y: 0 };
  return (
    <StoryCreationEditor
      editorMediaUrl={media}
      editorIsVideo={isVideo}
      reshareStory={null}
      reshareScaledDown={false}
      currentProfile={profile}
      storyCanvasOffset={{ x: 0, y: 0 }}
      storyCanvasScale={1}
      storyMediaOffset={offset}
      storyMediaZoom={hasTransform ? 1.25 : 1}
      storyMediaRotate={hasTransform ? 15 : 0}
      storyFilterValue="none"
      storyFilterOverlay={null}
      storyText=""
      storyTextLayers={[]}
      storyTextEditorOpen={false}
      storyTextAnimation="none"
      storyTextOffset={{ x: 0, y: 0 }}
      storyTextScale={1}
      storyTextRotation={0}
      storyTextFontSize={30}
      storyAlignmentGuides={{ vertical: false, horizontal: false }}
      storyFontFamily="Cairo"
      storyTextColor="#FFFFFF"
      storyTextAlign="center"
      storyHasBackground={false}
      storyBackgroundPreset={{ label: 'أسود', background: '#000000' }}
      visibleStoryText=""
      storyDrawingOpen={false}
      storyDrawTool={'smooth' as StoryDrawTool}
      storyCropOpen={false}
      storyDrawingCanvasRef={drawingCanvasRef}
      storyToolsRef={toolsRef}
      storyMoreOpen={false}
      storyDurationOpen={false}
      storyExtraTools={[]}
      uploadDuration={durationSeconds}
      storyKeyboardInset={0}
      storyEditorPreviewMode={false}
      storyAnimationTick={0}
      storyPreviewClassName=""
      storyTextAreaRef={textAreaRef}
      storyFiltersOpen={false}
      storyFilterId="original"
      storyFilterAdjustments={DEFAULT_ADJUSTMENTS}
      storyMusicTrack={null}
      storyDrawColor="#FFFFFF"
      storyDrawSize={4}
      storyDrawStrokesCount={0}
      storyFile={null}
      uploading={false}
      userId={OWNER_ID}
      storyMusicOpen={false}
      storyMentionsOpen={false}
      closeFriendsOpen={false}
      onCloseMusic={noop}
      onSelectMusic={noop}
      onClearMusic={noop}
      onCloseMentions={noop}
      onConfirmMentions={noop}
      onCloseCloseFriends={noop}
      onClose={noop}
      onMediaClick={noop}
      onCreateTextLayer={noop}
      onEditTextLayer={noop}
      onUpdateImageSticker={noop}
      onActivateImageSticker={noop}
      draggingStoryStickerId={null}
      storyStickerOverDeleteZone={false}
      onStoryStickerDragChange={noop}
      onVideoMetadata={noop}
      onCanvasTouchStart={noop}
      onCanvasTouchMove={noop}
      onCanvasTouchEnd={noop}
      onDrawPointerDown={noop}
      onDrawPointerMove={noop}
      onDrawPointerUp={noop}
      onSelectStoryTool={noop}
      onToggleMore={noop}
      onDurationChange={noop}
      onStoryTextChange={noop}
      onFinishTextEditing={noop}
      onTextFontSizeChange={noop}
      onTextTransformChange={noop}
      onFontFamilyChange={noop}
      onTextColorChange={noop}
      onCycleAlign={noop}
      onCycleBackground={noop}
      onAnimationChange={noop}
      onInteract={noop}
      onSelectFilter={noop}
      onAdjustFilter={noop}
      onResetFilters={noop}
      onCloseFilters={noop}
      onDrawColorChange={noop}
      onDrawSizeChange={noop}
      onDrawToolChange={noop}
      onUndoDrawing={noop}
      onCloseDrawing={noop}
      onCloseCrop={noop}
      onApplyCrop={noop}
      onQuickPublish={noop}
    />
  );
}

function Harness() {
  return (
    <WouterRouter>
      <div data-testid="story-media-harness" data-viewer={viewerMode}>
        {viewerMode === 'story' ? <StoryHarness /> : viewerMode === 'highlight' ? <HighlightHarness /> : <EditorHarness />}
      </div>
    </WouterRouter>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
