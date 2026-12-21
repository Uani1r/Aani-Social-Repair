/**
 * صفحة اختبار فصل محتوى القصة عن مقياس نص التطبيق (Playwright — Chromium وWebKit):
 *
 * `?view=viewer`  : عارض القصة الحقيقي StoryMediaStage بطبقتين محفوظتين: قديمة
 *                   (بلا type) بحجم 30px وجديدة (type: 'text') بحجم 60px مع
 *                   scale/rotation — يجب أن يبقى الحجمان ثابتين عند 12/16/24.
 * `?view=editor&size=30|60`: لوحة محرر النص الحقيقية StoryTextEditorPanel —
 *                   معاينة النص وحقله بحجم اختيار المنشئ بلا ضرب في المقياس،
 *                   بينما نص واجهة المحرر («محرر النص») يتبع مقياس التطبيق.
 * `?view=archive`: لوحة StoryComposerSheet الحقيقية في وضع الأرشيف — معاينة
 *                   الطبقات تحتفظ بنسبة التصغير الأصلية 0.22 بلا مقياس التطبيق.
 *
 * لا يعدّل بيانات القصص ولا صيغتها؛ `window.__storyScaleSnapshot` نسخة JSON
 * من الطبقتين للتحقق من بقائهما كما هما.
 */
import { useRef } from 'react';
import { createRoot } from 'react-dom/client';

import '@/index.css';
import StoryComposerSheet from '@/components/StoryComposerSheet';
import { StoryTextEditorPanel } from '@/components/StoryEditorTools';
import StoryMediaStage from '@/components/story/StoryMediaStage';
import type { StoryRow, StoryTextOverlay } from '@/components/stories/types';
import { STORY_TEXT_BACKGROUNDS } from '@/lib/storyFonts';

const layer30: StoryTextOverlay = {
  id: 'legacy-text-30',
  text: 'قصة محفوظة 30',
  startTime: 0,
  endTime: 10,
  x: 50,
  y: 40,
  // font-scale: off — بيانات طبقة القصة المحفوظة (حجم اختيار المنشئ، لا مقياس التطبيق)
  fontSize: 30,
  scale: 1,
};

const layer60: StoryTextOverlay = {
  id: 'new-text-60',
  type: 'text',
  text: 'قصة محفوظة 60',
  startTime: 0,
  endTime: 10,
  x: 50,
  y: 50,
  // font-scale: off — بيانات طبقة القصة المحفوظة (حجم اختيار المنشئ، لا مقياس التطبيق)
  fontSize: 60,
  scale: 1.25,
  rotation: 15,
};

function makeStory(id: string, layers: StoryTextOverlay[]): StoryRow {
  return {
    id,
    user_id: 'story-owner',
    media_url: null,
    media_type: 'text',
    thumbnail_url: null,
    caption: null,
    is_close_friends: false,
    duration_seconds: 10,
    timed_texts: layers,
    created_at: '2026-01-01T00:00:00.000Z',
    expires_at: null,
    filter_key: null,
    original_story_id: null,
    author: null,
  };
}

const story30 = makeStory('story-30', [layer30]);
const story60 = makeStory('story-60', [layer60]);

// بيانات أرشيف القصص: الطبقتان المحفوظتان نفساهما بنصوص مختلفة للتمييز.
const archive30 = makeStory('archive-30', [{ ...layer30, id: 'archive-text-30', text: 'قصة أرشيف 30' }]);
const archive60 = makeStory('archive-60', [{ ...layer60, id: 'archive-text-60', text: 'قصة أرشيف 60' }]);

(window as unknown as { __storyScaleSnapshot?: string }).__storyScaleSnapshot = JSON.stringify([layer30, layer60]);

function ViewerView() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const noop = () => {};
  const shared = {
    currentStoryFilter: { css: '' },
    currentStoryFilterOverlay: null,
    storyVideoRef: videoRef,
    currentTimeSec: 1,
    isStoryOwner: false,
    isPaused: true,
    showUI: false,
    replyKeyboardInset: 0,
    onNextStory: noop,
    onPreviousStory: noop,
    onToggleShowUI: noop,
    onPauseChange: noop,
    onVideoMetadata: noop,
    onVideoTimeUpdate: noop,
    onVideoEnded: noop,
    onMediaReady: noop,
  };
  return (
    <div data-testid="story-scale-viewer" dir="rtl" className="flex flex-wrap gap-4 p-4">
      <div data-testid="viewer-30" className="relative h-[560px] w-[340px] overflow-hidden">
        <StoryMediaStage currentStory={story30} {...shared} />
      </div>
      <div data-testid="viewer-60" className="relative h-[560px] w-[340px] overflow-hidden">
        <StoryMediaStage currentStory={story60} {...shared} />
      </div>
    </div>
  );
}

function EditorView({ storyFontSize }: { storyFontSize: number }) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const noop = () => {};
  return (
    <div data-testid="story-scale-editor" dir="rtl" style={{ minHeight: '100vh', width: '100%' }}>
      <StoryTextEditorPanel
        storyTextEditorOpen
        storyText="معاينة نص القصة"
        storyKeyboardInset={0}
        storyEditorPreviewMode
        storyAnimationTick={0}
        storyPreviewClassName=""
        storyTextAnimation="none"
        storyTextFontSize={storyFontSize}
        storyFontFamily="Cairo"
        storyTextColor="#FFFFFF"
        storyTextAlign="center"
        storyHasBackground={false}
        storyBackgroundPreset={STORY_TEXT_BACKGROUNDS[0]}
        storyTextAreaRef={textareaRef}
        onCloseStory={noop}
        onStoryTextChange={noop}
        onFinishTextEditing={noop}
        onFontFamilyChange={noop}
        onTextColorChange={noop}
        onCycleAlign={noop}
        onCycleBackground={noop}
        onAnimationChange={noop}
        onInteract={noop}
      />
    </div>
  );
}

function ArchiveView() {
  const noop = () => {};
  return (
    <div data-testid="story-scale-archive" style={{ minHeight: '100vh', width: '100%' }}>
      <StoryComposerSheet
        open
        autoOpenGallery={false}
        onClose={noop}
        onFilesSelected={noop}
        onTextMode={noop}
        archive={[archive30, archive60]}
        archiveLoading={false}
        onOpenArchive={noop}
        onOpenArchivedStory={noop}
      />
    </div>
  );
}

const params = new URLSearchParams(window.location.search);
const view = params.get('view') ?? 'viewer';
const requestedSize = Number(params.get('size'));
const storyFontSize = Number.isFinite(requestedSize) && requestedSize > 0 ? requestedSize : 30;

function Harness() {
  if (view === 'editor') return <EditorView storyFontSize={storyFontSize} />;
  if (view === 'archive') return <ArchiveView />;
  return <ViewerView />;
}

createRoot(document.getElementById('root')!).render(<Harness />);
