import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { Check, ChevronLeft, Heart, ImagePlus, Loader2, MoreVertical, Pencil, Plus, SendHorizontal, Trash2, Upload, X } from 'lucide-react';

import Avatar from '@/components/Avatar';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
import HighlightCoverCropper from '@/components/HighlightCoverCropper';
import { GridSkeleton } from '@/components/Skeletons';
import { SignedImage, SignedVideo } from '@/components/SignedMedia';
import EmptyState from '@/components/EmptyState';
import { formatDate } from '@/lib/types';
import { supabase, supabaseConfigured, storageBucket } from '@/lib/supabase';
import { isImageStoryMediaType, sendStoryReplyMessage } from '@/lib/storyReplyMessages';
import { uploadMedia } from '@/lib/storyUpload';
import { useTranslation } from '@/i18n';

type HighlightMediaType = 'image' | 'video' | 'text';

type ArchiveStory = {
  id: string;
  media_url: string | null;
  media_type: string;
  caption: string | null;
  is_close_friends: boolean;
  duration_seconds?: number | null;
  created_at: string;
};

export interface ProfileHighlight {
  id: string;
  user_id: string;
  collection_id: string;
  position: number;
  media_url: string | null;
  media_type: HighlightMediaType;
  caption: string | null;
  source_story_id: string | null;
  is_close_friends: boolean;
  created_at: string;
  duration?: number | null;
  duration_seconds?: number | null;
}

export type ProfileHighlightCollectionSummary = {
  id: string;
  user_id: string;
  title: string;
  cover_url?: string | null;
  created_at: string;
  display_order?: number;
};

export interface ProfileHighlightCollection extends ProfileHighlightCollectionSummary {
  stories: ProfileHighlight[];
}

function normalizeMediaType(value: string): HighlightMediaType {
  if (value === 'video') return 'video';
  if (value === 'text') return 'text';
  return 'image';
}

const DEFAULT_ARCHIVE_STORY_DURATION_SECONDS = 5;

function getStoryDuration(story: ProfileHighlight | undefined, durations: Record<string, number> = {}) {
  const storedDuration = story
    ? durations[story.id] ?? story.duration ?? story.duration_seconds ?? (story.source_story_id ? durations[story.source_story_id] : undefined)
    : undefined;
  const duration = Number(storedDuration);
  return Number.isFinite(duration) && duration > 0
    ? duration
    : DEFAULT_ARCHIVE_STORY_DURATION_SECONDS;
}

function getArchiveStoryDurationSeconds(story: Pick<ArchiveStory, 'duration_seconds'>) {
  const duration = Number(story.duration_seconds);
  return Number.isFinite(duration) && duration > 0
    ? Math.min(duration, 120)
    : DEFAULT_ARCHIVE_STORY_DURATION_SECONDS;
}

/**
 * معاينة وسائط أبرز القصص (صورة أو فيديو).
 *
 * كل رابط مخزَّن قد يكون ImageKit محمياً أو في bucket خاص، فيُمرَّر عبر
 * SignedImage/SignedVideo: يطلبان الرابط الموقّع، ويعيدان المحاولة مرة واحدة
 * بعد مسح الرابط الفاشل من الذاكرة، ولا يعرضان رابطاً عاماً عند فشل التوقيع.
 *
 * مكوّن مستقل — لا خطافات داخل دالة عادية — لأن mediaPreview أدناه يُستدعى
 * داخل map في شبكات الأرشيف والمجموعات.
 *
 * معاينات الملفات المحلية (blob:/data:) تمر كما هي: resolveMediaUrl لا يمسّها،
 * فمحرر القصص (studioPreviewUrl) واختيار الغلاف (editCoverPreviewUrl) كما هما.
 */
function HighlightMediaPreview({
  mediaUrl,
  mediaType,
  caption,
  className,
  controls = true,
  durationSeconds = DEFAULT_ARCHIVE_STORY_DURATION_SECONDS,
}: {
  mediaUrl: string | null | undefined;
  mediaType: string | null | undefined;
  caption: string | null;
  className: string;
  controls?: boolean;
  durationSeconds?: number;
}) {
  const { t } = useTranslation();
  const safeDuration = Number.isFinite(durationSeconds) && durationSeconds > 0
    ? Math.min(durationSeconds, 120)
    : DEFAULT_ARCHIVE_STORY_DURATION_SECONDS;

  if (mediaUrl && mediaType === 'video') {
    return (
      <SignedVideo
        src={mediaUrl}
        className={className}
        controls={controls}
        muted={!controls}
        playsInline
        preload="metadata"
        data-duration={safeDuration}
      />
    );
  }
  if (mediaUrl) {
    return (
      <SignedImage
        src={mediaUrl}
        className={className}
        alt={t('profileHighlights.previewImageAlt')}
        data-duration={safeDuration}
      />
    );
  }
  return <div className={`${className} flex items-center justify-center whitespace-pre-wrap break-words bg-gradient-to-br from-[#30303a] to-[#111116] p-6 text-center text-lg font-bold text-white`}>{caption || t('profileHighlights.textStoryFallback')}</div>;
}

/** غلاف رقيق حول المكوّن أعلاه كي تبقى كل مواضع الاستدعاء كما هي. */
function mediaPreview(mediaUrl: string | null | undefined, mediaType: string | null | undefined, caption: string | null, className: string, controls = true, durationSeconds = DEFAULT_ARCHIVE_STORY_DURATION_SECONDS) {
  return (
    <HighlightMediaPreview
      mediaUrl={mediaUrl}
      mediaType={mediaType}
      caption={caption}
      className={className}
      controls={controls}
      durationSeconds={durationSeconds}
    />
  );
}


function getHighlightStoragePath(mediaUrl: string | null | undefined, userId: string) {
  if (!mediaUrl || typeof URL === 'undefined') return null;
  try {
    const pathPrefix = `/storage/v1/object/public/${storageBucket}/`;
    const pathname = new URL(mediaUrl).pathname;
    if (!pathname.startsWith(pathPrefix)) return null;
    const path = decodeURIComponent(pathname.slice(pathPrefix.length));
    return path.startsWith(`${userId}/`) ? path : null;
  } catch {
    return null;
  }
}

export default function ProfileHighlightsManager({
  open,
  onClose,
  userId,
  ownerName,
  ownerAvatarUrl,
  ownerVerified = false,
  collections,
  existingSourceStoryIds,
  onHighlightAdded,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  ownerName: string;
  ownerAvatarUrl: string | null;
  ownerVerified?: boolean;
  collections: ProfileHighlightCollection[];
  existingSourceStoryIds: Set<string>;
  onHighlightAdded: (collection: ProfileHighlightCollectionSummary, highlight: ProfileHighlight) => void;
}) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const storyProgressRef = useRef<HTMLDivElement>(null);
  const storyVideoRef = useRef<HTMLVideoElement>(null);
  const storyTimerRef = useRef<number | null>(null);
  const storyTimerStartedAtRef = useRef(0);
  const storyTimerRemainingMsRef = useRef(0);
  const storyTimerHasStartedRef = useRef(false);
  const [isRendered, setIsRendered] = useState(open);
  const [isActive, setIsActive] = useState(false);
  const [tab, setTab] = useState<'archive' | 'studio'>('archive');
  const [step, setStep] = useState<'media' | 'collection'>('media');
  const [archiveStories, setArchiveStories] = useState<ArchiveStory[]>([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const [selectedArchiveStory, setSelectedArchiveStory] = useState<ArchiveStory | null>(null);
  const [previewingArchiveStory, setPreviewingArchiveStory] = useState<ArchiveStory | null>(null);
  const [storyDurationSeconds, setStoryDurationSeconds] = useState<number | null>(null);
  const [studioFile, setStudioFile] = useState<File | null>(null);
  const [studioPreviewUrl, setStudioPreviewUrl] = useState<string | null>(null);
  const [captionDraft, setCaptionDraft] = useState('');
  const [collectionTitleDraft, setCollectionTitleDraft] = useState('');
  const [highlightsSelectionOpen, setHighlightsSelectionOpen] = useState(false);
  const [createCollectionOpen, setCreateCollectionOpen] = useState(false);
  const [newCollectionTitle, setNewCollectionTitle] = useState('');
  const [saving, setSaving] = useState(false);

  const closeStoryPreview = useCallback(() => {
    if (storyTimerRef.current !== null) {
      window.clearTimeout(storyTimerRef.current);
      storyTimerRef.current = null;
    }
    const progress = storyProgressRef.current;
    storyTimerStartedAtRef.current = 0;
    storyTimerRemainingMsRef.current = 0;
    storyTimerHasStartedRef.current = false;
    if (progress) {
      progress.style.animation = 'none';
      progress.style.animationDuration = '';
      progress.style.animationPlayState = '';
      progress.style.width = '0%';
    }
    const video = storyVideoRef.current;
    if (video) {
      video.pause();
      if (video.readyState > 0) video.currentTime = 0;
    }
    setPreviewingArchiveStory(null);
    setStoryDurationSeconds(null);
    setHighlightsSelectionOpen(false);
    setCreateCollectionOpen(false);
    setNewCollectionTitle('');
  }, []);

  const startStoryProgress = useCallback((durationSeconds: number) => {
    if (storyTimerRef.current !== null) {
      window.clearTimeout(storyTimerRef.current);
      storyTimerRef.current = null;
    }
    const storyDuration = Number.isFinite(durationSeconds) && durationSeconds > 0
      ? Math.min(durationSeconds, 120)
      : DEFAULT_ARCHIVE_STORY_DURATION_SECONDS;
    const progress = storyProgressRef.current;
    const durationMs = storyDuration * 1000;
    storyTimerRemainingMsRef.current = durationMs;
    storyTimerStartedAtRef.current = Date.now();
    storyTimerHasStartedRef.current = true;
    if (progress) {
      progress.style.animation = 'none';
      progress.style.animationDuration = '';
      progress.style.animationPlayState = 'running';
      progress.style.width = '0%';
      void progress.offsetWidth;
      progress.style.animation = 'fillProgress linear forwards';
      progress.style.animationDuration = `${storyDuration}s`;
    }
    const timer = window.setTimeout(closeStoryPreview, durationMs);
    storyTimerRef.current = timer;
    return timer;
  }, [closeStoryPreview]);

  const pauseStoryProgress = useCallback(() => {
    if (storyTimerRef.current !== null) {
      const elapsedMs = storyTimerStartedAtRef.current > 0 ? Date.now() - storyTimerStartedAtRef.current : 0;
      storyTimerRemainingMsRef.current = Math.max(0, storyTimerRemainingMsRef.current - elapsedMs);
      window.clearTimeout(storyTimerRef.current);
      storyTimerRef.current = null;
    }
    storyTimerStartedAtRef.current = 0;
    if (storyProgressRef.current) storyProgressRef.current.style.animationPlayState = 'paused';
    storyVideoRef.current?.pause();
  }, []);

  const resumeStoryProgress = useCallback(() => {
    const remainingMs = storyTimerRemainingMsRef.current;
    if (remainingMs <= 0) {
      if (storyTimerHasStartedRef.current) closeStoryPreview();
      return;
    }
    if (storyTimerRef.current !== null) window.clearTimeout(storyTimerRef.current);
    storyTimerStartedAtRef.current = Date.now();
    if (storyProgressRef.current) storyProgressRef.current.style.animationPlayState = 'running';
    storyTimerRef.current = window.setTimeout(closeStoryPreview, remainingMs);
    if (storyVideoRef.current) void storyVideoRef.current.play().catch(() => {});
  }, [closeStoryPreview]);

  const openArchiveStoryPreview = (story: ArchiveStory, durationSeconds: number) => {
    if (storyTimerRef.current !== null) {
      window.clearTimeout(storyTimerRef.current);
      storyTimerRef.current = null;
    }
    storyTimerStartedAtRef.current = 0;
    storyTimerRemainingMsRef.current = 0;
    storyTimerHasStartedRef.current = false;
    const progress = storyProgressRef.current;
    if (progress) {
      progress.style.animation = 'none';
      progress.style.animationDuration = '';
      progress.style.animationPlayState = '';
      progress.style.width = '0%';
    }
    const previousVideo = storyVideoRef.current;
    if (previousVideo) {
      previousVideo.pause();
      if (previousVideo.readyState > 0) previousVideo.currentTime = 0;
    }
    setPreviewingArchiveStory(story);
    setStoryDurationSeconds(story.media_url && story.media_type === 'video' ? null : durationSeconds);
  };

  const handleStoryVideoReady = (event: SyntheticEvent<HTMLVideoElement>) => {
    const video = event.currentTarget;
    if (storyTimerHasStartedRef.current) {
      if (!(highlightsSelectionOpen || createCollectionOpen)) void video.play().catch(() => {});
      return;
    }
    const storedDuration = Number(video.dataset.duration);
    const storyDuration = Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : storedDuration;
    startStoryProgress(storyDuration);
    if (highlightsSelectionOpen || createCollectionOpen) pauseStoryProgress();
    else void video.play().catch(() => {});
  };

  const handleStoryVideoError = (event?: SyntheticEvent<HTMLVideoElement>) => {
    if (storyTimerHasStartedRef.current) return;
    const storedDuration = event
      ? Number(event.currentTarget.dataset.duration)
      : previewingArchiveStory
        ? getArchiveStoryDurationSeconds(previewingArchiveStory)
        : DEFAULT_ARCHIVE_STORY_DURATION_SECONDS;
    startStoryProgress(storedDuration);
    if (highlightsSelectionOpen || createCollectionOpen) pauseStoryProgress();
  };

  useEffect(() => {
    if (open) {
      setIsRendered(true);
      const frame = window.requestAnimationFrame(() => setIsActive(true));
      return () => window.cancelAnimationFrame(frame);
    }

    setIsActive(false);
    if (!isRendered) return;
    const timeout = window.setTimeout(() => setIsRendered(false), 300);
    return () => window.clearTimeout(timeout);
  }, [open, isRendered]);

  useEffect(() => {
    const isVideo = Boolean(previewingArchiveStory?.media_url && previewingArchiveStory.media_type === 'video');
    if (!previewingArchiveStory || isVideo || storyDurationSeconds === null) return;

    const timer = startStoryProgress(storyDurationSeconds);
    return () => {
      window.clearTimeout(timer);
      if (storyTimerRef.current === timer) storyTimerRef.current = null;
    };
  }, [previewingArchiveStory, storyDurationSeconds, startStoryProgress]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setTab('archive');
    setStep('media');
    setSelectedArchiveStory(null);
    setStudioFile(null);
    setCaptionDraft('');
    setCollectionTitleDraft('');
    setArchiveError('');
    setArchiveLoading(true);

    void (async () => {
      try {
        if (!supabaseConfigured) throw new Error(t('profileHighlights.dbUnavailable'));
        const stories: ArchiveStory[] = [];
        let offset = 0;
        const pageSize = 100;
        while (true) {
          const { data, error } = await supabase.rpc('aani_get_my_story_archive', {
            p_limit: pageSize,
            p_offset: offset,
          });
          if (!active) return;
          if (error) throw error;
          const page = (data ?? []) as ArchiveStory[];
          stories.push(...page);
          if (page.length < pageSize) break;
          offset += page.length;
        }
        if (active) setArchiveStories(stories);
      } catch (error) {
        if (!active) return;
        const message = error instanceof Error ? error.message : t('profileHighlights.archiveLoadFailed');
        setArchiveError(message);
        setArchiveStories([]);
      } finally {
        if (active) setArchiveLoading(false);
      }
    })();

    return () => { active = false; };
  }, [open, userId]);

  useEffect(() => {
    if (!studioFile) {
      setStudioPreviewUrl(null);
      return;
    }
    const previewUrl = URL.createObjectURL(studioFile);
    setStudioPreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [studioFile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || saving) return;
      if (createCollectionOpen) {
        setCreateCollectionOpen(false);
        setNewCollectionTitle('');
        resumeStoryProgress();
        return;
      }
      if (highlightsSelectionOpen) {
        setHighlightsSelectionOpen(false);
        resumeStoryProgress();
        return;
      }
      if (previewingArchiveStory) {
        closeStoryPreview();
        return;
      }
      if (step === 'collection') setStep('media');
      else onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, saving, step, previewingArchiveStory, closeStoryPreview, createCollectionOpen, highlightsSelectionOpen, resumeStoryProgress]);

  const close = () => {
    if (saving) return;
    closeStoryPreview();
    setStudioFile(null);
    setSelectedArchiveStory(null);
    setCaptionDraft('');
    setCollectionTitleDraft('');
    setStep('media');
    onClose();
  };

  const selectStudioFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0] || null;
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      toast.error(t('profileHighlights.invalidMediaFile'));
      return;
    }
    setStudioFile(file);
    setSelectedArchiveStory(null);
    setCaptionDraft('');
  };

  const selectArchiveStory = (story: ArchiveStory) => {
    if (existingSourceStoryIds.has(story.id)) return;
    setSelectedArchiveStory(story);
    setStudioFile(null);
    setCaptionDraft(story.caption || '');
  };

  const openHighlightsSelection = () => {
    const story = previewingArchiveStory;
    if (!story || existingSourceStoryIds.has(story.id)) return;
    pauseStoryProgress();
    setHighlightsSelectionOpen(true);
  };

  const closeHighlightsSelection = () => {
    setHighlightsSelectionOpen(false);
    if (!createCollectionOpen) resumeStoryProgress();
  };

  const openCreateCollection = () => {
    setHighlightsSelectionOpen(false);
    setNewCollectionTitle('');
    setCreateCollectionOpen(true);
  };

  const cancelCreateCollection = () => {
    setCreateCollectionOpen(false);
    setNewCollectionTitle('');
    resumeStoryProgress();
  };

  const continueToCollections = () => {
    if (!selectedArchiveStory && !studioFile) return;
    setCollectionTitleDraft(captionDraft.trim());
    setStep('collection');
  };

  const saveHighlight = async (targetCollection: ProfileHighlightCollection | null) => {
    if (saving) return;
    if (!supabaseConfigured || !userId) {
      toast.error(t('profileHighlights.dbUnavailable'));
      return;
    }
    if (!selectedArchiveStory && !studioFile) return;

    setSaving(true);
    let uploadedPath: string | null = null;
    try {
      let mediaUrl: string | null;
      let mediaType: HighlightMediaType;
      let sourceStoryId: string | null = null;

      if (selectedArchiveStory) {
        mediaUrl = selectedArchiveStory.media_url;
        mediaType = normalizeMediaType(selectedArchiveStory.media_type);
        sourceStoryId = selectedArchiveStory.id;
      } else {
        const file = studioFile!;
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-80) || 'highlight-media';
        uploadedPath = `${userId}/highlights/${Date.now()}-${safeName}`;
        await uploadMedia({ file, path: uploadedPath });
        mediaUrl = supabase.storage.from(storageBucket).getPublicUrl(uploadedPath).data.publicUrl;
        mediaType = file.type.startsWith('video/') ? 'video' : 'image';
      }

      const { data, error } = await supabase.rpc('aani_add_profile_highlight', {
        p_collection_id: targetCollection?.id ?? null,
        p_collection_title: targetCollection ? null : collectionTitleDraft.trim() || captionDraft.trim() || t('profileHighlights.defaultTitle'),
        p_media_url: mediaUrl,
        p_media_type: mediaType,
        p_caption: captionDraft.trim() || null,
        p_source_story_id: sourceStoryId,
      });
      if (error) throw error;

      const result = data as {
        collection?: ProfileHighlightCollectionSummary;
        highlight?: ProfileHighlight;
      } | null;
      if (!result?.collection?.id || !result.highlight?.id) throw new Error(t('profileHighlights.savedStoryMissing'));

      onHighlightAdded(result.collection, result.highlight);
      uploadedPath = null;
      toast.success(targetCollection ? t('profileHighlights.storyAddedToCollection', { title: targetCollection.title }) : t('profileHighlights.collectionCreatedWithStory'));
      setStudioFile(null);
      setSelectedArchiveStory(null);
      setCaptionDraft('');
      setCollectionTitleDraft('');
      setStep('media');
      onClose();
    } catch (error) {
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage.from(storageBucket).remove([uploadedPath]);
        if (cleanupError) console.warn('[profile highlights] تعذر حذف الوسيط غير المحفوظ:', cleanupError);
      }
      console.error('[profile highlights] تعذر حفظ أبرز القصص:', error);
      const message = error && typeof error === 'object' && 'code' in error && error.code === '23505'
        ? t('profileHighlights.storyAlreadyHighlighted')
        : t('profileHighlights.storySaveFailed');
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const savePreviewedArchiveStory = async (targetCollection: ProfileHighlightCollection | null, titleDraft = '') => {
    const story = previewingArchiveStory;
    if (saving || !story) return;
    if (!supabaseConfigured || !userId) {
      toast.error(t('profileHighlights.dbUnavailable'));
      return;
    }
    if (existingSourceStoryIds.has(story.id)) {
      toast.error(t('profileHighlights.storyAlreadyHighlighted'));
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase.rpc('aani_add_profile_highlight', {
        p_collection_id: targetCollection?.id ?? null,
        p_collection_title: targetCollection ? null : titleDraft.trim() || t('profileHighlights.defaultTitle'),
        p_media_url: story.media_url,
        p_media_type: normalizeMediaType(story.media_type),
        p_caption: story.caption,
        p_source_story_id: story.id,
      });
      if (error) throw error;

      const result = data as {
        collection?: ProfileHighlightCollectionSummary;
        highlight?: ProfileHighlight;
      } | null;
      if (!result?.collection?.id || !result.highlight?.id) throw new Error(t('profileHighlights.savedStoryMissing'));

      onHighlightAdded(result.collection, result.highlight);
      toast.success(targetCollection ? t('profileHighlights.storyAddedToCollection', { title: targetCollection.title }) : t('profileHighlights.collectionCreatedWithStory'));
      setHighlightsSelectionOpen(false);
      setCreateCollectionOpen(false);
      setNewCollectionTitle('');
      resumeStoryProgress();
    } catch (error) {
      console.error('[profile highlights] تعذر حفظ قصة الأرشيف:', error);
      const message = error && typeof error === 'object' && 'code' in error && error.code === '23505'
        ? t('profileHighlights.storyAlreadyHighlighted')
        : t('profileHighlights.storySaveFailed');
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  if (!isRendered) return null;

  const canContinue = step === 'media' && (tab === 'archive' ? Boolean(selectedArchiveStory) : Boolean(studioFile));
  const selectedMediaUrl = selectedArchiveStory ? selectedArchiveStory.media_url : studioPreviewUrl;
  const selectedMediaType = selectedArchiveStory ? selectedArchiveStory.media_type : (studioFile?.type.startsWith('video/') ? 'video' : 'image');
  const selectedMediaCaption = selectedArchiveStory ? captionDraft : studioFile?.name || captionDraft;

  return createPortal(
    <div id="highlightCreationModal" className={`highlight-creation-modal fixed inset-0 z-[10000] flex h-[100dvh] w-full flex-col overflow-hidden bg-black text-white ${isActive ? 'active' : ''}`} dir="rtl" role="dialog" aria-modal="true" aria-hidden={!isRendered} aria-label={t('profileHighlights.createAria')}>
      <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-white/10 px-4 pb-3 pt-[env(safe-area-inset-top,44px)]">
        <button id="closeModalBtn" type="button" onClick={close} className="justify-self-start px-2 py-2 text-base font-bold text-white transition-opacity hover:opacity-70 disabled:opacity-50" disabled={saving}>{t('profileHighlights.cancel')}</button>
        <div className="flex items-center gap-1 rounded-full bg-neutral-900 p-1" role="tablist" aria-label={t('profileHighlights.sourceAria')}>
          <button id="tabArchive" type="button" role="tab" aria-selected={tab === 'archive'} aria-pressed={tab === 'archive'} onClick={() => { setTab('archive'); setStep('media'); }} className={`min-w-[112px] rounded-full px-5 py-2 text-sm font-bold transition-colors ${tab === 'archive' ? 'bg-white text-black' : 'text-neutral-400'}`}>
            {t('profileHighlights.tabArchive')}
          </button>
          <button id="tabStudio" type="button" role="tab" aria-selected={tab === 'studio'} aria-pressed={tab === 'studio'} onClick={() => { setTab('studio'); setStep('media'); }} className={`min-w-[112px] rounded-full px-5 py-2 text-sm font-bold transition-colors ${tab === 'studio' ? 'bg-white text-black' : 'text-neutral-400'}`}>
            {t('profileHighlights.tabStudio')}
          </button>
        </div>
        <span aria-hidden="true" />
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        <section id="contentArchive" aria-hidden={tab !== 'archive'} className={tab === 'archive' ? 'w-full' : 'hidden'}>
          {selectedArchiveStory && (
            <div className="mb-4 grid gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-3 md:grid-cols-[minmax(0,1fr)_minmax(220px,0.8fr)]">
              <div className="mx-auto aspect-[9/14] max-h-[42dvh] w-full max-w-[250px] overflow-hidden rounded-xl bg-black">
                {mediaPreview(selectedArchiveStory.media_url, selectedArchiveStory.media_type, captionDraft, 'h-full w-full object-contain')}
              </div>
              <div className="flex min-w-0 flex-col justify-center gap-3">
                <p className="text-sm font-bold">{t('profileHighlights.selectedStoryPreview')}</p>
                {selectedArchiveStory.is_close_friends && <p className="rounded-lg bg-emerald-950/60 px-3 py-2 text-xs text-emerald-200">{t('profileHighlights.closeFriendsNote')}</p>}
                <label className="text-xs font-semibold text-zinc-300" htmlFor="archive-highlight-caption">{t('profileHighlights.storyCaptionLabel')}</label>
                <textarea id="archive-highlight-caption" value={captionDraft} onChange={event => setCaptionDraft(event.currentTarget.value)} maxLength={500} rows={3} className="w-full resize-none rounded-xl border border-white/10 bg-black/40 p-3 text-sm text-white outline-none focus:border-[#1D9BF0]" placeholder={t('profileHighlights.addOptionalCaption')} />
              </div>
            </div>
          )}
          {archiveLoading ? (
            <GridSkeleton count={9} className="px-2 py-6" />
          ) : archiveError ? (
            <div role="alert" className="rounded-2xl border border-red-900/70 bg-red-950/30 p-4 text-sm text-red-200">{t('profileHighlights.archiveLoadErrorPrefix')} {archiveError}</div>
          ) : archiveStories.length === 0 ? (
            <EmptyState className="min-h-56 rounded-2xl border border-dashed border-white/15 bg-white/[0.03] p-6" />
          ) : (
            <>
              <p className="mb-3 text-xs text-zinc-400">{t('profileHighlights.archiveHint')}</p>
              <div className="grid grid-cols-3 gap-1">
                {archiveStories.map(story => {
                  const alreadyAdded = existingSourceStoryIds.has(story.id);
                  const archiveDurationSeconds = getArchiveStoryDurationSeconds(story);
                  return (
                    <button key={story.id} type="button" data-duration={archiveDurationSeconds} onClick={event => {
                      const mediaDuration = event.currentTarget.querySelector<HTMLElement>('[data-duration]')?.dataset.duration;
                      const durationFromTile = Number(mediaDuration ?? event.currentTarget.dataset.duration);
                      openArchiveStoryPreview(story, Number.isFinite(durationFromTile) && durationFromTile > 0 ? durationFromTile : DEFAULT_ARCHIVE_STORY_DURATION_SECONDS);
                    }} aria-label={t('profileHighlights.archivePreviewAria', { title: story.caption?.trim() || t('profileHighlights.archivedStoryFallback') })} className="group relative aspect-[9/16] overflow-hidden rounded-md border border-white/10 bg-zinc-900 text-left transition hover:border-white/40">
                      {mediaPreview(story.media_url, story.media_type, story.caption, 'h-full w-full object-cover', false, archiveDurationSeconds)}
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-2 pb-2 pt-7 text-right text-[10px] text-white">{alreadyAdded ? t('profileHighlights.addedBadge') : story.caption?.trim() || t('profileHighlights.savedStory')}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>

        <section id="contentStudio" aria-hidden={tab !== 'studio'} className={tab === 'studio' ? 'w-full' : 'hidden'}>
          <div className="w-full">
            <div className="grid grid-cols-3 gap-1">
              {!studioFile ? (
                <button type="button" onClick={() => fileInputRef.current?.click()} className="flex aspect-[9/16] flex-col items-center justify-center gap-3 overflow-hidden rounded-md border border-dashed border-white/20 bg-neutral-900 px-2 text-center transition hover:border-[#1D9BF0] hover:bg-[#1D9BF0]/5">
                  <span className="grid h-12 w-12 place-items-center rounded-full bg-[#1D9BF0]/15 text-[#56B4F5]"><ImagePlus size={25} /></span>
                  <span className="text-xs font-bold">{t('profileHighlights.chooseMedia')}</span>
                </button>
              ) : (
                <div className="relative aspect-[9/16] overflow-hidden rounded-md bg-neutral-900">
                  {studioFile.type.startsWith('video/') ? (
                    <video src={studioPreviewUrl || undefined} className="h-full w-full object-cover" controls muted playsInline preload="metadata" />
                  ) : (
                    <img src={studioPreviewUrl || ''} className="h-full w-full object-cover" alt={t('profileHighlights.selectedMediaPreviewAlt')} />
                  )}
                  <button type="button" onClick={() => { setStudioFile(null); setCaptionDraft(''); }} aria-label={t('profileHighlights.removeSelectedMedia')} className="absolute left-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/75 text-white"><X size={17} /></button>
                </div>
              )}
              {studioFile && (
                <button type="button" onClick={() => fileInputRef.current?.click()} className="flex aspect-[9/16] flex-col items-center justify-center gap-3 overflow-hidden rounded-md border border-dashed border-white/20 bg-neutral-900 px-2 text-center text-neutral-300 transition hover:border-[#1D9BF0]">
                  <span className="grid h-12 w-12 place-items-center rounded-full bg-white/10"><Upload size={22} /></span>
                  <span className="text-xs font-bold">{t('profileHighlights.chooseAnotherFile')}</span>
                </button>
              )}
            </div>
            {studioFile && (
              <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="truncate text-xs text-zinc-400">{studioFile.name}</p>
                <label className="mt-3 block text-xs font-semibold text-zinc-300" htmlFor="studio-highlight-caption">{t('profileHighlights.captionOptionalLabel')}</label>
                <textarea id="studio-highlight-caption" value={captionDraft} onChange={event => setCaptionDraft(event.currentTarget.value)} maxLength={500} rows={2} className="mt-2 w-full resize-none rounded-lg border border-white/10 bg-black/40 p-3 text-sm text-white outline-none focus:border-[#1D9BF0]" placeholder={t('profileHighlights.captionShortPlaceholder')} />
              </div>
            )}
            <input ref={fileInputRef} type="file" accept="image/*,video/*" className="hidden" aria-label={t('profileHighlights.chooseMediaAria')} onChange={selectStudioFile} />
          </div>
        </section>
      </main>

      {canContinue && (
        <footer className="shrink-0 border-t border-white/10 bg-black px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-3">
          <button type="button" onClick={continueToCollections} className="mx-auto flex min-h-12 w-full max-w-xl items-center justify-center gap-2 rounded-full bg-[#1D9BF0] px-5 text-sm font-black text-white transition hover:bg-[#1686d4]">
            <Check size={18} /> {t('profileHighlights.done')}
          </button>
        </footer>
      )}

      {step === 'collection' && (
        <div className="fixed inset-0 z-[10001] flex items-end justify-center bg-black/75" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setStep('media'); }}>
          <section className="max-h-[82dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-white/10 bg-[#111114] px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-5 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="highlight-collection-title">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h3 id="highlight-collection-title" className="text-lg font-black">{t('profileHighlights.chooseCollectionTitle')}</h3>
                <p className="mt-1 text-sm text-zinc-400">{t('profileHighlights.chooseCollectionDescription')}</p>
              </div>
              <button type="button" onClick={() => setStep('media')} aria-label={t('profileHighlights.backToStoryAria')} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10" disabled={saving}><X size={18} /></button>
            </div>

            <div className="mb-5 flex items-center gap-3 rounded-xl border border-white/10 bg-black/25 p-3">
              <div className="h-14 w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                {mediaPreview(selectedMediaUrl, selectedMediaType, selectedMediaCaption, 'h-full w-full object-cover', false)}
              </div>
              <div className="min-w-0 flex-1">
                <label htmlFor="highlight-collection-name" className="text-xs font-bold text-zinc-300">{t('profileHighlights.newCollectionNameLabel')}</label>
                <input id="highlight-collection-name" value={collectionTitleDraft} onChange={event => setCollectionTitleDraft(event.currentTarget.value)} maxLength={500} className="mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#1D9BF0]" placeholder={t('profileHighlights.collectionTitlePlaceholder')} />
                <p className="mt-1 text-[10px] text-zinc-500">{t('profileHighlights.captionDefaultTitleNote')}</p>
              </div>
            </div>

            <div className="no-scrollbar flex gap-5 overflow-x-auto pb-2">
              <button type="button" onClick={() => void saveHighlight(null)} disabled={saving} className="flex w-[92px] shrink-0 flex-col items-center gap-2 text-center disabled:opacity-50">
                <span className="grid h-[68px] w-[68px] place-items-center rounded-full border-2 border-dashed border-[#1D9BF0] bg-[#1D9BF0]/10 text-[#56B4F5]"><Plus size={27} /></span>
                <span className="line-clamp-2 text-[11px] font-semibold text-white">{t('profileHighlights.createNewCollection')}</span>
              </button>
              {collections.map(collection => {
                const cover = collection.stories[0];
                return (
                  <button key={collection.id} type="button" onClick={() => void saveHighlight(collection)} disabled={saving} className="flex w-[92px] shrink-0 flex-col items-center gap-2 text-center disabled:opacity-50" aria-label={t('profileHighlights.addToCollectionAria', { title: collection.title })}>
                    <span className="flex h-[68px] w-[68px] overflow-hidden rounded-full border border-[#4B4B50] p-[3px]">
                      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-neutral-800">
                        {collection.cover_url ? mediaPreview(collection.cover_url, 'image', null, 'h-full w-full object-cover', false) : cover ? mediaPreview(cover.media_url, cover.media_type, cover.caption, 'h-full w-full object-cover', false) : <span className="px-1 text-center text-[9px] text-white">{collection.title}</span>}
                      </span>
                    </span>
                    <span className="line-clamp-2 w-full text-[11px] text-zinc-300">{collection.title}</span>
                  </button>
                );
              })}
            </div>
            {saving && <p className="mt-4 text-center text-xs text-zinc-400">{t('profileHighlights.savingStoryToCollection')}</p>}
          </section>
        </div>
      )}

      <div id="storyViewer" className={`archive-story-viewer fixed inset-0 z-[10005] flex flex-col bg-black text-white opacity-0 pointer-events-none transition-opacity duration-200 ${previewingArchiveStory ? 'active' : ''}`} dir="rtl" role="dialog" aria-modal="true" aria-hidden={!previewingArchiveStory} aria-label={t('profileHighlights.storyPreviewAria')}>
        {previewingArchiveStory && (
          <>
            <div className="pointer-events-none absolute inset-x-3 top-[calc(env(safe-area-inset-top,44px)+8px)] z-30 h-[2.5px] overflow-hidden rounded-full bg-white/35">
              <div id="storyProgress" ref={storyProgressRef} className="h-full w-0 bg-white" />
            </div>
            <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-40 bg-gradient-to-b from-black/75 via-black/30 to-transparent" />
            {previewingArchiveStory.media_url && previewingArchiveStory.media_type === 'video' ? (
              <SignedVideo
                id="storyImage"
                key={previewingArchiveStory.id}
                videoRef={storyVideoRef}
                src={previewingArchiveStory.media_url}
                className="absolute inset-0 z-0 h-full w-full object-cover"
                data-duration={getArchiveStoryDurationSeconds(previewingArchiveStory)}
                muted
                playsInline
                preload="auto"
                // الجاهزية الفعلية عند أول إطار/تشغيل، لا عند metadata وحدها؛
                // وفشل المحاولة الأولى يعيد SignedVideo التوقيع والتحميل مرة واحدة.
                onLoadedData={handleStoryVideoReady}
                onPlaying={handleStoryVideoReady}
                onFinalError={handleStoryVideoError}
                onUnavailable={handleStoryVideoError}
                onEnded={closeStoryPreview}
              />
            ) : previewingArchiveStory.media_url ? (
              <SignedImage
                id="storyImage"
                key={previewingArchiveStory.id}
                src={previewingArchiveStory.media_url}
                className="absolute inset-0 z-0 h-full w-full object-cover"
                data-duration={getArchiveStoryDurationSeconds(previewingArchiveStory)}
                alt={previewingArchiveStory.caption || t('profileHighlights.savedStory')}
                loading="eager"
                decoding="async"
              />
            ) : (
              <div id="storyImage" className="absolute inset-0 z-0 flex h-full w-full items-center justify-center bg-gradient-to-br from-[#30303a] to-[#111116] px-8 text-center">
                <p className="whitespace-pre-wrap text-2xl font-bold">{previewingArchiveStory.caption || t('profileHighlights.textStoryFallback')}</p>
              </div>
            )}
            <header className="absolute inset-x-0 z-20 flex items-center justify-between px-4" style={{ top: 'calc(env(safe-area-inset-top, 44px) + 18px)' }}>
              <div className="flex min-w-0 flex-wrap items-center gap-2" data-name-row="true">
                <Avatar profile={{ avatar_url: ownerAvatarUrl, full_name: ownerName, username: ownerName, is_verified: ownerVerified }} />
                <div className="min-w-0 flex-1">
                  <div
                    className={`${ownerVerified ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                    data-name-row="true"
                  >
                    <FitSingleLineName
                      text={ownerName || t('profileHighlights.fallbackOwnerName')}
                      className={`min-w-0 max-w-full${ownerVerified ? ' user-identity-name' : ''}`}
                      contentClassName="text-sm font-bold text-white"
                      keepBadgeInline={ownerVerified}
                    >
                      {ownerName || t('profileHighlights.fallbackOwnerName')}
                    </FitSingleLineName>
                    {ownerVerified ? (
                      <span className="user-identity-badge">
                        <VerifiedBadge />
                      </span>
                    ) : null}
                  </div>
                  <time dateTime={previewingArchiveStory.created_at} className="mt-0.5 block text-[10px] text-white/75">
                    {formatDate(previewingArchiveStory.created_at) || t('profileHighlights.savedStory')}
                  </time>
                </div>
              </div>
              <button id="closeStoryBtn" type="button" onClick={closeStoryPreview} aria-label={t('profileHighlights.closeStoryAria')} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-black/30 text-white backdrop-blur-sm transition hover:bg-black/50">
                <X size={22} />
              </button>
            </header>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-32 bg-gradient-to-t from-black/45 to-transparent" />
            <button
              type="button"
              onClick={openHighlightsSelection}
              disabled={saving || existingSourceStoryIds.has(previewingArchiveStory.id)}
              aria-label={existingSourceStoryIds.has(previewingArchiveStory.id) ? t('profileHighlights.alreadyInHighlightsAria') : t('profileHighlights.addToHighlightsAria')}
              className="absolute bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/30 bg-white/20 px-3 py-1 text-xs font-semibold text-white shadow-lg backdrop-blur-md transition hover:bg-white/30 disabled:cursor-default disabled:opacity-75"
            >
              <Heart size={13} className="shrink-0" />
              <span>{t('profileHighlights.defaultTitle')}</span>
            </button>
          </>
        )}
      </div>
      {highlightsSelectionOpen && previewingArchiveStory && (
        <div
          className="highlights-selection-backdrop fixed inset-0 z-[10006] flex items-end justify-center bg-black/65 backdrop-blur-[2px]"
          role="presentation"
          onMouseDown={event => { if (event.target === event.currentTarget && !saving) closeHighlightsSelection(); }}
        >
          <section className="highlights-selection-sheet max-h-[52dvh] min-h-[230px] w-full max-w-[600px] rounded-t-3xl border border-white/10 bg-[#17171b] px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-3 text-white shadow-[0_-16px_60px_rgba(0,0,0,0.45)]" role="dialog" aria-modal="true" aria-label={t('profileHighlights.chooseCollectionForHighlightsAria')}>
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/25" />
            <header className="mb-5 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black">{t('profileHighlights.defaultTitle')}</h2>
                <p className="mt-1 text-xs text-zinc-400">{t('profileHighlights.highlightsSheetDescription')}</p>
              </div>
              <button type="button" onClick={closeHighlightsSelection} disabled={saving} aria-label={t('profileHighlights.closeCollectionPickerAria')} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white disabled:opacity-50"><X size={19} /></button>
            </header>
            <div className="no-scrollbar -mx-5 flex gap-4 overflow-x-auto px-5 pb-2">
              <button type="button" onClick={openCreateCollection} disabled={saving} className="flex w-[82px] shrink-0 flex-col items-center gap-2 text-center disabled:opacity-50">
                <span className="grid h-[72px] w-[72px] place-items-center rounded-full border-2 border-dashed border-white/60 bg-white/[0.04] text-white"><Plus size={27} /></span>
                <span className="line-clamp-2 w-full text-[11px] font-semibold leading-4">{t('profileHighlights.createNewCollection')}</span>
              </button>
              {collections.map(collection => {
                const cover = collection.stories[0];
                return (
                  <button key={collection.id} type="button" onClick={() => void savePreviewedArchiveStory(collection)} disabled={saving} aria-label={t('profileHighlights.addStoryToCollectionAria', { title: collection.title })} className="flex w-[82px] shrink-0 flex-col items-center gap-2 text-center disabled:opacity-50">
                    <span className="flex h-[72px] w-[72px] overflow-hidden rounded-full border-2 border-white/50 p-[3px]">
                      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-neutral-800">
                        {collection.cover_url ? mediaPreview(collection.cover_url, 'image', null, 'h-full w-full object-cover', false) : cover ? mediaPreview(cover.media_url, cover.media_type, cover.caption, 'h-full w-full object-cover', false) : <span className="px-1 text-center text-[9px] text-white">{collection.title}</span>}
                      </span>
                    </span>
                    <span className="line-clamp-2 w-full text-[11px] leading-4 text-zinc-200">{collection.title}</span>
                  </button>
                );
              })}
            </div>
            {saving && <p className="mt-3 text-center text-xs text-zinc-400">{t('profileHighlights.addingStoryToCollection')}</p>}
          </section>
        </div>
      )}
      {createCollectionOpen && previewingArchiveStory && (
        <div className="highlights-create-modal fixed inset-0 z-[10007] flex h-[100dvh] justify-center bg-black text-white" dir="rtl">
          <section className="flex h-full w-full max-w-[600px] flex-col bg-black" role="dialog" aria-modal="true" aria-labelledby="create-highlight-title">
            <header className="grid grid-cols-[1fr_auto_1fr] items-center border-b border-white/10 px-4 pb-3 pt-[env(safe-area-inset-top,44px)]">
              <button type="button" onClick={cancelCreateCollection} disabled={saving} className="justify-self-start px-2 py-2 text-sm font-bold text-zinc-200 disabled:opacity-50">{t('profileHighlights.cancel')}</button>
              <h2 id="create-highlight-title" className="text-sm font-bold">{t('profileHighlights.newCollectionTitle')}</h2>
              <button type="button" onClick={() => void savePreviewedArchiveStory(null, newCollectionTitle)} disabled={saving} className="justify-self-end px-2 py-2 text-sm font-black text-[#56B4F5] disabled:opacity-50">{t('profileHighlights.save')}</button>
            </header>
            <main className="px-5 pt-7">
              <label className="sr-only" htmlFor="new-highlight-title">{t('profileHighlights.titleLabel')}</label>
              <input id="new-highlight-title" autoFocus value={newCollectionTitle} onChange={event => setNewCollectionTitle(event.currentTarget.value)} maxLength={500} placeholder={t('profileHighlights.titleLabel')} className="w-full border-b border-white/20 bg-transparent px-1 py-3 text-lg text-white outline-none placeholder:text-zinc-500 focus:border-white/70" />
              {saving && <p className="mt-5 text-center text-xs text-zinc-400">{t('profileHighlights.savingCollection')}</p>}
            </main>
          </section>
        </div>
      )}
    </div>,
    document.body,
  );
}

export function ProfileHighlightViewer({
  collection,
  collections,
  onClose,
  onCollectionUpdated,
  onCollectionDeleted,
  onHighlightDeleted,
  currentUserId,
  ownerName,
  ownerAvatarUrl,
  ownerVerified = false,
}: {
  collection: ProfileHighlightCollection;
  collections: ProfileHighlightCollection[];
  onClose: () => void;
  onCollectionUpdated: (collectionId: string, updates: { title: string; cover_url: string | null }) => void;
  onCollectionDeleted: (collectionId: string) => void;
  onHighlightDeleted: (collectionId: string, highlightId: string) => void;
  currentUserId: string;
  ownerName: string;
  ownerAvatarUrl: string | null;
  ownerVerified?: boolean;
}) {
  const { t } = useTranslation();
  const [activeIndex, setActiveIndex] = useState(0);
  const [activeCollectionId, setActiveCollectionId] = useState(collection.id);
  const [storyDurations, setStoryDurations] = useState<Record<string, number>>({});
  const [durationsLoaded, setDurationsLoaded] = useState(false);
  const [mediaReadyStoryId, setMediaReadyStoryId] = useState<string | null>(null);
  const [videoFailedStoryId, setVideoFailedStoryId] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [isCleanScreen, setIsCleanScreen] = useState(false);
  const [optionsSheetOpen, setOptionsSheetOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [deleteChoiceOpen, setDeleteChoiceOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<'collection' | 'story' | null>(null);
  const [editTitleDraft, setEditTitleDraft] = useState('');
  const [editCoverFile, setEditCoverFile] = useState<File | null>(null);
  const [cropperFile, setCropperFile] = useState<File | null>(null);
  const [editCoverPreviewUrl, setEditCoverPreviewUrl] = useState<string | null>(null);
  const [isSavingCollection, setIsSavingCollection] = useState(false);
  const [isDeletingItem, setIsDeletingItem] = useState(false);
  const [titleToastVisible, setTitleToastVisible] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [isLiked, setIsLiked] = useState(false);
  const [isLikeLoading, setIsLikeLoading] = useState(false);
  const [isLikeSaving, setIsLikeSaving] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const progressContainerRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const activeStoryIdRef = useRef<string | null>(null);
  const storyTimerRef = useRef<number | null>(null);
  const storyTimerStartedAtRef = useRef(0);
  const storyTimerRemainingMsRef = useRef(0);
  const titleToastShownRef = useRef(false);
  const cleanScreenPressTimerRef = useRef<number | null>(null);
  const cleanScreenPressActiveRef = useRef(false);
  const cleanScreenPauseBeforeRef = useRef(false);
  const cleanScreenTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const cleanScreenMouseStartRef = useRef<{ x: number; y: number } | null>(null);
  const cleanScreenIgnoreMouseUntilRef = useRef(0);
  const cleanScreenSuppressClickUntilRef = useRef(0);
  const managementPauseBeforeRef = useRef(false);
  const preservePauseOnStoryChangeRef = useRef(false);
  const editCoverInputRef = useRef<HTMLInputElement>(null);
  const foundCollectionIndex = collections.findIndex(item => item.id === activeCollectionId);
  const collectionIndex = foundCollectionIndex >= 0 ? foundCollectionIndex : collections.findIndex(item => item.id === collection.id);
  const activeCollection = foundCollectionIndex >= 0 ? collections[foundCollectionIndex] : collection;
  const story = activeCollection.stories[activeIndex];
  const isStoryOwner = currentUserId === activeCollection.user_id;
  const isVideo = Boolean(story?.media_url && story.media_type === 'video');
  const storyDuration = getStoryDuration(story, storyDurations);

  const clearStoryTimer = useCallback(() => {
    if (storyTimerRef.current !== null) {
      window.clearTimeout(storyTimerRef.current);
      storyTimerRef.current = null;
    }
    storyTimerStartedAtRef.current = 0;
  }, []);

  const closeViewer = useCallback(() => {
    clearStoryTimer();
    storyTimerRemainingMsRef.current = 0;
    videoRef.current?.pause();
    onClose();
  }, [clearStoryTimer, onClose]);

  const goToStory = useCallback((nextIndex: number) => {
    if (nextIndex < 0) {
      clearStoryTimer();
      storyTimerRemainingMsRef.current = 0;
      const previousCollection = collectionIndex > 0
        ? collections.slice(0, collectionIndex).reverse().find(item => item.stories.length > 0)
        : undefined;
      if (!previousCollection) {
        closeViewer();
        return;
      }
      videoRef.current?.pause();
      titleToastShownRef.current = false;
      setTitleToastVisible(false);
      setStoryDurations({});
      setDurationsLoaded(false);
      setMediaReadyStoryId(null);
      setActiveCollectionId(previousCollection.id);
      setActiveIndex(previousCollection.stories.length - 1);
      return;
    }
    clearStoryTimer();
    storyTimerRemainingMsRef.current = 0;
    if (nextIndex >= activeCollection.stories.length) {
      const nextCollection = collectionIndex >= 0 ? collections[collectionIndex + 1] : undefined;
      if (!nextCollection) {
        closeViewer();
        return;
      }
      videoRef.current?.pause();
      titleToastShownRef.current = false;
      setTitleToastVisible(false);
      setStoryDurations({});
      setDurationsLoaded(false);
      setMediaReadyStoryId(null);
      setActiveCollectionId(nextCollection.id);
      setActiveIndex(0);
      return;
    }
    videoRef.current?.pause();
    setMediaReadyStoryId(null);
    setActiveIndex(nextIndex);
  }, [activeCollection.stories.length, clearStoryTimer, closeViewer, collectionIndex, collections]);
  const activeIndexRef = useRef(activeIndex);
  const goToStoryRef = useRef<(nextIndex: number) => void>(() => {});
  activeIndexRef.current = activeIndex;
  goToStoryRef.current = goToStory;

  const pauseStoryProgress = useCallback(() => {
    if (storyTimerRef.current !== null) {
      const elapsedMs = storyTimerStartedAtRef.current > 0 ? Date.now() - storyTimerStartedAtRef.current : 0;
      storyTimerRemainingMsRef.current = Math.max(0, storyTimerRemainingMsRef.current - elapsedMs);
      window.clearTimeout(storyTimerRef.current);
      storyTimerRef.current = null;
    }
    storyTimerStartedAtRef.current = 0;
    if (progressFillRef.current) progressFillRef.current.style.animationPlayState = 'paused';
  }, []);

  const resumeStoryProgress = useCallback(() => {
    if (!story?.id || !durationsLoaded || mediaReadyStoryId !== story.id) return;
    if (isVideo && videoFailedStoryId !== story.id) return;
    if (storyTimerRef.current !== null) return;
    const remainingMs = storyTimerRemainingMsRef.current;
    if (remainingMs <= 0) {
      goToStoryRef.current(activeIndexRef.current + 1);
      return;
    }
    const timerStoryId = story.id;
    storyTimerStartedAtRef.current = Date.now();
    if (progressFillRef.current) progressFillRef.current.style.animationPlayState = 'running';
    storyTimerRef.current = window.setTimeout(() => {
      storyTimerRef.current = null;
      storyTimerStartedAtRef.current = 0;
      storyTimerRemainingMsRef.current = 0;
      if (activeStoryIdRef.current === timerStoryId) goToStoryRef.current(activeIndexRef.current + 1);
    }, remainingMs);
  }, [durationsLoaded, isVideo, mediaReadyStoryId, story?.id, videoFailedStoryId]);

  useEffect(() => {
    if (!editCoverFile) {
      setEditCoverPreviewUrl(null);
      return;
    }
    const previewUrl = URL.createObjectURL(editCoverFile);
    setEditCoverPreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [editCoverFile]);

  const resumeManagementPause = () => {
    const wasPaused = managementPauseBeforeRef.current;
    setIsPaused(wasPaused);
    if (!wasPaused) {
      resumeStoryProgress();
      if (videoRef.current) void videoRef.current.play().catch(() => {});
    }
  };

  const openOptionsSheet = () => {
    managementPauseBeforeRef.current = isPaused;
    pauseStoryProgress();
    setIsPaused(true);
    videoRef.current?.pause();
    setOptionsSheetOpen(true);
  };

  const closeOptionsSheet = () => {
    setOptionsSheetOpen(false);
    resumeManagementPause();
  };

  const openEditModal = () => {
    setOptionsSheetOpen(false);
    setEditTitleDraft(activeCollection.title);
    setEditCoverFile(null);
    setEditModalOpen(true);
  };

  const closeEditModal = () => {
    if (isSavingCollection) return;
    setEditModalOpen(false);
    setEditCoverFile(null);
    resumeManagementPause();
  };

  const openDeleteChoices = () => {
    setOptionsSheetOpen(false);
    setDeleteChoiceOpen(true);
  };

  const chooseDeleteTarget = (target: 'collection' | 'story') => {
    setDeleteChoiceOpen(false);
    setDeleteTarget(target);
    setDeleteConfirmOpen(true);
  };

  const closeDeleteChoices = () => {
    setDeleteChoiceOpen(false);
    resumeManagementPause();
  };

  const closeDeleteConfirmation = () => {
    if (isDeletingItem) return;
    setDeleteConfirmOpen(false);
    setDeleteTarget(null);
    resumeManagementPause();
  };

  const handleEditCoverSelection = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0] || null;
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error(t('profileHighlights.invalidImageFile'));
      return;
    }
    setCropperFile(file);
  };

  const saveCollectionSettings = async () => {
    if (isSavingCollection || !isStoryOwner) return;
    const title = editTitleDraft.trim();
    if (!title) {
      toast.error(t('profileHighlights.collectionTitleRequired'));
      return;
    }
    if (!supabaseConfigured || !currentUserId) {
      toast.error(t('profileHighlights.dbUnavailable'));
      return;
    }

    setIsSavingCollection(true);
    let uploadedPath: string | null = null;
    const previousCoverPath = getHighlightStoragePath(activeCollection.cover_url, currentUserId);
    try {
      let coverUrl = activeCollection.cover_url || null;
      if (editCoverFile) {
        const safeName = editCoverFile.name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-80) || 'highlight-cover';
        uploadedPath = `${currentUserId}/highlights/covers/${activeCollection.id}/${Date.now()}-${safeName}`;
        // غلاف أبرز القصص: إجبارياً عبر الضغط — قص مركزي 1:1 + مستهدف 100KB (WebP/JPEG)
        await uploadMedia({ file: editCoverFile, path: uploadedPath, preset: 'highlightCover' });
        coverUrl = supabase.storage.from(storageBucket).getPublicUrl(uploadedPath).data.publicUrl;
      }

      const { error } = await supabase.rpc('aani_update_profile_highlight_collection', {
        p_collection_id: activeCollection.id,
        p_title: title,
        p_cover_url: coverUrl,
      });
      if (error) throw error;

      const newCoverPath = uploadedPath;
      uploadedPath = null;
      onCollectionUpdated(activeCollection.id, { title, cover_url: coverUrl });
      setEditModalOpen(false);
      setEditCoverFile(null);
      resumeManagementPause();
      toast.success(t('profileHighlights.collectionUpdated'));
      if (editCoverFile && previousCoverPath && previousCoverPath !== newCoverPath) {
        try {
          const { error: cleanupError } = await supabase.storage.from(storageBucket).remove([previousCoverPath]);
          if (cleanupError) console.warn('[profile highlights] تعذر حذف الغلاف القديم:', cleanupError);
        } catch (cleanupError) {
          console.warn('[profile highlights] تعذر حذف الغلاف القديم:', cleanupError);
        }
      }
    } catch (error) {
      if (uploadedPath) {
        try {
          const { error: cleanupError } = await supabase.storage.from(storageBucket).remove([uploadedPath]);
          if (cleanupError) console.warn('[profile highlights] تعذر حذف الغلاف غير المحفوظ:', cleanupError);
        } catch (cleanupError) {
          console.warn('[profile highlights] تعذر حذف الغلاف غير المحفوظ:', cleanupError);
        }
      }
      console.error('[profile highlights] تعذر تحديث المجموعة:', error);
      toast.error(t('profileHighlights.collectionUpdateFailed'));
    } finally {
      setIsSavingCollection(false);
    }
  };

  const deleteCollection = async () => {
    if (isDeletingItem || !isStoryOwner) return;
    if (!supabaseConfigured || !currentUserId) {
      toast.error(t('profileHighlights.dbUnavailable'));
      return;
    }

    setIsDeletingItem(true);
    try {
      const { error } = await supabase.rpc('aani_delete_profile_highlight_collection', {
        p_collection_id: activeCollection.id,
      });
      if (error) throw error;

      const removedCoverPath = getHighlightStoragePath(activeCollection.cover_url, currentUserId);
      setDeleteConfirmOpen(false);
      setDeleteTarget(null);
      onCollectionDeleted(activeCollection.id);
      closeViewer();
      toast.success(t('profileHighlights.collectionDeleted'));
      if (removedCoverPath) {
        void supabase.storage.from(storageBucket).remove([removedCoverPath]).then(({ error: cleanupError }) => {
          if (cleanupError) console.warn('[profile highlights] تعذر حذف غلاف المجموعة:', cleanupError);
        }).catch(cleanupError => console.warn('[profile highlights] تعذر حذف غلاف المجموعة:', cleanupError));
      }
    } catch (error) {
      console.error('[profile highlights] تعذر حذف المجموعة:', error);
      toast.error(t('profileHighlights.collectionDeleteFailed'));
    } finally {
      setIsDeletingItem(false);
    }
  };

  const deleteStory = async () => {
    if (isDeletingItem || !isStoryOwner || !story) return;
    if (!supabaseConfigured || !currentUserId) {
      toast.error(t('profileHighlights.dbUnavailable'));
      return;
    }

    setIsDeletingItem(true);
    try {
      const { data: collectionDeleted, error } = await supabase.rpc('aani_delete_profile_highlight', {
        p_highlight_id: story.id,
      });
      if (error) throw error;

      setDeleteConfirmOpen(false);
      setDeleteTarget(null);
      if (collectionDeleted) {
        const removedCoverPath = getHighlightStoragePath(activeCollection.cover_url, currentUserId);
        onCollectionDeleted(activeCollection.id);
        closeViewer();
        toast.success(t('profileHighlights.storyAndCollectionDeleted'));
        if (removedCoverPath) {
          void supabase.storage.from(storageBucket).remove([removedCoverPath]).then(({ error: cleanupError }) => {
            if (cleanupError) console.warn('[profile highlights] تعذر حذف غلاف المجموعة:', cleanupError);
          }).catch(cleanupError => console.warn('[profile highlights] تعذر حذف غلاف المجموعة:', cleanupError));
        }
        return;
      }

      onHighlightDeleted(activeCollection.id, story.id);
      preservePauseOnStoryChangeRef.current = true;
      setActiveIndex(Math.min(activeIndex, activeCollection.stories.length - 2));
      setIsPaused(managementPauseBeforeRef.current);
      toast.success(t('profileHighlights.storyDeletedFromCollection'));
    } catch (error) {
      console.error('[profile highlights] تعذر حذف القصة:', error);
      toast.error(t('profileHighlights.storyDeleteFailed'));
    } finally {
      setIsDeletingItem(false);
    }
  };

  const confirmDelete = () => {
    if (deleteTarget === 'story') void deleteStory();
    else if (deleteTarget === 'collection') void deleteCollection();
  };

  const clearCleanScreenPressTimer = useCallback(() => {
    if (cleanScreenPressTimerRef.current !== null) {
      window.clearTimeout(cleanScreenPressTimerRef.current);
      cleanScreenPressTimerRef.current = null;
    }
  }, []);

  const startCleanScreenPress = useCallback((target: Element | null) => {
    if (target?.closest('input, textarea, select, button:not([data-story-nav]), a, [contenteditable="true"]')) return;

    clearCleanScreenPressTimer();
    cleanScreenPressActiveRef.current = false;
    cleanScreenPauseBeforeRef.current = isPaused;
    cleanScreenPressTimerRef.current = window.setTimeout(() => {
      cleanScreenPressTimerRef.current = null;
      cleanScreenPressActiveRef.current = true;
      setIsCleanScreen(true);
      setIsPaused(true);
      pauseStoryProgress();
      videoRef.current?.pause();
    }, 350);
  }, [clearCleanScreenPressTimer, isPaused, pauseStoryProgress]);

  const finishCleanScreenPress = useCallback(() => {
    clearCleanScreenPressTimer();
    if (!cleanScreenPressActiveRef.current) return;

    cleanScreenPressActiveRef.current = false;
    cleanScreenSuppressClickUntilRef.current = Date.now() + 700;
    setIsCleanScreen(false);
    const wasPaused = cleanScreenPauseBeforeRef.current;
    setIsPaused(wasPaused);
    if (!wasPaused) {
      resumeStoryProgress();
      if (videoRef.current) void videoRef.current.play().catch(() => {});
    }
  }, [clearCleanScreenPressTimer, resumeStoryProgress]);

  useEffect(() => () => clearCleanScreenPressTimer(), [clearCleanScreenPressTimer]);

  useEffect(() => {
    let active = true;
    const sourceStoryIds = [...new Set(activeCollection.stories.flatMap(item => item.source_story_id ? [item.source_story_id] : []))];
    setStoryDurations({});
    if (sourceStoryIds.length === 0) {
      setDurationsLoaded(true);
      return () => { active = false; };
    }

    setDurationsLoaded(false);
    void (async () => {
      try {
        const { data, error } = await supabase.from('stories').select('id, duration_seconds').in('id', sourceStoryIds);
        if (!active) return;
        if (error) {
          console.warn('[profile highlights] تعذر تحميل مدد القصص الأصلية:', error);
          return;
        }
        const durations: Record<string, number> = {};
        (data || []).forEach((item: { id: string; duration_seconds: number | null }) => {
          const duration = Number(item.duration_seconds);
          if (Number.isFinite(duration) && duration > 0) durations[item.id] = duration;
        });
        setStoryDurations(durations);
      } catch (error) {
        if (active) console.warn('[profile highlights] تعذر تحميل مدد القصص الأصلية:', error);
      } finally {
        if (active) setDurationsLoaded(true);
      }
    })();

    return () => { active = false; };
  }, [activeCollection.id, activeCollection.stories]);

  useEffect(() => {
    if (titleToastShownRef.current) {
      setTitleToastVisible(false);
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      titleToastShownRef.current = true;
      setTitleToastVisible(true);
    });
    const timeout = window.setTimeout(() => setTitleToastVisible(false), 2000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [activeIndex, activeCollection.id]);

  useLayoutEffect(() => {
    activeStoryIdRef.current = story?.id ?? null;
    clearStoryTimer();
    clearCleanScreenPressTimer();
    cleanScreenPressActiveRef.current = false;
    storyTimerRemainingMsRef.current = 0;
    const preservePause = preservePauseOnStoryChangeRef.current;
    preservePauseOnStoryChangeRef.current = false;
    setIsPaused(preservePause ? managementPauseBeforeRef.current : false);
    setIsCleanScreen(false);
    progressContainerRef.current?.querySelectorAll<HTMLDivElement>('[data-story-progress-fill]').forEach(progressFill => {
      progressFill.style.animation = 'none';
      progressFill.style.animationDuration = '';
      progressFill.style.animationPlayState = '';
    });
    const progressFill = progressFillRef.current;
    if (progressFill) {
      progressFill.style.width = '0%';
      void progressFill.offsetWidth;
    }
    setVideoFailedStoryId(null);
    if (story && !story.media_url) setMediaReadyStoryId(story.id);
  }, [clearCleanScreenPressTimer, clearStoryTimer, story?.id, story?.media_url]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (cropperFile) {
          event.stopImmediatePropagation();
          setCropperFile(null);
        }
        else if (deleteConfirmOpen) closeDeleteConfirmation();
        else if (deleteChoiceOpen) closeDeleteChoices();
        else if (editModalOpen) closeEditModal();
        else if (optionsSheetOpen) closeOptionsSheet();
        else closeViewer();
        return;
      }
      if (editModalOpen || cropperFile || deleteConfirmOpen || deleteChoiceOpen || optionsSheetOpen) return;
      if (event.key === 'ArrowRight') goToStory(activeIndex - 1);
      if (event.key === 'ArrowLeft') goToStory(activeIndex + 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, closeDeleteChoices, closeDeleteConfirmation, closeEditModal, closeOptionsSheet, closeViewer, cropperFile, deleteChoiceOpen, deleteConfirmOpen, editModalOpen, goToStory, optionsSheetOpen]);

  useEffect(() => {
    clearStoryTimer();
    storyTimerRemainingMsRef.current = 0;
    if (!story || !durationsLoaded || mediaReadyStoryId !== story.id) return;
    if (isVideo && videoFailedStoryId !== story.id) return;

    const duration = storyDuration;
    const durationMs = duration * 1000;
    const progressFill = progressFillRef.current;
    storyTimerRemainingMsRef.current = durationMs;
    if (progressFill) {
      progressFill.style.animation = 'none';
      progressFill.style.animationDuration = '';
      progressFill.style.animationPlayState = 'running';
      progressFill.style.width = '0%';
      void progressFill.offsetWidth;
      progressFill.style.animation = `fillProgress ${duration}s linear forwards`;
    }
    resumeStoryProgress();
    return () => clearStoryTimer();
  }, [clearStoryTimer, durationsLoaded, isVideo, mediaReadyStoryId, resumeStoryProgress, story?.id, storyDuration, videoFailedStoryId]);

  useEffect(() => {
    if (!story || !durationsLoaded || mediaReadyStoryId !== story.id) return;
    if (isPaused) {
      pauseStoryProgress();
      videoRef.current?.pause();
    } else {
      resumeStoryProgress();
      if (isVideo && videoRef.current) void videoRef.current.play().catch(() => {});
    }
  }, [durationsLoaded, isPaused, isVideo, mediaReadyStoryId, pauseStoryProgress, resumeStoryProgress, story?.id, storyDuration]);

  useEffect(() => {
    setReplyText('');
    setIsLiked(false);
    setIsLikeLoading(false);
    if (!story || isStoryOwner || !currentUserId) return;
    let active = true;
    setIsLikeLoading(true);
    void (async () => {
      try {
        const { data, error } = await supabase.from('profile_highlight_likes').select('user_id').eq('highlight_id', story.id).eq('user_id', currentUserId).maybeSingle();
        if (!active) return;
        if (error) {
          console.warn('[profile highlights] تعذر تحميل حالة الإعجاب:', error);
          return;
        }
        setIsLiked(Boolean(data));
      } catch (error) {
        if (active) console.warn('[profile highlights] تعذر تحميل حالة الإعجاب:', error);
      } finally {
        if (active) setIsLikeLoading(false);
      }
    })();
    return () => { active = false; };
  }, [currentUserId, isStoryOwner, story?.id, story?.source_story_id]);

  const handleToggleLike = async () => {
    if (!story || !currentUserId || isStoryOwner || isLikeSaving) return;
    setIsLikeSaving(true);
    try {
      if (isLiked) {
        const { error } = await supabase.from('profile_highlight_likes').delete().eq('highlight_id', story.id).eq('user_id', currentUserId);
        if (error) throw error;
        setIsLiked(false);
      } else {
        const { error } = await supabase.from('profile_highlight_likes').upsert(
          { highlight_id: story.id, user_id: currentUserId },
          { onConflict: 'highlight_id,user_id', ignoreDuplicates: true },
        );
        if (error) throw error;
        setIsLiked(true);
        const { error: notificationError } = await supabase.from('notifications').insert({
          user_id: activeCollection.user_id,
          actor_id: currentUserId,
          type: 'like',
          content: t('profileHighlights.likedNotification'),
          reference_id: story.id,
        });
        if (notificationError) console.warn('[profile highlights] تعذر إرسال إشعار الإعجاب:', notificationError);
      }
    } catch (error) {
      console.error('[profile highlights] تعذر حفظ الإعجاب:', error);
      toast.error(t('profileHighlights.likeSaveFailed'));
    } finally {
      setIsLikeSaving(false);
    }
  };

  const handleSendReply = async () => {
    const text = replyText.trim();
    if (!story || !currentUserId || isStoryOwner || !text || isSendingReply) return;
    setIsSendingReply(true);
    try {
      // رد على أبرز القصص = رسالة خاصة فقط، بلا أي إشعار reply.
      // story_id يُملأ عندما يكون عنصر الأبرز مرتبطاً بقصة أصلية (source_story_id)،
      // وبيانات المعاينة تُحفظ مع الرسالة كي تظل البطاقة سليمة بعد انتهاء الصلاحية.
      const sourceStoryId = story.source_story_id ?? null;
      const ownerId = activeCollection.user_id;
      const thumbnailUrl = isImageStoryMediaType(story.media_type) ? story.media_url : null;
      const result = await sendStoryReplyMessage({
        senderId: currentUserId,
        recipientId: ownerId,
        text,
        storyId: sourceStoryId,
        storyMediaUrl: story.media_url,
        storyThumbnailUrl: thumbnailUrl,
        storyMediaType: story.media_type,
      });
      if (result.uncertain) {
        console.warn('[profile highlights] stage=send uncertain');
        toast.warning(t('profileHighlights.replyUncertain'), { duration: 8000 });
        return;
      }
      if (result.error) throw result.error;

      setReplyText('');
      if (result.warning === 'preview-not-saved') {
        toast.warning(t('profileHighlights.replySentPreviewFailed'));
      } else {
        toast.success(t('profileHighlights.replySent'));
      }
    } catch (error) {
      console.error('[profile highlights] تعذر إرسال الرد في الرسائل الخاصة:', error);
      toast.error(t('profileHighlights.replySendFailed'));
    } finally {
      setIsSendingReply(false);
    }
  };

  // وسائط أبرز القصص قد تكون محمية (bucket خاص أو ImageKit موقّع):
  // SignedImage/SignedVideo يوقّعان ويعيدان المحاولة مرة واحدة عند فشل التحميل.
  // (يُستدعى قبل أي return مبكر حتى يبقى ترتيب الخطافات ثابتاً.)

  if (!story) return null;

  return createPortal(
    <div className="fixed inset-0 z-[2100] h-[100dvh] w-screen overflow-hidden bg-black text-white" dir="rtl" role="dialog" aria-modal="true" aria-label={t('profileHighlights.viewerAria', { title: activeCollection.title })}
      onTouchStartCapture={event => {
        cleanScreenIgnoreMouseUntilRef.current = Date.now() + 800;
        const touch = event.touches[0];
        if (event.touches.length !== 1 || !touch) {
          finishCleanScreenPress();
          cleanScreenTouchStartRef.current = null;
          return;
        }
        cleanScreenTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
        const target = event.target instanceof Element ? event.target : null;
        startCleanScreenPress(target);
      }}
      onTouchMoveCapture={event => {
        const start = cleanScreenTouchStartRef.current;
        const touch = event.touches[0];
        if (event.touches.length !== 1 || !start || !touch) {
          clearCleanScreenPressTimer();
          return;
        }
        if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 12) clearCleanScreenPressTimer();
      }}
      onTouchEnd={() => {
        cleanScreenTouchStartRef.current = null;
        finishCleanScreenPress();
      }}
      onTouchCancel={() => {
        cleanScreenTouchStartRef.current = null;
        finishCleanScreenPress();
      }}
      onMouseDown={event => {
        if (Date.now() < cleanScreenIgnoreMouseUntilRef.current || event.button !== 0) return;
        cleanScreenMouseStartRef.current = { x: event.clientX, y: event.clientY };
        const target = event.target instanceof Element ? event.target : null;
        startCleanScreenPress(target);
      }}
      onMouseMove={event => {
        const start = cleanScreenMouseStartRef.current;
        if (start && cleanScreenPressTimerRef.current !== null && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) {
          clearCleanScreenPressTimer();
          cleanScreenMouseStartRef.current = null;
        }
      }}
      onMouseUp={() => {
        cleanScreenMouseStartRef.current = null;
        finishCleanScreenPress();
      }}
      onMouseLeave={() => {
        cleanScreenMouseStartRef.current = null;
        finishCleanScreenPress();
      }}
      onClickCapture={event => {
        if (Date.now() >= cleanScreenSuppressClickUntilRef.current) return;
        cleanScreenSuppressClickUntilRef.current = 0;
        event.preventDefault();
        event.stopPropagation();
      }}>
      <div ref={progressContainerRef} className={`pointer-events-none absolute inset-x-2 z-30 flex gap-1 px-1 transition-opacity duration-150 ${isCleanScreen ? 'opacity-0' : 'opacity-100'}`} style={{ top: 'calc(0.5rem + env(safe-area-inset-top))' }}>
        {activeCollection.stories.map((item, index) => (
          <div key={item.id} className="h-[2px] flex-1 overflow-hidden rounded-full bg-white/35">
            <div
              ref={index === activeIndex ? progressFillRef : null}
              data-story-progress-fill
              className="h-full bg-white"
              style={{ width: index < activeIndex ? '100%' : '0%' }}
            />
          </div>
        ))}
      </div>
      {!isCleanScreen && <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-40 bg-gradient-to-b from-black/70 via-black/25 to-transparent" />}

      {story.media_url && story.media_type === 'video' ? (
        <SignedVideo
          key={story.id}
          videoRef={videoRef}
          src={story.media_url}
          className="absolute inset-0 z-0 block h-full w-full object-cover object-center"
          playsInline
          preload="metadata"
          data-duration={storyDuration}
          onLoadedMetadata={event => {
            const video = event.currentTarget;
            const metadataDuration = video.duration;
            const storedDuration = Number(video.dataset.duration);
            const duration = Number.isFinite(metadataDuration) && metadataDuration > 0 ? metadataDuration : storedDuration;
            // metadata وحدها لا تعني أن الفيديو ظهر/يعمل؛ الجاهزية تُعلن أدناه
            // عند loadeddata/playing أو بعد فشل المحاولة الثانية.
            if (Number.isFinite(duration) && duration > 0) {
              setStoryDurations(current => ({ ...current, [story.id]: duration }));
            }
          }}
          onLoadedData={() => {
            if (activeStoryIdRef.current !== story.id) return;
            setMediaReadyStoryId(story.id);
          }}
          onPlaying={() => {
            if (activeStoryIdRef.current !== story.id) return;
            setMediaReadyStoryId(story.id);
          }}
          onTimeUpdate={event => {
            if (activeStoryIdRef.current !== story.id) return;
            const video = event.currentTarget;
            if (!Number.isFinite(video.duration) || video.duration <= 0 || !Number.isFinite(video.currentTime)) return;
            const progress = Math.min(100, Math.max(0, (video.currentTime / video.duration) * 100));
            if (progressFillRef.current) progressFillRef.current.style.width = `${progress}%`;
          }}
          onEnded={() => {
            if (activeStoryIdRef.current !== story.id) return;
            if (progressFillRef.current) progressFillRef.current.style.width = '100%';
            goToStoryRef.current(activeIndexRef.current + 1);
          }}
          onFinalError={() => {
            if (activeStoryIdRef.current !== story.id) return;
            setVideoFailedStoryId(story.id);
            setMediaReadyStoryId(story.id);
          }}
          onUnavailable={() => {
            if (activeStoryIdRef.current !== story.id) return;
            setVideoFailedStoryId(story.id);
            setMediaReadyStoryId(story.id);
          }}
        />
      ) : story.media_url ? (
        <SignedImage
          key={story.id}
          src={story.media_url}
          className="absolute inset-0 z-0 block h-full w-full object-cover object-center"
          data-duration={storyDuration}
          alt={story.caption || activeCollection.title}
          onLoad={event => {
            const duration = Number(event.currentTarget.dataset.duration);
            if (Number.isFinite(duration) && duration > 0 && (!story.source_story_id || durationsLoaded)) {
              const durationKey = story.source_story_id || story.id;
              setStoryDurations(current => ({ ...current, [durationKey]: duration }));
            }
            setMediaReadyStoryId(story.id);
          }}
          onFinalError={() => setMediaReadyStoryId(story.id)}
          onUnavailable={() => setMediaReadyStoryId(story.id)}
        />
      ) : (
        <div className="absolute inset-0 z-0 flex items-center justify-center bg-gradient-to-br from-[#30303a] to-[#111116] px-8 text-center">
          <p className="whitespace-pre-wrap text-2xl font-bold">{story.caption || t('profileHighlights.textStoryFallback')}</p>
        </div>
      )}

      <header className={`absolute inset-x-0 z-40 flex items-center justify-between px-4 transition-opacity duration-150 ${isCleanScreen ? 'pointer-events-none opacity-0' : 'opacity-100'}`} style={{ top: 'calc(env(safe-area-inset-top, 44px) + 22px)' }}>
        <div className="flex min-w-0 flex-wrap items-center gap-2" data-name-row="true">
          <Avatar profile={{ avatar_url: ownerAvatarUrl, full_name: ownerName, username: ownerName, id: activeCollection.user_id, is_verified: ownerVerified }} />
          <div className="min-w-0 flex-1">
            <div
              className={`${ownerVerified ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
              data-name-row="true"
            >
              <FitSingleLineName
                text={ownerName || t('profileHighlights.fallbackOwnerName')}
                className={`min-w-0 max-w-full${ownerVerified ? ' user-identity-name' : ''}`}
                contentClassName="text-sm font-bold text-white"
                keepBadgeInline={ownerVerified}
              >
                {ownerName || t('profileHighlights.fallbackOwnerName')}
              </FitSingleLineName>
              {ownerVerified ? (
                <span className="user-identity-badge">
                  <VerifiedBadge />
                </span>
              ) : null}
            </div>
            <time dateTime={story.created_at} className="mt-0.5 block text-[10px] text-white/75">{formatDate(story.created_at) || t('profileHighlights.savedStory')}</time>
          </div>
        </div>
        <div className="mr-1 flex shrink-0 items-center gap-2">
          {isStoryOwner && (
            <button type="button" onClick={openOptionsSheet} aria-label={t('profileHighlights.collectionOptionsAria')} className="grid h-10 w-10 place-items-center rounded-full bg-black/35 text-white backdrop-blur-sm transition hover:bg-black/55">
              <MoreVertical size={21} />
            </button>
          )}
          <button type="button" onClick={closeViewer} aria-label={t('profileHighlights.closeHighlightsAria')} className="grid h-10 w-10 place-items-center rounded-full bg-black/35 p-1 text-white backdrop-blur-sm transition hover:bg-black/55"><X size={22} /></button>
        </div>
      </header>

      <div className={`pointer-events-none absolute inset-x-5 z-40 text-center text-lg font-bold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] transition-all duration-500 ${titleToastVisible && !isCleanScreen ? 'translate-y-0 opacity-100' : '-translate-y-3 opacity-0'}`} style={{ top: 'calc(env(safe-area-inset-top, 44px) + 74px)' }} aria-live="polite">
        {activeCollection.title || ownerName}
      </div>

      <button type="button" data-story-nav="true" aria-label={t('profileHighlights.nextStoryAria')} onClick={() => goToStory(activeIndex + 1)} className="absolute inset-y-0 left-0 z-20 w-1/2 bg-transparent" style={{ bottom: isStoryOwner ? undefined : '5.5rem' }} />
      <button type="button" data-story-nav="true" aria-label={t('profileHighlights.previousStoryAria')} onClick={() => goToStory(activeIndex - 1)} className="absolute inset-y-0 right-0 z-20 w-1/2 bg-transparent" style={{ bottom: isStoryOwner ? undefined : '5.5rem' }} />

      {!isCleanScreen && story.caption?.trim() && story.media_url && <p className="pointer-events-none absolute inset-x-4 z-30 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] rounded-xl bg-black/55 p-3 text-center text-sm text-white">{story.caption}</p>}

      {!isStoryOwner && (
        <div className={`absolute inset-x-0 bottom-0 z-50 flex items-center gap-2 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-3 pt-5 transition-opacity duration-150 ${isCleanScreen ? 'pointer-events-none opacity-0' : 'opacity-100'}`} style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }} onClick={event => event.stopPropagation()}>
          <div className="flex min-w-0 flex-1 items-center rounded-full border border-zinc-700/70 bg-zinc-900/95 px-3 py-2 shadow-lg">
            <input
              key={story.id}
              type="text"
              placeholder={currentUserId ? t('profileHighlights.replyPlaceholder') : t('profileHighlights.replyLoginPlaceholder')}
              aria-label={t('profileHighlights.replyInputAria')}
              maxLength={3900}
              value={replyText}
              disabled={!currentUserId || isSendingReply}
              onFocus={() => { setIsPaused(true); videoRef.current?.pause(); }}
              onBlur={() => setIsPaused(false)}
              onChange={event => setReplyText(event.currentTarget.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void handleSendReply();
                }
              }}
              className="w-full min-w-0 bg-transparent text-xs text-white outline-none placeholder-zinc-400 disabled:opacity-60"
            />
            {replyText.trim() && (
              <button type="button" onClick={() => void handleSendReply()} disabled={!currentUserId || isSendingReply} aria-label={t('profileHighlights.sendReplyAria')} className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-pink-400 transition hover:bg-white/10 disabled:opacity-50">
                {isSendingReply ? <Loader2 size={16} className="animate-spin" /> : <SendHorizontal size={16} />}
              </button>
            )}
          </div>
          <button type="button" onClick={() => void handleToggleLike()} disabled={!currentUserId || isLikeLoading || isLikeSaving} aria-label={isLiked ? t('profileHighlights.unlikeAria') : t('profileHighlights.likeAria')} aria-pressed={isLiked} className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-700/70 bg-zinc-900/90 transition disabled:opacity-50 ${isLiked ? 'text-pink-500' : 'text-white'}`}>
            {isLikeLoading || isLikeSaving ? <Loader2 size={17} className="animate-spin" /> : <Heart size={19} fill={isLiked ? 'currentColor' : 'none'} />}
          </button>
        </div>
      )}

      {optionsSheetOpen && (
        <div
          id="optionsBottomSheet"
          className={`highlight-options-backdrop fixed inset-0 z-[2110] flex items-end justify-center bg-black/60 backdrop-blur-md ${optionsSheetOpen ? 'active' : ''}`}
          role="presentation"
          onClick={event => { if (event.target === event.currentTarget) closeOptionsSheet(); }}
        >
          <section className={`highlight-options-sheet w-full max-w-[600px] rounded-t-3xl bg-[#121212] px-5 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-3 text-white ${optionsSheetOpen ? 'active' : ''}`} role="dialog" aria-modal="true" aria-label={t('profileHighlights.manageOptionsAria')}>
            <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-neutral-600" />
            <div className="space-y-2">
              <button type="button" onClick={openEditModal} className="flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-right transition hover:bg-white/[0.06]">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-neutral-800 text-neutral-100"><Pencil size={18} /></span>
                <span className="flex-1 text-sm font-semibold">{t('profileHighlights.edit')}</span>
                <ChevronLeft size={19} className="text-neutral-500" />
              </button>
              <button type="button" onClick={openDeleteChoices} className="flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-right transition hover:bg-[#FF3B30]/[0.08]">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#FF3B30]/10 text-[#FF3B30]"><Trash2 size={18} /></span>
                <span className="flex-1 text-sm font-semibold text-[#FF3B30]">{t('profileHighlights.delete')}</span>
              </button>
            </div>
            <button type="button" onClick={closeOptionsSheet} className="mt-4 min-h-12 w-full rounded-2xl bg-neutral-800/80 text-sm font-bold text-white transition hover:bg-neutral-700">{t('profileHighlights.cancel')}</button>
          </section>
        </div>
      )}

      {editModalOpen && (
        <div id="editHighlightModal" className="highlight-edit-modal active fixed inset-0 z-[2120] flex h-[100dvh] w-screen flex-col bg-[#0B0B0B] text-white" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="edit-highlight-heading">
          <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-white/10 px-4 pb-3 pt-[env(safe-area-inset-top,44px)]">
            <button type="button" onClick={closeEditModal} disabled={isSavingCollection} className="justify-self-start px-2 py-2 text-sm font-semibold text-neutral-400 disabled:opacity-50">{t('profileHighlights.cancel')}</button>
            <h2 id="edit-highlight-heading" className="text-sm font-bold">{t('profileHighlights.editCollection')}</h2>
            <button type="button" onClick={() => void saveCollectionSettings()} disabled={isSavingCollection} className="justify-self-end px-2 py-2 text-sm font-black text-[#1D9BF0] disabled:opacity-50">{isSavingCollection ? t('profileHighlights.savingDots') : t('profileHighlights.save')}</button>
          </header>
          <main className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(env(safe-area-inset-bottom)+2rem)] pt-10">
            <div className="flex flex-col items-center gap-7">
              <div className="flex flex-col items-center gap-3">
                <button type="button" onClick={() => editCoverInputRef.current?.click()} disabled={isSavingCollection} aria-label={t('profileHighlights.chooseCoverAria')} className="relative h-[100px] w-[100px] overflow-visible rounded-full border-2 border-dashed border-neutral-600 bg-[#1A1A1A] transition hover:border-[#1D9BF0] disabled:opacity-60">
                  <span className="absolute inset-0 overflow-hidden rounded-full">
                    {editCoverFile && editCoverPreviewUrl ? (
                      <img src={editCoverPreviewUrl} alt={t('profileHighlights.coverPreviewAlt')} className="h-full w-full object-cover" />
                    ) : activeCollection.cover_url ? (
                      <SignedImage src={activeCollection.cover_url} alt={t('profileHighlights.currentCoverAlt')} className="h-full w-full object-cover" />
                    ) : (
                      <span className="grid h-full w-full place-items-center text-neutral-400"><ImagePlus size={27} /></span>
                    )}
                  </span>
                  <span className="absolute bottom-0 right-0 grid h-8 w-8 place-items-center rounded-full border-2 border-[#0B0B0B] bg-[#1D9BF0] text-white"><Plus size={17} /></span>
                </button>
                <span className="text-xs text-neutral-400">{t('profileHighlights.collectionCoverLabel')}</span>
                <input ref={editCoverInputRef} type="file" accept="image/*" className="hidden" aria-label={t('profileHighlights.chooseCoverAria')} onChange={handleEditCoverSelection} disabled={isSavingCollection} />
              </div>
              <div className="w-full max-w-md">
                <label htmlFor="edit-highlight-title" className="mb-2 block text-sm font-semibold text-neutral-300">{t('profileHighlights.collectionTitleLabel')}</label>
                <input id="edit-highlight-title" type="text" value={editTitleDraft} onChange={event => setEditTitleDraft(event.currentTarget.value)} maxLength={100} disabled={isSavingCollection} className="w-full rounded-2xl border border-transparent bg-[#1A1A1A] px-4 py-3.5 text-sm text-white outline-none transition focus:border-[#1D9BF0] focus:ring-1 focus:ring-[#1D9BF0]" placeholder={t('profileHighlights.collectionTitleInputPlaceholder')} />
              </div>
            </div>
          </main>
        </div>
      )}

      {cropperFile && (
        <HighlightCoverCropper
          file={cropperFile}
          onCancel={() => setCropperFile(null)}
          onSave={croppedFile => {
            setEditCoverFile(croppedFile);
            setCropperFile(null);
          }}
        />
      )}

      {deleteChoiceOpen && (
        <div className="highlight-options-backdrop fixed inset-0 z-[2125] flex items-end justify-center bg-black/60 backdrop-blur-md" role="presentation" onClick={event => { if (event.target === event.currentTarget) closeDeleteChoices(); }}>
          <section className="highlight-options-sheet w-full max-w-[600px] rounded-t-3xl bg-[#121212] px-5 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-3 text-white" role="dialog" aria-modal="true" aria-label={t('profileHighlights.deleteChoicesAria')}>
            <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-neutral-600" />
            <h2 className="mb-3 px-2 text-base font-black">{t('profileHighlights.deleteChoicesTitle')}</h2>
            <div className="space-y-2">
              <button type="button" onClick={() => chooseDeleteTarget('collection')} className="flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-right transition hover:bg-[#FF3B30]/[0.08]">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#FF3B30]/10 text-[#FF3B30]"><Trash2 size={18} /></span>
                <span className="flex-1 text-sm font-semibold text-[#FF3B30]">{t('profileHighlights.deleteWholeCollection')}</span>
                <ChevronLeft size={19} className="text-neutral-500" />
              </button>
              <button type="button" onClick={() => chooseDeleteTarget('story')} className="flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-right transition hover:bg-[#FF3B30]/[0.08]">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#FF3B30]/10 text-[#FF3B30]"><Trash2 size={18} /></span>
                <span className="flex-1 text-sm font-semibold text-[#FF3B30]">{t('profileHighlights.deleteCurrentStoryOnly')}</span>
                <ChevronLeft size={19} className="text-neutral-500" />
              </button>
            </div>
            <button type="button" onClick={closeDeleteChoices} className="mt-4 min-h-12 w-full rounded-2xl bg-neutral-800/80 text-sm font-bold text-white transition hover:bg-neutral-700">{t('profileHighlights.cancel')}</button>
          </section>
        </div>
      )}

      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-[2130] flex items-center justify-center bg-black/60 px-5 backdrop-blur-md" role="presentation" onClick={event => { if (event.target === event.currentTarget) closeDeleteConfirmation(); }}>
          <section className="highlight-delete-dialog w-full max-w-sm rounded-3xl border border-white/10 bg-[#121212] p-5 text-white shadow-2xl" role="alertdialog" aria-modal="true" aria-labelledby="delete-highlight-heading" aria-describedby="delete-highlight-description">
            <h2 id="delete-highlight-heading" className="text-base font-black">{deleteTarget === 'story' ? t('profileHighlights.deleteStoryConfirmTitle') : t('profileHighlights.deleteCollectionConfirmTitle')}</h2>
            <p id="delete-highlight-description" className="mt-2 text-sm leading-6 text-neutral-400">
              {deleteTarget === 'story'
                ? activeCollection.stories.length === 1
                  ? t('profileHighlights.deleteLastStoryDescription', { title: activeCollection.title })
                  : t('profileHighlights.deleteStoryDescription', { title: activeCollection.title })
                : t('profileHighlights.deleteCollectionDescription', { title: activeCollection.title })}
            </p>
            <div className="mt-5 flex gap-3">
              <button type="button" onClick={closeDeleteConfirmation} disabled={isDeletingItem} className="min-h-11 flex-1 rounded-xl bg-neutral-800 text-sm font-bold text-white disabled:opacity-50">{t('profileHighlights.cancel')}</button>
              <button type="button" onClick={confirmDelete} disabled={isDeletingItem} className="min-h-11 flex-1 rounded-xl bg-[#FF3B30] text-sm font-bold text-white disabled:opacity-50">{isDeletingItem ? t('profileHighlights.deletingDots') : deleteTarget === 'story' ? t('profileHighlights.deleteStory') : t('profileHighlights.deleteCollection')}</button>
            </div>
          </section>
        </div>
      )}
    </div>,
    document.body,
  );
}
