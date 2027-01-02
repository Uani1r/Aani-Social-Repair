import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';

import { toast } from 'sonner';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { adminDeleteStory, hasPermissionServer } from '@/features/admin-panel/services/rpc';
import { USE_SOUND_EVENT, type StorySound } from '@/lib/sounds';
import { isInstantAutoplayRejection, pauseInstant, playInstant, resumeInstant, stopInstant } from '@/lib/instantAudio';
import { forgetMediaFailure, resolveMediaUrl } from '@/lib/mediaAccess';
import { displayName } from '@/lib/types';
import type { Profile } from '@/lib/types';
import StoryAdOverlay from '@/components/ads/StoryAdOverlay';
import { clearStoryInterstitialPreload, fetchAdsSettings, prepareStoryInterstitialPreload, storyAdDue } from '@/lib/ads';
import { storyAdPrefetchDue } from '@/lib/ads/preload';
import type { AdsSettings } from '@/lib/ads/types';
import { notifySeenStoryIdsChanged, readSeenStoryIds, writeSeenStoryIds } from '@/lib/seenStories';
import {
  clampCanvas,
  drawStoryStroke,
  getStoryDrawPoint,
  STORY_DRAW_COLORS,
  STORY_DRAW_SIZES,
  type StoryDrawStroke,
  type StoryDrawTool,
  type StoryGestureState,
  type StoryGestureTarget,
  type StoryViewerEntry,
  type StoryViewerPreviewSession,
} from '@/lib/appShared';

import StoryComposerSheet from './StoryComposerSheet';
import type { StoryRow as StoryDmCardStory } from '@/components/StoryDmCard';
import StoryCreationEditor from '@/components/StoryCreationEditor';
import TextOnlyStoryCanvas from '@/components/story/TextOnlyStoryCanvas';
import StoryViewer from '@/components/StoryViewer';
import StoriesStrip from '@/components/stories/StoriesStrip';
import type {
  StoryAuthor,
  StoryCanvasStyle,
  StoryCanvasStyleOverlay,
  StoryDrawingOverlay,
  StoryImageOverlay,
  StoryMediaTransformOverlay,
  StoryImageStickerUpdate,
  StoryRow,
  StoryTextOverlay,
  StoryTimedText,
} from '@/components/stories/types';
import { normalizeStoryAuthor } from '@/components/stories/types';
import { useStoriesData } from '@/components/stories/useStoriesData';
import { useStoryCreationActions } from '@/components/stories/useStoryCreationActions';
import { useStoryViewerActions } from '@/components/stories/useStoryViewerActions';
import { useStoryViewerData } from '@/components/stories/useStoryViewerData';
import type { MentionCandidate } from './StoryMentionPicker';
import {
  DEFAULT_ADJUSTMENTS as DEFAULT_FILTER_ADJUSTMENTS,
  buildStoryFilterCss,
  decodeStoryFilterKey,
  getStoryFilterOverlay,
  type StoryAdjustments,
} from '@/lib/storyFilters';
import {
  STORY_TEXT_BACKGROUNDS,
  nextStoryTextAlign,
  type StoryTextAlign,
  type StoryTextAnimation,
} from '@/lib/storyFonts';

// --- شريط القصص الموحد ---

type Point = { x: number; y: number };

// أعمدة ملف صاحب القصة الأصلية — avatar_url مطلوب صريحاً لصورة المتداخلة
const ORIGINAL_AUTHOR_COLUMNS = 'id, username, full_name, display_name, avatar_url, gender, is_verified';

async function fetchProfileAuthor(profileId: string): Promise<StoryAuthor | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select(ORIGINAL_AUTHOR_COLUMNS)
    .eq('id', profileId)
    .maybeSingle();
  if (error) {
    console.warn('[stories] تعذر تحميل ملف صاحب القصة الأصلية:', error.message);
    return null;
  }
  return normalizeStoryAuthor(data);
}

/**
 * صاحب القصة الأصلية لقصة معاد نشرها.
 * نحاول جلب القصة مع ملف صاحبها في استجابة واحدة (فلا تُفقد avatar_url في
 * التحويل)، ونعود إلى طلبين منفصلين إن لم يدعم الخادم التضمين. تُعاد null
 * فقط عند تعذّر الوصول فعلاً — والواجهة تعرض أيقونة افتراضية في هذه الحالة.
 */
async function fetchOriginalStoryAuthor(originalStoryId: string): Promise<StoryAuthor | null> {
  const { data: embedded, error: embeddedError } = await supabase
    .from('stories')
    .select(`user_id, author:profiles(${ORIGINAL_AUTHOR_COLUMNS})`)
    .eq('id', originalStoryId)
    .maybeSingle();

  const embeddedRow = embedded as { user_id?: unknown; author?: unknown } | null;
  if (!embeddedError && embeddedRow) {
    const embeddedAuthor = normalizeStoryAuthor(embeddedRow.author);
    if (embeddedAuthor) return embeddedAuthor;
    return typeof embeddedRow.user_id === 'string'
      ? fetchProfileAuthor(embeddedRow.user_id)
      : null;
  }
  if (embeddedError) {
    console.warn('[stories] تعذر تضمين صاحب القصة الأصلية:', embeddedError.message);
  }

  // احتياط: طلبان منفصلان (قصة ثم ملف شخصي)
  const { data: originalStory, error: storyError } = await supabase
    .from('stories')
    .select('user_id')
    .eq('id', originalStoryId)
    .maybeSingle();
  if (storyError) {
    console.warn('[stories] تعذر تحميل القصة الأصلية:', storyError.message);
    return null;
  }
  const ownerId = (originalStory as { user_id?: unknown } | null)?.user_id;
  return typeof ownerId === 'string' ? fetchProfileAuthor(ownerId) : null;
}

/** ترتيب قصص الحساب داخل العارض: الأقدم أولاً ثم الأحدث. */
function sortStoriesOldestFirst(stories: StoryRow[]): StoryRow[] {
  return [...stories].sort((first, second) => {
    const firstTime = Date.parse(first.created_at);
    const secondTime = Date.parse(second.created_at);
    if (Number.isFinite(firstTime) && Number.isFinite(secondTime) && firstTime !== secondTime) {
      return firstTime - secondTime;
    }
    return first.id.localeCompare(second.id);
  });
}

/** فهرس أول قصة غير مشاهدة: يبدأ العرض منها، وإن كانت كلها مشاهدة يبدأ من الأقدم. */
function firstUnseenStoryIndex(stories: StoryRow[], seenIds: Set<string>): number {
  const index = stories.findIndex(story => !seenIds.has(story.id));
  return index >= 0 ? index : 0;
}

/** فاصل قصير قبل انتقال حساب أكمل المستخدم قصصه إلى نهاية مجموعته في الشريط. */
const ACCOUNT_ROTATION_DELAY_MS = 8000;

export default function StoriesBar({
  userId,
  currentProfile,
  pendingReshare,
  onReshareHandled,
  pendingProfileStoryOwnerId,
  pendingStoryId,
  onProfileStoryHandled,
}: {
  userId: string;
  currentProfile: Profile | null;
  pendingReshare: StoryDmCardStory | null;
  onReshareHandled: () => void;
  pendingProfileStoryOwnerId: string | null;
  pendingStoryId: string | null;
  onProfileStoryHandled: () => void;
}) {
  const [groupedStories, setGroupedStories] = useState<Record<string, StoryRow[]>>({});
  const [archiveStories, setArchiveStories] = useState<StoryRow[]>([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveViewerOpen, setArchiveViewerOpen] = useState(false);
  const [activeUserGroup, setActiveUserGroup] = useState<string | null>(null);
  const [activeStoryIndex, setActiveStoryIndex] = useState(0);
  const [profileStoryOwnerId, setProfileStoryOwnerId] = useState<string | null>(null);
  const [profilePreviewStories, setProfilePreviewStories] = useState<StoryRow[]>([]);

  // تُحفظ معرّفات القصص التي شاهدها المستخدم، لا معرّفات أصحابها.
  // الكتابة إلى localStorage داخل useEffect كي يبقى مُحدِّث الحالة نقياً،
  // ويُطلَق حدث التغيير لتُحدِّث شاشة الرسائل حلقات قصص المحادثات فوراً.
  const [seenStoryIds, setSeenStoryIds] = useState<string[]>(() => [...readSeenStoryIds(userId)]);

  const markStorySeen = useCallback((storyId: string) => {
    if (!storyId) return;
    setSeenStoryIds(previous => (previous.includes(storyId) ? previous : [...previous, storyId]));
  }, []);

  useEffect(() => {
    writeSeenStoryIds(userId, seenStoryIds);
    notifySeenStoryIdsChanged();
  }, [seenStoryIds, userId]);

  // حسابات أكمل المستخدم قصصها في هذه الجلسة، وتنتقل إلى نهاية مجموعتها في
  // الشريط بعد فاصل قصير (ACCOUNT_ROTATION_DELAY_MS).
  const [demotedStoryUserIds, setDemotedStoryUserIds] = useState<string[]>([]);
  const demotionTimersRef = useRef<Map<string, number>>(new Map());

  // ترتيب جلسة العرض: يُلتقط عند فتح القصص فلا تتحرك الحسابات أثناء التنقل.
  const viewerOrderRef = useRef<string[] | null>(null);

  // منع تسجيل المشاهدة أكثر من مرة لنفس القصة في الجلسة.
  const recordedStoryViewIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timers = demotionTimersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // المشاهدة تُسجَّل لحظة ظهور القصة (بعد التحقق من صلاحيتها) محلياً وفي
  // story_views، مع منع التكرار، ولا تُسجَّل لصاحب القصة لنفسه.
  const recordStoryOpenView = useCallback((storyId: string) => {
    if (!storyId || recordedStoryViewIdsRef.current.has(storyId)) return;
    recordedStoryViewIdsRef.current.add(storyId);
    markStorySeen(storyId);
    if (!userId || !supabaseConfigured) return;

    void Promise.resolve(supabase.rpc('aani_record_story_view', { p_story_id: storyId }))
      .then(({ error }) => {
        if (error) {
          // فشل الطلب: لا نُبقي القصة «مسجَّلة» كي تُعاد المحاولة عند فتحها لاحقاً.
          recordedStoryViewIdsRef.current.delete(storyId);
          console.warn('[story views] تعذر تسجيل المشاهدة:', error);
        }
      })
      .catch(() => {
        recordedStoryViewIdsRef.current.delete(storyId);
      });
  }, [markStorySeen, userId]);

  const [showUI, setShowUI] = useState(true);
  const [isPaused, setIsPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const [videoDurationForStory, setVideoDurationForStory] = useState<{ storyId: string; durationSeconds: number } | null>(null);
  // القصة الجاهزة للعرض: لا يبدأ مؤقتها وشريط تقدمها قبل ظهور وسيطها فعلياً.
  const [mediaReadyStoryId, setMediaReadyStoryId] = useState<string | null>(null);
  // موضع عرض شريط القصص داخل الشريط العلوي (بوابة): لا يظهر الشريط خارج
  // الرئيسية، بينما يبقى StoriesBar نفسه مُركَّباً دائماً مع عارضه.
  const [stripHost, setStripHost] = useState<HTMLElement | null>(null);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [replyKeyboardInset, setReplyKeyboardInset] = useState(0);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [isLiked, setIsLiked] = useState(false);
  const [isLikeSaving, setIsLikeSaving] = useState(false);
  const [storyViewsOpen, setStoryViewsOpen] = useState(false);

  // إعلانات القصص: إعلان عمودي بين مجموعات المستخدمين وفق إعدادات الخادم.
  // لا يلمس المؤقّت ولا الانتقال: يظهر فوق العارض، وعند الإغلاق يكمل العارض.
  const [adsSettings, setAdsSettings] = useState<AdsSettings | null>(null);
  const [storyAdOpen, setStoryAdOpen] = useState(false);
  const storyGroupsSinceAdRef = useRef(0);
  useEffect(() => {
    let active = true;
    void (async () => {
      const settings = await fetchAdsSettings();
      if (active) setAdsSettings(settings);
    })();
    return () => {
      active = false;
    };
  }, []);
  const maybeShowStoryAd = useCallback((): boolean => {
    // الإعلان بين مجموعات المستخدمين وحده (لا داخل شرائح القصة نفسها)،
    // والفاصل = max(insertAfterItems, minIntervalItems): لو كان الحد الأدنى
    // أكبر من عدد العناصر قبل الإعلان فلا يتقارب إعلانان أكثر من المسموح.
    storyGroupsSinceAdRef.current += 1;
    if (storyAdPrefetchDue({ settings: adsSettings, groupsSinceAd: storyGroupsSinceAdRef.current })) {
      // لا يُقرأ UMP هنا: يجهّز فقط إن كان قرار الموافقة المحفوظ مسبقاً granted.
      void prepareStoryInterstitialPreload();
    }
    if (!storyAdDue({ settings: adsSettings, groupsSinceAd: storyGroupsSinceAdRef.current })) return false;
    storyGroupsSinceAdRef.current = 0;
    setStoryAdOpen(true);
    return true;
  }, [adsSettings]);

  // الإغلاق أو مغادرة العارض يفصل أي تجهيز غير مستهلك؛ إعادة فتحه تبدأ جيلاً جديداً.
  useEffect(() => {
    if (!activeUserGroup && !archiveViewerOpen) clearStoryInterstitialPreload();
  }, [activeUserGroup, archiveViewerOpen]);
  useEffect(() => () => clearStoryInterstitialPreload(), []);
  // انتقال مؤجَّل بعد إعلان القصص: يُنفَّذ مرة واحدة عند إغلاق الإعلان، فلا
  // تبدأ قصة المجموعة التالية تحت الإعلان ولا يفقد المستخدم موضعه.
  const pendingStoryAdAdvanceRef = useRef(false);
  const advanceAfterStoryAdRef = useRef<() => void>(() => undefined);
  const storyAdWasOpenRef = useRef(false);
  // إغلاق مستقر: مرجع ثابت لا يتغيّر مع إعادة الرسم، فلا يُعاد طلب الإعلان.
  const closeStoryAd = useCallback(() => setStoryAdOpen(false), []);
  useEffect(() => {
    if (storyAdOpen) {
      storyAdWasOpenRef.current = true;
      return;
    }
    // لم يُفتح إعلان في هذه الجلسة: لا انتقال مؤجَّل.
    if (!storyAdWasOpenRef.current) return;
    storyAdWasOpenRef.current = false;
    if (!pendingStoryAdAdvanceRef.current) return;
    pendingStoryAdAdvanceRef.current = false;
    advanceAfterStoryAdRef.current();
  }, [storyAdOpen]);
  const [storyViewsLoading, setStoryViewsLoading] = useState(false);
  const [storyViewsError, setStoryViewsError] = useState(false);
  const [storyViewsCount, setStoryViewsCount] = useState(0);
  const [storyViewers, setStoryViewers] = useState<StoryViewerEntry[]>([]);
  const [canAdminDeleteStory, setCanAdminDeleteStory] = useState(false);

  const [viewerActionBusyId, setViewerActionBusyId] = useState<string | null>(null);
  const [viewerReportTarget, setViewerReportTarget] = useState<StoryViewerEntry | null>(null);
  const [viewerReportCategory, setViewerReportCategory] = useState<'spam' | 'harassment' | 'hate' | 'fake_account' | 'other'>('spam');
  const [viewerReportDetails, setViewerReportDetails] = useState('');
  const [viewerReportBusy, setViewerReportBusy] = useState(false);
  const [viewerRowMenuOpen, setViewerRowMenuOpen] = useState(false);

  // الشريط العلوي يُنشئ موضع شريط القصص على الرئيسية فقط؛ تُتبع إضافته وإزالته
  // (تنقّل بين الصفحات) فينتقل الشريط بين الموضع والمستضيف الدائم بلا إعادة
  // تركيب لـ StoriesBar وبلا فقدان حالته أو مؤقتاته.
  useEffect(() => {
    const locate = () => setStripHost(document.getElementById('unified-stories-slot'));
    locate();
    const observer = new MutationObserver(locate);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  const storyViewsWasPausedRef = useRef(false);
  const storyVideoRef = useRef<HTMLVideoElement | null>(null);
  const currentStoryRef = useRef<StoryRow | null>(null);
  const progressStoryIdRef = useRef<string | null>(null);
  const autoAdvancedStoryIdRef = useRef<string | null>(null);
  const autoAdvanceStoryRef = useRef<(storyId: string) => void>(() => {});
  const storyVideoWasPlayingRef = useRef(false);
  const storyViewsRequestRef = useRef(0);
  const storyViewsChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const [originalStoryAuthor, setOriginalStoryAuthor] = useState<StoryAuthor | null>(null);
  const [showMenu, setShowMenu] = useState(false);

  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showStoryPicker, setShowStoryPicker] = useState(false);
  const skipStoryGalleryAutoOpenRef = useRef(false);
  const [showTextOnlyStoryCanvas, setShowTextOnlyStoryCanvas] = useState(false);
  const [textCanvasBackground, setTextCanvasBackground] = useState('#000000');
  const textCanvasMediaPickerRef = useRef(false);
  const storyStickerInputRef = useRef<HTMLInputElement | null>(null);
  const storyFileInputRef = useRef<HTMLInputElement | null>(null);
  const localStickerObjectUrlsRef = useRef<Set<string>>(new Set());

  // أثناء شاشات القصص (اختيار/معاينة/عارض القصص) تُخفى أشرطة التطبيق وتُعزل الحركات
  useEffect(() => {
    const immersive = showStoryPicker || showUploadModal || showTextOnlyStoryCanvas || Boolean(activeUserGroup);
    document.body.classList.toggle('aani-immersive', immersive);

    return () => {
      document.body.classList.remove('aani-immersive');
    };
  }, [showStoryPicker, showUploadModal, showTextOnlyStoryCanvas, activeUserGroup]);

  useEffect(() => {
    const openStoryComposer = () => {
      setArchiveViewerOpen(false);
      skipStoryGalleryAutoOpenRef.current = true;
      setShowStoryPicker(true);
    };

    window.addEventListener('aani:open-story-composer', openStoryComposer);
    return () => window.removeEventListener('aani:open-story-composer', openStoryComposer);
  }, []);

  const [storyFile, setStoryFile] = useState<File | null>(null);
  const [previewStoryUrl, setPreviewStoryUrl] = useState<string | null>(null);
  const previewStoryUrlRef = useRef<{ file: File; url: string } | null>(null);
  const [reshareStory, setReshareStory] = useState<StoryDmCardStory | null>(null);
  const [reshareScaledDown, setReshareScaledDown] = useState(false);

  const [storyMoreOpen, setStoryMoreOpen] = useState(false);
  const [storyDurationOpen, setStoryDurationOpen] = useState(false);
  const [storyDrawingOpen, setStoryDrawingOpen] = useState(false);
  const [storyDrawingTool, setStoryDrawingTool] = useState<StoryDrawTool>('smooth');
  const [storyCropOpen, setStoryCropOpen] = useState(false);
  const [storyDrawColor, setStoryDrawColor] = useState(STORY_DRAW_COLORS[0]);
  const [storyDrawSize, setStoryDrawSize] = useState(STORY_DRAW_SIZES[1]);
  const [storyDrawStrokes, setStoryDrawStrokes] = useState<StoryDrawStroke[]>([]);
  const storyDrawingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStoryDrawStrokeRef = useRef<StoryDrawStroke | null>(null);
  // أدوات إضافية للمحرر: الأصدقاء المقربون ومدة عرض القصة وأداة القص.
  const storyExtraTools: Array<{ key: string; label: string; action: () => void }> = [
    {
      key: 'close-friends',
      label: 'الأصدقاء المقربون',
      action: () => {
        setStoryDurationOpen(false);
        setStoryMoreOpen(false);
        setCloseFriendsOpen(true);
      },
    },
    {
      key: 'duration',
      label: 'مدة عرض الستوري',
      action: () => setStoryDurationOpen(open => !open),
    },
    {
      key: 'crop',
      label: 'قص الوسيط',
      action: () => {
        if (!storyFile && !reshareStory?.media_url) {
          toast.info('اختر صورة أو فيديو أولاً');
          return;
        }
        setStoryMoreOpen(false);
        setStoryDurationOpen(false);
        setStoryDrawingOpen(false);
        setStoryTextEditorOpen(false);
        setStoryFiltersOpen(false);
        setStoryCropOpen(true);
      },
    },
  ];
  const [storyFiltersOpen, setStoryFiltersOpen] = useState(false);
  const [storyFilterId, setStoryFilterId] = useState('original');
  const [storyFilterAdjustments, setStoryFilterAdjustments] = useState<StoryAdjustments>(DEFAULT_FILTER_ADJUSTMENTS);
  const storyFilterValue = buildStoryFilterCss(storyFilterId, storyFilterAdjustments);
  const storyFilterOverlay = getStoryFilterOverlay(storyFilterId);
  // صوت القصة من مكتبة الأصوات الموحدة (sound_id + زمني القص) — يُحفظ مع القصة عند النشر
  const [storyMusicOpen, setStoryMusicOpen] = useState(false);
  const [storySound, setStorySound] = useState<StorySound | null>(null);
  // أشخاص تمت الإشارة إليهم (مخفيون بصرياً، يُحفظون مع القصة)
  const [storyMentionsOpen, setStoryMentionsOpen] = useState(false);
  const [storyMentions, setStoryMentions] = useState<MentionCandidate[]>([]);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const storyToolsRef = useRef<HTMLDivElement | null>(null);

  // استقبال الصوت المختار من مكتبة الأصوات الموحدة (باتجاه القصة):
  // كبسولة فورية + تشغيل معاينة فوري عبر المشغّل الموحّد instantAudio
  useEffect(() => {
    const onUseSound = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string; soundId?: string; title?: string | null; sourceVideoUrl?: string | null; soundTrim?: { start: number; end: number } | null }>).detail;
      if (detail?.source !== 'story' || !detail.soundId) return;
      const sound: StorySound = {
        soundId: detail.soundId,
        title: detail.title || 'الصوت المختار',
        sourceVideoUrl: detail.sourceVideoUrl ?? null,
        soundTrim: detail.soundTrim ?? null,
      };
      setStorySound(sound);
      setStoryMusicOpen(false);
      if (sound.sourceVideoUrl) playInstant(sound.sourceVideoUrl, { trim: sound.soundTrim, loop: true });
      toast.success(`تم اختيار الصوت: ${sound.title}`);
    };
    window.addEventListener(USE_SOUND_EVENT, onUseSound);
    return () => window.removeEventListener(USE_SOUND_EVENT, onUseSound);
  }, []);


  // محرر النص الغني للقصة
  const [storyTextEditorOpen, setStoryTextEditorOpen] = useState(false);
  const [storyText, setStoryText] = useState('');
  const [timedTexts, setTimedTexts] = useState<StoryTimedText[]>([]);
  const [editingStoryTextId, setEditingStoryTextId] = useState<string | null>(null);
  const [activeStoryStickerId, setActiveStoryStickerId] = useState<string | null>(null);
  const [draggingStoryStickerId, setDraggingStoryStickerId] = useState<string | null>(null);
  const [storyStickerOverDeleteZone, setStoryStickerOverDeleteZone] = useState(false);

  useEffect(() => {
    const activeUrls = new Set(timedTexts
      .filter((layer): layer is StoryImageOverlay => layer.type === 'image' && Boolean(layer.localFile))
      .map(layer => layer.src));
    localStickerObjectUrlsRef.current.forEach(url => {
      if (activeUrls.has(url)) return;
      URL.revokeObjectURL(url);
      localStickerObjectUrlsRef.current.delete(url);
    });
  }, [timedTexts]);

  useEffect(() => () => {
    localStickerObjectUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    localStickerObjectUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    if (activeStoryStickerId && !timedTexts.some(layer => layer.type === 'image' && layer.id === activeStoryStickerId)) {
      setActiveStoryStickerId(null);
    }
  }, [activeStoryStickerId, timedTexts]);
  const storyGestureTextIdRef = useRef<string | null>(null);
  const [storyKeyboardInset, setStoryKeyboardInset] = useState(0);

  // نمط نص القصة: الخط + اللون + المحاذاة + الحركة + الخلفية
  const [storyFontFamily, setStoryFontFamily] = useState('Cairo');
  const [storyTextColor, setStoryTextColor] = useState('#FFFFFF');
  const [storyTextAlign, setStoryTextAlign] = useState<StoryTextAlign>('center');
  const [storyTextAnimation, setStoryTextAnimation] = useState<StoryTextAnimation>('none');
  const [storyBackgroundIndex, setStoryBackgroundIndex] = useState(0);
  const [storyTypedLength, setStoryTypedLength] = useState(0);
  const [storyAnimationTick, setStoryAnimationTick] = useState(0);
  const storyTextAreaRef = useRef<HTMLTextAreaElement | null>(null);

  // مرجع لحالة النوافذ الفرعية داخل معالجات اللمس (لتجنّب قراءة حالة قديمة)
  const storyPanelsRef = useRef({
    filters: false,
    textEditor: false,
    more: false,
    drawing: false,
    duration: false,
    music: false,
    mentions: false,
    closeFriends: false,
  });

  useEffect(() => {
    storyPanelsRef.current = {
      filters: storyFiltersOpen,
      textEditor: storyTextEditorOpen,
      more: storyMoreOpen,
      drawing: storyDrawingOpen,
      duration: storyDurationOpen,
      music: storyMusicOpen,
      mentions: storyMentionsOpen,
      closeFriends: closeFriendsOpen,
    };
  }, [storyFiltersOpen, storyTextEditorOpen, storyMoreOpen, storyDrawingOpen, storyDurationOpen, storyMusicOpen, storyMentionsOpen, closeFriendsOpen]);

  // تُغلق النوافذ الفرعية وحدها دون فتح أي أداة أخرى
  const closeStoryPanels = useCallback(() => {
    setStoryFiltersOpen(false);
    setStoryTextEditorOpen(false);
    setStoryMoreOpen(false);
    setStoryDrawingOpen(false);
    setStoryCropOpen(false);
    setStoryDurationOpen(false);
    setStoryMusicOpen(false);
    setStoryMentionsOpen(false);
    setCloseFriendsOpen(false);
  }, []);

  const storyBackgroundPreset = STORY_TEXT_BACKGROUNDS[storyBackgroundIndex % STORY_TEXT_BACKGROUNDS.length];
  const storyHasBackground = storyBackgroundPreset.key !== 'none';

  // معاينة حيّة داخل المحرر: تُظهر الخط واللون والخلفية والحركة على النص نفسه
  const storyEditorPreviewMode =
    storyText.trim().length > 0 && (storyTextAnimation !== 'none' || storyHasBackground);

  const storyPreviewClassName = [
    'pointer-events-none absolute inset-x-0 top-0 whitespace-pre-wrap break-words font-bold',
    storyHasBackground ? 'mx-auto w-fit max-w-full' : '',
    storyTextAnimation === 'none' ? '' : `aani-story-anim-${storyTextAnimation}`,
  ]
    .filter(Boolean)
    .join(' ');

  // إعادة التركيز على حقل النص حتى لا تختفي لوحة المفاتيح عند استخدام الشريط
  const keepStoryEditorFocus = useCallback(() => {
    const field = storyTextAreaRef.current;
    if (!field) return;
    if (document.activeElement === field) return;
    field.focus({ preventScroll: true });
  }, []);

  const [storyTextFontSize, setStoryTextFontSize] = useState(30);

  // محرك إيماءات واحد: يُقفل التفاعل كلياً على العنصر الذي بدأ منه اللمس
  const [storyCanvasScale, setStoryCanvasScale] = useState(1);
  const [storyCanvasOffset, setStoryCanvasOffset] = useState({ x: 0, y: 0 });

  const [storyMediaZoom, setStoryMediaZoom] = useState(1);
  const [storyMediaRotate, setStoryMediaRotate] = useState(0);
  const [storyMediaOffset, setStoryMediaOffset] = useState({ x: 0, y: 0 });

  const [storyTextOffset, setStoryTextOffset] = useState({ x: 0, y: 0 });
  const [storyTextScale, setStoryTextScale] = useState(1);
  const [storyTextRotation, setStoryTextRotation] = useState(0);
  const [storyAlignmentGuides, setStoryAlignmentGuides] = useState({ vertical: false, horizontal: false });
  const alignmentGuideTimerRef = useRef<number | null>(null);

  const showStoryAlignmentGuides = (vertical: boolean, horizontal: boolean) => {
    setStoryAlignmentGuides({ vertical, horizontal });
    if (alignmentGuideTimerRef.current !== null) window.clearTimeout(alignmentGuideTimerRef.current);
    alignmentGuideTimerRef.current = vertical || horizontal
      ? window.setTimeout(() => {
          setStoryAlignmentGuides({ vertical: false, horizontal: false });
          alignmentGuideTimerRef.current = null;
        }, 300)
      : null;
  };

  const snapStoryLayerPosition = (x: number, y: number) => {
    const vertical = Math.abs(x - 50) <= 2.5;
    const horizontal = Math.abs(y - 50) <= 2.5;
    showStoryAlignmentGuides(vertical, horizontal);
    return { x: vertical ? 50 : x, y: horizontal ? 50 : y };
  };

  const snapStoryTextOffset = (offset: Point) => {
    const position = snapStoryLayerPosition(
      50 + (offset.x / Math.max(1, window.innerWidth)) * 100,
      50 + (offset.y / Math.max(1, window.innerHeight)) * 100,
    );
    return {
      x: ((position.x - 50) / 100) * window.innerWidth,
      y: ((position.y - 50) / 100) * window.innerHeight,
    };
  };

  const snapStoryMediaOffset = (offset: Point) => {
    const vertical = Math.abs(offset.x) <= 12;
    const horizontal = Math.abs(offset.y) <= 12;
    showStoryAlignmentGuides(vertical, horizontal);
    return { x: vertical ? 0 : offset.x, y: horizontal ? 0 : offset.y };
  };

  const handleStoryTextTransformChange = (transform: { x: number; y: number; scale: number; rotation: number }) => {
    setStoryTextOffset(snapStoryTextOffset({ x: transform.x, y: transform.y }));
    setStoryTextScale(transform.scale);
    setStoryTextRotation(transform.rotation);
  };

  // تكبير حقل النص تلقائياً مع طول الكتابة
  useEffect(() => {
    const field = storyTextAreaRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [storyText, storyFontFamily, storyTextAlign, storyTextEditorOpen, storyTextFontSize]);

  const storyGestureRef = useRef<StoryGestureState | null>(null);
  const lastStoryTouchRef = useRef(0);

  const openStoryTextEditor = (id?: string) => {
    setActiveStoryStickerId(null);
    const layer = id ? timedTexts.find((item): item is StoryTextOverlay =>
      item.id === id && (item.type === undefined || item.type === 'text'),
    ) : undefined;
    setEditingStoryTextId(layer?.id ?? null);
    setStoryText(layer?.text || '');
    setStoryTextOffset(layer ? {
      x: ((layer.x - 50) / 100) * window.innerWidth,
      y: ((layer.y - 50) / 100) * window.innerHeight,
    } : { x: 0, y: 0 });
    setStoryTextScale(layer?.scale ?? 1);
    setStoryTextFontSize(layer?.fontSize ?? 30);
    setStoryTextRotation(layer?.rotation ?? 0);
    setStoryFontFamily(layer?.fontFamily || 'Cairo');
    setStoryTextColor(layer?.textColor || '#FFFFFF');
    setStoryTextAlign(layer?.textAlign || 'center');
    setStoryTextAnimation(layer?.textAnimation || 'none');
    if (layer?.textBackground) {
      const backgroundIndex = STORY_TEXT_BACKGROUNDS.findIndex(item => item.background === layer.textBackground);
      setStoryBackgroundIndex(backgroundIndex >= 0 ? backgroundIndex : 0);
    } else {
      setStoryBackgroundIndex(0);
    }
    setStoryDrawingOpen(false);
    setStoryFiltersOpen(false);
    setStoryMoreOpen(false);
    setStoryDurationOpen(false);
    setStoryTextEditorOpen(true);
  };

  const handleStoryCanvasTap = (id?: string) => {
    if (id) {
      openStoryTextEditor(id);
      return;
    }

    if (activeStoryStickerId) {
      setActiveStoryStickerId(null);
      return;
    }

    const panels = storyPanelsRef.current;
    if (panels.textEditor) {
      finishStoryTextEditing();
      return;
    }
    if (panels.filters || panels.more || panels.drawing || panels.duration || panels.music || panels.mentions || panels.closeFriends) {
      closeStoryPanels();
      return;
    }

    openStoryTextEditor();
  };

  const handleStoryCanvasClick = () => {
    if (Date.now() - lastStoryTouchRef.current < 500) return;
    handleStoryCanvasTap();
  };

  // قيم المرجع حسب العنصر المقفل
  const readStoryGestureBase = (target: StoryGestureTarget) => {
    if (target === 'text') {
      const selectedLayer = storyGestureTextIdRef.current
        ? timedTexts.find((layer): layer is StoryTextOverlay => layer.id === storyGestureTextIdRef.current
          && (layer.type === undefined || layer.type === 'text'))
        : undefined;
      if (selectedLayer) {
        return {
          x: ((selectedLayer.x - 50) / 100) * window.innerWidth,
          y: ((selectedLayer.y - 50) / 100) * window.innerHeight,
          scale: selectedLayer.scale ?? 1,
          rotate: selectedLayer.rotation ?? 0,
        };
      }
      return { x: storyTextOffset.x, y: storyTextOffset.y, scale: storyTextScale, rotate: storyTextRotation };
    }

    if (target === 'image') {
      return { x: storyMediaOffset.x, y: storyMediaOffset.y, scale: storyMediaZoom, rotate: storyMediaRotate };
    }

    return { x: storyCanvasOffset.x, y: storyCanvasOffset.y, scale: storyCanvasScale, rotate: 0 };
  };

  const storyTouchCenter = (touches: React.TouchList) => {
    const [first, second] = [touches[0], touches[1]];
    return {
      x: (first.clientX + second.clientX) / 2,
      y: (first.clientY + second.clientY) / 2,
      dist: Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY),
      angle: (Math.atan2(second.clientY - first.clientY, second.clientX - first.clientX) * 180) / Math.PI,
    };
  };

  // بدء الإيماءة: يُقفل الهدف من أول لمسة فقط
  const startStoryGesture = (event: React.TouchEvent, target: StoryGestureTarget) => {
    const base = readStoryGestureBase(target);
    const touches = event.touches;
    if (!touches.length) return;

    if (touches.length >= 2) {
      const center = storyTouchCenter(touches);
      storyGestureRef.current = {
        target,
        touchCount: 2,
        startX: center.x,
        startY: center.y,
        startDist: center.dist,
        startAngle: center.angle,
        ...base,
        moved: true,
        startTime: Date.now(),
      };
      return;
    }

    const touch = touches[0];
    storyGestureRef.current = {
      target,
      touchCount: 1,
      startX: touch.clientX,
      startY: touch.clientY,
      startDist: 0,
      startAngle: 0,
      ...base,
      moved: false,
      startTime: Date.now(),
    };
  };

  const handleStoryCanvasTouchStart = (event: React.TouchEvent) => {
    event.stopPropagation();

    const element = event.target as HTMLElement | null;
    if (element?.closest('[data-story-editor-control], button:not([data-story-text]), input, textarea, select')) {
      storyGestureRef.current = null;
      storyGestureTextIdRef.current = null;
      return;
    }
    const gesture = storyGestureRef.current;

    // إصبع إضافي أثناء الإيماءة: يبقى الهدف مقفلاً ويُعاد ضبط المرجع فقط
    if (gesture) {
      if (event.touches.length >= 2) {
        const center = storyTouchCenter(event.touches);
        storyGestureRef.current = {
          ...gesture,
          touchCount: 2,
          startX: center.x,
          startY: center.y,
          startDist: center.dist,
          startAngle: center.angle,
          ...readStoryGestureBase(gesture.target),
          moved: true,
        };
      }
      return;
    }

    const textElement = element?.closest('[data-story-text]');
    storyGestureTextIdRef.current = textElement?.getAttribute('data-story-text-id') || null;
    const target: StoryGestureTarget = textElement
      ? 'text'
      : element?.closest('[data-story-media]')
        ? 'image'
        : 'canvas';

    startStoryGesture(event, target);
  };

  const handleStoryCanvasTouchMove = (event: React.TouchEvent) => {
    const gesture = storyGestureRef.current;
    if (!gesture) return;
    event.stopPropagation();

    const touches = event.touches;
    if (!touches.length) return;

    // تغيّر عدد الأصابع: إعادة ضبط المرجع لمنع القفزات
    if (touches.length !== gesture.touchCount) {
      if (touches.length >= 2) {
        const center = storyTouchCenter(touches);
        storyGestureRef.current = {
          ...gesture,
          touchCount: 2,
          startX: center.x,
          startY: center.y,
          startDist: center.dist,
          startAngle: center.angle,
          ...readStoryGestureBase(gesture.target),
          moved: true,
        };
      } else {
        const touch = touches[0];
        storyGestureRef.current = {
          ...gesture,
          touchCount: 1,
          startX: touch.clientX,
          startY: touch.clientY,
          startDist: 0,
          startAngle: 0,
          ...readStoryGestureBase(gesture.target),
        };
      }
      return;
    }

    // تُقاس الحركة داخل نظام لوحة القصة نفسها
    const scaleFactor = 1 / Math.max(0.4, storyCanvasScale);

    if (touches.length >= 2) {
      const center = storyTouchCenter(touches);
      const ratio = gesture.startDist > 0 ? center.dist / gesture.startDist : 1;
      const deltaAngle = center.angle - gesture.startAngle;
      const deltaX = (center.x - gesture.startX) * scaleFactor;
      const deltaY = (center.y - gesture.startY) * scaleFactor;
      gesture.moved = true;

      if (gesture.target === 'text') {
        const nextScale = Math.min(5, Math.max(0.3, gesture.scale * ratio));
        const nextRotation = gesture.rotate + deltaAngle;
        const nextOffset = snapStoryTextOffset({
          x: clampCanvas(gesture.x + deltaX, window.innerWidth * 0.45),
          y: clampCanvas(gesture.y + deltaY, window.innerHeight * 0.45),
        });
        setStoryTextScale(nextScale);
        setStoryTextRotation(nextRotation);
        setStoryTextOffset(nextOffset);
        const layerId = storyGestureTextIdRef.current;
        if (layerId) {
          setTimedTexts(previous => previous.map(layer => layer.id === layerId
            && (layer.type === undefined || layer.type === 'text') ? {
            ...layer,
            x: 50 + (nextOffset.x / window.innerWidth) * 100,
            y: 50 + (nextOffset.y / window.innerHeight) * 100,
            scale: nextScale,
            rotation: nextRotation,
          } : layer));
        }
        return;
      }

      if (gesture.target === 'image') {
        setStoryMediaZoom(Math.min(4, Math.max(0.4, gesture.scale * ratio)));
        setStoryMediaRotate(gesture.rotate + deltaAngle);
        setStoryMediaOffset(snapStoryMediaOffset({
          x: clampCanvas(gesture.x + deltaX, window.innerWidth * 0.6),
          y: clampCanvas(gesture.y + deltaY, window.innerHeight * 0.6),
        }));
        return;
      }

      setStoryCanvasScale(Math.min(3, Math.max(0.6, gesture.scale * ratio)));
      setStoryCanvasOffset({
        x: clampCanvas(gesture.x + deltaX, window.innerWidth * 0.45),
        y: clampCanvas(gesture.y + deltaY, window.innerHeight * 0.45),
      });
      return;
    }

    const touch = touches[0];
    const screenDeltaX = touch.clientX - gesture.startX;
    const screenDeltaY = touch.clientY - gesture.startY;
    if (!gesture.moved && Math.hypot(screenDeltaX, screenDeltaY) < 6) return;
    gesture.moved = true;
    const deltaX = screenDeltaX * scaleFactor;
    const deltaY = screenDeltaY * scaleFactor;

    if (gesture.target === 'text') {
      const nextOffset = snapStoryTextOffset({
        x: clampCanvas(gesture.x + deltaX, window.innerWidth * 0.45),
        y: clampCanvas(gesture.y + deltaY, window.innerHeight * 0.4),
      });
      setStoryTextOffset(nextOffset);
      const layerId = storyGestureTextIdRef.current;
      if (layerId) {
        setTimedTexts(previous => previous.map(layer => layer.id === layerId
          && (layer.type === undefined || layer.type === 'text') ? {
          ...layer,
          x: 50 + (nextOffset.x / window.innerWidth) * 100,
          y: 50 + (nextOffset.y / window.innerHeight) * 100,
        } : layer));
      }
      return;
    }

    if (gesture.target === 'image') {
      setStoryMediaOffset(snapStoryMediaOffset({
        x: clampCanvas(gesture.x + deltaX, window.innerWidth * 0.6),
        y: clampCanvas(gesture.y + deltaY, window.innerHeight * 0.6),
      }));
      return;
    }
  };

  const handleStoryCanvasTouchEnd = (event: React.TouchEvent) => {
    const gesture = storyGestureRef.current;
    if (!gesture) return;
    event.stopPropagation();

    if (event.touches.length > 0) {
      const touches = event.touches;
      if (touches.length >= 2) {
        const center = storyTouchCenter(touches);
        storyGestureRef.current = {
          ...gesture,
          touchCount: 2,
          startDist: center.dist,
          startAngle: center.angle,
          startX: center.x,
          startY: center.y,
          moved: gesture.moved,
        };
      } else {
        const touch = touches[0];
        storyGestureRef.current = {
          ...gesture,
          touchCount: 1,
          startX: touch.clientX,
          startY: touch.clientY,
          startDist: 0,
          startAngle: 0,
          moved: gesture.moved,
        };
      }
      return;
    }

    storyGestureRef.current = null;
    showStoryAlignmentGuides(false, false);
    lastStoryTouchRef.current = Date.now();
    const textLayerId = storyGestureTextIdRef.current;
    storyGestureTextIdRef.current = null;

    if (!gesture.moved && Date.now() - gesture.startTime < 400) {
      if (activeStoryStickerId && !textLayerId) {
        handleStoryCanvasTap();
        return;
      }
      if (reshareStory && !textLayerId) {
        setReshareScaledDown(current => !current);
        return;
      }
      handleStoryCanvasTap(textLayerId || undefined);
    }
  };



  // إبقاء شريط أدوات النص فوق لوحة المفاتيح
  useEffect(() => {
    if (!storyTextEditorOpen) {
      setStoryKeyboardInset(0);
      return;
    }

    const viewport = window.visualViewport;
    if (!viewport) return;

    const updateInset = () => {
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      setStoryKeyboardInset(inset);
    };

    updateInset();
    viewport.addEventListener('resize', updateInset);
    viewport.addEventListener('scroll', updateInset);

    return () => {
      viewport.removeEventListener('resize', updateInset);
      viewport.removeEventListener('scroll', updateInset);
    };
  }, [storyTextEditorOpen]);

  // حركة الآلة الكاتبة: إظهار النص حرفاً بحرف بعد إغلاق المحرر
  useEffect(() => {
    if (storyTextAnimation !== 'typewriter' || storyTextEditorOpen || !storyText.trim()) {
      setStoryTypedLength(storyText.length);
      return;
    }

    setStoryTypedLength(0);
    let index = 0;
    const timer = window.setInterval(() => {
      index += 1;
      setStoryTypedLength(index);
      if (index >= storyText.length) {
        window.clearInterval(timer);
      }
    }, 65);

    return () => window.clearInterval(timer);
  }, [storyText, storyTextAnimation, storyTextEditorOpen]);

  const visibleStoryText =
    storyTextAnimation === 'typewriter' && !storyTextEditorOpen
      ? storyText.slice(0, storyTypedLength)
      : storyText;

  useEffect(() => {
    if (!storyMoreOpen) return;

    const onDocumentClick = (event: MouseEvent) => {
      if (!storyToolsRef.current?.contains(event.target as Node)) {
        setStoryMoreOpen(false);
        setStoryDurationOpen(false);
      }
    };

    document.addEventListener('mousedown', onDocumentClick);
    return () => document.removeEventListener('mousedown', onDocumentClick);
  }, [storyMoreOpen]);

  useEffect(() => {
    if (!storyFile) {
      const preview = previewStoryUrlRef.current;
      if (preview) URL.revokeObjectURL(preview.url);
      previewStoryUrlRef.current = null;
      setPreviewStoryUrl(null);
      return;
    }

    const existingPreview = previewStoryUrlRef.current;
    if (existingPreview?.file === storyFile) {
      setPreviewStoryUrl(existingPreview.url);
      return () => {
        if (previewStoryUrlRef.current?.url === existingPreview.url) {
          URL.revokeObjectURL(existingPreview.url);
          previewStoryUrlRef.current = null;
        }
      };
    }

    const url = URL.createObjectURL(storyFile);
    previewStoryUrlRef.current = { file: storyFile, url };
    setPreviewStoryUrl(url);

    return () => {
      if (previewStoryUrlRef.current?.url === url) {
        URL.revokeObjectURL(url);
        previewStoryUrlRef.current = null;
      }
    };
  }, [storyFile]);
  const [caption, setCaption] = useState('');
  const [isCloseFriendsOnly, setIsCloseFriendsOnly] = useState(false);
  const [uploadDuration, setUploadDuration] = useState<number>(60);
  const storyDurationManuallyChosenRef = useRef(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  useEffect(() => {
    if (!pendingReshare) return;
    const expiresAt = pendingReshare.expires_at ? Date.parse(pendingReshare.expires_at) : Number.NaN;
    if (!pendingReshare.media_url || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      toast.error('هذه القصة لم تعد متاحة لإعادة المشاركة');
      onReshareHandled();
      return;
    }

    setStoryFile(null);
    setStoryDrawStrokes([]);
    setStoryDrawingOpen(false);
    activeStoryDrawStrokeRef.current = null;
    setReshareStory(pendingReshare);
    setReshareScaledDown(true);
    setCaption(pendingReshare.caption || '');
    setStoryText('');
    setStoryCanvasScale(1);
    setStoryCanvasOffset({ x: 0, y: 0 });
    setStoryMediaZoom(1);
    setStoryMediaRotate(0);
    setStoryMediaOffset({ x: 0, y: 0 });
    setStoryTextOffset({ x: 0, y: 0 });
    setStoryTextScale(1);
    setStoryTextRotation(0);
    setStoryMentions([]);
    setStoryFilterId('original');
    setStoryFilterAdjustments(DEFAULT_FILTER_ADJUSTMENTS);
    storyDurationManuallyChosenRef.current = true;
    setUploadDuration(Math.min(120, Math.max(5, pendingReshare.duration_seconds || 60)));
    setStoryDurationOpen(false);
    setShowUploadModal(true);
    onReshareHandled();
  }, [pendingReshare, onReshareHandled]);

  const editorMediaUrl = reshareStory?.media_url || previewStoryUrl;
  const editorIsVideo = reshareStory
    ? reshareStory.media_type === 'video'
    : Boolean(storyFile?.type.startsWith('video'));

  const { fetchStories, fetchStoryArchive } = useStoriesData({
    userId,
    pendingProfileStoryOwnerId,
    pendingStoryId,
    // القصص المحمّلة تُمرَّر ليُفتح عارض صورة الملف الشخصي فوراً من الذاكرة
    // بدل انتظار طلبَي Supabase (القصص ثم صاحب الحساب).
    groupedStories,
    onProfileStoryHandled,
    setGroupedStories,
    setArchiveStories,
    setArchiveLoading,
    setProfileStoryOwnerId,
    setProfilePreviewStories,
    setActiveUserGroup,
    setActiveStoryIndex,
    setProgress,
    setCurrentTimeSec,
  });

  const { handleQuickPublishStory, handleCreateTextStory } = useStoryCreationActions({
    userId,
    currentProfile,
    storyFile,
    reshareStory,
    caption,
    isCloseFriendsOnly,
    uploadDuration,
    storyMediaOffset,
    storyMediaZoom,
    storyMediaRotate,
    timedTexts,
    storyDrawStrokes,
    storyFilterId,
    storyFilterAdjustments,
    storyMentions,
    fetchStories,
    setUploading,
    setUploadProgress,
    setStoryFile,
    setReshareStory,
    setReshareScaledDown,
    setCaption,
    setTimedTexts,
    setStoryDrawStrokes,
    setStoryDrawingOpen,
    activeStoryDrawStrokeRef,
    setStoryMentions,
    setStoryDurationOpen,
    storyDurationManuallyChosenRef,
    setShowUploadModal,
    setStoryText,
    storySound,
    setStorySound,
  });

  const buildStoryTextLayer = (text: string): StoryTextOverlay => ({
    id: editingStoryTextId || `story-text-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    layerOrder: timedTexts.find(layer => layer.id === editingStoryTextId)?.layerOrder
      ?? Math.max(9, ...timedTexts.map((layer, index) => layer.layerOrder ?? index + 10)) + 1,
    type: 'text',
    text,
    startTime: 0,
    endTime: uploadDuration,
    x: Math.min(95, Math.max(5, 50 + (storyTextOffset.x / Math.max(1, window.innerWidth)) * 100)),
    y: Math.min(95, Math.max(5, 50 + (storyTextOffset.y / Math.max(1, window.innerHeight)) * 100)),
    fontFamily: storyFontFamily,
    textColor: storyTextColor,
    textAlign: storyTextAlign,
    textBackground: storyBackgroundPreset.background,
    textAnimation: storyTextAnimation,
    // font-scale: off — بيانات طبقة نص القصة (الحجم يختاره المنشئ ويُحفظ كما هو)
    fontSize: storyTextFontSize,
    scale: storyTextScale,
    rotation: storyTextRotation,
  });

  function finishStoryTextEditing() {
    const text = storyText.trim();
    if (text) {
      const layer = buildStoryTextLayer(text);
      setTimedTexts(previous => editingStoryTextId
        ? previous.map(item => item.id === editingStoryTextId ? layer : item)
        : [...previous, layer]);
    } else if (editingStoryTextId) {
      setTimedTexts(previous => previous.filter(item => item.id !== editingStoryTextId));
    }
    setStoryText('');
    setEditingStoryTextId(null);
    setStoryTextEditorOpen(false);
    showStoryAlignmentGuides(false, false);
  }

  const updateStoryImageSticker = (id: string, update: StoryImageStickerUpdate) => {
    const current = timedTexts.find((layer): layer is StoryImageOverlay => layer.type === 'image' && layer.id === id);
    const hasPosition = update.x !== undefined || update.y !== undefined;
    const position = hasPosition && current
      ? snapStoryLayerPosition(update.x ?? current.x, update.y ?? current.y)
      : null;
    setTimedTexts(previous => previous.map(layer => layer.type === 'image' && layer.id === id
      ? { ...layer, ...update, ...(position || {}) }
      : layer));
  };

  const handleStoryImageStickerDragChange = (id: string, dragging: boolean, overDeleteZone: boolean) => {
    if (dragging) {
      setDraggingStoryStickerId(id);
      setStoryStickerOverDeleteZone(overDeleteZone);
      return;
    }

    showStoryAlignmentGuides(false, false);
    if (overDeleteZone) {
      setTimedTexts(previous => previous.filter(layer => layer.id !== id));
      setActiveStoryStickerId(current => current === id ? null : current);
    }
    setDraggingStoryStickerId(null);
    setStoryStickerOverDeleteZone(false);
  };

  const handleStoryDurationChange = (duration: number) => {
    storyDurationManuallyChosenRef.current = true;
    setUploadDuration(duration);
    setTimedTexts(previous => previous.map(layer => layer.type === 'image'
      ? { ...layer, endTime: duration }
      : layer));
  };

  const openStoryStickerPicker = () => {
    if (storyTextEditorOpen) finishStoryTextEditing();
    setStoryTextEditorOpen(false);
    setStoryFiltersOpen(false);
    setStoryDrawingOpen(false);
    setStoryMoreOpen(false);
    setStoryDurationOpen(false);
    setStoryMusicOpen(false);
    setStoryMentionsOpen(false);
    storyStickerInputRef.current?.click();
  };

  const handleStoryStickerFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('اختر صورة لإضافتها كملصق');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast.error('حجم صورة الملصق يجب ألا يتجاوز 20 ميغابايت');
      return;
    }

    const src = URL.createObjectURL(file);
    localStickerObjectUrlsRef.current.add(src);
    const sticker: StoryImageOverlay = {
      id: `story-sticker-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      layerOrder: Math.max(9, ...timedTexts.map((layer, index) => layer.layerOrder ?? index + 10)) + 1,
      type: 'image',
      src,
      localFile: file,
      shape: 'square',
      startTime: 0,
      endTime: uploadDuration,
      x: 50,
      y: 50,
      scale: 1,
      rotation: 0,
      cropX: 0,
      cropY: 0,
      cropScale: 1,
    };
    setTimedTexts(previous => [...previous, sticker]);
    setActiveStoryStickerId(sticker.id);
  };

  const closeTextOnlyStory = () => {
    stopInstant();
    setShowTextOnlyStoryCanvas(false);
    setStoryTextEditorOpen(false);
    setStoryText('');
    setTimedTexts([]);
    setEditingStoryTextId(null);
    setActiveStoryStickerId(null);
    setDraggingStoryStickerId(null);
    setStoryStickerOverDeleteZone(false);
    setStoryDrawStrokes([]);
    setStoryDrawingOpen(false);
    activeStoryDrawStrokeRef.current = null;
    closeStoryPanels();
  };

  const openTextOnlyStory = () => {
    textCanvasMediaPickerRef.current = false;
    setShowStoryPicker(false);
    setShowUploadModal(false);
    setStoryFile(null);
    setReshareStory(null);
    setReshareScaledDown(false);
    setCaption('');
    setStoryText('');
    setTimedTexts([]);
    setEditingStoryTextId(null);
    setActiveStoryStickerId(null);
    setDraggingStoryStickerId(null);
    setStoryStickerOverDeleteZone(false);
    setStoryTextEditorOpen(false);
    setStoryFontFamily('Cairo');
    setStoryTextColor('#FFFFFF');
    setStoryTextAlign('center');
    setStoryTextAnimation('none');
    setStoryBackgroundIndex(0);
    setStoryTextOffset({ x: 0, y: 0 });
    setStoryTextScale(1);
    setStoryTextFontSize(30);
    setStoryTextRotation(0);
    setStoryAlignmentGuides({ vertical: false, horizontal: false });
    setTextCanvasBackground('#000000');
    setStoryDrawStrokes([]);
    setStoryDrawingOpen(false);
    activeStoryDrawStrokeRef.current = null;
    setStoryFiltersOpen(false);
    setStoryFilterId('original');
    setStoryFilterAdjustments(DEFAULT_FILTER_ADJUSTMENTS);
    setStoryMusicOpen(false);
    setStorySound(null);
    setStoryMentionsOpen(false);
    setStoryMentions([]);
    setCloseFriendsOpen(false);
    setStoryMoreOpen(false);
    setStoryDurationOpen(false);
    setUploadDuration(60);
    setIsCloseFriendsOnly(false);
    storyDurationManuallyChosenRef.current = true;
    setShowTextOnlyStoryCanvas(true);
  };

  const openArchivedStoryForReshare = (story: StoryRow) => {
    setArchiveViewerOpen(false);
    setActiveUserGroup(null);

    const canvasStyle = story.timed_texts.find(
      (layer): layer is StoryCanvasStyleOverlay => layer.type === 'canvas-style',
    );
    const drawing = story.timed_texts.find(
      (layer): layer is StoryDrawingOverlay => layer.type === 'drawing',
    );
    const storyFilter = decodeStoryFilterKey(story.filter_key);
    const duration = Math.min(120, Math.max(5, Number(story.duration_seconds) || 60));

    if (story.media_url && story.media_type !== 'text') {
      const mediaTransform = story.timed_texts.find(
        (layer): layer is StoryMediaTransformOverlay => layer.type === 'media-transform',
      );
      setStoryFile(null);
      setReshareStory(story);
      setReshareScaledDown(true);
      setCaption(story.caption || '');
      setStoryText('');
      setTimedTexts(story.timed_texts.filter(layer => layer.type !== 'drawing' && layer.type !== 'media-transform'));
      setStoryDrawStrokes(drawing?.strokes || []);
      setStoryDrawingOpen(false);
      activeStoryDrawStrokeRef.current = null;
      setStoryMentions([]);
      setStorySound(null);
      setStoryCanvasScale(1);
      setStoryCanvasOffset({ x: 0, y: 0 });
      setStoryMediaOffset({
        x: ((mediaTransform?.x ?? 0) / 100) * window.innerWidth,
        y: ((mediaTransform?.y ?? 0) / 100) * window.innerHeight,
      });
      setStoryMediaZoom(mediaTransform?.scale ?? 1);
      setStoryMediaRotate(mediaTransform?.rotation ?? 0);
      setStoryTextOffset({ x: 0, y: 0 });
      setStoryTextScale(1);
      setStoryTextRotation(0);
      setStoryFilterId(storyFilter.id);
      setStoryFilterAdjustments(storyFilter.adjustments);
      setStoryAlignmentGuides({ vertical: false, horizontal: false });
      setStoryTextEditorOpen(false);
      setStoryDurationOpen(false);
      setIsCloseFriendsOnly(false);
      storyDurationManuallyChosenRef.current = true;
      setUploadDuration(duration);
      closeStoryPanels();
      setShowStoryPicker(false);
      setShowTextOnlyStoryCanvas(false);
      setShowUploadModal(true);
      return;
    }

    const restoredLayers = story.timed_texts.filter(layer => layer.type !== 'drawing' && layer.type !== 'media-transform');
    const hasTextLayer = restoredLayers.some(layer => layer.type === undefined || layer.type === 'text');
    const backgroundIndex = STORY_TEXT_BACKGROUNDS.findIndex(item => item.background === canvasStyle?.textBackground);
    openTextOnlyStory();
    setStoryText(hasTextLayer ? '' : story.caption || '');
    setTimedTexts(restoredLayers);
    setStoryDrawStrokes(drawing?.strokes || []);
    setTextCanvasBackground(canvasStyle?.background || '#000000');
    setStoryFontFamily(canvasStyle?.fontFamily || 'Cairo');
    setStoryTextColor(canvasStyle?.textColor || '#FFFFFF');
    setStoryTextAlign(canvasStyle?.textAlign || 'center');
    setStoryTextAnimation(canvasStyle?.textAnimation || 'none');
    setStoryBackgroundIndex(backgroundIndex >= 0 ? backgroundIndex : 0);
    setStoryFilterId(storyFilter.id);
    setStoryFilterAdjustments(storyFilter.adjustments);
    setStoryDrawStrokes(drawing?.strokes || []);
    setUploadDuration(duration);
  };

  const archivedStoryReshareRef = useRef<(story: StoryRow) => void>(openArchivedStoryForReshare);
  archivedStoryReshareRef.current = openArchivedStoryForReshare;

  useEffect(() => {
    const handleArchivedStoryReshare = (event: Event) => {
      const story = (event as CustomEvent<StoryRow>).detail;
      if (story?.user_id === userId) archivedStoryReshareRef.current(story);
    };
    window.addEventListener('aani:reshare-archived-story', handleArchivedStoryReshare);
    return () => window.removeEventListener('aani:reshare-archived-story', handleArchivedStoryReshare);
  }, [userId]);

  const handlePublishTextOnlyStory = (closeFriends: boolean) => {
    const canvasStyle: StoryCanvasStyle = {
      background: textCanvasBackground || '#000000',
      textBackground: storyBackgroundPreset.background,
      textColor: storyTextColor,
      fontFamily: storyFontFamily,
      textAlign: storyTextAlign,
      textAnimation: storyTextAnimation,
    };
    const draftText = storyText.trim();
    let textLayersToPublish = [...timedTexts];
    if (editingStoryTextId) {
      if (draftText) {
        const updatedLayer = buildStoryTextLayer(draftText);
        const hasEditingLayer = textLayersToPublish.some(layer => layer.id === editingStoryTextId);
        textLayersToPublish = hasEditingLayer
          ? textLayersToPublish.map(layer => layer.id === editingStoryTextId ? updatedLayer : layer)
          : [...textLayersToPublish, updatedLayer];
      } else {
        textLayersToPublish = textLayersToPublish.filter(layer => layer.id !== editingStoryTextId);
      }
    } else if (draftText) {
      textLayersToPublish = [...textLayersToPublish, buildStoryTextLayer(draftText)];
    }

    const orderedLayers = textLayersToPublish.map((layer, index) =>
      layer.type === 'text' || layer.type === undefined || layer.type === 'image' || layer.type === 'drawing'
        ? { ...layer, layerOrder: layer.layerOrder ?? index + 10 }
        : layer,
    );
    void handleCreateTextStory('', canvasStyle, orderedLayers, closeFriends).then(published => {
      if (!published) return;
      setShowTextOnlyStoryCanvas(false);
      setStoryTextEditorOpen(false);
      setStoryText('');
      setEditingStoryTextId(null);
      setActiveStoryStickerId(null);
      setDraggingStoryStickerId(null);
      setStoryStickerOverDeleteZone(false);
    });
  };

  // ترتيب الشريط:
  //   1) صاحب الحساب أولاً ثم الأصدقاء المقربون (والحلقة الخضراء تُعرض في الشريط)،
  //   2) الحسابات ذات القصص غير المشاهدة قبل التي شوهدت قصصها (فالقصص الجديدة
  //      تدخل المقدمة)،
  //   3) الحساب الذي أكمل المستخدم قصصه ينتقل إلى نهاية مجموعته بعد فاصل قصير،
  //   4) الأحدث أولاً داخل نفس المجموعة.
  const orderedStoryUserIds = useMemo(() => {
    const seenIds = new Set(seenStoryIds);
    const demotedIds = new Set(demotedStoryUserIds);
    const newestStoryTime = (stories: StoryRow[]) => Math.max(
      0,
      ...stories.map(story => Date.parse(story.created_at)).filter(Number.isFinite),
    );
    const hasCloseFriendsStory = (stories: StoryRow[]) => stories.some(story => story.is_close_friends);
    const hasUnseenStory = (stories: StoryRow[]) => stories.some(story => !seenIds.has(story.id));

    return Object.keys(groupedStories).sort((firstId, secondId) => {
      if (firstId === userId) return secondId === userId ? 0 : -1;
      if (secondId === userId) return 1;

      const firstClose = hasCloseFriendsStory(groupedStories[firstId]);
      const secondClose = hasCloseFriendsStory(groupedStories[secondId]);
      if (firstClose !== secondClose) return firstClose ? -1 : 1;

      const firstUnseen = hasUnseenStory(groupedStories[firstId]);
      const secondUnseen = hasUnseenStory(groupedStories[secondId]);
      if (firstUnseen !== secondUnseen) return firstUnseen ? -1 : 1;

      const firstDemoted = demotedIds.has(firstId);
      const secondDemoted = demotedIds.has(secondId);
      if (firstDemoted !== secondDemoted) return firstDemoted ? 1 : -1;

      const newestDifference = newestStoryTime(groupedStories[secondId]) - newestStoryTime(groupedStories[firstId]);
      return newestDifference || firstId.localeCompare(secondId, 'ar');
    });
  }, [demotedStoryUserIds, groupedStories, seenStoryIds, userId]);

  // قصص حساب واحد كما تُعرض في العارض: النشطة فقط، الأقدم إلى الأحدث.
  const storiesForOwner = useCallback((ownerId: string): StoryRow[] => {
    const now = Date.now();
    const notExpired = (story: StoryRow) => !story.expires_at || Date.parse(story.expires_at) > now;
    const source = ownerId === profileStoryOwnerId ? profilePreviewStories : (groupedStories[ownerId] ?? []);
    return sortStoriesOldestFirst(source.filter(notExpired));
  }, [groupedStories, profilePreviewStories, profileStoryOwnerId]);

  // ترتيب التنقل أثناء جلسة العرض: لقطة لحظة الفتح، وإلا ترتيب الشريط الحالي.
  const navigationUserIds = () => {
    const snapshot = viewerOrderRef.current;
    return snapshot && snapshot.length > 0 ? snapshot : orderedStoryUserIds;
  };

  // فهرس أول قصة غير مشاهدة لحساب: بداية العرض عند فتحه أو الانتقال إليه.
  const startIndexForOwner = (ownerId: string) => (
    firstUnseenStoryIndex(storiesForOwner(ownerId), new Set(seenStoryIds))
  );

  const activeStories = useMemo(() => {
    // الأرشيف يعرض القصص المنتهية وفق نظامه الحالي — لا يُلمس هنا
    if (archiveViewerOpen) return archiveStories;
    // فلتر انتهاء صارم على مستوى العرض أيضاً، وترتيب الأقدم إلى الأحدث،
    // ويشمل ذلك قصص صاحب الحساب نفسه.
    if (!activeUserGroup) return [];
    return storiesForOwner(activeUserGroup);
  }, [activeUserGroup, archiveStories, archiveViewerOpen, storiesForOwner]);

  // عند إغلاق العارض تُهمَل لقطة الترتيب ليُعاد التقاطها عند الفتح التالي.
  useEffect(() => {
    if (!activeUserGroup) viewerOrderRef.current = null;
  }, [activeUserGroup]);

  const currentStory = activeStories[activeStoryIndex] || null;
  currentStoryRef.current = currentStory;
  const isStoryOwner = Boolean(currentStory && currentStory.user_id === userId);

  // زر حذف الستوري الإداري: يظهر فقط بعد تحقق خادمي ناجح من admin.content.moderate،
  // ولا يظهر لصاحب القصة ولا عند فشل التحقق/عدم توفر الاتصال (fail-closed).
  useEffect(() => {
    if (!currentStory || isStoryOwner || !userId) {
      setCanAdminDeleteStory(false);
      return undefined;
    }
    let active = true;
    setCanAdminDeleteStory(false);
    void hasPermissionServer('admin.content.moderate')
      .then((allowed) => {
        if (active) setCanAdminDeleteStory(allowed === true);
      })
      .catch(() => {
        if (active) setCanAdminDeleteStory(false);
      });
    return () => {
      active = false;
    };
  }, [currentStory?.id, currentStory?.user_id, isStoryOwner, userId]);
  const storedStoryDuration = Number(currentStory?.duration_seconds);
  // المدة الافتراضية للقصة الجديدة 60 ثانية؛ القصص المحفوظة بمدة تبقى كما هي.
  const storyDisplayDuration = Number.isFinite(storedStoryDuration) && storedStoryDuration > 0
    ? Math.min(120, Math.max(5, storedStoryDuration))
    : 60;
  const currentVideoDuration = currentStory && videoDurationForStory?.storyId === currentStory.id
    ? videoDurationForStory?.durationSeconds ?? 60
    : null;
  const currentStoryFilter = decodeStoryFilterKey(currentStory?.filter_key ?? undefined);
  // صاحب القصة الأصلية لقصص إعادة المشاركة: يُجلب مرة واحدة لكل معرّف أصل
  // ويُحفظ في كاش، فلا يختفي (ولا تُفقد صورته) عند كل تحديث لبيانات القصص.
  const originalAuthorCacheRef = useRef<Map<string, StoryAuthor | null>>(new Map());
  const currentOriginalStoryId = currentStory?.original_story_id ?? null;
  useEffect(() => {
    if (!currentOriginalStoryId || !supabaseConfigured) {
      setOriginalStoryAuthor(null);
      return;
    }

    const cached = originalAuthorCacheRef.current.get(currentOriginalStoryId);
    if (cached !== undefined) {
      setOriginalStoryAuthor(cached);
      return;
    }

    let active = true;
    void (async () => {
      const author = await fetchOriginalStoryAuthor(currentOriginalStoryId);
      if (!active) return;
      originalAuthorCacheRef.current.set(currentOriginalStoryId, author);
      setOriginalStoryAuthor(author);
    })();

    return () => {
      active = false;
    };
  }, [currentOriginalStoryId]);
  const currentStoryFilterOverlay = getStoryFilterOverlay(currentStoryFilter.id);
  const { loadStoryViewerEntries } = useStoryViewerData({
    userId,
    currentStory,
    storyViewsRequestRef,
    setStoryViewers,
    setStoryViewsCount,
  });
  const {
    handleOpenStoryViews,
    handleCloseStoryViews,
    handleOpenViewerReport,
    handleSubmitViewerReport,
    handleReportStory,
    handleBlockStoryViewer,
    handleHideStoryFromViewer,
    handleToggleStoryViewerFollow,
    handleToggleLike,
    handleSendReply,
  } = useStoryViewerActions({
    userId,
    currentStory,
    isStoryOwner,
    isPaused,
    storyViewsOpen,
    storyViewers,
    viewerActionBusyId,
    viewerReportTarget,
    viewerReportCategory,
    viewerReportDetails,
    viewerReportBusy,
    isLiked,
    isLikeSaving,
    isSendingReply,
    replyText,
    storyViewsWasPausedRef,
    storyVideoRef,
    storyVideoWasPlayingRef,
    storyViewsRequestRef,
    storyViewsChannelRef,
    loadStoryViewerEntries,
    setStoryViewsOpen,
    setStoryViewsLoading,
    setStoryViewsError,
    setStoryViewsCount,
    setStoryViewers,
    setViewerActionBusyId,
    setViewerReportTarget,
    setViewerReportCategory,
    setViewerReportDetails,
    setViewerReportBusy,
    setViewerRowMenuOpen,
    setIsPaused,
    setIsLiked,
    setIsLikeSaving,
    setIsSendingReply,
    setReplyText,
    setShowMenu,
  });

  useEffect(() => {
    setReplyText('');
    setReplyFocused(false);
    setReplyKeyboardInset(0);
    setStoryViewsOpen(false);
    setStoryViewsLoading(false);
    setStoryViewsError(false);
    setStoryViewsCount(0);
    setStoryViewers([]);
    setViewerReportTarget(null);
    setViewerRowMenuOpen(false);
    setIsPaused(false);
    if (progressStoryIdRef.current !== currentStory?.id) {
      progressStoryIdRef.current = currentStory?.id ?? null;
      progressRef.current = 0;
      setProgress(0);
      setCurrentTimeSec(0);
    }
    autoAdvancedStoryIdRef.current = null;
    storyViewsWasPausedRef.current = false;
    storyViewsRequestRef.current += 1;

    return () => {
      storyViewsRequestRef.current += 1;
      if (storyViewsChannelRef.current) {
        void supabase.removeChannel(storyViewsChannelRef.current);
        storyViewsChannelRef.current = null;
      }
    };
  }, [currentStory?.id]);

  useEffect(() => {
    const expireStoredPreviews = () => {
      try {
        const prefix = 'aani:story-viewer-preview:';
        let index = 0;
        while (index < localStorage.length) {
          const key = localStorage.key(index);
          if (!key || !key.startsWith(prefix)) {
            index += 1;
            continue;
          }

          let session: Partial<StoryViewerPreviewSession> | null = null;
          try {
            session = JSON.parse(localStorage.getItem(key) || 'null') as Partial<StoryViewerPreviewSession> | null;
          } catch {
            localStorage.removeItem(key);
            continue;
          }
          if (!session) {
            localStorage.removeItem(key);
            continue;
          }
          // Partial قد تحمل undefined؛ نُثبّت القيم الرقمية قبل التحقق منها
          const expiresAt = typeof session.expiresAt === 'number' ? session.expiresAt : NaN;
          const createdAt = typeof session.createdAt === 'number' ? session.createdAt : NaN;
          if (!Number.isFinite(expiresAt) || !Number.isFinite(createdAt)) {
            localStorage.removeItem(key);
            continue;
          }
          if (expiresAt <= Date.now() && !session.expired) {
            localStorage.setItem(key, JSON.stringify({
              profileIds: [],
              createdAt,
              expiresAt,
              expired: true,
            } satisfies StoryViewerPreviewSession));
          }
          index += 1;
        }
      } catch {
        /* التخزين المحلي غير متاح */
      }
    };

    expireStoredPreviews();
    const timer = window.setInterval(expireStoredPreviews, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!currentStory || isStoryOwner || !supabaseConfigured) {
      setIsLiked(false);
      return;
    }

    let active = true;
    void Promise.resolve(
      supabase
        .from('story_likes')
        .select('id')
        .eq('story_id', currentStory.id)
        .eq('user_id', userId)
        .maybeSingle(),
    )
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          console.error('[story likes] تعذر تحميل حالة الإعجاب:', error);
          return;
        }
        setIsLiked(Boolean(data));
      })
      .catch(error => {
        if (active) console.error('[story likes] تعذر تحميل حالة الإعجاب:', error);
      });

    return () => {
      active = false;
    };
  }, [currentStory?.id, isStoryOwner, userId]);

  // تسجيل المشاهدة يحدث فور نجاح فحص الصلاحية فقط: لا يُسجَّل شيء إذا فشل الفحص
  // أو أعاد أن القصة غير متاحة، ولا ينتظر لايكاً أو رداً أو اكتمال العرض.
  useEffect(() => {
    if (!currentStory || archiveViewerOpen || isStoryOwner || !userId || !supabaseConfigured) return;

    let active = true;
    const storyId = currentStory.id;
    void Promise.resolve(
      supabase.rpc('aani_can_view_story', {
        p_story_id: storyId,
        p_viewer_id: userId,
      }),
    )
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          // تحقق من أن المستخدم ما زال على نفس القصة قبل الإغلاق.
          if (currentStoryRef.current?.id !== storyId) return;
          setArchiveViewerOpen(false);
          setActiveUserGroup(null);
          return;
        }
        if (data === false) {
          if (currentStoryRef.current?.id === storyId) handleNextStory();
          return;
        }
        // القصة مسموحة: تُسجَّل المشاهدة الآن، مرة واحدة لكل قصة في الجلسة.
        if (currentStoryRef.current?.id === storyId) recordStoryOpenView(storyId);
      })
      .catch(() => {
        if (!active || currentStoryRef.current?.id !== storyId) return;
        setArchiveViewerOpen(false);
        setActiveUserGroup(null);
      });

    return () => {
      active = false;
    };
  }, [archiveViewerOpen, currentStory?.id, isStoryOwner, recordStoryOpenView, userId]);

  useEffect(() => {
    if (!replyFocused || isStoryOwner) {
      setReplyKeyboardInset(0);
      return;
    }

    const viewport = window.visualViewport;
    if (!viewport) return;

    const updateInset = () => {
      setReplyKeyboardInset(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop));
    };

    updateInset();
    viewport.addEventListener('resize', updateInset);
    viewport.addEventListener('scroll', updateInset);
    return () => {
      viewport.removeEventListener('resize', updateInset);
      viewport.removeEventListener('scroll', updateInset);
    };
  }, [replyFocused, isStoryOwner]);

  // أي قصة جديدة تبدأ غير جاهزة حتى يظهر وسيطها، فلا يعمل مؤقتها على شاشة سوداء.
  useEffect(() => {
    setMediaReadyStoryId(null);
  }, [currentStory?.id]);

  const handleStoryMediaReady = useCallback((storyId: string) => {
    if (currentStoryRef.current?.id !== storyId) return;
    setMediaReadyStoryId(storyId);
  }, []);

  // شبكة أمان ضد الشاشة المتجمدة: قصة بوسيط لم يصرّح بالجاهزية (فشل توقيع رابط
  // خاص، أو خطأ تحميل صامت) لا تترك العارض مفتوحاً بلا مؤقت — يبدأ مؤقتها بعد
  // مهلة قصيرة، ويُسجَّل السبب في السجل بدل إخفائه.
  useEffect(() => {
    if (!currentStory?.media_url || mediaReadyStoryId === currentStory.id) return undefined;
    const storyId = currentStory.id;
    const watchdog = window.setTimeout(() => {
      if (currentStoryRef.current?.id !== storyId) return;
      console.warn('[stories] لم يصبح وسيط القصة جاهزاً خلال المهلة، يبدأ المؤقت:', storyId);
      setMediaReadyStoryId(storyId);
    }, 8000);
    return () => window.clearTimeout(watchdog);
  }, [currentStory?.id, currentStory?.media_url, mediaReadyStoryId]);

  useEffect(() => {
    if (!currentStory || isPaused || storyViewsOpen) return;

    const storyId = currentStory.id;
    // المؤقت لا يبدأ قبل ظهور وسيط القصة فعلياً (صورة محمّلة أو فيديو جاهز).
    // القصص النصية بلا وسيط تبدأ فوراً كما كانت.
    if (currentStory.media_url && mediaReadyStoryId !== storyId) return;
    if (currentStory.media_type === 'video' && currentStory.media_url) {
      const video = storyVideoRef.current;
      const videoDuration = currentVideoDuration;
      // التوقيت الطبيعي مشروط بفيديو قابل للتشغيل فعلاً: عنصر موجود، ومدة
      // صالحة من بياناته الوصفية، وreadyState كافٍ. ما دون ذلك لا يُعتبر
      // فيديو يعمل — وإلا بقي المؤقت منتظراً إلى الأبد.
      const canTimeVideo = Boolean(video)
        && (video?.readyState ?? 0) >= 1
        && typeof videoDuration === 'number'
        && Number.isFinite(videoDuration)
        && videoDuration > 0;
      if (video && canTimeVideo && typeof videoDuration === 'number') {
        const remainingMs = Math.max(0, (videoDuration - video.currentTime) * 1000);
        const videoEndFallback = window.setTimeout(() => {
          if (currentStoryRef.current?.id !== storyId) return;
          if (storyVideoRef.current?.ended) autoAdvanceStoryRef.current(storyId);
        }, remainingMs);
        // شبكة أمان أخيرة: فيديو بدأ ثم توقف عن التقدم (رفض تشغيل/تجمد) لا
        // يُبقي العارض مفتوحاً — انتقال بعد المدة المتبقية + 3 ثوانٍ، مرة واحدة
        // فقط: autoAdvanceStoryRef يمنع التكرار، وفحص القصة يمنع انتقال قصة قديمة.
        const videoStallFallback = window.setTimeout(() => {
          if (currentStoryRef.current?.id !== storyId) return;
          autoAdvanceStoryRef.current(storyId);
        }, remainingMs + 3000);
        return () => {
          window.clearTimeout(videoEndFallback);
          window.clearTimeout(videoStallFallback);
        };
      }

      // فيديو فشل تحميله أو لم تصل بياناته الوصفية: لا يُعطى توقيت الفيديو
      // الطبيعي ولا يُعدّ مشغّلاً، بل مهلة احتياطية قصيرة ثم الانتقال — فلا
      // يبقى العارض معلّقاً على شاشة بلا تقدم، ويُسجَّل السبب بدل إخفائه.
      console.warn('[stories] فيديو القصة غير قابل للتشغيل، مسار احتياطي قصير:', storyId, {
        hasElement: Boolean(video),
        readyState: video?.readyState ?? null,
        duration: videoDuration ?? null,
      });
      const failedVideoFallback = window.setTimeout(() => {
        if (currentStoryRef.current?.id !== storyId) return;
        autoAdvanceStoryRef.current(storyId);
      }, 4000);
      return () => window.clearTimeout(failedVideoFallback);
    }

    const durationMs = storyDisplayDuration * 1000;
    const elapsedMs = Math.min(durationMs, Math.max(0, (progressRef.current / 100) * durationMs));
    const startedAt = Date.now() - elapsedMs;
    const updateProgress = () => {
      if (currentStoryRef.current?.id !== storyId) return;
      const elapsed = Math.min(durationMs, Math.max(0, Date.now() - startedAt));
      const nextProgress = Math.min(100, (elapsed / durationMs) * 100);
      progressRef.current = nextProgress;
      setProgress(nextProgress);
      setCurrentTimeSec(elapsed / 1000);
    };

    updateProgress();
    const progressInterval = window.setInterval(updateProgress, 50);
    const storyTimeout = window.setTimeout(() => {
      if (currentStoryRef.current?.id !== storyId) return;
      progressRef.current = 100;
      setProgress(100);
      setCurrentTimeSec(storyDisplayDuration);
      autoAdvanceStoryRef.current(storyId);
    }, Math.max(0, durationMs - elapsedMs));

    return () => {
      window.clearInterval(progressInterval);
      window.clearTimeout(storyTimeout);
    };
  }, [activeStoryIndex, activeUserGroup, archiveViewerOpen, currentStory?.id, currentStory?.media_type, currentStory?.media_url, currentVideoDuration, isPaused, mediaReadyStoryId, storyDisplayDuration, storyViewsOpen]);

  // تشغيل صوت القصة المختار تزامناً مع عرضها وإيقافه عند الانتقال للقصة التالية أو الإغلاق
  // + كتم صوت الفيديو الأصلي عند وجود صوت مختار وإعادته طبيعياً عند غيابه
  const storySoundUrl = currentStory?.sound?.source_video_url ?? null;
  useEffect(() => {
    if (!currentStory) {
      stopInstant();
      return undefined;
    }
    const video = storyVideoRef.current;
    if (video) video.muted = Boolean(storySoundUrl);
    if (!storySoundUrl) return undefined;
    const trim = currentStory.sound_trim_start != null && currentStory.sound_trim_end != null
      && currentStory.sound_trim_end > currentStory.sound_trim_start
      ? { start: currentStory.sound_trim_start, end: currentStory.sound_trim_end }
      : null;
    // الصوت المختار رابط ImageKit/تخزين: يُوقَّع قبل التشغيل، وفشل التوقيع يعني
    // بقاء القصة صامتة بدل طلب الرابط العام. إن فشل تحميل الرابط فعلاً (لا رفض
    // autoplay) يُجدَّد التوقيع ويُعاد التشغيل مرة واحدة فقط بنفس المشغّل الموحّد.
    let active = true;
    let retriedSound = false;
    const playResolvedSound = (signedUrl: string, allowRetry: boolean) => {
      playInstant(signedUrl, {
        trim,
        loop: true,
        onError: (error?: unknown) => {
          if (!active || !allowRetry || retriedSound) return;
          // رفض سياسة التشغيل التلقائي ليس فشلاً في رابط الصوت.
          if (isInstantAutoplayRejection(error)) return;
          retriedSound = true;
          forgetMediaFailure(storySoundUrl);
          void resolveMediaUrl(storySoundUrl).then(retryUrl => {
            if (!active || !retryUrl) return;
            playResolvedSound(retryUrl, false);
          });
        },
      });
    };
    void resolveMediaUrl(storySoundUrl).then(signedUrl => {
      if (!active || !signedUrl) return;
      playResolvedSound(signedUrl, true);
    });
    return () => {
      active = false;
      stopInstant();
    };
  }, [currentStory, storySoundUrl]);
  // الإيقاف المؤقت للمشاهد (ضغط مطول/لوحات مفتوحة) يوقف الصوت المختار مؤقتاً ثم يستأنفه
  useEffect(() => {
    if (!storySoundUrl) return;
    if (isPaused) pauseInstant();
    else void resumeInstant();
  }, [isPaused, storySoundUrl]);

  /**
   * بعد إكمال قصص حساب، ينتقل إلى نهاية مجموعته في الشريط بعد فاصل قصير
   * (ACCOUNT_ROTATION_DELAY_MS) فلا يعود إلى المقدمة فوراً في التدوير.
   */
  const demoteAccountAfterCompletion = useCallback((ownerId: string | null) => {
    if (!ownerId || ownerId === userId) return;
    if (demotionTimersRef.current.has(ownerId)) return;

    const timer = window.setTimeout(() => {
      demotionTimersRef.current.delete(ownerId);
      setDemotedStoryUserIds(previous => (
        previous.includes(ownerId) ? previous : [...previous, ownerId]
      ));
    }, ACCOUNT_ROTATION_DELAY_MS);
    demotionTimersRef.current.set(ownerId, timer);
  }, [userId]);

  const handleNextStory = () => {
    if (archiveViewerOpen) {
      if (activeStoryIndex < activeStories.length - 1) {
        setActiveStoryIndex(index => index + 1);
        setProgress(0);
        setCurrentTimeSec(0);
      } else {
        setArchiveViewerOpen(false);
        setActiveUserGroup(null);
      }
      return;
    }

    if (activeStoryIndex < activeStories.length - 1) {
      setActiveStoryIndex(prev => prev + 1);
      setProgress(0);
      setCurrentTimeSec(0);
    } else {
      // اكتملت قصص هذا الحساب: ينتقل إلى نهاية مجموعته بعد فاصل قصير.
      if (activeStories.length > 0) demoteAccountAfterCompletion(activeUserGroup);
      const userIds = navigationUserIds();
      const currentIdx = userIds.indexOf(activeUserGroup || '');
      if (currentIdx !== -1 && currentIdx < userIds.length - 1) {
        const nextUser = userIds[currentIdx + 1];
        setActiveUserGroup(nextUser);
        // يبدأ الحساب التالي من أقدم قصة غير مشاهدة لديه.
        setActiveStoryIndex(startIndexForOwner(nextUser));
        setProgress(0);
        setCurrentTimeSec(0);
      } else {
        setActiveUserGroup(null);
      }
    }
  };

  autoAdvanceStoryRef.current = (storyId: string) => {
    if (currentStoryRef.current?.id !== storyId || autoAdvancedStoryIdRef.current === storyId) return;
    autoAdvancedStoryIdRef.current = storyId;
    // اكتمل عرض القصة (نهاية مدة الصورة أو الفيديو) — المشاهدة سُجّلت عند ظهورها.
    handleNextStory();
  };

  const handleStoryVideoMetadata = (storyId: string, durationSeconds: number) => {
    if (currentStoryRef.current?.id !== storyId || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return;
    setVideoDurationForStory({ storyId, durationSeconds });
    progressRef.current = 0;
    setProgress(0);
    setCurrentTimeSec(0);
  };

  const handleStoryVideoTimeUpdate = (storyId: string, currentTimeSeconds: number, durationSeconds: number) => {
    if (currentStoryRef.current?.id !== storyId || !Number.isFinite(currentTimeSeconds)) return;
    const storedDuration = videoDurationForStory?.storyId === storyId
      ? videoDurationForStory?.durationSeconds
      : undefined;
    const duration = storedDuration !== undefined && Number.isFinite(storedDuration) && storedDuration > 0
      ? storedDuration
      : Number.isFinite(durationSeconds) && durationSeconds > 0
        ? durationSeconds
        : 60;
    const elapsed = Math.min(duration, Math.max(0, currentTimeSeconds));
    const nextProgress = Math.min(100, (elapsed / duration) * 100);
    progressRef.current = nextProgress;
    setProgress(nextProgress);
    setCurrentTimeSec(elapsed);
  };

  const handleStoryVideoEnded = (storyId: string) => {
    autoAdvanceStoryRef.current(storyId);
  };

  const handlePrevStory = () => {
    if (archiveViewerOpen) {
      if (activeStoryIndex > 0) {
        setActiveStoryIndex(index => index - 1);
        setProgress(0);
        setCurrentTimeSec(0);
      }
      return;
    }

    if (activeStoryIndex > 0) {
      setActiveStoryIndex(prev => prev - 1);
      setProgress(0);
      setCurrentTimeSec(0);
    } else {
      const userIds = navigationUserIds();
      const currentIdx = userIds.indexOf(activeUserGroup || '');
      if (currentIdx > 0) {
        const prevUser = userIds[currentIdx - 1];
        setActiveUserGroup(prevUser);
        // آخر قصة في ترتيب الشخص السابق (الأقدم إلى الأحدث).
        setActiveStoryIndex(Math.max(0, storiesForOwner(prevUser).length - 1));
        setProgress(0);
        setCurrentTimeSec(0);
      }
    }
  };

  // ===== التنقل بالسحب الأفقي بين مجموعات المستخدمين =====
  // يستخدم لقطة ترتيب جلسة العرض (navigationUserIds) فلا تتحرك الحسابات
  // ولا تتكرر أو تُفقد أثناء التدوير، ويبدأ كل حساب من أقدم قصة غير مشاهدة.
  const goToPreviousUserStart = () => {
    if (archiveViewerOpen) return;
    const userIds = navigationUserIds();
    const currentIdx = userIds.indexOf(activeUserGroup || '');
    // لا يوجد شخص سابق: لا تنفيذ انتقال
    if (currentIdx <= 0) return;
    const previousUser = userIds[currentIdx - 1];
    if (storiesForOwner(previousUser).length === 0) return;
    setActiveUserGroup(previousUser);
    setActiveStoryIndex(startIndexForOwner(previousUser));
    setProgress(0);
    setCurrentTimeSec(0);
  };

  const goToNextUserStart = () => {
    if (archiveViewerOpen) return;
    const userIds = navigationUserIds();
    const currentIdx = userIds.indexOf(activeUserGroup || '');
    if (currentIdx === -1) return;
    const nextUser = userIds[currentIdx + 1];
    if (!nextUser) {
      // لا يوجد شخص تالٍ: إغلاق العارض (الإغلاق/التخطي لا يسجّل مشاهدة).
      setArchiveViewerOpen(false);
      setActiveUserGroup(null);
      return;
    }
    setActiveUserGroup(nextUser);
    // بداية قصص الشخص التالي: أقدم قصة غير مشاهدة.
    setActiveStoryIndex(startIndexForOwner(nextUser));
    setProgress(0);
    setCurrentTimeSec(0);
  };
  // أحدث دالة انتقال للمجموعة التالية: تُحفظ في مرجع ليُستدعى الانتقال
  // المؤجَّل بعد إغلاق إعلان القصص بلا مرجع قديم من إعادة الرسم.
  advanceAfterStoryAdRef.current = goToNextUserStart;

  const handleDeleteStory = async () => {
    if (!supabaseConfigured || !currentStory) return;
    const isOwner = currentStory.user_id === userId;
    const isAdminDelete = !isOwner && canAdminDeleteStory;
    if (!isOwner && !isAdminDelete) return;
    if (!confirm('هل أنت متأكد من رغبتك في حذف هذه الستوري؟')) return;
    if (isAdminDelete) {
      const result = await adminDeleteStory({ storyId: currentStory.id });
      if (!result.ok || result.data?.ok !== true) {
        alert(result.ok ? (result.data?.error || 'delete_failed') : result.error);
        return;
      }
    } else {
      // حذف الصف فقط: Trigger جدول media_deletion_jobs يسجّل رابط الوسائط
      // وWorker الخادم يحذف ملف ImageKit بعد فحص المراجع الحية.
      const { error } = await supabase
        .from('stories')
        .delete()
        .eq('id', currentStory.id)
        .eq('user_id', userId);
      if (error) {
        alert(error.message);
        return;
      }
    }
    setShowMenu(false);
    if (archiveViewerOpen) {
      const archiveIndex = archiveStories.findIndex(story => story.id === currentStory.id);
      const remainingStories = archiveStories.filter(story => story.id !== currentStory.id);
      setArchiveStories(remainingStories);
      if (remainingStories.length === 0) {
        setArchiveViewerOpen(false);
        setActiveUserGroup(null);
      } else {
        setActiveStoryIndex(Math.min(Math.max(0, archiveIndex), remainingStories.length - 1));
        setProgress(0);
        setCurrentTimeSec(0);
      }
      return;
    }
    await fetchStories();
    handleNextStory();
  };

  const redrawStoryDrawingCanvas = useCallback(() => {
    const canvas = storyDrawingCanvasRef.current;
    if (!canvas) return;

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;

    const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(width * pixelRatio);
    const pixelHeight = Math.round(height * pixelRatio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }

    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, width, height);

    const strokes = activeStoryDrawStrokeRef.current
      ? [...storyDrawStrokes, activeStoryDrawStrokeRef.current]
      : storyDrawStrokes;
    strokes.forEach(stroke => drawStoryStroke(context, stroke, width, height));
  }, [storyDrawStrokes]);

  useEffect(() => {
    if ((!showUploadModal && !showTextOnlyStoryCanvas) || (showUploadModal && !editorMediaUrl)) return;
    const canvas = storyDrawingCanvasRef.current;
    if (!canvas) return;

    redrawStoryDrawingCanvas();
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(redrawStoryDrawingCanvas);
    observer?.observe(canvas);
    window.addEventListener('resize', redrawStoryDrawingCanvas);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', redrawStoryDrawingCanvas);
    };
  }, [editorMediaUrl, redrawStoryDrawingCanvas, showTextOnlyStoryCanvas, showUploadModal]);

  const handleStoryDrawPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!storyDrawingOpen) return;
    event.preventDefault();
    event.stopPropagation();
    const canvas = event.currentTarget;
    const point = getStoryDrawPoint(canvas, event.clientX, event.clientY);
    const stroke: StoryDrawStroke = {
      id: `draw-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      color: storyDrawColor,
      size: storyDrawSize,
      points: [point],
      tool: storyDrawingTool,
    };
    activeStoryDrawStrokeRef.current = stroke;
    canvas.setPointerCapture(event.pointerId);
    redrawStoryDrawingCanvas();
  };

  const handleStoryDrawPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const stroke = activeStoryDrawStrokeRef.current;
    if (!storyDrawingOpen || !stroke) return;
    event.preventDefault();
    event.stopPropagation();

    const canvas = event.currentTarget;
    stroke.points.push(getStoryDrawPoint(canvas, event.clientX, event.clientY));
    redrawStoryDrawingCanvas();
  };

  const handleStoryDrawPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const stroke = activeStoryDrawStrokeRef.current;
    if (!stroke) return;
    event.preventDefault();
    event.stopPropagation();
    activeStoryDrawStrokeRef.current = null;
    setStoryDrawStrokes(previous => [...previous, { ...stroke, points: [...stroke.points] }]);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const undoStoryDrawStroke = () => {
    if (activeStoryDrawStrokeRef.current) activeStoryDrawStrokeRef.current = null;
    setStoryDrawStrokes(previous => previous.slice(0, -1));
  };

  const handleStoryFilesSelected = (files: File[]) => {
    if (!files.length) return;

    if (textCanvasMediaPickerRef.current) {
      textCanvasMediaPickerRef.current = false;
      setShowTextOnlyStoryCanvas(false);
      setStoryTextEditorOpen(false);
      setStoryText('');
      setCaption('');
      setStoryDrawStrokes([]);
      setStoryMentions([]);
    }
    setTimedTexts([]);
    setEditingStoryTextId(null);

    if (files.length > 1) {
      toast.info('سيُستخدم أول وسيط مختار لنشر القصة');
    }

    if (previewStoryUrlRef.current) {
      URL.revokeObjectURL(previewStoryUrlRef.current.url);
    }
    const previewUrl = URL.createObjectURL(files[0]);
    previewStoryUrlRef.current = { file: files[0], url: previewUrl };
    setPreviewStoryUrl(previewUrl);
    setStoryFile(files[0]);
    setStoryCanvasScale(1);
    setStoryCanvasOffset({ x: 0, y: 0 });
    setStoryMediaZoom(1);
    setStoryMediaRotate(0);
    setStoryMediaOffset({ x: 0, y: 0 });
    setStoryAlignmentGuides({ vertical: false, horizontal: false });
    setStoryDrawStrokes([]);
    setStoryDrawingOpen(false);
    activeStoryDrawStrokeRef.current = null;
    setReshareStory(null);
    setReshareScaledDown(false);
    storyDurationManuallyChosenRef.current = false;
    setUploadDuration(60);
    setStoryDurationOpen(false);
    setShowStoryPicker(false);
    setShowUploadModal(true);
  };

  return (
    <div className="contents" dir="rtl">
      <input
        ref={storyStickerInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="اختيار صورة كملصق للقصة"
        onChange={handleStoryStickerFileChange}
      />
      <input
        ref={storyFileInputRef}
        type="file"
        accept="image/*,video/*"
        className="sr-only"
        aria-label="اختيار صورة أو فيديو للقصة"
        onChange={event => {
          const files = Array.from(event.currentTarget.files || []);
          event.currentTarget.value = '';
          handleStoryFilesSelected(files);
        }}
      />
      {stripHost && createPortal(
        <StoriesStrip
        userId={userId}
        currentProfile={currentProfile}
        groupedStories={groupedStories}
        seenStoryIds={seenStoryIds}
        orderedUserIds={orderedStoryUserIds}
        uploading={uploading}
        uploadProgress={uploadProgress}
        onOpenMyStories={() => {
          setArchiveViewerOpen(false);
          // تُلتقط لقطة الترتيب الآن كي لا تتغير بين الحسابات أثناء التدوير.
          viewerOrderRef.current = orderedStoryUserIds;
          setActiveUserGroup(userId);
          setActiveStoryIndex(startIndexForOwner(userId));
          setProgress(0);
        }}
        onOpenPicker={() => {
          setArchiveViewerOpen(false);
          storyFileInputRef.current?.click();
        }}
        onOpenStoryGroup={authorId => {
          setArchiveViewerOpen(false);
          viewerOrderRef.current = orderedStoryUserIds;
          setActiveUserGroup(authorId);
          setActiveStoryIndex(startIndexForOwner(authorId));
          setProgress(0);
          setCurrentTimeSec(0);
        }}
        />,
        stripHost,
      )}

      {createPortal(
        <>
          <StoryComposerSheet
        open={showStoryPicker}
        autoOpenGallery={!skipStoryGalleryAutoOpenRef.current}
        onClose={() => {
          setShowStoryPicker(false);
          if (textCanvasMediaPickerRef.current) {
            textCanvasMediaPickerRef.current = false;
            setShowTextOnlyStoryCanvas(true);
          }
        }}
        archive={archiveStories}
        archiveLoading={archiveLoading}
        onOpenArchive={() => { void fetchStoryArchive(); }}
        onOpenArchivedStory={story => {
          setShowStoryPicker(false);
          setArchiveViewerOpen(true);
          setActiveUserGroup(userId);
          setActiveStoryIndex(Math.max(0, archiveStories.findIndex(item => item.id === story.id)));
          setProgress(0);
          setCurrentTimeSec(0);
        }}
        onTextMode={openTextOnlyStory}
        onFilesSelected={handleStoryFilesSelected}
      />

      {showTextOnlyStoryCanvas && (
        <TextOnlyStoryCanvas
          userId={userId}
          currentProfile={currentProfile}
          storyText={storyText}
          textLayers={timedTexts}
          onUpdateImageSticker={updateStoryImageSticker}
          onActivateImageSticker={setActiveStoryStickerId}
          draggingStoryStickerId={draggingStoryStickerId}
          storyStickerOverDeleteZone={storyStickerOverDeleteZone}
          onStoryStickerDragChange={handleStoryImageStickerDragChange}
          onCanvasTap={handleStoryCanvasTap}
          onClose={closeTextOnlyStory}
          fontFamily={storyFontFamily}
          textColor={storyTextColor}
          textAlign={storyTextAlign}
          textAnimation={storyTextAnimation}
          textBackgroundPreset={storyBackgroundPreset}
          canvasBackground={textCanvasBackground}
          storyTextOffset={storyTextOffset}
          storyTextScale={storyTextScale}
          storyTextFontSize={storyTextFontSize}
          storyTextRotation={storyTextRotation}
          storyAlignmentGuides={storyAlignmentGuides}
          editorOpen={storyTextEditorOpen}
          keyboardInset={storyKeyboardInset}
          animationTick={storyAnimationTick}
          previewClassName={storyPreviewClassName}
          editorPreviewMode={storyEditorPreviewMode}
          textAreaRef={storyTextAreaRef}
          storyToolsRef={storyToolsRef}
          storyDrawingCanvasRef={storyDrawingCanvasRef}
          storyMoreOpen={storyMoreOpen}
          storyDurationOpen={storyDurationOpen}
          extraTools={storyExtraTools}
          uploadDuration={uploadDuration}
          storyFiltersOpen={storyFiltersOpen}
          storyFilterId={storyFilterId}
          storyFilterAdjustments={storyFilterAdjustments}
          storyFilterValue={storyFilterValue}
          storyFilterOverlay={storyFilterOverlay}
          storyMusicTrack={storySound ? { id: storySound.soundId, title: storySound.title, artist: '' } : null}
          storyDrawingOpen={storyDrawingOpen}
          storyDrawTool={storyDrawingTool}
          storyDrawColor={storyDrawColor}
          storyDrawSize={storyDrawSize}
          storyDrawStrokes={storyDrawStrokes}
          storyMusicOpen={storyMusicOpen}
          storyMentionsOpen={storyMentionsOpen}
          closeFriendsOpen={closeFriendsOpen}
          uploading={uploading}
          onPublish={handlePublishTextOnlyStory}
          onOpenTextEditor={openStoryTextEditor}
          onFinishEditing={finishStoryTextEditing}
          onTextChange={setStoryText}
          onFontFamilyChange={setStoryFontFamily}
          onTextColorChange={setStoryTextColor}
          onCycleAlign={() => setStoryTextAlign(previous => nextStoryTextAlign(previous))}
          onCycleTextBackground={() => setStoryBackgroundIndex(previous => (previous + 1) % STORY_TEXT_BACKGROUNDS.length)}
          onAnimationChange={value => {
            setStoryTextAnimation(value);
            setStoryAnimationTick(tick => tick + 1);
          }}
          onTextFontSizeChange={setStoryTextFontSize}
          onTextTransformChange={handleStoryTextTransformChange}
          onInteract={() => {
            keepStoryEditorFocus();
            window.setTimeout(keepStoryEditorFocus, 80);
          }}
          onCanvasBackgroundChange={setTextCanvasBackground}
          onSelectTool={toolKey => {
            if (toolKey === 'text') {
              openStoryTextEditor();
            } else if (toolKey === 'image') {
              openStoryStickerPicker();
            } else if (toolKey === 'mention') {
              setStoryDrawingOpen(false);
              setStoryTextEditorOpen(false);
              setStoryFiltersOpen(false);
              setStoryMentionsOpen(true);
            } else if (toolKey === 'music') {
              setStoryDrawingOpen(false);
              setStoryTextEditorOpen(false);
              setStoryMusicOpen(true);
            } else if (toolKey === 'effects') {
              setStoryDrawingOpen(false);
              setStoryTextEditorOpen(false);
              setStoryFiltersOpen(open => !open);
            } else if (toolKey === 'draw') {
              setStoryTextEditorOpen(false);
              setStoryFiltersOpen(false);
              setStoryMoreOpen(false);
              setStoryDurationOpen(false);
              setStoryDrawingOpen(true);
            }
          }}
          onToggleMore={() => {
            const nextOpen = !storyMoreOpen;
            setStoryMoreOpen(nextOpen);
            if (!nextOpen) setStoryDurationOpen(false);
          }}
          onDurationChange={handleStoryDurationChange}
          onSelectFilter={setStoryFilterId}
          onAdjustFilter={(key, value) => setStoryFilterAdjustments(previous => ({ ...previous, [key]: value }))}
          onResetFilters={() => {
            setStoryFilterId('original');
            setStoryFilterAdjustments(DEFAULT_FILTER_ADJUSTMENTS);
          }}
          onCloseFilters={() => setStoryFiltersOpen(false)}
          onDrawColorChange={setStoryDrawColor}
          onDrawSizeChange={setStoryDrawSize}
          onDrawToolChange={setStoryDrawingTool}
          onUndoDrawing={undoStoryDrawStroke}
          onCloseDrawing={() => {
            activeStoryDrawStrokeRef.current = null;
            redrawStoryDrawingCanvas();
            setStoryDrawingOpen(false);
          }}
          onDrawPointerDown={handleStoryDrawPointerDown}
          onDrawPointerMove={handleStoryDrawPointerMove}
          onDrawPointerUp={handleStoryDrawPointerUp}
          onCanvasTouchStart={handleStoryCanvasTouchStart}
          onCanvasTouchMove={handleStoryCanvasTouchMove}
          onCanvasTouchEnd={handleStoryCanvasTouchEnd}
          onClearMusic={() => { stopInstant(); setStorySound(null); }}
          onCloseMusic={() => setStoryMusicOpen(false)}
          // مكتبة الأصوات الموحدة تصل عبر حدث USE_SOUND_EVENT — هذا المعالج احتياط فقط
          onSelectMusic={() => undefined}
          onCloseMentions={() => setStoryMentionsOpen(false)}
          onConfirmMentions={people => {
            setStoryMentions(people);
            setStoryMentionsOpen(false);
            if (people.length === 1) {
              toast.success(`تمت الإشارة إلى ${displayName(people[0])}`);
            } else if (people.length > 1) {
              toast.success(`تمت الإشارة إلى ${people.length} أشخاص`);
            }
          }}
          onCloseCloseFriends={() => setCloseFriendsOpen(false)}
        />
      )}

      {storyAdOpen ? (
        <StoryAdOverlay
          settings={adsSettings}
          onDone={closeStoryAd}
        />
      ) : null}

      {currentStory && (
        <StoryViewer
          currentStory={currentStory}
          activeStories={activeStories}
          activeStoryIndex={activeStoryIndex}
          progress={progress}
          currentStoryFilter={currentStoryFilter}
          currentStoryFilterOverlay={currentStoryFilterOverlay}
          storyVideoRef={storyVideoRef}
          currentTimeSec={currentTimeSec}
          showUI={showUI}
          isPaused={isPaused || storyAdOpen}
          isStoryOwner={isStoryOwner}
          isArchivedStory={archiveViewerOpen}
          originalStoryAuthor={originalStoryAuthor}
          userId={userId}
          showMenu={showMenu}
          storyViewsOpen={storyViewsOpen}
          storyViewsLoading={storyViewsLoading}
          storyViewsError={storyViewsError}
          storyViewsCount={storyViewsCount}
          storyViewers={storyViewers}
          viewerActionBusyId={viewerActionBusyId}
          viewerReportTarget={viewerReportTarget}
          viewerReportCategory={viewerReportCategory}
          viewerReportDetails={viewerReportDetails}
          viewerReportBusy={viewerReportBusy}
          viewerRowMenuOpen={viewerRowMenuOpen}
          replyKeyboardInset={replyKeyboardInset}
          replyText={replyText}
          isSendingReply={isSendingReply}
          isLiked={isLiked}
          isLikeSaving={isLikeSaving}
          onMenuChange={setShowMenu}
          onReportStory={() => { void handleReportStory(); }}
          onDeleteStory={() => void handleDeleteStory()}
          canAdminDeleteStory={canAdminDeleteStory && !isStoryOwner}
          onCloseViewer={() => {
            // المشاهدة سُجّلت عند ظهور القصة؛ الإغلاق لا يضيف تسجيلاً جديداً.
            setArchiveViewerOpen(false);
            setActiveUserGroup(null);
          }}
          onNextStory={handleNextStory}
          onPreviousStory={handlePrevStory}
          onPreviousUser={goToPreviousUserStart}
          onNextUser={() => {
            // بين مجموعتين: إن استحقّ إعلان فُتح أولاً وأُجّل الانتقال إلى ما
            // بعد إغلاقه، فلا تبدأ قصة المجموعة التالية تحت الإعلان.
            if (maybeShowStoryAd()) {
              pendingStoryAdAdvanceRef.current = true;
              return;
            }
            goToNextUserStart();
          }}
          onToggleShowUI={() => setShowUI(!showUI)}
          onPauseChange={setIsPaused}
          onVideoMetadata={handleStoryVideoMetadata}
          onVideoTimeUpdate={handleStoryVideoTimeUpdate}
          onVideoEnded={handleStoryVideoEnded}
          onMediaReady={handleStoryMediaReady}
          onOpenStoryViews={wasPaused => void handleOpenStoryViews(wasPaused)}
          onCloseStoryViews={handleCloseStoryViews}
          onSendReply={() => void handleSendReply()}
          onReplyTextChange={setReplyText}
          onReplyFocusChange={focused => setReplyFocused(focused)}
          onToggleLike={() => void handleToggleLike()}
          onReshareArchivedStory={() => {
            if (currentStory) openArchivedStoryForReshare(currentStory);
          }}
          onViewerRowMenuOpenChange={setViewerRowMenuOpen}
          onOpenViewerReport={handleOpenViewerReport}
          onBlockStoryViewer={viewer => void handleBlockStoryViewer(viewer)}
          onHideStoryFromViewer={viewer => void handleHideStoryFromViewer(viewer)}
          onToggleStoryViewerFollow={viewer => void handleToggleStoryViewerFollow(viewer)}
          onViewerReportSubmit={event => void handleSubmitViewerReport(event)}
          onViewerReportCancel={() => setViewerReportTarget(null)}
          onViewerReportCategoryChange={setViewerReportCategory}
          onViewerReportDetailsChange={setViewerReportDetails}
        />
      )}

      {showUploadModal && (
        <StoryCreationEditor
          editorMediaUrl={editorMediaUrl}
          editorIsVideo={editorIsVideo}
          reshareStory={reshareStory}
          reshareScaledDown={reshareScaledDown}
          currentProfile={currentProfile}
          storyCanvasOffset={storyCanvasOffset}
          storyCanvasScale={storyCanvasScale}
          storyMediaOffset={storyMediaOffset}
          storyMediaZoom={storyMediaZoom}
          storyMediaRotate={storyMediaRotate}
          storyFilterValue={storyFilterValue}
          storyFilterOverlay={storyFilterOverlay}
          storyText={storyText}
          storyTextLayers={timedTexts}
          storyTextEditorOpen={storyTextEditorOpen}
          storyTextAnimation={storyTextAnimation}
          storyTextOffset={storyTextOffset}
          storyTextScale={storyTextScale}
          storyTextRotation={storyTextRotation}
          storyTextFontSize={storyTextFontSize}
          storyAlignmentGuides={storyAlignmentGuides}
          storyFontFamily={storyFontFamily}
          storyTextColor={storyTextColor}
          storyTextAlign={storyTextAlign}
          storyHasBackground={storyHasBackground}
          storyBackgroundPreset={storyBackgroundPreset}
          visibleStoryText={visibleStoryText}
          storyDrawingOpen={storyDrawingOpen}
          storyDrawTool={storyDrawingTool}
          storyCropOpen={storyCropOpen}
          storyDrawingCanvasRef={storyDrawingCanvasRef}
          storyToolsRef={storyToolsRef}
          storyMoreOpen={storyMoreOpen}
          storyDurationOpen={storyDurationOpen}
          storyExtraTools={storyExtraTools}
          uploadDuration={uploadDuration}
          storyKeyboardInset={storyKeyboardInset}
          storyEditorPreviewMode={storyEditorPreviewMode}
          storyAnimationTick={storyAnimationTick}
          storyPreviewClassName={storyPreviewClassName}
          storyTextAreaRef={storyTextAreaRef}
          storyFiltersOpen={storyFiltersOpen}
          storyFilterId={storyFilterId}
          storyFilterAdjustments={storyFilterAdjustments}
          storyMusicTrack={storySound ? { id: storySound.soundId, title: storySound.title, artist: '' } : null}
          storyDrawColor={storyDrawColor}
          storyDrawSize={storyDrawSize}
          storyDrawStrokesCount={storyDrawStrokes.length}
          storyFile={storyFile}
          uploading={uploading}
          userId={userId}
          storyMusicOpen={storyMusicOpen}
          storyMentionsOpen={storyMentionsOpen}
          closeFriendsOpen={closeFriendsOpen}
          onCloseMusic={() => setStoryMusicOpen(false)}
          // مكتبة الأصوات الموحدة تصل عبر حدث USE_SOUND_EVENT — هذا المعالج احتياط فقط
          onSelectMusic={() => undefined}
          onClearMusic={() => { stopInstant(); setStorySound(null); }}
          onCloseMentions={() => setStoryMentionsOpen(false)}
          onConfirmMentions={people => {
            setStoryMentions(people);
            setStoryMentionsOpen(false);
            if (people.length === 1) {
              toast.success(`تمت الإشارة إلى ${displayName(people[0])}`);
            } else if (people.length > 1) {
              toast.success(`تمت الإشارة إلى ${people.length} أشخاص`);
            }
          }}
          onCloseCloseFriends={() => setCloseFriendsOpen(false)}
          onClose={() => {
            stopInstant();
            setShowUploadModal(false);
            closeStoryPanels();
            setActiveStoryStickerId(null);
            setDraggingStoryStickerId(null);
            setStoryStickerOverDeleteZone(false);
            setStoryDrawingOpen(false);
            setStoryTextEditorOpen(false);
            setStoryText('');
            setStoryAlignmentGuides({ vertical: false, horizontal: false });
            setTimedTexts([]);
            setEditingStoryTextId(null);
            activeStoryDrawStrokeRef.current = null;
            if (reshareStory) {
              setReshareStory(null);
              setReshareScaledDown(false);
              setCaption('');
              setStoryText('');
            }
          }}
          onMediaClick={() => {
            const panels = storyPanelsRef.current;
            if (activeStoryStickerId || panels.filters || panels.textEditor || panels.more || panels.drawing
              || panels.duration || panels.music || panels.mentions || panels.closeFriends) {
              handleStoryCanvasTap();
              return;
            }
            if (reshareStory) {
              if (Date.now() - lastStoryTouchRef.current > 500) {
                setReshareScaledDown(current => !current);
              }
              return;
            }
            handleStoryCanvasClick();
          }}
          onCreateTextLayer={handleStoryCanvasClick}
          onEditTextLayer={openStoryTextEditor}
          onUpdateImageSticker={updateStoryImageSticker}
          onActivateImageSticker={setActiveStoryStickerId}
          draggingStoryStickerId={draggingStoryStickerId}
          storyStickerOverDeleteZone={storyStickerOverDeleteZone}
          onStoryStickerDragChange={handleStoryImageStickerDragChange}
          onVideoMetadata={duration => {
            if (Number.isFinite(duration) && duration > 0 && !storyDurationManuallyChosenRef.current) {
              setUploadDuration(Math.min(120, Math.max(5, Math.ceil(duration))));
            }
          }}
          onCanvasTouchStart={handleStoryCanvasTouchStart}
          onCanvasTouchMove={handleStoryCanvasTouchMove}
          onCanvasTouchEnd={handleStoryCanvasTouchEnd}
          onDrawPointerDown={handleStoryDrawPointerDown}
          onDrawPointerMove={handleStoryDrawPointerMove}
          onDrawPointerUp={handleStoryDrawPointerUp}
          onSelectStoryTool={toolKey => {
            if (toolKey === 'text') {
              openStoryTextEditor();
            } else if (toolKey === 'image') {
              openStoryStickerPicker();
            } else if (toolKey === 'mention') {
              setStoryDrawingOpen(false);
              setStoryTextEditorOpen(false);
              setStoryFiltersOpen(false);
              setStoryMentionsOpen(true);
            } else if (toolKey === 'music') {
              setStoryDrawingOpen(false);
              setStoryTextEditorOpen(false);
              setStoryMusicOpen(true);
            } else if (toolKey === 'effects') {
              setStoryDrawingOpen(false);
              setStoryTextEditorOpen(false);
              setStoryFiltersOpen(open => !open);
            } else if (toolKey === 'draw') {
              if (!editorMediaUrl) {
                toast.info('اختر صورة أو فيديو أولاً');
                return;
              }
              setStoryTextEditorOpen(false);
              setStoryFiltersOpen(false);
              setStoryMoreOpen(false);
              setStoryDurationOpen(false);
              setStoryDrawingOpen(true);
            }
          }}
          onToggleMore={() => {
            const nextOpen = !storyMoreOpen;
            setStoryMoreOpen(nextOpen);
            if (!nextOpen) setStoryDurationOpen(false);
          }}
          onDurationChange={handleStoryDurationChange}
          onStoryTextChange={setStoryText}
          onFinishTextEditing={finishStoryTextEditing}
          onTextFontSizeChange={setStoryTextFontSize}
          onTextTransformChange={handleStoryTextTransformChange}
          onFontFamilyChange={setStoryFontFamily}
          onTextColorChange={setStoryTextColor}
          onCycleAlign={() => setStoryTextAlign(prev => nextStoryTextAlign(prev))}
          onCycleBackground={() => setStoryBackgroundIndex(prev => (prev + 1) % STORY_TEXT_BACKGROUNDS.length)}
          onAnimationChange={value => {
            setStoryTextAnimation(value);
            setStoryAnimationTick(tick => tick + 1);
          }}
          onInteract={() => {
            keepStoryEditorFocus();
            window.setTimeout(keepStoryEditorFocus, 80);
          }}
          onSelectFilter={setStoryFilterId}
          onAdjustFilter={(key, value) => setStoryFilterAdjustments(prev => ({ ...prev, [key]: value }))}
          onResetFilters={() => {
            setStoryFilterId('original');
            setStoryFilterAdjustments(DEFAULT_FILTER_ADJUSTMENTS);
          }}
          onCloseFilters={() => setStoryFiltersOpen(false)}
          onDrawColorChange={setStoryDrawColor}
          onDrawSizeChange={setStoryDrawSize}
          onDrawToolChange={setStoryDrawingTool}
          onUndoDrawing={undoStoryDrawStroke}
          onCloseDrawing={() => {
            activeStoryDrawStrokeRef.current = null;
            redrawStoryDrawingCanvas();
            setStoryDrawingOpen(false);
          }}
          onCloseCrop={() => setStoryCropOpen(false)}
          onApplyCrop={result => {
            if (result.kind === 'file') {
              // قص حقيقي: الملف المقصوص وحده هو ما سيُرفع لاحقاً. نستبدل ملف
              // الستوري ومعاينته، ونصفّر تحويلات القص حتى لا تتكرر بصرياً.
              const previous = previewStoryUrlRef.current;
              if (previous) URL.revokeObjectURL(previous.url);
              const url = URL.createObjectURL(result.file);
              previewStoryUrlRef.current = { file: result.file, url };
              setPreviewStoryUrl(url);
              setStoryFile(result.file);
              // الصورة المقصوصة صارت الملف الوحيد للنشر: لا نُبقي معاينة
              // إعادة المشاركة الأصلية تتقدم على الملف الجديد.
              setReshareStory(null);
              setReshareScaledDown(false);
              setStoryMediaZoom(1);
              setStoryMediaOffset({ x: 0, y: 0 });
              setStoryMediaRotate(0);
              setStoryCropOpen(false);
              toast.success('تم قص الصورة');
              return;
            }
            setStoryMediaZoom(result.transform.zoom);
            setStoryMediaOffset(result.transform.offset);
            setStoryCropOpen(false);
          }}
          onQuickPublish={closeFriends => void handleQuickPublishStory(closeFriends)}
        />
      )}
        </>,
        document.body,
      )}
    </div>
  );
}


