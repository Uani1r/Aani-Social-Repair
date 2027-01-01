import type { FormEvent } from 'react';

import type { StoryViewerEntry } from '@/lib/appShared';
import type { Profile } from '@/lib/types';
import type { StoryRow } from '@/components/stories/types';

export type StoryViewerProps = {
  currentStory: StoryRow;
  activeStories: StoryRow[];
  activeStoryIndex: number;
  progress: number;
  currentStoryFilter: { css: string };
  currentStoryFilterOverlay?: { color: string; opacity: number; blend: string } | null;
  storyVideoRef: { current: HTMLVideoElement | null };
  currentTimeSec: number;
  showUI: boolean;
  isPaused: boolean;
  isStoryOwner: boolean;
  isArchivedStory: boolean;
  originalStoryAuthor: Partial<Profile> | null;
  userId: string;
  showMenu: boolean;
  storyViewsOpen: boolean;
  storyViewsLoading: boolean;
  storyViewsError: boolean;
  storyViewsCount: number;
  storyViewers: StoryViewerEntry[];
  viewerActionBusyId: string | null;
  viewerReportTarget: StoryViewerEntry | null;
  viewerReportCategory: 'spam' | 'harassment' | 'hate' | 'fake_account' | 'other';
  viewerReportDetails: string;
  viewerReportBusy: boolean;
  viewerRowMenuOpen: boolean;
  replyKeyboardInset: number;
  replyText: string;
  isSendingReply: boolean;
  isLiked: boolean;
  isLikeSaving: boolean;
  onMenuChange: (open: boolean) => void;
  onReportStory: () => void;
  onDeleteStory: () => void;
  /** يملك المستخدم الحالي admin.content.moderate (مُتحقق منه خادمياً) وقصة غيره. */
  canAdminDeleteStory?: boolean;
  onCloseViewer: () => void;
  onNextStory: () => void;
  onPreviousStory: () => void;
  /** سحب أفقي: بداية قصص الشخص السابق (تخطي بقية قصص الشخص الحالي). */
  onPreviousUser: () => void;
  /** سحب أفقي: بداية قصص الشخص التالي، أو إغلاق العارض إن لم يوجد تالٍ. */
  onNextUser: () => void;
  onToggleShowUI: () => void;
  onPauseChange: (paused: boolean) => void;
  onVideoMetadata: (storyId: string, durationSeconds: number) => void;
  onVideoTimeUpdate: (storyId: string, currentTimeSeconds: number, durationSeconds: number) => void;
  onVideoEnded: (storyId: string) => void;
  /** يُستدعى بعد ظهور وسيط القصة فعلياً (صورة محمّلة أو فيديو جاهز) لبدء المؤقت. */
  onMediaReady?: (storyId: string) => void;
  onOpenStoryViews: (wasPaused?: boolean) => void;
  onCloseStoryViews: () => void;
  onSendReply: () => void;
  onReplyTextChange: (text: string) => void;
  onReplyFocusChange: (focused: boolean) => void;
  onToggleLike: () => void;
  onReshareArchivedStory: () => void;
  onViewerRowMenuOpenChange: (open: boolean) => void;
  onOpenViewerReport: (viewer: StoryViewerEntry) => void;
  onBlockStoryViewer: (viewer: StoryViewerEntry) => void;
  onHideStoryFromViewer: (viewer: StoryViewerEntry) => void;
  onToggleStoryViewerFollow: (viewer: StoryViewerEntry) => void;
  onViewerReportSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onViewerReportCancel: () => void;
  onViewerReportCategoryChange: (category: 'spam' | 'harassment' | 'hate' | 'fake_account' | 'other') => void;
  onViewerReportDetailsChange: (details: string) => void;
};
