import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type TouchEvent as ReactTouchEvent } from 'react';
import { useLocation } from 'wouter';

import ShellBottomNav from './ShellBottomNav';
import { isAdminPanelPath } from '@/features/admin-panel/console/navigation';
import ShellOverlayControls from './ShellOverlayControls';
import UnifiedTopBar from './UnifiedTopBar';
import AaniRefreshIndicator from './AaniRefreshIndicator';
import CallManager, { CALL_LOG_EVENT, OPEN_INCOMING_CALL_EVENT, type CallLogEventDetail } from '@/components/CallManager';
import { preview as previewAudio, stop as stopAudioEngine } from '@/audio/AudioEngine';
import FollowListView, { type FollowListKind } from '@/components/FollowListView';
import NearbyUsersSheet from '@/components/NearbyUsersSheet';
import SoundDetailSheet from '@/components/SoundDetailSheet';
import SoundPickerSheet from '@/components/SoundPickerSheet';
import type { VideoMentionPerson } from '@/components/VideoPreviewModal';
import { playMessageChime, unlockNotificationAudio } from '@/lib/notificationSounds';
import { showNotificationBanner } from '@/lib/notificationBanner';
import { notificationActionFor } from '@/lib/notificationCopy';
import { realtimeNotificationRoute } from '@/lib/notificationTargets';
import { ADMIN_BROADCAST_TYPE } from '@/modules/admin-broadcast/adminBroadcast';
import {
  LEGACY_NOTIFICATION_TYPE_FILTER,
  isLegacyMessageCallNotification,
} from '@/lib/notificationVisibility';
import { registerRealtimeReconnect } from '@/lib/realtimeReconnect';
import { createRealtimeChannelLifecycle, createRealtimeChannelSupervisor } from '@/lib/realtimeChannelHealth';
import { USE_SOUND_EVENT, defaultSoundTitle, type PendingPostSound } from '@/lib/sounds';
import { playInstant, warmAudioContext } from '@/lib/instantAudio';
import { resolveMediaUrl } from '@/lib/mediaAccess';
import { apiUrl, resolveApiUrl } from '@/lib/apiBase';
import { resumeBackgroundMedia, suspendBackgroundMedia } from '@/lib/activeVideo';
import { pickDefaultSound, warmDefaultSounds } from '@/lib/defaultSounds';
import { fetchUnreadMessagesCount } from '@/lib/unreadMessages';
import { messagesRealtimeEventFromPayload, publishMessagesRealtimeEvent } from '@/lib/messagesRealtimeEvents';
import { createMessagesDeliveryReceipts } from '@/lib/messagesDeliveryReceipts';
import { toast } from 'sonner';
import { handleAppError, markAppErrorReported, wasAppErrorReported } from '@/lib/appErrors';
import { reportPublishFailure, type PublishPhase } from '@/lib/publishDiagnostics';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import type { PostgrestError } from '@supabase/supabase-js';
import { addPendingPost, removePendingPost, updatePendingPost } from '@/lib/pendingPosts';
import { uploadMedia } from '@/lib/storyUpload';
import { extractAudio, NoAudioTrackError } from '@/utils/mediaCompressor';
import { createVideoPoster } from '@/lib/videoPoster';
import { appendImageMediaAspect, appendVideoTrimFragment, buildVideoMediaUrl } from '@/lib/videoMedia';
import { displayName, type Post, type PostDestination, type PostMetadataTag, type VideoCropTransform, type VideoTrimRange } from '@/lib/types';
import type { ShellProps } from './types';
import { isContentRefreshing, requestContentRefresh, subscribeContentRefresh } from '@/lib/contentRefresh';
import { useRouteScrollMemory } from '@/hooks/useRouteScrollMemory';
import { usePullRefresh } from '@/hooks/usePullRefresh';
import { isUnifiedTopBarVisibleInViewport } from '@/lib/pullRefreshGesture';
import { clearRouteScrollPosition } from '@/lib/routeScrollMemory';
import { clearSavedFeedScrollPosition } from '@/pages/FeedPage';
import { BottomNavDirectionMachine, type BottomNavSource } from '@/lib/bottomNavDirection';
import { goBackOrPush } from '@/lib/overlayBack';

// مهام إنشاء "الصوت الأصلي" المشتركة بين محاولات النشر: مفتاح = (مالك + رابط
// الفيديو الأساسي). تضمن سجلاً واحداً في sounds حتى لو وصلت كتابة محاولة
// قديمة وتزامنت مع محاولة أحدث، دون أي تغيير في مخطط قاعدة البيانات.
const originalSoundTasks = new Map<string, Promise<string | null>>();

/** شكل صف الإشعار الوارد من قناة Realtime — كل الحقول التي تحتاجها التنبيهات */
type RealtimeNotification = {
  id?: string | null;
  type?: string | null;
  actor_id?: string | null;
  user_id?: string | null;
  post_id?: string | null;
  reference_id?: string | null;
  entity_id?: string | null;
  comment_id?: string | null;
  content_kind?: string | null;
  is_read?: boolean | null;
  content?: string | null;
};

const fileAsDataUrl = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('تعذر تجهيز معاينة الصورة.'));
  reader.onerror = () => reject(reader.error || new Error('تعذر قراءة الصورة المختارة.'));
  reader.readAsDataURL(file);
});

type MediaProcessingStatusResponse = {
  success?: unknown;
  status?: unknown;
  video_url?: unknown;
  error_message?: unknown;
  error?: unknown;
};

const waitForMediaProcessing = async (accessToken: string, mediaAssetId: string): Promise<void> => {
  const deadline = Date.now() + 10 * 60 * 1000;
  while (Date.now() < deadline) {
    // العنوان من مصدر واحد (apiBase): نسبي على الويب، ومطلق على الأجهزة.
    const response = await fetch(apiUrl(`/api/media/${encodeURIComponent(mediaAssetId)}/status`), {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    const result = await response.json().catch(() => null) as MediaProcessingStatusResponse | null;
    if (!response.ok || result?.success !== true) {
      throw new Error(typeof result?.error === 'string' ? result.error : 'تعذر التحقق من حالة تجهيز الفيديو.');
    }
    if (result.status === 'ready') return;
    if (result.status === 'failed') {
      throw new Error(typeof result.error_message === 'string' && result.error_message
        ? result.error_message
        : 'فشلت معالجة الفيديو.');
    }
    if (result.status !== 'processing' && result.status !== 'uploading') {
      throw new Error('حالة معالجة الفيديو غير معروفة.');
    }
    await new Promise(resolve => window.setTimeout(resolve, 5000));
  }
  throw new Error('استغرقت معالجة الفيديو وقتاً أطول من المتوقع.');
};

const createPostId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
};

const createCallLogMessageId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
};

const truncateCanvasText = (value: string, max: number): string => {
  const characters = Array.from(value);
  return characters.length > max ? `${characters.slice(0, max).join('')}…` : value;
};

/**
 * خلفية مرئية افتراضية مولّدة تلقائياً (نظام الأصوات):
 * canvas يدمج أيقونة الصوت واسم صاحبه ليتمكن المستخدم من النشر فوراً
 * عند استخدام صوت بلا فيديو/صورة مختارة. تُبنى كصورة PNG تُرفع كأي وسائط.
 */
const createAutoSoundCanvas = async (soundTitle: string, creatorName: string): Promise<File> => {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('تعذر تجهيز مساحة الرسم.');

  // خلفية متدرجة داكنة
  const background = context.createLinearGradient(0, 0, 1080, 1350);
  background.addColorStop(0, '#1d1b21');
  background.addColorStop(0.55, '#3a2630');
  background.addColorStop(1, '#243b35');
  context.fillStyle = background;
  context.fillRect(0, 0, 1080, 1350);

  // هالة دائرية ناعمة بلون الصوت
  const halo = context.createRadialGradient(540, 520, 80, 540, 520, 540);
  halo.addColorStop(0, 'rgba(241, 161, 127, 0.32)');
  halo.addColorStop(1, 'rgba(241, 161, 127, 0)');
  context.fillStyle = halo;
  context.fillRect(0, 0, 1080, 1350);

  // أيقونة الصوت (نغمة)
  context.fillStyle = '#f1a17f';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = 'bold 340px serif';
  context.fillText('♪', 540, 480);

  // عنوان الصوت
  context.fillStyle = '#ffffff';
  context.font = 'bold 62px sans-serif';
  context.fillText(truncateCanvasText(soundTitle, 24), 540, 910);

  // اسم صاحب الصوت
  if (creatorName.trim()) {
    context.fillStyle = 'rgba(255, 255, 255, 0.65)';
    context.font = '38px sans-serif';
    context.fillText(`@${truncateCanvasText(creatorName, 20)}`, 540, 995);
  }

  // توقيع التطبيق
  context.fillStyle = 'rgba(255, 255, 255, 0.35)';
  context.font = '30px sans-serif';
  context.fillText('آني Aani', 540, 1255);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(result => result ? resolve(result) : reject(new Error('تعذر تجهيز الخلفية التلقائية.')), 'image/png');
  });
  return new File([blob], `sound-canvas-${Date.now()}.png`, { type: 'image/png' });
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isCallLogEventDetail = (value: unknown): value is CallLogEventDetail => isRecord(value)
  && typeof value.callId === 'string'
  && Boolean(value.callId.trim())
  && value.callId.length <= 160
  && typeof value.recipientId === 'string'
  && Boolean(value.recipientId.trim())
  && value.recipientId.length <= 160
  && (value.mode === 'audio' || value.mode === 'video')
  && (value.outcome === 'completed' || value.outcome === 'declined' || value.outcome === 'missed' || value.outcome === 'busy')
  && typeof value.durationSeconds === 'number'
  && Number.isSafeInteger(value.durationSeconds)
  && value.durationSeconds >= 0;

const isPostsPermissionError = (error: { code?: string; message?: string }) =>
  error.code === '42501' || /permission denied|row-level security/i.test(error.message || '');

const hasOpenDialog = () =>
  typeof document !== 'undefined' && Boolean(document.querySelector(
    '[role="dialog"]:not([aria-hidden="true"]):not([aria-modal="false"]):not([data-state="closed"])',
  ));

const hasBlockingFeedDialog = () =>
  typeof document !== 'undefined' && Array.from(document.querySelectorAll(
    '[role="dialog"]:not([aria-hidden="true"]):not([aria-modal="false"]):not([data-state="closed"])',
  )).some(dialog => !dialog.closest('.feed-reel-viewer'));

const hasOpenModal = () =>
  typeof document !== 'undefined' && (hasOpenDialog() || Boolean(document.querySelector(
    '[role="menu"]:not([aria-hidden="true"]):not([data-state="closed"]), [role="listbox"]:not([aria-hidden="true"]):not([data-state="closed"])',
  )));

const releasePageInteraction = () => {
  if (typeof document === 'undefined') return;
  window.requestAnimationFrame(() => {
    if (hasOpenModal()) return;
    document.body.style.overflow = 'unset';
    document.body.style.pointerEvents = 'auto';
  });
};

export default function Shell({
  children,
  profile,
  onProfileUpdate,
  userId,
  onSignOut,
  onOpenComments,
  onOpenStory,
  NotificationsModalComponent,
  headerStories,
}: ShellProps) {
  const [path, setLocation] = useLocation();
  // ذاكرة موضع التمرير لكل مسار: العودة لمسار سبق زيارته تستعيد موضع التمرير
  useRouteScrollMemory(path, userId);
  const isProfilePath = path === '/profile' || path.startsWith('/profile/');
  // ملف شخصي فرعي (ليس تبويب البروفايل الرئيسي): تُعطَّل سحبة التبويبات وتُستبدل بإيماءة رجوع
  const isProfileSubView = path !== '/profile' && path.startsWith('/profile/');
  const isMessagesScreenNow = path === '/messages' || path.startsWith('/messages/');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showPublishOptionsSheet, setShowPublishOptionsSheet] = useState(false);
  const [pendingStoryComposerRequest, setPendingStoryComposerRequest] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showNotifsModal, setShowNotifsModal] = useState(false);
  // إعادة فتح الإشعارات على سياق «الاقتراحات» المحفوظ عند الرجوع من ملف شخصي
  // فُتح من بطاقة اقتراح (تُصفَّر مع كل فتح يدوي أو إغلاق عادي).
  const [restoreNotificationsSuggestions, setRestoreNotificationsSuggestions] = useState(false);
  const [openFollowRequestsOnOpen, setOpenFollowRequestsOnOpen] = useState(false);
  // نظام الأصوات: الصوت المختار من مكتبة أصوات التطبيق — يُربط بالمنشور الجاري إنشاؤه عند النشر
  // مع زمني اقتصاص الصوت (بالثواني) فيسمع الجميع نفس الجزء
  const [pendingSound, setPendingSound] = useState<PendingPostSound | null>(null);
  // التوليد التلقائي للوسائط: هل الوسائط الحالية خلفية مولّدة من الصوت؟
  const [autoSoundMedia, setAutoSoundMedia] = useState(false);
  // وسوم منشور الصور من الشاشة الموحدة (موقع/إشارة)
  const [imagePostTags, setImagePostTags] = useState<PostMetadataTag[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  // شارة الرسائل غير المقروءة على أيقونة الرسائل في الشريط السفلي
  const [messagesUnreadCount, setMessagesUnreadCount] = useState(0);
  // قناة الشارة تُراقَب بنفس متتبع قنوات MessagesPage: جيل جديد عند كل إنشاء.
  const [unreadRealtimeEpoch, setUnreadRealtimeEpoch] = useState(0);
  const unreadRealtimeSupervisorRef = useRef(createRealtimeChannelSupervisor());
  const seenNotificationIdsRef = useRef(new Set<string>());
  const handledCallLogsRef = useRef(new Set<string>());
  const messagesCountTimerRef = useRef<number | null>(null);
  const showNotifsModalRef = useRef(showNotifsModal);
  const currentPathRef = useRef(path);
  currentPathRef.current = path;
  // إطار الصفحة: يُستخدم لمعرفة حاوية التمرير الفعلية للرئيسية
  const mainRef = useRef<HTMLElement | null>(null);
  showNotifsModalRef.current = showNotifsModal;
  // السحب للتحديث في الرئيسية: مسار واحد على كامل مساحة الشاشة (.app-frame)،
  // والشرط الوحيد لبدئه أن يكون الشريط العلوي ظاهراً فعلاً بجزء منه عند بداية
  // اللمسة (هندسة boundingClientRect)، ولو كان موضع التمرير أكبر من 2px. إذا
  // كان مختفياً عند البداية فلا إيماءة حتى لو ظهر أثناء السحب. بعد اكتمال دورة
  // requestContentRefresh تُصفَّر ذاكرة تمرير الخلاصة ومسار الرئيسية ويعود
  // التمرير فعلياً إلى أعلى الصفحة. لا يمس منطق زر الرئيسية ولا مؤقّاته.
  const homePullRefreshHandlers = usePullRefresh({
    enabled: path === '/' || path === '/feed',
    canStart: isUnifiedTopBarVisibleInViewport,
    onRefresh: () => {
      clearSavedFeedScrollPosition(userId);
      clearRouteScrollPosition('/feed');
      clearRouteScrollPosition('/');
      void requestContentRefresh().then(() => {
        clearSavedFeedScrollPosition(userId);
        clearRouteScrollPosition('/feed');
        clearRouteScrollPosition('/');
        window.scrollTo({ left: 0, top: 0, behavior: 'auto' });
      });
    },
  });
  const homePullEnabled = path === '/' || path === '/feed';
  const {
    onTouchStart: onHomePullTouchStart,
    onTouchMove: onHomePullTouchMove,
    onTouchEnd: onHomePullTouchEnd,
    onTouchCancel: onHomePullTouchCancel,
  } = homePullRefreshHandlers;
  useEffect(() => {
    if (!homePullEnabled) return undefined;
    const touchStart = (event: TouchEvent) => onHomePullTouchStart(event as unknown as ReactTouchEvent<HTMLElement>);
    const touchMove = (event: TouchEvent) => onHomePullTouchMove(event as unknown as ReactTouchEvent<HTMLElement>);
    const touchEnd = (event: TouchEvent) => onHomePullTouchEnd(event as unknown as ReactTouchEvent<HTMLElement>);
    const touchCancel = () => onHomePullTouchCancel();
    window.addEventListener('touchstart', touchStart, { passive: true });
    window.addEventListener('touchmove', touchMove, { passive: true });
    window.addEventListener('touchend', touchEnd, { passive: true });
    window.addEventListener('touchcancel', touchCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', touchStart);
      window.removeEventListener('touchmove', touchMove);
      window.removeEventListener('touchend', touchEnd);
      window.removeEventListener('touchcancel', touchCancel);
    };
  }, [homePullEnabled, onHomePullTouchStart, onHomePullTouchMove, onHomePullTouchEnd, onHomePullTouchCancel]);
  // نظام الأصوات: الاستماع لطلب «استخدام هذا الصوت» من مشغلات الريلز/المنشورات —
  // المسار الموحد يفتح CreatePostModal مباشرة ويمرّر بيانات الصوت كاملة
  useEffect(() => {
    const onUseSound = (event: Event) => {
      const detail = (event as CustomEvent<{
        soundId?: string;
        title?: string | null;
        sourceVideoUrl?: string | null;
        previewUrl?: string | null;
        soundTrim?: { start: number; end: number } | null;
        creatorName?: string | null;
        source?: 'picker' | 'post' | 'story';
      }>).detail;
      if (!detail?.soundId) return;
      // أصوات القصة يديرها StoriesBar بنفسه (باتجاه القصة) — لا مسار نشر منشورات
      if (detail.source === 'story') return;
      setPendingSound({
        id: detail.soundId,
        title: detail.title || defaultSoundTitle(detail.creatorName),
        creatorName: detail.creatorName ?? null,
        sourceVideoUrl: detail.sourceVideoUrl ?? null,
        previewUrl: detail.previewUrl ?? null,
        soundTrim: detail.soundTrim ?? null,
        origin: 'user',
      });
      // من مكتبة الأصوات: يبقى الصوت ملحقاً بالمنشور الجاري دون توليد خلفية تلقائية
      if (detail.source === 'picker') {
        toast.success(`تم اختيار الصوت: ${detail.title || 'الصوت المختار'}`);
        if (selectedFilesRef.current.length === 0) {
          setDestination('feed');
          setShowPublishOptionsSheet(false);
          setShowCreateModal(true);
        }
        return;
      }
      // من شريط الصوت في منشور/ريل: فتح شاشة إنشاء المنشور مباشرة بلا خيارات نشر وسيطة
      setDestination('feed');
      setShowPublishOptionsSheet(false);
      setShowImagePreviewModal(false);
      setShowVideoPreviewModal(false);
      setShowCreateModal(true);
      toast.success('تم اختيار الصوت — أضف نصاً أو صورة أو فيديو ثم انشر.');
    };
    window.addEventListener(USE_SOUND_EVENT, onUseSound);
    return () => window.removeEventListener(USE_SOUND_EVENT, onUseSound);
  }, []);
  const requestStoryComposer = useCallback(() => {
    setPendingStoryComposerRequest(true);
    if (currentPathRef.current !== '/' && currentPathRef.current !== '/feed') setLocation('/feed');
  }, [setLocation]);
  const acknowledgeOpenFollowRequests = useCallback(() => setOpenFollowRequestsOnOpen(false), []);
  const requestOpenFollowRequests = useCallback(() => {
    setRestoreNotificationsSuggestions(false);
    setShowNotifsModal(true);
    setOpenFollowRequestsOnOpen(true);
  }, []);
  const handlePushNavigation = useCallback((rawUrl: string) => {
    try {
      const target = new URL(rawUrl, window.location.origin);
      if (target.origin !== window.location.origin) return;

      const query = target.searchParams;
      const pushedNotificationId = query.get('pushNotificationId');
      if (pushedNotificationId) {
        void supabase.from('notifications')
          .update({ is_read: true })
          .eq('id', pushedNotificationId)
          .eq('user_id', userId);
      }
      const storyId = query.get('openStoryId');
      const storyOwnerId = query.get('openStoryOwner');
      if (storyId && storyOwnerId) {
        onOpenStory(storyId, storyOwnerId);
        setLocation('/feed');
        return;
      }

      setLocation(`${target.pathname}${target.search}${target.hash}`);
      const pathSegments = target.pathname.split('/').filter(Boolean);
      if (query.get('showComments') === '1') {
        const encodedPostId = pathSegments[0] === 'post' ? pathSegments[1] : '';
        if (encodedPostId) {
          onOpenComments(decodeURIComponent(encodedPostId), query.get('commentId') || undefined);
        }
      }
      if (query.get('openFollowRequests') === '1') requestOpenFollowRequests();
      if (query.get('openCall') === '1') {
        const encodedCallerId = pathSegments[0] === 'messages' ? pathSegments[1] : '';
        const callerId = query.get('callerId') || (encodedCallerId ? decodeURIComponent(encodedCallerId) : '');
        const callId = query.get('callId');
        if (callerId) {
          window.setTimeout(() => window.dispatchEvent(new CustomEvent(OPEN_INCOMING_CALL_EVENT, {
            detail: { callerId, callId },
          })), 0);
        }
      }
    } catch (error) {
      console.warn('[push] تعذر فتح وجهة الإشعار:', error);
    }
  }, [onOpenComments, onOpenStory, requestOpenFollowRequests, setLocation, userId]);

  const handleSignOut = () => {
    // إلغاء رمز هذا الجهاز ثم إنهاء الجلسة يتمّان في المسار المركزي
    // (useAppSession.signOut → signOutThisDevice) قبل إنهاء الجلسة.
    // لا كتابة على عمود الرمز القديم في profiles بعد الآن (مسار الجهاز
    // الواحد السابق)، ولا مسّ برموز أجهزة أخرى.
    setLocation('/');
    onSignOut();
  };

  const homeTapAtRef = useRef(0);
  const reelsTapAtRef = useRef(0);
  const homeTapResetTimerRef = useRef<number | null>(null);
  const reelsTapResetTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (homeTapResetTimerRef.current) window.clearTimeout(homeTapResetTimerRef.current);
    if (reelsTapResetTimerRef.current) window.clearTimeout(reelsTapResetTimerRef.current);
  }, []);

  // الضغط المفرد على أيقونة الرئيسية وهي نشطة: تحديث المحتوى بضغطة واحدة
  // (الدورة الموحّدة requestContentRefresh) والعودة إلى بداية الرئيسية مع
  // الشريط العلوي وشريط القصص كاملين، وتُصفَّر ذاكرة موضع التمرير فلا يُستعاد
  // موضع قديم بعد التحديث. يُلغى مؤقّت الضغطة المفردة إذا جاءت ضغطة ثانية
  // خلال المهلة (الضغط المزدوج يبقى على سلوكه كما هو) فلا يحدث طلبان لضغطة.
  const refreshHomeFromActiveTab = () => {
    // مسار واحد للطلب: تُلغى ضغطة الضغط المزدوج المعلّقة فلا يُطلقان طلبين.
    homeTapAtRef.current = 0;
    if (homeTapResetTimerRef.current) window.clearTimeout(homeTapResetTimerRef.current);
    homeTapResetTimerRef.current = null;
    clearSavedFeedScrollPosition(userId);
    clearRouteScrollPosition('/feed');
    clearRouteScrollPosition('/');
    setLocation('/feed');
    void requestContentRefresh().then(() => {
      clearSavedFeedScrollPosition(userId);
      clearRouteScrollPosition('/feed');
      clearRouteScrollPosition('/');
      window.scrollTo({ left: 0, top: 0, behavior: 'auto' });
    });
  };

  useEffect(() => {
    const openStoryComposer = () => requestStoryComposer();
    window.addEventListener('aani:request-story-composer', openStoryComposer);
    return () => {
      window.removeEventListener('aani:request-story-composer', openStoryComposer);
    };
  }, [requestStoryComposer]);

  useEffect(() => {
    const handleServiceWorkerMessage = (event: MessageEvent) => {
      const message = event.data as { type?: unknown; url?: unknown } | null;
      if (message?.type === 'AANI_PUSH_CLICK' && typeof message.url === 'string') {
        handlePushNavigation(message.url);
      }
    };
    if (!('serviceWorker' in navigator)) return undefined;
    navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
  }, [handlePushNavigation]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (['openFollowRequests', 'openCall', 'openStoryId', 'pushNotificationId', 'showComments'].some(key => query.has(key))) {
      handlePushNavigation(window.location.href);
    }
  }, [handlePushNavigation]);

  useEffect(() => {
    let modalOpen = hasBlockingFeedDialog();
    if (modalOpen) suspendBackgroundMedia('blocking-dialog');

    const observer = new MutationObserver(() => {
      const nextModalOpen = hasBlockingFeedDialog();
      if (nextModalOpen === modalOpen) return;
      modalOpen = nextModalOpen;
      if (nextModalOpen) suspendBackgroundMedia('blocking-dialog');
      else resumeBackgroundMedia('blocking-dialog');
    });

    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['role', 'aria-modal', 'aria-hidden', 'data-state'],
    });

    return () => {
      observer.disconnect();
      if (modalOpen) resumeBackgroundMedia('blocking-dialog');
    };
  }, []);

  useEffect(() => {
    if (!pendingStoryComposerRequest || (path !== '/' && path !== '/feed')) return;

    const frame = window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event('aani:open-story-composer'));
      setPendingStoryComposerRequest(false);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [path, pendingStoryComposerRequest]);

  const handleHomeNavigationTap = (event: MouseEvent<HTMLAnchorElement>, navId: string) => {
    if (navId !== 'feed' && navId !== 'reels') {
      homeTapAtRef.current = 0;
      reelsTapAtRef.current = 0;
      if (homeTapResetTimerRef.current) window.clearTimeout(homeTapResetTimerRef.current);
      if (reelsTapResetTimerRef.current) window.clearTimeout(reelsTapResetTimerRef.current);
      homeTapResetTimerRef.current = null;
      reelsTapResetTimerRef.current = null;
      return;
    }

    const isFeed = navId === 'feed';
    const tapAtRef = isFeed ? homeTapAtRef : reelsTapAtRef;
    const resetTimerRef = isFeed ? homeTapResetTimerRef : reelsTapResetTimerRef;
    const otherTapAtRef = isFeed ? reelsTapAtRef : homeTapAtRef;
    const otherResetTimerRef = isFeed ? reelsTapResetTimerRef : homeTapResetTimerRef;
    otherTapAtRef.current = 0;
    if (otherResetTimerRef.current) window.clearTimeout(otherResetTimerRef.current);
    otherResetTimerRef.current = null;

    const now = Date.now();
    if (tapAtRef.current > 0 && now - tapAtRef.current <= 450) {
      event.preventDefault();
      tapAtRef.current = 0;
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
      if (isFeed) {
        // الضغط المزدوج على الرئيسية: صفّر موضع التمرير المحفوظ للرئيسية
        // وحدها (ذاكرة الصفحة وذاكرة المسار) ثم بعد انتهاء الجلب أعد الصفحة
        // إلى أعلاها فعلياً، فلا تستعيدها ذاكرة قديمة أثناء الجلب أو بعده.
        clearSavedFeedScrollPosition(userId);
        clearRouteScrollPosition('/feed');
        clearRouteScrollPosition('/');
        setLocation('/feed');
        void requestContentRefresh().then(() => {
          clearSavedFeedScrollPosition(userId);
          clearRouteScrollPosition('/feed');
          clearRouteScrollPosition('/');
          window.scrollTo({ left: 0, top: 0, behavior: 'auto' });
        });
      } else {
        setLocation('/reels');
        void requestContentRefresh();
      }
      return;
    }

    tapAtRef.current = now;
    if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    resetTimerRef.current = window.setTimeout(() => {
      tapAtRef.current = 0;
      resetTimerRef.current = null;
      // المهلة انقضت بلا ضغطة ثانية: كانت ضغطة واحدة على الأيقونة النشطة.
      if (isFeed && path === '/feed') refreshHomeFromActiveTab();
    }, 450);

    if ((isFeed && path === '/feed') || (!isFeed && path === '/reels')) event.preventDefault();
  };

  // إخفاء/إظهار الشريط العلوي حسب اتجاه حركة الإصبع (سلوكه الحالي محفوظ)
  const [chromeHidden, setChromeHidden] = useState(false);
  const chromeHiddenRef = useRef(false);
  // الشريط السفلي حالة مستقلة: لا يتأثر بحالة الشريط العلوي أو شريط القصص.
  const [bottomNavHidden, setBottomNavHidden] = useState(false);
  // مؤشر التحديث الموحّد (شعار Ani المتحرك الصغير): حالته من دورة التحديث الفعلية
  // (contentRefresh) وحدها — يظهر عند بدء التحديث الفعلي ويختفي بانتهاء كل الجلب.
  const contentRefreshing = useSyncExternalStore(
    subscribeContentRefresh,
    isContentRefreshing,
    isContentRefreshing,
  );

  useEffect(() => {
    if (!isProfilePath) return;
    chromeHiddenRef.current = false;
    setChromeHidden(false);
    document.body.classList.remove('aani-chrome-hidden');
  }, [isProfilePath]);

  useEffect(() => {
    const setHidden = (hidden: boolean) => {
      if (chromeHiddenRef.current === hidden) return;
      chromeHiddenRef.current = hidden;
      document.body.classList.toggle('aani-chrome-hidden', hidden);
      setChromeHidden(hidden);
    };

    let lastTouchY = 0;
    let lastDirection: 0 | 1 | -1 = 0;
    let touching = false;
    let lastTouchMoveAt = 0;
    let lastScrollY = window.scrollY || document.documentElement.scrollTop || 0;

    // 1 = إظهار (إصبع نازل / تمرير للأعلى)، -1 = إخفاء — استجابة فورية بلا عتبة
    const applyDirection = (direction: 1 | -1) => {
      if (direction === lastDirection) return;

      lastDirection = direction;
      setHidden(direction === -1);
    };

    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;

      touching = true;
      lastTouchMoveAt = performance.now();
      lastTouchY = touch.clientY;
      lastDirection = 0;
    };

    const onTouchMove = (event: TouchEvent) => {
      // أبقِ شريط الملف الشخصي ثابتًا ومرئيًا أثناء التمرير.
      if (currentPathRef.current === '/profile' || currentPathRef.current.startsWith('/profile/')) return;
      // لا تعمل حركة إخفاء/إظهار الأشرطة داخل شاشات القصص والواجهات المغطاة
      if (document.body.classList.contains('aani-immersive')) return;

      const touch = event.touches[0];
      if (!touch) return;

      lastTouchMoveAt = performance.now();

      // لا نتدخل أثناء النوافذ والقوائم المفتوحة
      const target = event.target as HTMLElement | null;
      if (target?.closest('[role="dialog"], [role="listbox"]')) return;

      const step = touch.clientY - lastTouchY;
      if (Math.abs(step) < 2) return;
      lastTouchY = touch.clientY;

      // عتبة صغيرة تمنع الاهتزاز وتستجيب للسحبات القصيرة من أي موضع.
      if (step > 0) applyDirection(1);
      else applyDirection(-1);
    };

    const onTouchEnd = () => {
      touching = false;
      lastScrollY = window.scrollY || document.documentElement.scrollTop || 0;
    };

    // احتياط: بعض المتصفحات لا تُطلق أحداث اللمس أثناء التمرير، فنستخدم اتجاه التمرير
    let lastScrollToggleAt = 0;
    const onScroll = () => {
      const now = performance.now();
      const y = Math.max(
        0,
        window.scrollY || 0,
        document.documentElement.scrollTop || 0,
        document.body.scrollTop || 0,
      );
      if (currentPathRef.current === '/profile' || currentPathRef.current.startsWith('/profile/')) {
        lastScrollY = y;
        applyDirection(1);
        return;
      }
      if (document.body.classList.contains('aani-immersive') || hasOpenModal()) return;
      if (touching && now - lastTouchMoveAt < 120) return;

      const delta = y - lastScrollY;
      lastScrollY = y;

      // أبقِ الوحدة ظاهرة عند أعلى الصفحة وخلال ارتداد السحب للتحديث.
      if (y <= 2) {
        applyDirection(1);
        return;
      }

      // عتبة قصيرة تمنع الارتجاف وتُظهر الوحدة قبل الوصول إلى أعلى الصفحة.
      if (Math.abs(delta) < 2) return;
      if (now - lastScrollToggleAt < 90) return;

      lastScrollToggleAt = now;

      if (delta > 0) applyDirection(-1);
      else applyDirection(1);
    };

    // بديل لسطح المكتب: عجلة الفأرة
    const onWheel = (event: WheelEvent) => {
      if (currentPathRef.current === '/profile' || currentPathRef.current.startsWith('/profile/')) {
        applyDirection(1);
        return;
      }
      if (document.body.classList.contains('aani-immersive') || hasOpenModal()) return;
      if (!event.deltaY) return;
      applyDirection(event.deltaY > 0 ? -1 : 1);
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', onWheel);
      document.body.classList.remove('aani-chrome-hidden');
    };
  }, []);

  // الشريط السفلي في الرئيسية والريلز: آلة حالات واحدة بمصدر قرار واحد.
  // أولوية القرار: اللمس (touchmove) ثم scroll احتياطاً عند غياب اللمس،
  // والحالات VISIBLE/HIDDEN/TOUCHING/MOMENTUM. عند تبدّل مصدر التمرير
  // (window أو .feed-reel-viewer أو .reels-container) يُحدَّث خط الأساس من
  // الموضع الحقيقي، ولا تُفسَّر استعادة الموضع الافتتاحي كحركة إصبع، ولا تُفقد
  // أول حركة فعلية بعد التبدل. لا preventDefault هنا: التمرير يبقى طبيعياً.
  useEffect(() => {
    setBottomNavHidden(false);

    const feedPath = path === '/' || path === '/feed';
    const reelsPath = path === '/reels';
    if (!feedPath && !reelsPath) return undefined;

    let disposed = false;
    let sourceCheckFrame: number | null = null;
    const machine = new BottomNavDirectionMachine((hidden) => {
      if (disposed) return;
      setBottomNavHidden(hidden);
    });
    machine.reset();

    const visibleReelsContainer = (): HTMLElement | null => {
      const containers = Array.from(document.querySelectorAll<HTMLElement>('.reels-container'));
      return containers.find(container => {
        if (!container.isConnected) return false;
        const style = getComputedStyle(container);
        if (style.display === 'none'
          || style.visibility === 'hidden'
          || style.opacity === '0'
          || style.pointerEvents === 'none') return false;
        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) return true;
        // WebKit قد يقتصّ عارضاً ثابتاً داخل overflow-x: clip فتكون metrics
        // التخطيط (clientWidth/clientHeight) هي الدليل الصحيح على وجوده.
        return container.clientWidth > 0 && container.clientHeight > 0;
      }) ?? null;
    };
    const activeScrollSource = (): BottomNavSource => {
      if (reelsPath) return visibleReelsContainer() ?? 'window';
      if (feedPath) {
        const viewer = visibleReelsContainer();
        if (viewer?.matches('.feed-reel-viewer')) return viewer;
      }
      return 'window';
    };
    const feedScrollTop = () => Math.max(
      0,
      window.scrollY || 0,
      document.documentElement.scrollTop || 0,
      document.body.scrollTop || 0,
    );
    const readPosition = (source: BottomNavSource) => {
      if (source === 'window') return feedScrollTop();
      // الارتداد المطاطي عند نهاية الحاوية (iOS): scrollTop قد يتجاوز الحدود،
      // فنُقرّب الموضع داخل المدى [0, max] حتى لا يُقرأ الارتداد قفزةً للأسفل
      // ولا يمنع عودة حقيقية من موضع تمرير عادي. لا يُتجاهل الارتداد كلياً.
      const max = Math.max(0, source.scrollHeight - source.clientHeight);
      return Math.min(max, Math.max(0, source.scrollTop));
    };
    const isBlockingElement = (element: Element, scrollSource: BottomNavSource) => {
      // عارض ريلز Feed هو محتوى الصفحة نفسه وليس نافذة مانعة فوقها.
      if (element.matches('.feed-reel-viewer')) return false;
      if (scrollSource !== 'window' && element === scrollSource) return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      if (style.pointerEvents === 'none') return false;
      // حوار/قائمة مركّبة بلا أبعاد (أو مخفية تماماً) ليست طبقة مانعة مقصودة.
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const blocked = () => {
      if (document.body.classList.contains('aani-immersive')) return true;
      const scrollSource = activeScrollSource();
      const dialogs = Array.from(document.querySelectorAll(
        '[role="dialog"]:not([aria-hidden="true"]):not([aria-modal="false"]):not([data-state="closed"])',
      ));
      if (dialogs.some(dialog => isBlockingElement(dialog, scrollSource))) return true;
      const popups = Array.from(document.querySelectorAll(
        '[role="menu"]:not([aria-hidden="true"]):not([data-state="closed"]), [role="listbox"]:not([aria-hidden="true"]):not([data-state="closed"])',
      ));
      return popups.some(popup => isBlockingElement(popup, scrollSource));
    };
    const activeEvent = () => {
      const source = activeScrollSource();
      return { source, position: readPosition(source) };
    };
    const syncActiveSource = () => {
      if (disposed) return;
      const { source, position } = activeEvent();
      machine.syncSource(source, position);
    };
    const scheduleSourceCheck = () => {
      if (disposed || sourceCheckFrame !== null) return;
      sourceCheckFrame = window.requestAnimationFrame(() => {
        sourceCheckFrame = null;
        syncActiveSource();
      });
    };

    const onTouchStart = (event: TouchEvent) => {
      if (disposed) return;
      const touch = event.touches[0];
      if (!touch) return;
      const { source, position } = activeEvent();
      if (blocked()) {
        machine.noteBlockedPosition(source, position);
        return;
      }
      machine.beginTouchGesture(touch.clientY, source, position, 'touch', touch.identifier, event.timeStamp);
    };
    const onTouchMove = (event: TouchEvent) => {
      if (disposed) return;
      const touch = event.touches[0];
      if (!touch) return;
      if (blocked()) return;
      // لا نستبق حالة الآلة هنا: getter «state» يُنهي الإيماءة الملغاة بعد
      // خمول، فوصول touchmove يعني أن الإصبع ما زال يتحرك والآلة تُجدّدها.
      // نفس الدالة تعالج touchmove وpointermove معاً (pointerType='touch')
      // فلا يُنفَّذ التنقل مرتين؛ والبداية/النهاية يُسجَّل مصدرها مرة واحدة.
      machine.handleTouchMove(touch.clientY, touch.clientX);
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (disposed) return;
      const { source, position } = activeEvent();
      const touch = event.changedTouches[0];
      machine.endTouchGesture(source, position, 'touch', false, touch?.identifier, event.timeStamp);
    };
    const onTouchCancel = (event: TouchEvent) => {
      if (disposed) return;
      const { source, position } = activeEvent();
      const touch = event.changedTouches[0];
      machine.endTouchGesture(source, position, 'touch', true, touch?.identifier, event.timeStamp);
    };
    // مؤشرات اللمس: Chromium يُخفي touchmove داخل منطقة slop (15px) ما لم
    // يُستهلك touchstart، فلا تصل الحركات الصغيرة (1px) كأحداث touch. أحداث
    // pointermove (pointerType='touch') ليست مكتومة، فتُغذّي الآلة نفسها
    // بالاتجاه الفعلي لكل حركة صغيرة قبل بدء التمرير الأصلي.
    // بداية/نهاية اللمسة من Touch وPointer تُربط بمعرّف كل مصدر وطابع الحدث؛
    // لذلك لا تُكرر النهاية ولا تُسقط إيماءة سريعة جديدة بسبب حدث متأخر.
    const isTouchPointer = (event: PointerEvent) => event.pointerType === 'touch';
    const onPointerDown = (event: PointerEvent) => {
      if (disposed || !isTouchPointer(event) || !event.isPrimary) return;
      const { source, position } = activeEvent();
      if (blocked()) {
        machine.noteBlockedPosition(source, position);
        return;
      }
      machine.beginTouchGesture(event.clientY, source, position, 'pointer', event.pointerId, event.timeStamp);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (disposed || !isTouchPointer(event) || !event.isPrimary) return;
      if (blocked()) return;
      machine.handleTouchMove(event.clientY, event.clientX);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (disposed || !isTouchPointer(event) || !event.isPrimary) return;
      const { source, position } = activeEvent();
      machine.endTouchGesture(source, position, 'pointer', false, event.pointerId, event.timeStamp);
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (disposed || !isTouchPointer(event) || !event.isPrimary) return;
      const { source, position } = activeEvent();
      machine.endTouchGesture(source, position, 'pointer', true, event.pointerId, event.timeStamp);
    };
    const onWindowScroll = (event: Event) => {
      if (disposed || reelsPath) return;
      if (activeScrollSource() !== 'window') return;
      if (event.target instanceof Element && event.target.closest('.reels-container')) return;
      const position = feedScrollTop();
      if (blocked()) {
        machine.noteBlockedPosition('window', position);
        return;
      }
      machine.handleScroll('window', position);
    };
    const onElementScroll = (event: Event) => {
      if (disposed) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      // عارض ريلز الرئيسية مصدر تمرير فعلي أيضاً (activeScrollSource يعيده
      // عند فتحه)، فتمريره الأصلي يجب أن يغذّي آلة الاتجاه لا أن يُتجاهل.
      if (!target.matches('.reels-container') && !target.matches('.feed-reel-viewer')) return;
      // لا يُعالج الحدث إلا من المصدر الفعلي النشط، فلا تتكرر معالجته من مصدرين.
      if (activeScrollSource() !== target) return;
      const position = readPosition(target);
      if (blocked()) {
        machine.noteBlockedPosition(target, position);
        return;
      }
      // عارض الريلز (scroll-snap y mandatory) يعيد الشريحة إلى موضعها بعد
      // رفع الإصبع (ارتداد الالتصاق). بعد إيماءة/عجلة صاعدة تُقرأ هذه الحركة
      // للأسفل كإصبع للأسفل فتُظهر الشريط خطأً؛ نُعلِم الآلة أن المصدر حاوية
      // snap حتى تتجاهل الارتداد. أي لمسة هابطة جديدة تبدأ من TOUCHING وتُظهر
      // الشريط فوراً.
      const snap = getComputedStyle(target).scrollSnapType !== 'none';
      machine.handleScroll(target, position, snap);
    };
    const onWheel = (event: WheelEvent) => {
      if (disposed || !event.deltaY) return;
      const { source, position } = activeEvent();
      if (blocked()) {
        machine.noteBlockedPosition(source, position);
        return;
      }
      machine.handleWheel(event.deltaY, source, position);
    };

    const observer = typeof MutationObserver === 'function'
      ? new MutationObserver(scheduleSourceCheck)
      : null;
    observer?.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'role'],
    });

    // مستمعو اللمس على document بـ passive: true وcapture: true (لا preventDefault):
    // التقاط مرحلة الاستماع يسجّل touchstart/touchmove/touchend/touchcancel بلا
    // تغيير في خيارات مرور المتصفح، فسحب الصور والفيديو والتمرير الأفقي والعمودي
    // كما هي، ولا يُستهلك الحدث ولا يُمنع المتصفح من تفعيل اللمس أو التمرير الأصلي.
    // ملاحظة موثوقة: passive: true يمنع تحذير المتصفح ويُبقي الحدث مروراً سريعاً
    // (لا نُبطئه بانتظار preventDefault)، ولا ندعي أنه يمنع كتم touchmove داخل
    // منطقة slop ولا أنه يمنع touchcancel — ذلك يختلف بين WebKit وChromium وWebView
    // ولا نضمنه؛ التعامل معه في الآلة عبر أحداث scroll وpointermove وتجديد اللمس.
    // المصادر الثلاثة (window و.feed-reel-viewer و.reels-container) تصل الآلة
    // نفسها عبر المسارات الموجودة (touch وpointer وscroll وwheel) على iOS وAndroid.
    document.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true, capture: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true, capture: true });
    document.addEventListener('touchcancel', onTouchCancel, { passive: true, capture: true });
    document.addEventListener('pointerdown', onPointerDown, { capture: true });
    document.addEventListener('pointermove', onPointerMove, { capture: true });
    document.addEventListener('pointerup', onPointerUp, { capture: true });
    document.addEventListener('pointercancel', onPointerCancel, { capture: true });
    window.addEventListener('scroll', onWindowScroll, { passive: true });
    document.addEventListener('scroll', onElementScroll, { capture: true, passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('resize', scheduleSourceCheck, { passive: true });
    syncActiveSource();

    return () => {
      disposed = true;
      observer?.disconnect();
      if (sourceCheckFrame !== null) window.cancelAnimationFrame(sourceCheckFrame);
      document.removeEventListener('touchstart', onTouchStart, true);
      document.removeEventListener('touchmove', onTouchMove, true);
      document.removeEventListener('touchend', onTouchEnd, true);
      document.removeEventListener('touchcancel', onTouchCancel, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointermove', onPointerMove, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onPointerCancel, true);
      window.removeEventListener('scroll', onWindowScroll);
      document.removeEventListener('scroll', onElementScroll, true);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', scheduleSourceCheck);
    };
  }, [path]);

  // لا يوجد تنقل بين التبويبات بالسحب الأفقي: التبويبات تُفتح من الشريط السفلي
  // وحده، ولا تتحرك الصفحة أفقياً عند السحب. يبقى هنا إطار الصفحة (mainRef)
  // وإيماءة الرجوع من الحافة اليمنى داخل الصفحات الفرعية للملف الشخصي فقط.
  const edgeBackRef = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);

  // إيماءة الرجوع من الحافة اليمنى داخل الصفحات الفرعية للملف الشخصي فقط.
  // لا تُحرّك الصفحة أفقياً ولا تغيّر التبويب: تستهدف سجل الصفحات عند الإفلات.
  const handleSwipeStart = (event: ReactTouchEvent) => {
    edgeBackRef.current = null;
    if (!isProfileSubView) return;
    if (document.body.classList.contains('aani-immersive') || hasOpenModal()) return;
    const touch = event.touches[0];
    if (!touch) return;
    if (touch.clientX < window.innerWidth - 56) return;
    edgeBackRef.current = { x: touch.clientX, y: touch.clientY, dx: 0, dy: 0 };
  };

  const handleSwipeMove = (event: ReactTouchEvent) => {
    const start = edgeBackRef.current;
    const touch = event.touches[0];
    if (!start || !touch) return;
    start.dx = touch.clientX - start.x;
    start.dy = touch.clientY - start.y;
  };

  const handleSwipeEnd = () => {
    const start = edgeBackRef.current;
    edgeBackRef.current = null;
    if (!start) return;
    if (start.dx <= -70 && Math.abs(start.dx) > Math.abs(start.dy)) goBackOrPush('/profile');
  };

  const [postText, setPostText] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [imagePreviewImages, setImagePreviewImages] = useState<{ file: File; dataUrl: string }[]>([]);
  const [showImagePreviewModal, setShowImagePreviewModal] = useState(false);
  const [showVideoPreviewModal, setShowVideoPreviewModal] = useState(false);
  const [videoTrim, setVideoTrim] = useState<VideoTrimRange | null>(null);
  const [videoCrop, setVideoCrop] = useState<VideoCropTransform | null>(null);
  // غلاف الفيديو الملتقط تلقائياً أو المختار من شاشة المعاينة.
  const [videoCoverFile, setVideoCoverFile] = useState<File | null>(null);
  const [videoCoverPreview, setVideoCoverPreview] = useState<string | null>(null);
  const videoPosterGenerationRef = useRef(0);
  const videoPosterPromiseRef = useRef<Promise<File> | null>(null);
  // حسابات الإشارة المختارة من شاشة معاينة الفيديو (إشارة متعددة)
  const [videoMentions, setVideoMentions] = useState<VideoMentionPerson[]>([]);
  // شاشة المتابعين/المتابَعين كاملة الشاشة — مستضافة في Shell حتى تبقى حية
  // عبر التنقل بين الملفات الشخصية، وتُعاد فتحها من سياقها المحفوظ عند الرجوع
  const [followListView, setFollowListView] = useState<{ kind: FollowListKind; targetUserId: string; restoreSession?: boolean } | null>(null);
  // شاشة الأشخاص القريبين — تُفتح من زر الدبوس في أعلى الشاشة الرئيسية فقط،
  // وتُعاد من سياقها المحفوظ عند الرجوع من ملف شخصي فُتح منها.
  const [nearbyUsersView, setNearbyUsersView] = useState<{ restoreSession?: boolean } | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ kind: FollowListKind; targetUserId: string }>).detail;
      if (!detail?.kind || !detail?.targetUserId) return;
      setFollowListView({ kind: detail.kind, targetUserId: detail.targetUserId });
    };
    window.addEventListener('aani:open-follow-list', handler);
    return () => window.removeEventListener('aani:open-follow-list', handler);
  }, []);

  // الرجوع من ملف شخصي مزار إلى مدخل قائمة المتابعين أو قائمة الأشخاص القريبين المحفوظ
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: string; kind?: FollowListKind; targetUserId?: string }>).detail;
      if (detail?.type === 'follow-list' && detail.kind && detail.targetUserId) {
        setFollowListView({ kind: detail.kind, targetUserId: detail.targetUserId, restoreSession: true });
        return;
      }
      if (detail?.type === 'nearby-users') {
        setNearbyUsersView(previous => previous ?? { restoreSession: true });
        return;
      }
      // الرجوع من ملف شخصي فُتح من بطاقة اقتراح: إعادة فتح الإشعارات على
      // تبويب «الاقتراحات» نفسه بسياقه المحفوظ (القائمة والتمرير).
      if (detail?.type === 'notifications-suggestions') {
        setOpenFollowRequestsOnOpen(false);
        setRestoreNotificationsSuggestions(true);
        setShowNotifsModal(true);
      }
    };
    window.addEventListener('aani:restore-overlay', handler);
    return () => window.removeEventListener('aani:restore-overlay', handler);
  }, []);

  // وجهة احتياطية لرجوع آمن (goBackOrPush) عندما لا يوجد سجل سابق
  useEffect(() => {
    const handler = (event: Event) => {
      const target = (event as CustomEvent<string>).detail;
      if (typeof target === 'string' && target) setLocation(target);
    };
    window.addEventListener('aani:navigate', handler);
    return () => window.removeEventListener('aani:navigate', handler);
  }, [setLocation]);

  // تنظيف عند مغادرة أي شاشة فرعية: أزل أي قفل تمرير أو طبقة تغطية متبقية
  // وصفّر حالة السحب حتى لا تبقى تحريكات أو حواجز تحجب الواجهة
  useEffect(() => {
    return () => {
      if (!isProfileSubView) return;
      window.requestAnimationFrame(() => {
        const remainingDialog = Boolean(document.querySelector(
          '[role="dialog"]:not([aria-hidden="true"]):not([aria-modal="false"]):not([data-state="closed"])',
        ));
        if (remainingDialog) return;
        document.body.style.overflow = 'unset';
        document.body.style.position = 'static';
        document.body.style.overscrollBehavior = '';
        document.body.classList.remove('overflow-hidden', 'fixed', 'inset-0');
        edgeBackRef.current = null;
      });
    };
  }, [isProfileSubView]);

  // صفّر إيماءة الحافة عند كل تغيير مسار حتى لا تُركَ إيماءة معلقة
  useEffect(() => {
    edgeBackRef.current = null;
  }, [path]);
  const [fileType, setFileType] = useState<'image' | 'video' | null>(null);
  const [destination, setDestination] = useState<PostDestination>('feed');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createError, setCreateError] = useState('');
  // مهلة النشر الكاملة (ضغط + رفع + حفظ). رُفعت إلى 90 ثانية لتستوعب استيقاظ
  // الخادم وشبكات الجوال البطيئة، وتجاوزها يفكّ القفل ويُظهر خطأً واضحاً.
  const PUBLISH_TIMEOUT_MS = 90000;
  // أقصى انتظار لمهمة "الصوت الأصلي" المشتركة. انتهاؤه لا يلغي المهمة ولا
  // يسمح ببدء إدراج ثانٍ: المهمة تبقى في الخريطة حتى تنتهي فعلياً.
  const ORIGINAL_SOUND_TASK_TIMEOUT_MS = 12000;
  // رمز المحاولة: أي محاولة جديدة (أو إغلاق النافذة) يُبطل نتائج المحاولات الأقدم
  // فلا تعدّل حالتها ولا تحفظ منشوراً بعد انتهاء مهلتها.
  const publishAttemptRef = useRef(0);
  // قفل النشر يحمل رمز المحاولة المالكة (0 = حرّ). كل محاولة تحرّره فقط إن كانت
  // لا تزال مالكة له، فلا يحرّره finally لمحاولة قديمة بعد بدء محاولة جديدة.
  const publishLockRef = useRef(0);
  // متحكم الإلغاء الجاري: يستخدمه زر X لإلغاء الرفع فوراً
  const activePublishAbortRef = useRef<AbortController | null>(null);
  // آخر وقت استجاب فيه الخادم لفحص الصحة (0 = غير مستيقظ/منتهي الصلاحية).
  // ليس علماً دائماً: يُبطَل عند أخطاء الاتصال ويُعاد فحصه بعد انتهاء صلاحيته.
  const backendAwakeRef = useRef(0);
  // مدة اعتبار الخادم مستيقظاً قبل إعادة الفحص
  const BACKEND_AWAKE_TTL_MS = 60000;
  // معرّف المنشور ثابت لكل جلسة إنشاء: إعادة المحاولة تستخدم نفس المعرّف
  // (upsert onConflict id) فلا يتكرر المنشور ولا تتكرر الوسائط المرفوعة.
  const composerPostIdRef = useRef<string | null>(null);
  const isPublishFlowOpen = showPublishOptionsSheet || showImagePreviewModal || showVideoPreviewModal || showCreateModal;
  const publishFlowWasOpenRef = useRef(false);

  useLayoutEffect(() => {
    const wasOpen = publishFlowWasOpenRef.current;
    publishFlowWasOpenRef.current = isPublishFlowOpen;
    if (wasOpen === isPublishFlowOpen) return;

    if (isPublishFlowOpen) {
      suspendBackgroundMedia('publish-flow');
    } else {
      resumeBackgroundMedia('publish-flow');
      releasePageInteraction();
    }
  }, [isPublishFlowOpen]);

  // تجهيز مسبق (Pre-Warming) لأعلى 3 أصوات افتراضية فور فتح واجهة النشر:
  // روابطها تُحفظ في الذاكرة وتُسخَّن في الكاش الشبكي ليبدأ التشغيل
  // لحظة اختيار الصورة (أقل من 50ms) دون أي استعلام في المسار الحرج
  useEffect(() => {
    if (!isPublishFlowOpen) return;
    // تنشيط صامت لسياق الصوت فور فتح واجهة النشر (داخل إيماءة المستخدم):
    // جعل الجلسة موثوقة للتشغيل الفوري التلقائي بلمح البصر بلا حظر
    warmAudioContext();
    void warmDefaultSounds();
  }, [isPublishFlowOpen]);

  // وسوم مُهيّأة لشاشة إنشاء المنشور (إشارات اختيرت أثناء معاينة الفيديو)
  const initialCreateTags = useMemo<PostMetadataTag[]>(() => videoMentions.map(person => {
    // استخدم الاسم الظاهر الحقيقي مع تجاهل الأسماء الافتراضية (مثل "New member")
    const taggedName = displayName({
      display_name: person.display_name,
      full_name: person.full_name,
      username: person.username,
    });
    return {
      kind: 'mention' as const,
      label: person.username,
      href: `/profile/${person.id}`,
      profileId: person.id,
      ...(taggedName ? { displayName: taggedName } : {}),
    };
  }), [videoMentions]);

  // معاينات الملفات: إنشاء الروابط مرة واحدة لكل ملف مع تنظيفها بعد الاستخدام
  const filePreviews = useMemo(
    () => selectedFiles.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [selectedFiles]
  );

  useEffect(() => {
    if (filePreviews.length === 0) return;
    return () => filePreviews.forEach((preview) => URL.revokeObjectURL(preview.url));
  }, [filePreviews]);

  // مرجع لملفات المنشور الجاري إنشاؤه (يُستخدم في أحداث نظام الأصوات)
  const selectedFilesRef = useRef(selectedFiles);
  selectedFilesRef.current = selectedFiles;
  // سجل الأصوات المقترحة تلقائياً (الأحدث أولاً) — يُحفظ في الذاكرة والجلسة
  // (sessionStorage) ويُستبعد كله عند الاقتراح التالي: لا تكرار نهائياً
  // بين المتتاليات ولا عند الخروج والدخول المتكرر من شاشة النشر
  const RECENT_SUGGESTED_LIMIT = 6;
  const recentSuggestedSoundIdsRef = useRef<string[]>([]);
  const readRecentSuggestedSoundIds = (): string[] => {
    if (recentSuggestedSoundIdsRef.current.length > 0) return recentSuggestedSoundIdsRef.current;
    try {
      const stored = window.sessionStorage.getItem('aani:recent-suggested-sound-ids');
      if (stored) {
        const parsed = JSON.parse(stored) as unknown;
        if (Array.isArray(parsed)) {
          recentSuggestedSoundIdsRef.current = parsed.filter((id): id is string => typeof id === 'string');
        }
      }
    } catch { /* قد يكون التخزين معطلاً في هذا السياق */ }
    return recentSuggestedSoundIdsRef.current;
  };
  const rememberSuggestedSoundId = (soundId: string) => {
    const next = [soundId, ...readRecentSuggestedSoundIds().filter(id => id !== soundId)].slice(0, RECENT_SUGGESTED_LIMIT);
    recentSuggestedSoundIdsRef.current = next;
    try {
      window.sessionStorage.setItem('aani:recent-suggested-sound-ids', JSON.stringify(next));
    } catch { /* قد يكون التخزين معطلاً في هذا السياق */ }
  };
  const pendingSoundRef = useRef(pendingSound);
  pendingSoundRef.current = pendingSound;
  const imagePickerPreparedSoundIdRef = useRef<string | null>(null);

  useEffect(() => {
    // ابدأ تجهيز قائمة الصوت مبكراً؛ اختيار الصورة يستهلك هذه القائمة محلياً.
    void warmDefaultSounds();
    const unlockAudio = () => {
      void unlockNotificationAudio();
      // تنشيط صامت لسياق الصوت (Silent Web Audio Warm-up): فتح سياسة التشغيل التلقائي
      warmAudioContext();
      // تحديث قائمة الأصوات المقترحة من أول لمسة في التطبيق
      void warmDefaultSounds();
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio);
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  useEffect(() => {
    if (!supabaseConfigured || !userId) return undefined;
    const handleCallLog = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (!isCallLogEventDetail(detail) || handledCallLogsRef.current.has(detail.callId)) return;
      handledCallLogsRef.current.add(detail.callId);
      if (handledCallLogsRef.current.size > 250) {
        const oldestCallId = handledCallLogsRef.current.values().next().value;
        if (oldestCallId) handledCallLogsRef.current.delete(oldestCallId);
      }
      const content = `[aani-call:v1]${JSON.stringify({
        callId: detail.callId,
        mode: detail.mode,
        outcome: detail.outcome,
        durationSeconds: detail.durationSeconds,
      })}`;
      void (async () => {
        try {
          const { error } = await supabase.from('messages').insert({
            id: createCallLogMessageId(),
            sender_id: userId,
            recipient_id: detail.recipientId,
            content,
          });
          if (error) throw error;
        } catch (error) {
          handledCallLogsRef.current.delete(detail.callId);
          console.error('[calls] تعذر حفظ سجل المكالمة في المحادثة:', error);
        }
      })();
    };
    window.addEventListener(CALL_LOG_EVENT, handleCallLog);
    return () => window.removeEventListener(CALL_LOG_EVENT, handleCallLog);
  }, [userId]);

  useEffect(() => {
    if (!supabaseConfigured || !userId) {
      setUnreadCount(0);
      return;
    }
    let active = true;
    void supabase.from('notifications').select('id', { count: 'exact' }).eq('user_id', userId).not('type', 'in', LEGACY_NOTIFICATION_TYPE_FILTER).eq('is_read', false).then(({ count, error }) => {
      if (active && !error) setUnreadCount(count || 0);
    });
    return () => { active = false; };
  }, [userId, showNotifsModal]);

  // شارة الرسائل غير المقروءة: حساب أولي عند بدء الجلسة،
  // وإعادة حساب عند كل دخول شاشة الرسائل (بعد تعليم الرسائل مقروءة)
  useEffect(() => {
    if (!supabaseConfigured || !userId) {
      setMessagesUnreadCount(0);
      return;
    }
    void fetchUnreadMessagesCount(userId).then(count => {
      if (count !== null) setMessagesUnreadCount(count);
    });
  }, [userId, isMessagesScreenNow]);

  const refreshMessagesUnreadCount = useCallback(() => {
    if (!supabaseConfigured || !userId) return;
    if (messagesCountTimerRef.current !== null) window.clearTimeout(messagesCountTimerRef.current);
    messagesCountTimerRef.current = window.setTimeout(() => {
      messagesCountTimerRef.current = null;
      void fetchUnreadMessagesCount(userId).then(count => {
        if (count !== null) setMessagesUnreadCount(count);
      });
    }, 120);
  }, [userId]);

  useEffect(() => () => {
    if (messagesCountTimerRef.current !== null) window.clearTimeout(messagesCountTimerRef.current);
  }, []);

  // دورة حياة قناة الشارة: المتتبع نفسه المستخدم لقنوات MessagesPage، لكن
  // بمؤقت و«جيل» خاصين بهذه القناة. لا قناة مغلقة أو فاشلة تبقى بلا إعادة
  // إنشاء، ولا مؤقتات مكررة، ولا نداء من قناة قديمة يمس حالة مستخدم جديد.
  const messagesDeliveryReceipts = useMemo(
    () => createMessagesDeliveryReceipts({
      userId,
      markDelivered: async messageIds => {
        const { error } = await supabase.rpc('aani_mark_messages_delivered', { p_message_ids: messageIds });
        return { error };
      },
      markInboxDelivered: async () => {
        const { error } = await supabase.rpc('aani_mark_inbox_messages_delivered');
        return { error };
      },
      onError: (rpc, error) => console.warn(`[messages] تعذر تأكيد تسليم الرسائل (${rpc}):`, error),
    }),
    [userId],
  );

  const unreadRealtimeLifecycle = useMemo(
    () => createRealtimeChannelLifecycle({
      id: 'unread',
      supervisor: unreadRealtimeSupervisorRef.current,
      onResync: () => {
        // الشارة كما هي، ثم تأكيد تعويضي للرسائل التي فاتت أثناء الانقطاع.
        refreshMessagesUnreadCount();
        messagesDeliveryReceipts.confirmMissed();
      },
      onRecreate: () => setUnreadRealtimeEpoch(epoch => epoch + 1),
      onStatusError: (status, error) => console.warn(`[messages] Realtime unread ${status}:`, error),
      setTimer: (handler, timeout) => window.setTimeout(handler, timeout),
      clearTimer: handle => window.clearTimeout(handle),
    }),
    [messagesDeliveryReceipts, refreshMessagesUnreadCount],
  );

  // استماع Realtime لجدول messages: أي رسالة واردة أو تعليم قراءة أو حذف
  // يُحدّث شارة الرسائل فوراً دون الحاجة لفتح واجهة المحادثات، ويُمرّر الحدث
  // نفسه إلى MessagesPage عبر الناقل الداخلي، فتصل القائمة والخيط من الـpayload
  // مباشرةً حتى لو كانت قنوات الصفحة غير مشتركة أو فاتتها الأحداث.
  useEffect(() => {
    if (!supabaseConfigured || !userId) return undefined;
    let removedByUs = false;
    const token = unreadRealtimeLifecycle.begin();
    // الـepoch في اسم القناة يضمن قناة جديدة فعلاً عند إعادة الإنشاء، ولا
    // يعيد العميل قناة قديمة ما زالت في قائمة قنواته.
    const channel = supabase.channel(`aani-messages-unread-${userId}-${unreadRealtimeEpoch}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `recipient_id=eq.${userId}`,
      }, payload => {
        publishMessagesRealtimeEvent(messagesRealtimeEventFromPayload('INSERT', payload));
        refreshMessagesUnreadCount();
        // تأكيد استلام فوري بلا انتظار: فشله لا يمس الحدث الداخلي ولا الشارة.
        messagesDeliveryReceipts.confirmIncoming(payload.new);
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `recipient_id=eq.${userId}`,
      }, payload => {
        publishMessagesRealtimeEvent(messagesRealtimeEventFromPayload('UPDATE', payload));
        refreshMessagesUnreadCount();
      })
      .subscribe((status, statusError) => {
        // SUBSCRIBED يؤكد الاشتراك ويطلب مزامنة تعويضية واحدة للشارة؛ أي حالة
        // أخرى تُجدول إعادة إنشاء مؤجلة بدل ترك القناة ميتة.
        if (removedByUs) return;
        unreadRealtimeLifecycle.handleStatus(token, status, statusError);
      });
    return () => {
      removedByUs = true;
      unreadRealtimeLifecycle.finish(token);
      void supabase.removeChannel(channel);
    };
  }, [userId, unreadRealtimeEpoch, unreadRealtimeLifecycle, messagesDeliveryReceipts, refreshMessagesUnreadCount]);

  useEffect(() => {
    if (!supabaseConfigured || !userId) return undefined;
    let countRefreshTimer: number | null = null;
    const refreshUnreadCount = () => {
      if (countRefreshTimer !== null) window.clearTimeout(countRefreshTimer);
      countRefreshTimer = window.setTimeout(() => {
        countRefreshTimer = null;
        void supabase.from('notifications').select('id', { count: 'exact' }).eq('user_id', userId).not('type', 'in', LEGACY_NOTIFICATION_TYPE_FILTER).eq('is_read', false).then(({ count, error }) => {
          if (!error) setUnreadCount(count || 0);
        });
      }, 80);
    };
    // فتح الوجهة الصحيحة للإشعار — قرار واحد نقي (`notificationTargets`)
    // يغطي الأنواع الـ18 بنفس مسارات Push، ثم تُنفَّذ الوجهة هنا.
    const openRealtimeNotification = async (notification: RealtimeNotification) => {
      const route = realtimeNotificationRoute({
        type: notification.type,
        actorId: notification.actor_id,
        userId,
        contentKind: notification.content_kind,
        referenceId: notification.reference_id,
        entityId: notification.entity_id,
        commentId: notification.comment_id,
        postId: notification.post_id,
      });

      if (route.kind === 'profile') {
        setLocation(`/profile/${encodeURIComponent(route.actorId)}`);
        return;
      }
      if (route.kind === 'followRequests') {
        requestOpenFollowRequests();
        return;
      }
      if (route.kind === 'messages') {
        setLocation(`/messages/${encodeURIComponent(route.actorId)}`);
        return;
      }
      // إشعارات الستوري: تُفتح الستوري نفسها لا منشوراً (القرار في
      // notificationTargets: صاحبها صاحب الإشعار إلا الإشارة فلمن أشار).
      if (route.kind === 'story') {
        onOpenStory(route.storyId, route.ownerId);
        setLocation('/feed');
        return;
      }
      if (route.kind === 'none') return;

      if (route.kind === 'comments') {
        let postId = route.postId;
        // إشعار تعليق قد يحمل comment_id فقط: نستخرج post_id من جدول comments
        if (!postId && supabaseConfigured) {
          const { data: commentRow } = await supabase
            .from('comments')
            .select('post_id')
            .eq('id', route.commentId)
            .maybeSingle();
          if (typeof commentRow?.post_id === 'string') postId = commentRow.post_id;
        }
        if (!postId) return;
        onOpenComments(postId, route.commentId);
        setLocation(`/post/${encodeURIComponent(postId)}?commentId=${encodeURIComponent(route.commentId)}`);
        return;
      }

      const postId = route.postId;
      // الريلز: من عمود type الفعلي، مع content_kind كقيمة احتياطية
      let isReel = notification.content_kind === 'reel';
      if (supabaseConfigured) {
        try {
          const { data: postRow } = await supabase
            .from('posts')
            .select('type')
            .eq('id', postId)
            .maybeSingle();
          if (postRow?.type) isReel = postRow.type === 'reel';
        } catch {
          /* نكمل بالمنشور العادي عند تعذر الاستعلام */
        }
      }
      if (isReel) {
        setLocation(`/reels?openReel=${encodeURIComponent(postId)}`);
      } else {
        setLocation(`/post/${encodeURIComponent(postId)}`);
      }
    };

    // تنبيه منبثق فوري لكل أنواع الإشعارات مع اسم صاحب الإشعار
    const showRealtimeToast = (notification: RealtimeNotification) => {
      if (showNotifsModalRef.current) return;
      const type = String(notification.type ?? '');
      const actorId = String(notification.actor_id ?? '');

      // داخل شاشة الرسائل تُحدَّث القائمة لحظياً، فلا داعي للتنبيه المنبثق
      if (['message', 'new_message'].includes(type) && currentPathRef.current.startsWith('/messages')) return;

      // بطاقة الإشعار الزجاجية بدل toast عام: الاسم والفعل، والضغط يفتح الوجهة
      // نفسها التي يفتحها الإشعار. التجميع بمعرّف الفاعل الحقيقي لا باسمه.
      const notice = (actorName: string) => showNotificationBanner(
        {
          id: String(notification.id || `${type}:${actorId || 'unknown'}:${Date.now()}`),
          actorId,
          actorName,
          // نفس فعل Push لنفس النوع (notificationCopy)، بلا «تفاعل جديد» ولا
          // «تعليق جديد» ولا «متابع جديد» كنص للبطاقة.
          body: notificationActionFor(type, {
            contentKind: notification.content_kind,
            hasComment: Boolean(notification.comment_id),
          }),
          createdAt: Date.now(),
        },
        () => { void openRealtimeNotification(notification); },
      );

      // بلا معرّف فاعل: لا استعلام ملف، ولا هوية مخترعة. تُعرض البطاقة باسم
      // «آني» الاحتياطي وبلا صورة، ويبقى actorId فارغاً فلا تُجمع هذه البطاقة
      // مع أي شخص آخر.
      if (!actorId) {
        notice('آني');
        return;
      }

      void supabase.from('profiles')
        .select('display_name, full_name, username, is_verified')
        .eq('id', actorId)
        .maybeSingle()
        .then(
          ({ data }) => {
            notice(displayName(data as { display_name?: string | null; full_name?: string | null; username?: string | null } | null) || 'مستخدم');
          },
          // فشل القراءة لا يمنع البطاقة: الاسم الاحتياطي وحده بلا هوية مخترعة.
          () => {
            notice('مستخدم');
          },
        );
    };
    const channel = supabase.channel(`aani-notifications-${userId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, payload => {
        const notification = payload.new as RealtimeNotification;
        const notificationId = typeof notification.id === 'string' ? notification.id : '';
        if (notificationId && !seenNotificationIdsRef.current.has(notificationId)) {
          seenNotificationIdsRef.current.add(notificationId);
          if (seenNotificationIdsRef.current.size > 250) {
            const oldestId = seenNotificationIdsRef.current.values().next().value;
            if (oldestId) seenNotificationIdsRef.current.delete(oldestId);
          }
          const notificationType = String(notification.type || '');
          // الإشعارات القديمة للرسائل/المكالمات لا تُحتسب في شارة القائمة
          // العامة ولا تُنبّه؛ مسار الرسائل/المكالمات يبقى كما هو.
          if (!isLegacyMessageCallNotification(notificationType)) {
            if (['message', 'new_message'].includes(notificationType)
              && profile?.notification_settings?.messages !== false) playMessageChime();
            // زيادة فورية للشارة قبل وصول نتيجة الاستعلام المضاد
            if (notification.is_read === false) setUnreadCount(current => current + 1);
            // إشعار الإدارة العام تعرضه الفقاعة المستقلة في الرئيسية؛ لا نكرره كبطاقة منبثقة.
            if (notificationType !== ADMIN_BROADCAST_TYPE) void showRealtimeToast(notification);
          }
        }
        refreshUnreadCount();
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      }, refreshUnreadCount)
      .subscribe();
    return () => {
      if (countRefreshTimer !== null) window.clearTimeout(countRefreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [profile?.notification_settings?.messages, requestOpenFollowRequests, setLocation, userId, onOpenComments, onOpenStory]);

  // إعادة الاتصال التلقائي: عند عودة التطبيق من الخلفية أو رجوع الشبكة
  // تُعاد القنوات للاشتراك (عبر realtimeReconnect) ويُعاد حساب كل عدّادات
  // الشارات لمحاذاة الحالة الفعلية في قاعدة البيانات
  useEffect(() => {
    if (!supabaseConfigured || !userId) return undefined;
    return registerRealtimeReconnect(() => {
      void supabase.from('notifications').select('id', { count: 'exact' }).eq('user_id', userId).not('type', 'in', LEGACY_NOTIFICATION_TYPE_FILTER).eq('is_read', false).then(({ count, error }) => {
        if (!error) setUnreadCount(count || 0);
      });
      void fetchUnreadMessagesCount(userId).then(count => {
        if (count !== null) setMessagesUnreadCount(count);
      });
      // عودة الـWebSocket وحدها لا تعني أن القناة ما زالت مشتركة: قناة أُغلقت
      // أو فشل اشتراكها تُجدوَل لإعادة الإنشاء بدل أن تبقى ميتة.
      unreadRealtimeLifecycle.ensureHealthy();
    });
  }, [userId, unreadRealtimeLifecycle]);

  // Select and start the cached suggestion during the trusted tap that opens
  // the native file picker, before the OS dialog can consume transient activation.
  const prepareSuggestedSound = (): string | null => {
    if (pendingSoundRef.current?.origin === 'user') return null;
    const chosen = pickDefaultSound(readRecentSuggestedSoundIds());
    if (!chosen?.source_video_url) {
      const fallback = pendingSoundRef.current;
      if (fallback?.origin === 'auto' && fallback.sourceVideoUrl) {
        const url = fallback.previewUrl || fallback.sourceVideoUrl;
        previewAudio({
          id: fallback.id,
          url,
          ...(fallback.previewUrl ? { fallbackUrl: fallback.sourceVideoUrl } : {}),
        });
        return fallback.id;
      }
      return null;
    }

    const nextSound = {
      id: chosen.id,
      title: chosen.title,
      sourceVideoUrl: chosen.source_video_url,
      previewUrl: chosen.preview_url || null,
      soundTrim: null,
      origin: 'auto' as const,
    };
    rememberSuggestedSoundId(chosen.id);
    pendingSoundRef.current = nextSound;
    setPendingSound(nextSound);
    previewAudio({
      id: chosen.id,
      url: nextSound.previewUrl || chosen.source_video_url,
      ...(nextSound.previewUrl ? { fallbackUrl: chosen.source_video_url } : {}),
    });
    return chosen.id;
  };

  const attachWarmedSound = (): boolean => {
    if (pendingSoundRef.current?.origin === 'user') return true;
    return Boolean(prepareSuggestedSound());
  };

  const handleImagePickerStart = () => {
    suspendBackgroundMedia('media-picker');
    imagePickerPreparedSoundIdRef.current = prepareSuggestedSound();
  };

  const handleImagePickerCancel = () => {
    resumeBackgroundMedia('media-picker');
    const preparedId = imagePickerPreparedSoundIdRef.current;
    imagePickerPreparedSoundIdRef.current = null;
    if (!preparedId) return;
    const current = pendingSoundRef.current;
    if (current?.origin !== 'auto' || current.id !== preparedId) return;
    stopAudioEngine();
    pendingSoundRef.current = null;
    setPendingSound(null);
  };

  const handleSelectPublishImages = async (files: File[]) => {
    resumeBackgroundMedia('media-picker');
    if (!files.length) return;
    setShowVideoPreviewModal(false);
    setVideoTrim(null);
    setVideoCrop(null);
    setDestination('feed');
    setCreateError('');
    setAutoSoundMedia(false);
    // The picker tap normally started the sound before opening the OS dialog.
    // If no cached URL existed then, retry synchronously here and fetch only as fallback.
    const preparedSoundId = imagePickerPreparedSoundIdRef.current;
    imagePickerPreparedSoundIdRef.current = null;
    if (!preparedSoundId && !attachWarmedSound()) void suggestTrendingSound();
    try {
      const previews = await Promise.all(files.map(async file => ({ file, dataUrl: await fileAsDataUrl(file) })));
      setSelectedFiles(previews.map(preview => preview.file));
      setFileType('image');
      setImagePreviewImages(previews);
      setShowPublishOptionsSheet(false);
      setShowCreateModal(false);
      setShowImagePreviewModal(true);
    } catch {
      setShowPublishOptionsSheet(false);
      setCreateError('تعذر تجهيز الصور المختارة. حاول اختيارها مرة أخرى.');
    }
  };

  const handleImagePreviewChange = (images: { file: File; dataUrl: string }[]) => {
    setImagePreviewImages(images);
    setSelectedFiles(images.map(image => image.file));
  };

  const handleComposePickImage = () => {
    handleImagePickerStart();
    const input = document.getElementById('native-image-input');
    if (input instanceof HTMLInputElement) input.click();
  };

  const handleComposePickVideo = () => {
    const input = document.getElementById('native-video-input');
    if (input instanceof HTMLInputElement) input.click();
  };

  const closeImagePreview = () => {
    setShowImagePreviewModal(false);
    setImagePreviewImages([]);
    setSelectedFiles([]);
    setFileType(null);
    setImagePostTags([]);
    // الخروج من شاشة النشر يوقف الصوت ويفرغ المقترح —
    // فالدخول التالي يقترح صوتاً مختلفاً عشوائياً (بلا تكرار)
    stopAudioEngine();
    setPendingSound(null);
  };

  const handleSelectPublishVideo = (file: File) => {
    if (!file.type.startsWith('video/')) return;
    setShowPublishOptionsSheet(false);
    setShowImagePreviewModal(false);
    setImagePreviewImages([]);
    setShowCreateModal(false);
    setSelectedFiles([file]);
    setPostText('');
    setFileType('video');
    setDestination(path === '/reels' ? 'reels' : 'feed');
    setVideoTrim(null);
    setVideoCrop(null);
    setCreateError('');
    setAutoSoundMedia(false);
    clearVideoCover();
    setVideoMentions([]);
    setShowVideoPreviewModal(true);

    const generation = ++videoPosterGenerationRef.current;
    const posterPromise = createVideoPoster(file);
    videoPosterPromiseRef.current = posterPromise;
    void posterPromise.then(poster => {
      if (generation !== videoPosterGenerationRef.current) return;
      const previewUrl = URL.createObjectURL(poster);
      setVideoCoverFile(poster);
      setVideoCoverPreview(previewUrl);
    }).catch(error => {
      if (generation === videoPosterGenerationRef.current) {
        console.warn('[media] تعذر إنشاء غلاف تلقائي للفيديو:', error);
      }
    });
  };

  const clearVideoCover = () => {
    videoPosterGenerationRef.current += 1;
    videoPosterPromiseRef.current = null;
    if (videoCoverPreview) URL.revokeObjectURL(videoCoverPreview);
    setVideoCoverFile(null);
    setVideoCoverPreview(null);
  };

  const handleVideoCoverChange = (cover: File | null, previewUrl: string | null) => {
    videoPosterGenerationRef.current += 1;
    videoPosterPromiseRef.current = cover ? Promise.resolve(cover) : null;
    if (videoCoverPreview && videoCoverPreview !== previewUrl) URL.revokeObjectURL(videoCoverPreview);
    setVideoCoverFile(cover);
    setVideoCoverPreview(previewUrl);
  };

  const handleVideoMentionSelect = (person: VideoMentionPerson) => {
    setVideoMentions(current => current.some(item => item.id === person.id) ? current : [...current, person]);
  };

  const handleVideoMentionDeselect = (personId: string) => {
    setVideoMentions(current => current.filter(item => item.id !== personId));
  };

  const closeVideoPreview = () => {
    setShowVideoPreviewModal(false);
    setSelectedFiles([]);
    setVideoTrim(null);
    setVideoCrop(null);
    setFileType(null);
    setDestination('feed');
    clearVideoCover();
    setVideoMentions([]);
    setAutoSoundMedia(false);
    stopAudioEngine();
    setPendingSound(null);
  };

  // إزالة الخلفية التلقائية المولدة من الصوت (بعدها يكتب نصاً أو يختار وسائط يدوياً)
  const clearAutoSoundMedia = () => {
    setSelectedFiles([]);
    setAutoSoundMedia(false);
  };

  // استبدال الخلفية التلقائية بوسائط يدوية (فيديو/صورة) من الاستوديو
  const replaceAutoSoundMedia = () => {
    setAutoSoundMedia(false);
    setShowCreateModal(false);
    setShowPublishOptionsSheet(true);
  };

  // النشر المباشر من الشاشة الموحدة لمنشورات الصور:
  // يجمع الوسائط المقصوصة + الوصف + الوسوم + الصوت (sound_id وأوقات الاقتصاص) في طلب واحد
  const handleImagePublishDirect = (croppedImages: { file: File; dataUrl: string }[]) => {
    setShowImagePreviewModal(false);
    setImagePreviewImages([]);
    handlePublish(imagePostTags, destination, croppedImages.map(image => image.file), 'image');
  };

  // الاقتراح الذكي: صوت عشوائي مختلف في كل مرة تتغير فيها الصورة
  // (ترتيب عشوائي على مستوى قاعدة البيانات ORDER BY random() عبر دالة
  // ترحيل 20270112000000، مع احتياط خلط محلي إن لم تُطبَّق الدالة بعد)
  const suggestTrendingSound = async () => {
    if (!supabaseConfigured) return;
    // لا تقترح فوق صوت اختاره المستخدم يدوياً من مكتبة الأصوات — الإلغاء (X) يعيد الاقتراح في المرة القادمة
    if (pendingSoundRef.current?.origin === 'user') return;
    try {
      let soundRows: { id: string; title: string; source_video_url: string | null }[] = [];
      // ترتيب عشوائي في SQL (ORDER BY random() LIMIT 10) — أسرع وأكثر عشوائية
      const randomized = await supabase.rpc('random_trending_sounds', { pool_size: 10 });
      if (!randomized.error && Array.isArray(randomized.data) && randomized.data.length > 0) {
        soundRows = randomized.data as typeof soundRows;
      } else {
        // الاحتياط: قاعدة بيانات بلا دالة الترتيب العشوائي بعد → استعلام عادي + خلط محلي
        const { data: fallbackRows, error: fallbackError } = await supabase
          .from('sounds')
          .select('id, title, source_video_url')
          .order('created_at', { ascending: false })
          .limit(30);
        if (fallbackError) return;
        const pool = (fallbackRows || []) as typeof soundRows;
        for (let index = pool.length - 1; index > 0; index--) {
          const swap = Math.floor(Math.random() * (index + 1));
          [pool[index], pool[swap]] = [pool[swap], pool[index]];
        }
        soundRows = pool.slice(0, 10);
      }
      if (soundRows.length === 0) return;
      // استبعد كل الأصوات المقترحة مؤخراً (سجل الجلسة: الأحدث أولاً) — لا تكرار نهائياً
      const recentIds = readRecentSuggestedSoundIds();
      const fresh = recentIds.length > 0 ? soundRows.filter(sound => !recentIds.includes(sound.id)) : soundRows;
      const candidates = fresh.length > 0 ? fresh : soundRows;
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      rememberSuggestedSoundId(chosen.id);
      setPendingSound({
        id: chosen.id,
        title: chosen.title,
        sourceVideoUrl: chosen.source_video_url || null,
        soundTrim: null,
        origin: 'auto',
      });
      // شغّل رابط الفيديو الأصلي بالبث المباشر؛ تخزين RAM مخصص حصراً
      // لروابط preview_url الصوتية الصغيرة التي جرى تسخينها مسبقاً.
      if (chosen.source_video_url) {
        // رابط ImageKit: يُوقَّع قبل التشغيل عند تفعيل التوقيع الإلزامي.
        void resolveMediaUrl(chosen.source_video_url).then(signedUrl => {
          if (!signedUrl) return;
          playInstant(signedUrl, {
            loop: true,
            onError: () => undefined,
          });
        });
      }
    } catch {
      // فشل الاقتراح لا يعطل مسار النشر
    }
  };

  const continueToVideoCaption = (range: VideoTrimRange, crop: VideoCropTransform) => {
    setVideoTrim(range);
    setVideoCrop(crop);
    setShowVideoPreviewModal(false);
    setShowCreateModal(true);
  };

  const handlePublish = (postMetadata: PostMetadataTag[] = [], postDestination: PostDestination = destination, filesOverride?: File[], fileTypeOverride?: 'image' | 'video' | null) => {
    // منع النقر المتكرر: لا محاولة ثانية قبل انتهاء الحالية أو فكّ قفلها
    if (publishLockRef.current !== 0) return;
    // إيقاف معاينة الصوت فوراً لحظة النقر على النشر
    stopAudioEngine();
    if (!supabaseConfigured) {
      setCreateError('إعدادات الاتصال بقاعدة البيانات غير مكتملة في Secrets.');
      return;
    }

    const content = postText.trim();
    // الوسائط قد تأتي مباشرة من الشاشة الموحدة (الصور المقصوصة) أو من حالة النافذة
    const files = filesOverride ?? [...selectedFiles];
    const mediaType = fileTypeOverride !== undefined ? fileTypeOverride : fileType;
    const trim = videoTrim;
    const crop = videoCrop;
    const metadata = [...postMetadata];
    // مصفوفة معرفات المشار إليهم الصريحة (UUIDs) تُخزَّن مع المنشور للسؤال السريع في تبويب «المشار فيها»
    const taggedUserIds = Array.from(new Set(
      metadata
        .filter(tag => tag.kind === 'mention' && tag.profileId)
        .map(tag => tag.profileId as string),
    ));
    const taggedUsersTag: PostMetadataTag | null = taggedUserIds.length > 0
      ? { kind: 'tagged_users', label: 'إشارات', href: '', profileIds: taggedUserIds }
      : null;
    // غلاف الفيديو المختار في المعاينة (يُرفع فقط عند نشر فيديو)
    const coverFile = mediaType === 'video' ? videoCoverFile : null;
        // الصوت المختار من مكتبة الأصوات (preview_url الخفيف أولاً) مع ترميز
        // HTML5 (#t=start,end) لزمني الاقتصاص — يقرأه المشغل مباشرة
        const borrowedSoundBase = pendingSound?.previewUrl || pendingSound?.sourceVideoUrl || null;
        const borrowedAudioUrl = borrowedSoundBase
          ? (pendingSound?.soundTrim && pendingSound.soundTrim.end > pendingSound.soundTrim.start
            ? appendVideoTrimFragment(borrowedSoundBase, pendingSound.soundTrim)
            : borrowedSoundBase)
          : null;
    if (!content && files.length === 0 && metadata.length === 0) return;
    if (Array.from(content).length > 2000) {
      setCreateError('نص المنشور يتجاوز الحد الأقصى البالغ 2000 حرف. اختصر النص قبل النشر.');
      return;
    }

    // رمز المحاولة الجديدة يُنشأ قبل القفل، فيكون القفل ملكاً لها وحدها.
    // القفل يُفكّ فور بدء المحاولة (لا ينتظر أي await) ويُحرَّر عند النجاح أو
    // الفشل أو انتهاء المهلة — وبواسطة مالكه فقط.
    const attemptToken = ++publishAttemptRef.current;
    publishLockRef.current = attemptToken;
    setCreateError('');
    setIsSubmitting(true);
    // هل كانت نافذة الإنشاء مفتوحة؟ (مسار الصور المقصوصة ينشر بلا نافذة نص)
    const composerOpen = showCreateModal;

    // معرّف ثابت لجلسة الإنشاء: نفس المعرّف في كل إعادة محاولة (upsert على id)
    // يمنع إنشاء منشور مكرر إذا انتهت المهلة وكان الطلب قد وصل إلى الخادم.
    const postId = composerPostIdRef.current ?? createPostId();
    composerPostIdRef.current = postId;
    const mediaAssetId = mediaType === 'video' && files.length > 0 ? createPostId() : null;
    const pendingPosterPromise = mediaType === 'video'
      ? videoPosterPromiseRef.current?.catch(() => null) ?? null
      : null;
    const createdAt = new Date().toISOString();
    const mediaObjectUrls = files.map(file => URL.createObjectURL(file));
    const localPosterUrl = coverFile ? URL.createObjectURL(coverFile) : null;
    const objectUrls = [...mediaObjectUrls, ...(localPosterUrl ? [localPosterUrl] : [])];
    const localMediaUrls = mediaObjectUrls.map((url, index) => mediaType === 'video' ? buildVideoMediaUrl(url, trim, crop) : appendImageMediaAspect(url, files[index].name));
    const type: Post['type'] = files.length === 0 ? 'text' : mediaType === 'image' ? 'photo' : 'reel';
    const author = profile || {
      id: userId,
      username: '',
      full_name: '',
      avatar_url: null,
      bio: '',
    };
    const optimisticPost: Post = {
      id: postId,
      user_id: userId,
      content,
      post_metadata: [
        ...metadata,
        ...(taggedUsersTag ? [taggedUsersTag] : []),
        ...(localPosterUrl ? [{ kind: 'cover' as const, label: 'غلاف', href: localPosterUrl }] : []),
      ],
      tagged_user_ids: taggedUserIds,
      audio_url: borrowedAudioUrl ?? null,
      audio_title: pendingSound?.title ?? null,
      sound_id: pendingSound?.id ?? null,
      media_url: localMediaUrls[0] || null,
      media_urls: localMediaUrls.length > 0 ? localMediaUrls : null,
      media_asset_id: mediaAssetId,
      type,
      destination: postDestination,
      created_at: createdAt,
      author,
      likes_count: 0,
      comments_count: 0,
      reposts_count: 0,
      likes: [],
      comments: [],
    };

    let attemptInProgress = false;
    let mediaAssetRecordCreated = false;
    // ImageKit: المسار معرّف للسجل فقط؛ الرابط النهائي يعود من نتيجة الرفع
    let mediaAssetPaths: { originalPath: string; posterPath: string | null } | null = null;
    let posterUploadUrl: string | null = null;
    // إلغاء النشر: متحكم جديد مع كل محاولة — يبطل الضغط والعزل والرفع الجاري
    const attemptAbort: { controller: AbortController | null } = { controller: null };
    const isCurrentAttempt = () => attemptToken === publishAttemptRef.current;
    // تحرير القفل: فقط إن كانت هذه المحاولة لا تزال مالكته
    const releasePublishLock = () => {
      if (publishLockRef.current === attemptToken) publishLockRef.current = 0;
    };
    const isAbortLike = (value: unknown) => {
      const name = (value as { name?: string } | null)?.name;
      return name === 'AbortError' || name === 'TimeoutError';
    };
    // إرفاق إشارة الإلغاء بطلب Supabase إن كانت المكتبة المثبتة تدعمها
    // (postgrest-js 2.x يوفر .abortSignal). الفحص وقت التشغيل يجعل الأمر آمناً
    // مع أي إصدار: عند غيابه يبقى الطلب بلا إلغاء، وتكفل حراسة الرمز عدم
    // متابعة المسار بعد الكتابة.
    const attachAbortSignal = <B,>(builder: B, signal: AbortSignal): B => {
      const candidate = builder as B & { abortSignal?: (value: AbortSignal) => B };
      if (typeof candidate.abortSignal === 'function') {
        return candidate.abortSignal(signal);
      }
      return builder;
    };
    // مهلة قصيرة لأي فحص شبكي داخل مسار النشر — لا تجمّد واجهة الإنشاء
    const withPublishTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
      new Promise<T>(resolve => {
        const timer = window.setTimeout(() => resolve(fallback), ms);
        promise.then(
          value => { window.clearTimeout(timer); resolve(value); },
          () => { window.clearTimeout(timer); resolve(fallback); },
        );
      });
    // النجاح فقط يغلق النافذة ويصفّر النموذج ويُبلّغ شريط المنشورات
    const finishComposerAfterSuccess = () => {
      if (!isCurrentAttempt()) return;
      releasePublishLock();
      composerPostIdRef.current = null;
      setPostText('');
      setSelectedFiles([]);
      setImagePreviewImages([]);
      setShowImagePreviewModal(false);
      setShowVideoPreviewModal(false);
      setVideoTrim(null);
      setVideoCrop(null);
      setFileType(null);
      setDestination('feed');
      clearVideoCover();
      setVideoMentions([]);
      setShowCreateModal(false);
      setIsSubmitting(false);
      setCreateError('');
      stopAudioEngine();
      setPendingSound(null);
      setAutoSoundMedia(false);
      setImagePostTags([]);
      const destinationPath = postDestination === 'reels' ? '/reels' : '/feed';
      const shouldNavigate = postDestination === 'reels'
        ? path !== '/reels'
        : path === '/reels';
      if (shouldNavigate) setLocation(destinationPath);
    };
    // هل حُفظ المنشور فعلاً في قاعدة البيانات؟ يُستخدم قبل إعلان فشل المهلة
    // وقبل أي إعادة إرسال، فلا نُنشئ نسخة ثانية من منشور وصل فعلاً.
    // محدود المهلة (3 ثوانٍ): تعذّر الفحص لا يجمّد النموذج ولا يمنع إعادة المحاولة.
    const postRowExists = async (): Promise<boolean> => {
      try {
        const query = supabase
          .from('posts')
          .select('id')
          .eq('id', postId)
          .maybeSingle();
        const result = await withPublishTimeout<
          { data: { id?: string } | null }
        >(query as unknown as Promise<{ data: { id?: string } | null }>, 3000, { data: null });
        return Boolean(result?.data?.id);
      } catch {
        return false;
      }
    };
    const attemptPublish = async () => {
      // محاولة قديمة (بعد مهلة وبدء محاولة أحدث): لا تعمل ولا تلمس شيئاً
      if (!isCurrentAttempt()) return;
      if (attemptInProgress) return;
      attemptInProgress = true;
      // إعادة المحاولة من بطاقة المنشور تعيد أخذ القفل ما دامت المحاولة هي الحالية
      publishLockRef.current = attemptToken;
      const controller = new AbortController();
      attemptAbort.controller = controller;
      activePublishAbortRef.current = controller;
      const attemptSignal = controller.signal;
      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
        // فكّ القفل فوراً عند المهلة (بوصفنا مالكيه) ليتمكن المستخدم من إعادة
        // المحاولة مباشرة، دون انتظار عودة الطلب الملغى.
        if (isCurrentAttempt()) {
          releasePublishLock();
          setIsSubmitting(false);
          setCreateError('انتهت مهلة النشر (90 ثانية) قبل اكتمال الرفع أو الحفظ. بقيت بيانات المنشور في النموذج — يمكنك إعادة المحاولة.');
        }
      }, PUBLISH_TIMEOUT_MS);
      // مرحلة النشر الحالية — للتشخيص فقط (تُقرأ عند الفشل لتصنيفه: رفع ImageKit
      // أم كتابة Supabase). لا تؤثر في أي قرار ولا في تدفق المحاولة.
      let diagnosticPhase: PublishPhase = 'بدء النشر';
      const setPhase = (phase: PublishPhase) => {
        diagnosticPhase = phase;
      };
      // هل سُجّل فشل حفظ المنشور في مكانه (فرع postError)؟ يمنع تكرار السجل.
      let saveFailureReported = false;
      // فحص المحاولة الحيّة: يُستدعى قبل كل مرحلة مهمة وبعد كل await، فلا تتابع
      // محاولة انتهت مهلتها إلى الحفظ.
      const ensureAttemptAlive = () => {
        if (!isCurrentAttempt() || attemptSignal.aborted) {
          throw new DOMException('أُلغيت محاولة النشر.', 'AbortError');
        }
      };
      // انتظار بسيط قابل للإلغاء (لا يترك مؤقتات معلقة بعد الإلغاء)
      const delayWithSignal = (ms: number): Promise<void> => new Promise<void>((resolve, reject) => {
        if (attemptSignal.aborted) {
          reject(new DOMException('أُلغيت محاولة النشر.', 'AbortError'));
          return;
        }
        const onAbort = () => {
          window.clearTimeout(timer);
          reject(new DOMException('أُلغيت محاولة النشر.', 'AbortError'));
        };
        const timer = window.setTimeout(() => {
          attemptSignal.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        attemptSignal.addEventListener('abort', onAbort, { once: true });
      });
      // استيقاظ الخادم (Render) قبل الرفع: فحص صحة محدود بتراجع فعلي
      // 2/4/8 ثوانٍ (أربع محاولات). النجاح يُسجَّل بوقت وليس علماً دائماً، فإذا
      // عاد الخادم للنوم أو ظهر خطأ اتصال لاحقاً يُعاد الفحص. فشل الفحص لا يمنع
      // النشر — يكمل المسار بعد المحاولات المحدودة.
      const waitForBackendAwake = async (): Promise<void> => {
        const lastAwakeAt = backendAwakeRef.current;
        if (lastAwakeAt > 0 && Date.now() - lastAwakeAt < BACKEND_AWAKE_TTL_MS) return;
        // بلا عنوان صالح على الجهاز لا فحص (ولا طلب إلى https://localhost/api):
        // يكمل النشر كما هو، فالفحص لا يمنع النشر أصلاً.
        const health = resolveApiUrl('/api/health');
        if (!health.ok) {
          console.warn('[publish] عنوان خدمة الـAPI غير مضبوط:', health.problem);
          backendAwakeRef.current = 0;
          return;
        }
        const delays = [2000, 4000, 8000];
        for (let index = 0; index <= delays.length; index += 1) {
          ensureAttemptAlive();
          try {
            const response = await fetch(health.url, { signal: attemptSignal, cache: 'no-store' });
            if (response.ok) {
              backendAwakeRef.current = Date.now();
              return;
            }
          } catch (error) {
            if (isAbortLike(error)) throw error;
          }
          if (index < delays.length) await delayWithSignal(delays[index]);
        }
        // لم يستجب الخادم ضمن المحاولات: نُبقي الحالة غير مستيقظة ونكمل النشر.
        backendAwakeRef.current = 0;
      };
      // هل الخطأ عابر (شبكة/استيقاظ خادم/5xx) ويعيد المحاولة؟ أخطاء الصلاحيات
      // والبيانات الدائمة لا تُعاد.
      const isTransientPostError = (error: unknown): boolean => {
        if (!error || typeof error !== 'object') return false;
        const { code, message } = error as { code?: unknown; message?: unknown };
        const codeText = typeof code === 'string' ? code : '';
        if (/^5\d\d$/.test(codeText) || codeText === 'PGRST000' || codeText === 'PGRST001') return true;
        const text = typeof message === 'string' ? message : '';
        return /failed to fetch|network ?error|timeout|timed out|load failed|fetch failed|connection|503|502|504/i.test(text);
      };
      // رسالة المستخدم: لا تفاصيل تقنية في الإنتاج (أكواد SQLSTATE/PGRST أو
      // أسماء دوال/أعمدة أو تفاصيل AbortController). التفاصيل تبقى في Console.
      const toUserFacingPublishMessage = (error: unknown, didTimeOut: boolean): string => {
        if (didTimeOut) {
          return 'انتهت مهلة النشر (90 ثانية) قبل اكتمال الرفع أو الحفظ. بقيت بيانات المنشور في النموذج — يمكنك إعادة المحاولة.';
        }
        const raw = error instanceof Error ? error.message : '';
        if (import.meta.env.DEV) return raw || 'حدث خطأ غير متوقع أثناء النشر.';
        if (!raw) return 'تعذر نشر المنشور. تحقق من الاتصال ثم حاول مرة أخرى.';
        if (/PGRST\d|[0-9]{5}|abort|AbortController|function|relation|column|rpc|supabase|SQL|migration|schema/i.test(raw)) {
          return 'تعذر نشر المنشور. تحقق من الاتصال ثم حاول مرة أخرى.';
        }
        return raw;
      };
      // المرحلة الخاصة بكل ملف مرفوع على حدة. الرفع متوازٍ (Promise.all)،
      // فمرحلة واحدة مشتركة تُكتب من ملف آخر بينما يفشل ملف مختلف — فتُنسب
      // المرحلة الخطأ. المفتاح هو مسار الرفع (فريد لكل ملف ولكل غلاف).
      const uploadTracker = (() => {
        // ترتيب مراحل الرفع: لا رجوع للخلف. الرفع الاحتياطي عبر الخادم يعيد
        // إطلاق حدث 'uploading' بعد أن بدأ الإرسال، فلا تُنسب مرحلته (وهي رفع
        // فعلي) إلى «جلب التوقيع».
        const RANK: Record<string, number> = {
          'ضغط وتجهيز الملف': 0,
          'جلب توقيع الرفع من الخادم': 1,
          'الرفع الفعلي إلى ImageKit': 2,
        };
        const phases = new Map<string, PublishPhase>();
        let failed: PublishPhase | null = null;
        return {
          set(key: string, phase: PublishPhase) {
            const current = phases.get(key);
            if (current && (RANK[phase] ?? 0) < (RANK[current] ?? 0)) return;
            phases.set(key, phase);
          },
          /** يُثبّت مرحلة أول ملف فاشل فقط — لا تُستبدل بفشل ملف آخر لاحق. */
          markFailed(key: string) {
            if (failed) return;
            failed = phases.get(key) ?? null;
          },
          failedPhase(): PublishPhase | null {
            return failed;
          },
        };
      })();
      /** يحوّل حدث uploadMedia إلى مرحلة تشخيص لهذا الملف وحده. */
      const phaseForUploadEvent = (phase: 'compressing' | 'extracting-audio' | 'uploading'): PublishPhase => {
        if (phase === 'compressing') return 'ضغط وتجهيز الملف';
        if (phase === 'extracting-audio') return 'استخراج الصوت وربط سجل الأصوات';
        // 'uploading' يُطلق قبل fetchImageKitAuth مباشرة؛ أول حدث تقدّم فعلي
        // (onProgress > 0) يرفعها إلى «الرفع الفعلي» لأن البايتات بدأت تُرسل.
        return 'جلب توقيع الرفع من الخادم';
      };
      const onUploadPhase = (phase: 'compressing' | 'extracting-audio' | 'uploading', percent?: number) => {
        // محاولة قديمة لا تكتب في بطاقة المنشور المملوكة لمحاولة أحدث
        if (!isCurrentAttempt()) return;
        updatePendingPost(postId, {
          phaseLabel: phase === 'compressing'
            ? `جارٍ تحسين الجودة...${typeof percent === 'number' ? ` ${percent}%` : ''}`
            : phase === 'extracting-audio'
              ? `جارٍ عزل الصوت...${typeof percent === 'number' ? ` ${percent}%` : ''}`
              : 'جارٍ الرفع...',
        });
      };
      updatePendingPost(postId, { stage: 'uploading', progress: 0, error: null });
      try {
        setPhase('التحقق من جلسة الحساب');
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError) throw new Error('تعذر التحقق من جلسة الحساب. أعد تسجيل الدخول ثم حاول مجدداً.');
        const authenticatedUserId = authData.user?.id;
        if (!authenticatedUserId) throw new Error('يجب تسجيل الدخول قبل نشر المحتوى.');
        if (authenticatedUserId !== userId) throw new Error('تغيّر الحساب النشط. حدّث الصفحة ثم أعد المحاولة.');
        ensureAttemptAlive();
        // منع التكرار: إن كان هذا المنشور محفوظاً فعلاً (مهلة سابقة وصل طلبها
        // إلى الخادم، أو نقر مكرر) نُكمل كنجاح بلا رفع أو حفظ ثانٍ.
        if (await postRowExists()) {
          // بعد await: قد تكون المحاولة أُبطلت أو بدأت محاولة أحدث أثناء الفحص
          ensureAttemptAlive();
          updatePendingPost(postId, { stage: 'success', progress: 100, error: null, retry: null });
          window.dispatchEvent(new Event('aani:post-created'));
          window.setTimeout(() => {
            removePendingPost(postId);
            window.dispatchEvent(new Event('aani:post-created'));
          }, 800);
          finishComposerAfterSuccess();
          return;
        }
        ensureAttemptAlive();
        // استيقاظ الخادم قبل الرفع (توقيع ImageKit يمر بخادمنا) — صامت ومحدود
        setPhase('إيقاظ الخادم وفحص الجاهزية');
        await waitForBackendAwake();

        const effectiveCoverFile = mediaType === 'video'
          ? coverFile || (pendingPosterPromise ? await pendingPosterPromise : null)
          : null;
        const uploadedUrls = new Array<string>(files.length);
        let coverTag: PostMetadataTag | null = null;

        if (mediaType === 'video' && mediaAssetId && !mediaAssetPaths) {
          const sourceFile = files[0];
          if (!sourceFile) throw new Error('لم يتم تحديد ملف الفيديو للرفع.');
          const safeName = sourceFile.name.replace(/[^a-zA-Z0-9._-]/g, '-') || 'video';
          const originalPath = `${authenticatedUserId}/${postId}/0-${safeName}`;
          const posterPath = effectiveCoverFile ? `${authenticatedUserId}/${postId}/poster-${mediaAssetId}` : null;
          mediaAssetPaths = { originalPath, posterPath };
        }

        const assetPaths = mediaAssetPaths;

        const uploadJobs: { file: File; path: string; kind: 'media' | 'poster'; mediaIndex?: number }[] = files.map((file, index) => {
          const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-') || `media-${index}`;
          return { file, path: `${authenticatedUserId}/${postId}/${index}-${safeName}`, kind: 'media', mediaIndex: index };
        });
        const posterUploadPath = assetPaths?.posterPath;
        if (mediaType === 'video' && effectiveCoverFile && posterUploadPath) {
          uploadJobs.push({ file: effectiveCoverFile, path: posterUploadPath, kind: 'poster' });
        }
        const jobProgress = uploadJobs.map(() => 0);
        const totalBytes = uploadJobs.reduce((sum, job) => sum + Math.max(1, job.file.size), 0);

        // الرفع يبدأ بالضغط محلياً ثم بجلب التوقيع ثم بالإرسال. كل ملف يتتبّع
        // مرحلته بنفسه في uploadTracker، فلا يغيّر تقدّم ملف مرحلة ملف آخر.
        setPhase('ضغط وتجهيز الملف');
        await Promise.all(uploadJobs.map(async (job, jobIndex) => {
          const jobKey = job.path;
          const setJobPhase = (next: PublishPhase) => {
            uploadTracker.set(jobKey, next);
          };
          setJobPhase('ضغط وتجهيز الملف');
          try {
            // الرفع مباشرة إلى ImageKit بعد الضغط المحلي — يعيد الرابط العام النهائي
            const publicUrl = await uploadMedia({
              file: job.file,
              path: job.path,
              preset: job.kind === 'poster'
                ? 'feedImage'
                : mediaType === 'video' ? 'video' : 'feedImage',
              signal: attemptSignal,
              onPhase: (phase, percent) => {
                // المرحلة تُسجَّل لهذا الملف وحده، ثم يُحدَّث نص البطاقة المشترك.
                setJobPhase(phaseForUploadEvent(phase));
                onUploadPhase(phase, percent);
              },
              onProgress: percent => {
                // محاولة قديمة لا تعدّل تقدّم بطاقة المنشور المملوكة لمحاولة أحدث
                if (!isCurrentAttempt()) return;
                // أول تقدّم فعلي لهذا الملف = بايتات أُرسلت إلى ImageKit فعلاً،
                // فمرحلته الآن «الرفع الفعلي» لا «جلب التوقيع». (تشخيص فقط.)
                if (percent > 0) setJobPhase('الرفع الفعلي إلى ImageKit');
                jobProgress[jobIndex] = percent;
                const uploadedBytes = uploadJobs.reduce((sum, currentJob, currentIndex) => (
                  sum + Math.max(1, currentJob.file.size) * (jobProgress[currentIndex] / 100)
                ), 0);
                updatePendingPost(postId, {
                  progress: totalBytes > 0 ? Math.min(94, Math.floor((uploadedBytes / totalBytes) * 94)) : 0,
                });
              },
            });
            if (job.kind === 'poster') {
              posterUploadUrl = publicUrl;
              coverTag = { kind: 'cover', label: 'غلاف', href: publicUrl };
            } else if (job.mediaIndex !== undefined) {
              const file = files[job.mediaIndex];
              uploadedUrls[job.mediaIndex] = mediaType === 'video'
                ? buildVideoMediaUrl(publicUrl, trim, crop)
                : appendImageMediaAspect(publicUrl, file.name);
            }
          } catch (jobError) {
            // المرحلة المسجَّلة هي مرحلة هذا الملف تحديداً، لا آخر ما كتبه غيره.
            // الخطأ نفسه يُعاد كما هو: منطق النشر لا يتغيّر.
            uploadTracker.markFailed(jobKey);
            throw jobError;
          }
        }));

        // بعد الرفع: إن كانت المحاولة قد أُلغيت أو انتهت مهلتها لا نمضي إلى الحفظ
        ensureAttemptAlive();

        // سجل أصول الوسائط: يُنشأ بعد الرفع لأن الرابط النهائي (ImageKit)
        // لا يكون معروفاً قبله. فشله لا يعطل النشر — المنشور يحمل الرابط نفسه.
        if (mediaType === 'video' && mediaAssetId && assetPaths && !mediaAssetRecordCreated) {
          setPhase('إنشاء سجل media_assets');
          const { error: mediaAssetError } = await attachAbortSignal(
            supabase.from('media_assets').insert({
              id: mediaAssetId,
              user_id: authenticatedUserId,
              original_path: assetPaths.originalPath,
              storage_path: assetPaths.originalPath,
              processed_path: null,
              video_url: (uploadedUrls[0] || '').replace(/#.*$/, ''),
              poster_url: posterUploadUrl,
              processing_status: 'ready',
              status: 'ready',
            }),
            attemptSignal,
          );
          // بعد الكتابة: لا متابعة لمحاولة أُلغيت
          ensureAttemptAlive();
          if (mediaAssetError) {
            console.warn('[media] تعذر إنشاء سجل media_assets — المنشور يعمل بدونه', mediaAssetError);
          }
          mediaAssetRecordCreated = true;
        }

        ensureAttemptAlive();

        if (mediaType === 'video') {
          updatePendingPost(postId, { stage: 'publishing', progress: 95, error: null });
        }

        // --- سجل "الصوت الأصلي": إنشاء واحد فقط لكل (مالك + رابط فيديو) ---
        // posts.upsert على id لا يحمي جدول sounds (لا قيد فريد عليه). الحل من جهة
        // العميل: مهمة مشتركة واحدة لكل مفتاح (creator_id + base video url) مع
        // إعادة استخدام سجل قائم. إلغاء محاولة لا يلغي المهمة المشتركة التي قد
        // يعتمد عليها محاولة أحدث؛ كل محاولة تتحقق من رمزها قبلها وبعدها.
        const ensureOriginalSound = async (previewUrl: string | null): Promise<string | null> => {
          const baseVideoUrl = uploadedUrls[0].replace(/#.*$/, '');
          const key = `${authenticatedUserId}:${baseVideoUrl}`;
          // مهمة قائمة لنفس المفتاح: ننتظرها بمهلة محدودة بدل بدء إدراج ثانٍ.
          // انتهاء مهلة الانتظار لا يلغي المهمة ولا يزيلها من الخريطة.
          const inFlight = originalSoundTasks.get(key);
          if (inFlight) return withPublishTimeout(inFlight, ORIGINAL_SOUND_TASK_TIMEOUT_MS, null);
          const task = (async () => {
            // 1) إعادة استخدام سجل قائم لنفس المالك ونفس رابط الفيديو (يغطي
            //    إعادة تحميل الصفحة، أو كتابة وصلت من محاولة سابقة)
            const { data: existingSound, error: lookupError } = await supabase
              .from('sounds')
              .select('id')
              .eq('creator_id', authenticatedUserId)
              .eq('source_video_url', baseVideoUrl)
              .limit(1)
              .maybeSingle();
            if (lookupError) {
              // فشل الفحص ⇒ لا نعلم بوجود سجل، فلا نُدرج (تفادي التكرار).
              // نشر المنشور يستمر بلا ربط صوت.
              console.warn('[sound] تعذر فحص سجل الصوت الأصلي — لن يُنشأ سجل جديد لتجنب التكرار.', {
                code: lookupError.code,
                message: lookupError.message,
              });
              return null;
            }
            if (existingSound?.id) return existingSound.id as string;
            const { data: soundRow, error: soundError } = await supabase
              .from('sounds')
              .insert({
                title: `الصوت الأصلي - ${displayName(profile) || 'المستخدم'}`,
                source_video_url: baseVideoUrl,
                ...(previewUrl ? { preview_url: previewUrl } : {}),
                creator_id: authenticatedUserId,
              })
              .select('id')
              .single();
            if (soundError) throw soundError;
            return (soundRow?.id as string) ?? null;
          })();
          originalSoundTasks.set(key, task);
          // الإزالة مشروطة بأن تكون المهمة نفسها ما زالت في الخريطة: مهمة أحدث
          // بالمفتاح نفسه لا تُحذف أبداً بواسطة مهمة أقدم. و.then هنا يبتلع
          // رفض المهمة حتى لا يتحول إلى رفض غير معالَج بعد مهلة المنتظرين.
          const release = () => {
            if (originalSoundTasks.get(key) === task) originalSoundTasks.delete(key);
          };
          void task.then(release, release);
          return withPublishTimeout(task, ORIGINAL_SOUND_TASK_TIMEOUT_MS, null);
        };

        // نظام الأصوات: استخراج الصوت محلياً من الفيديو (AAC .m4a خفيف عبر
        // mediabunny) ورفعه إلى ImageKit وتخزينه في preview_url — فتستهلك
        // المعاينات والمشغلات صوتاً خفيفاً بدل تحميل الفيديو الكامل في <audio>.
        // الفيديو الصامت: يُتخطى إنشاء الصوت كلياً دون تعطيل نشر الفيديو.
        let attachedSoundId: string | null = null;
        let silentVideo = false;
        if (mediaType === 'video' && !pendingSound && uploadedUrls[0] && files[0]) {
          let extractedSoundUrl: string | null = null;
          try {
            setPhase('استخراج الصوت وربط سجل الأصوات');
            onUploadPhase('extracting-audio');
            const audioFile = await extractAudio(files[0], {
              kind: 'extractedSound',
              signal: attemptSignal,
              onProgress: percent => {
                // محاولة قديمة لا تحدّث بطاقة المنشور المملوكة لمحاولة أحدث
                if (!isCurrentAttempt()) return;
                updatePendingPost(postId, {
                  phaseLabel: `جارٍ عزل الصوت... ${percent}%`,
                });
              },
            });
            const audioPath = `${authenticatedUserId}/${postId}/sound-${Date.now()}.m4a`;
            extractedSoundUrl = await uploadMedia({
              file: audioFile,
              path: audioPath,
              signal: attemptSignal,
              onPhase: onUploadPhase,
            });
          } catch (extractError) {
            // إلغاء المحاولة أو انتهاء مهلتها: لا نتابع إلى أي كتابة جانبية
            // (إدراج سجل صوت) بعد الإلغاء.
            if (isAbortLike(extractError)) throw extractError;
            if (extractError instanceof NoAudioTrackError) {
              silentVideo = true;
              console.info('[sound] الفيديو صامت — لن يُنشأ صوت أصلي.');
            } else {
              console.warn('[sound] تعذر استخراج الصوت — سيُنشأ الصوت من الفيديو الأصلي.', extractError);
            }
          }
          if (!silentVideo) {
            ensureAttemptAlive();
            try {
              attachedSoundId = await ensureOriginalSound(extractedSoundUrl);
              // بعد الكتابة: لا متابعة لمحاولة أُلغيت
              ensureAttemptAlive();
            } catch (soundError) {
              if (isAbortLike(soundError)) throw soundError;
              console.warn('[sound] تعذر إنشاء سجل الصوت الأصلي — المنشور يعمل بدونه.', soundError);
              attachedSoundId = null;
            }
          }
        }

        // الوسوم المخزنة: وسوم المحرر + وسام tagged_users + وسام الغلاف إن وُجد
        const storedMetadata = [
          ...metadata,
          ...(taggedUsersTag ? [taggedUsersTag] : []),
          ...(coverTag ? [coverTag] : []),
        ];

        const publishedPost: Post = {
          ...optimisticPost,
          media_url: uploadedUrls[0] || null,
          media_urls: uploadedUrls.length > 0 ? uploadedUrls : null,
          media_asset_id: mediaAssetId,
          post_metadata: storedMetadata,
        };
        updatePendingPost(postId, { post: publishedPost, stage: 'publishing', progress: 97, error: null });

        // حدود القص المخزنة كأعمدة صريحة (trim_start/trim_end) بجانب ترميز #t=
        // في العنوان — يضمن التزامن حتى لو فُقد الرمز من عنوان الوسائط
        const trimColumns = mediaType === 'video' && trim && trim.end > trim.start
          ? {
              trim_start: Number(trim.start.toFixed(3)),
              trim_end: Number(trim.end.toFixed(3)),
            }
          : {};
        // معرّف الصوت المرتبط بالمنشور: صوت مختار من مكتبة الأصوات
        // أو صوت الفيديو الأصلي المُنشأ تلقائياً عند النشر
        const effectiveSoundId = pendingSound?.id ?? attachedSoundId;
        const postPayload = {
          id: postId,
          user_id: authenticatedUserId,
          content,
          post_metadata: storedMetadata,
          media_url: uploadedUrls[0] || null,
          media_urls: uploadedUrls.length > 0 ? uploadedUrls : null,
          ...(mediaAssetId ? { media_asset_id: mediaAssetId } : {}),
          type,
          // الوجهة تُحفظ صراحةً في كل محاولة حفظ: كانت تُضاف في المحاولة الأولى
          // فقط، فكانت أي إعادة محاولة (عمود ناقص) تحفظ الريل بوجهة feed
          // الافتراضية فلا يظهر في تبويب الريلز أبداً.
          // (visibility لم تُضف هنا عن قصد: قيمتها الافتراضية public، ومنح
          // الإدراج في الترحيلات عمودي فقط، فإضافتها قد تُرفض بصلاحيات.)
          destination: postDestination,
          created_at: createdAt,
          // العمود الصريح لمصفوفة معرفات المشار إليهم (ترحيل 20270102000000)
          ...(taggedUserIds.length > 0 ? { tagged_user_ids: taggedUserIds } : {}),
          // نظام الأصوات: الصوت المختار من مكتبة الأصوات أو الصوت الأصلي للفيديو
          // (sound_id + audio_url بترميز #t= لزمني الاقتصاص + audio_title)
          ...(effectiveSoundId ? { sound_id: effectiveSoundId } : {}),
          ...(borrowedAudioUrl
            ? { audio_url: borrowedAudioUrl, audio_title: pendingSound?.title ?? null }
            : {}),
          // أوقات اقتصاص الصوت (بالثواني): يقرأها المشغل فيشغّل نفس الجزء للجميع
          ...(pendingSound?.soundTrim && pendingSound.soundTrim.end > pendingSound.soundTrim.start
            ? {
                sound_trim_start: Number(pendingSound.soundTrim.start.toFixed(3)),
                sound_trim_end: Number(pendingSound.soundTrim.end.toFixed(3)),
              }
            : {}),
          ...trimColumns,
        };
        // مصدر واحد للحقيقة: نفس الحمولة (بما فيها destination/type) تُستخدم في
        // كل محاولة حفظ، فلا يُحفظ ريل بوجهة feed عند إعادة المحاولة.
        let postPayloadForSave: Record<string, unknown> = { ...postPayload };
        const optionalPostColumns = new Set([
          'destination', 'media_asset_id', 'tagged_user_ids',
          'audio_url', 'audio_title', 'sound_id',
          'sound_trim_start', 'sound_trim_end', 'trim_start', 'trim_end',
        ]);
        const optionalPostColumnList = [...optionalPostColumns].sort((first, second) => second.length - first.length);
        const missingOptionalColumn = (error: unknown): string | null => {
          if (typeof error !== 'object' || error === null) return null;
          const { code, message } = error as { code?: unknown; message?: unknown };
          if (code !== '42703' && code !== 'PGRST204') return null;
          const text = typeof message === 'string' ? message : '';
          // يغطي رسالة Postgres (column "x" ... does not exist) ورسالة PostgREST
          // (Could not find the 'x' column ...). الأطول أولاً حتى لا يُقرأ
          // sound_trim_start على أنه trim_start.
          return optionalPostColumnList.find(column => text.includes(column)) || null;
        };
        const upsertPost = (payload: Record<string, unknown>) => attachAbortSignal(
          supabase.from('posts').upsert(payload, { onConflict: 'id' }),
          attemptSignal,
        );
        // إعادة محاولة صامتة عند أخطاء عابرة (استيقاظ/شبكة/5xx) بنفس المعرّف
        // ونفس الحمولة — upsert على id يجعل التكرار مستحيلاً.
        const upsertPostWithRetry = async (
          payload: Record<string, unknown>,
        ): Promise<{ error: PostgrestError | null }> => {
          let result: { error: PostgrestError | null } = await upsertPost(payload);
          for (let retry = 0; retry < 2 && result.error && isTransientPostError(result.error); retry += 1) {
            ensureAttemptAlive();
            // احتمال أن الكتابة وصلت وفُقد الرد: فحص السجل قبل إعادة الإرسال،
            // فلا نُعيد طلباً ربما نجح ولا نكرر أي أثر جانبي. (لا رفع جديد للوسائط
            // هنا — الرفع تمّ مرة واحدة قبل هذه المرحلة).
            if (await postRowExists()) {
              return { error: null };
            }
            ensureAttemptAlive();
            // خطأ اتصال مرتبط بالخادم ⇒ أبطِل حالة الاستيقاظ ليُعاد فحص الصحة
            backendAwakeRef.current = 0;
            if (isCurrentAttempt()) {
              setCreateError('الاتصال بالخادم بطيء، جارٍ إعادة المحاولة تلقائياً…');
            }
            await delayWithSignal([2000, 4000][retry] ?? 4000);
            ensureAttemptAlive();
            result = await upsertPost(payload);
          }
          return result;
        };

        ensureAttemptAlive();
        setPhase('حفظ المنشور في Supabase (posts.upsert)');
        let postError = (await upsertPostWithRetry(postPayloadForSave)).error;
        // بعد اكتمال الحفظ: توقّف إن أُبطلت المحاولة أو بدأت محاولة أحدث.
        // (الكتابة قد تكون وصلت فعلاً؛ الفحص يمنع متابعة المسار ولا يمسّ الحالة.)
        ensureAttemptAlive();
        // قاعدة بيانات ناقصة أعمدة (ترحيلات غير مطبقة) → أعد المحاولة بلا العمود
        // الناقص فقط مع الإبقاء على destination/type/الوسائط وبقية البيانات.
        for (let attempt = 0; attempt < 6 && postError; attempt += 1) {
          ensureAttemptAlive();
          const missingColumn = missingOptionalColumn(postError);
          if (!missingColumn || !(missingColumn in postPayloadForSave)) break;
          const nextPayload = { ...postPayloadForSave };
          delete nextPayload[missingColumn];
          postPayloadForSave = nextPayload;
          postError = (await upsertPost(postPayloadForSave)).error;
          ensureAttemptAlive();
        }

        // (أُلغيت محاولات tagged_user_ids/audio/sound_id/sound_trim/trim المنفصلة:
        // الحلقة أعلاه تتعامل مع أي عمود ناقص وتحافظ على destination في كل محاولة)

        // قاعدة بيانات لا تقبل وسام الغلاف بعد → أعد المحاولة بدونه حتى لا يتعطل النشر
        if (
          postError
          && coverTag
          && (
            postError.code === '23514'
            || postError.code === '22P02'
            || ((postError.code === '42703' || postError.code === 'PGRST204') && postError.message.includes('post_metadata'))
          )
        ) {
          // أعد المحاولة بلا وسام الغلاف مع الإبقاء على وسوم الإشارة وtagged_users
          const metadataWithoutCover = [...metadata, ...(taggedUsersTag ? [taggedUsersTag] : [])];
          postError = (await upsertPost({
            ...postPayloadForSave,
            post_metadata: metadataWithoutCover,
          })).error;
          ensureAttemptAlive();
          if (!postError) {
            updatePendingPost(postId, { post: { ...publishedPost, post_metadata: metadataWithoutCover }, error: null });
          }
        }

        if (postError) {
          handleAppError('فشل حفظ المنشور', postError, 'تعذر حفظ المنشور. راجع التفاصيل التشخيصية.');
          // تشخيص في الإنتاج: رمز/رسالة/details/hint ومرحلة الفشل في لوحة قابلة
          // للنسخ. التصنيف هنا supabase-write لأن الرفع كان قد اكتمل بنجاح.
          // (العلم أدناه يمنع تسجيل الفشل نفسه مرتين عند وصوله إلى catch.)
          saveFailureReported = true;
          reportPublishFailure({
            phase: 'حفظ المنشور في Supabase (posts.upsert)',
            error: postError,
            userMessage: 'رفضت قاعدة البيانات حفظ صف المنشور.',
          });
          let publishError: Error;
          if (isPostsPermissionError(postError)) {
            publishError = new Error('رفضت قاعدة البيانات حفظ المنشور بسبب صلاحيات جدول posts. راجع GRANT وسياسات RLS في Supabase لدور authenticated؛ لم يتم تجاوز الحماية.');
          } else if ((postError.code === '42703' || postError.code === 'PGRST204') && postError.message.includes('post_metadata')) {
            publishError = new Error('يجب تطبيق الترحيل 20261122000000_post_metadata_chips.sql على قاعدة Supabase قبل نشر الوسوم.');
          } else if ((postError.code === '42703' || postError.code === 'PGRST204') && postError.message.includes('destination')) {
            publishError = new Error('يجب تطبيق الترحيل 20261126000000_post_destinations.sql على Supabase لفصل منشورات الواجهة عن الريلز.');
          } else if (postError.code === '23514' && postError.message.includes('posts_content_length_check')) {
            publishError = new Error('قاعدة البيانات تستخدم قيدًا قديمًا للمنشورات. طبّق الترحيل 20261122000000_post_metadata_chips.sql على Supabase ثم أعد المحاولة.');
          } else {
            publishError = new Error(`فشل حفظ المنشور: ${postError.message}`);
          }
          markAppErrorReported(publishError);
          throw publishError;
        }

        // إن اضطررنا لحذف عمود من الحمولة لأن قاعدة البيانات لا تملكه، أبلغ المستخدم
        // بالترحيل المطلوب بدل أن يختفي الريل بصمت.
        if (!('destination' in postPayloadForSave) && postDestination === 'reels') {
          toast.error('حُفظ المنشور بلا عمود الوجهة: طبّق الترحيل 20261126000000_post_destinations.sql على Supabase ليظهر الريل في تبويب الريلز.');
        }

        // تحقق تشخيصي بعد الحفظ: هل الصف الذي كتبناه هو نفسه الذي يبحث عنه
        // تبويب الريلز (type/destination/media_url)؟ أي اختلاف يُطبع في الكونسول
        // ويظهر على الشاشة بدل أن يختفي الريل بصمت.
        try {
          ensureAttemptAlive();
          setPhase('التحقق من الصف المحفوظ');
          const { data: savedRow, error: verifyError } = await attachAbortSignal(
            supabase
              .from('posts')
              .select('id, type, destination, media_url')
              .eq('id', postId)
              .maybeSingle(),
            attemptSignal,
          );
          if (verifyError) {
            console.error('[reels] تعذر التحقق من صف المنشور بعد النشر', {
              code: verifyError.code,
              message: verifyError.message,
              details: verifyError.details,
              hint: verifyError.hint,
            });
          } else if (!savedRow) {
            console.error('[reels] المنشور محفوظ لكن قراءته من posts أعادت لا شيء (RLS/SELECT)', { postId });
            toast.error('تم حفظ المنشور لكن قاعدة البيانات لا تسمح بقراءته؛ راجع سياسة SELECT في جدول posts.');
          } else {
            const saved = savedRow as { type?: unknown; destination?: unknown; media_url?: unknown };
            console.info('[reels] صف المنشور المحفوظ', savedRow);
            if (postDestination === 'reels' && saved.destination !== 'reels') {
              console.warn('[reels] destination المحفوظ لا يطابق المطلوب', { expected: 'reels', saved: saved.destination });
            }
            if (!saved.media_url) {
              console.warn('[reels] media_url فارغ في الصف المحفوظ — سيعرض الريل شاشة سوداء', { postId });
            }
          }
        } catch (verifyFailure) {
          console.warn('[reels] فشل التحقق من صف المنشور بعد النشر', verifyFailure);
        }

        let completedPost = publishedPost;
        // ImageKit يدير التشغيل والتحسين بنفسه: المعالجة الخلفية (FFmpeg)
        // مطلوبة فقط للروابط القديمة المستضافة على Supabase Storage.
        const isSupabaseStorageMedia = typeof publishedPost.media_url === 'string'
          && /\/storage\/v1\/object\//.test(publishedPost.media_url);
        if (mediaType === 'video' && mediaAssetId && isSupabaseStorageMedia) {
          setPhase('معالجة الفيديو بعد الحفظ');
          updatePendingPost(postId, { stage: 'processing', progress: 98, error: null });
          try {
            const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
            const accessToken = sessionData.session?.access_token;
            if (sessionError || !accessToken) throw new Error('تعذر التحقق من جلسة المستخدم لبدء معالجة الفيديو.');

            const response = await fetch(apiUrl('/api/media/process'), {
              method: 'POST',
              headers: {
                authorization: `Bearer ${accessToken}`,
                'content-type': 'application/json',
              },
              body: JSON.stringify({ media_asset_id: mediaAssetId }),
              // طلب قابل للإلغاء: لا يكمل بعد انتهاء مهلة المحاولة
              signal: attemptSignal,
            });
            const processingResult = await response.json().catch(() => null) as MediaProcessingStatusResponse | null;
            if (!response.ok || processingResult?.success !== true) {
              const message = typeof processingResult?.error === 'string' ? processingResult.error : 'تعذر تجهيز نسخة الفيديو المعالجة.';
              throw new Error(message);
            }
            if (processingResult.status === 'processing') {
              void waitForMediaProcessing(accessToken, mediaAssetId)
                .then(() => window.dispatchEvent(new Event('aani:post-created')))
                .catch(error => console.warn('[media] Background video processing did not finish:', error));
            } else if (processingResult.status === 'ready' && typeof processingResult.video_url === 'string') {
              const trimFragment = publishedPost.media_url?.match(/#.*$/)?.[0] || '';
              const processedMediaUrl = `${processingResult.video_url}${trimFragment}`;
              completedPost = {
                ...publishedPost,
                media_url: processedMediaUrl,
                media_urls: [processedMediaUrl],
              };
            } else {
              const message = typeof processingResult.error_message === 'string'
                ? processingResult.error_message
                : 'تعذر تجهيز نسخة الفيديو المعالجة.';
              throw new Error(message);
            }
          } catch (processingError) {
            // إلغاء المحاولة أو محاولة قديمة: لا واجهة ولا رسالة — يُترك الأمر
            // للمعالج الخارجي ليقرّر (نجاح محفوظ أو فشل محاولة حالية).
            if (!isCurrentAttempt()) throw processingError;
            if (isAbortLike(processingError)) throw processingError;
            console.warn('[media] تعذرت معالجة الفيديو بعد نشر الأصل:', processingError);
            toast.error('تم نشر الفيديو الأصلي، لكن تعذرت معالجة نسخة التشغيل. الأصل محفوظ ويمكن تشغيله.');
          }
        }

        // بعد كل كتابات الحفظ: لا تُعلن النجاح ولا تلمس UI لمحاولة أُبطلت
        ensureAttemptAlive();

        updatePendingPost(postId, {
          stage: mediaType === 'video' && mediaAssetId ? 'ready' : 'success',
          progress: 100,
          error: null,
          retry: null,
          post: { ...completedPost, sound_id: effectiveSoundId ?? completedPost.sound_id ?? null },
        });
        window.dispatchEvent(new Event('aani:post-created'));
        window.setTimeout(() => {
          removePendingPost(postId);
          window.dispatchEvent(new Event('aani:post-created'));
        }, 1200);
        // نجاح الحفظ فقط: أغلق النافذة وصفّر النموذج وأبلغ شريط المنشورات
        finishComposerAfterSuccess();
      } catch (error) {
        // محاولة قديمة أُبطلت (مهلة + إعادة محاولة، أو إغلاق X): لا تكتب شيئاً
        // ولا تعدّل حالة المحاولة الأحدث ولا تحرّر قفلها.
        if (!isCurrentAttempt()) return;
        const aborted = isAbortLike(error);
        const timedOutNow = timedOut;
        // المهلة ليست دليل فشل: إن كان الطلب قد وصل إلى الخادم فالمنشور محفوظ.
        // نتحقق من الصف قبل إعلان الخطأ وقبل أي إعادة إرسال.
        let savedDespiteError = false;
        if (aborted) {
          savedDespiteError = await postRowExists();
          // بعد فحص محدود المهلة: قد تكون محاولة جديدة بدأت أثناءه
          if (!isCurrentAttempt()) return;
        }
        if (savedDespiteError) {
          updatePendingPost(postId, { stage: 'success', progress: 100, error: null, retry: null });
          window.dispatchEvent(new Event('aani:post-created'));
          window.setTimeout(() => {
            removePendingPost(postId);
            window.dispatchEvent(new Event('aani:post-created'));
          }, 800);
          finishComposerAfterSuccess();
          return;
        }
        if (!wasAppErrorReported(error)) {
          handleAppError('فشل نشر المنشور', error, 'تعذر نشر المنشور. راجع التفاصيل التشخيصية ثم أعد المحاولة.');
        }
        // تسجيل تشخيصي دائماً (إنتاج أيضاً): المرحلة الحقيقية ورمز الخطأ ورسالته
        // وتفاصيله وتلميحه — في لوحة قابلة للفتح والنسخ، بلا أسرار.
        // هذا لا يغيّر مسار الفشل: الرسالة والقفل والحالة تبقى كما هي أدناه.
        if (!saveFailureReported) {
          reportPublishFailure({
            // فشل أثناء الرفع المتوازي: مرحلة الملف الذي فشل تحديداً. وإلا فالمرحلة
            // المشتركة (جلسة/إيقاظ/حفظ) لأن الرفع إما لم يبدأ أو اكتمل.
            phase: uploadTracker.failedPhase() ?? diagnosticPhase,
            error,
            timedOut: timedOutNow,
            userMessage: toUserFacingPublishMessage(error, timedOutNow),
          });
        }
        // خطأ اتصال/خادم عابر: أبطِل حالة الاستيقاظ ليُعاد فحص الصحة في المحاولة
        // التالية بدل افتراض أن الخادم ما زال مستيقظاً.
        if (!timedOutNow && isTransientPostError(error)) {
          backendAwakeRef.current = 0;
        }
        const message = toUserFacingPublishMessage(error, timedOutNow);
        updatePendingPost(postId, { stage: 'failed', error: message, retry: () => { void attemptPublish(); } });
        // لا تتجمد الواجهة أبداً: فكّ القفل وأظهر الخطأ، مع بقاء النموذج مفتوحاً
        releasePublishLock();
        setIsSubmitting(false);
        setCreateError(message);
        if (!composerOpen) toast.error(message);
      } finally {
        window.clearTimeout(timeoutId);
        if (activePublishAbortRef.current === controller) {
          activePublishAbortRef.current = null;
        }
        attemptInProgress = false;
        // تحرير القفل بمالكه فقط: محاولة قديمة لا تفتح قفل محاولة جديدة
        releasePublishLock();
        releasePageInteraction();
      }
    };

    addPendingPost({
      id: postId,
      post: optimisticPost,
      progress: 0,
      stage: 'uploading',
      error: null,
      objectUrls,
      retry: () => { void attemptPublish(); },
      cancel: () => {
        attemptAbort.controller?.abort();
        removePendingPost(postId);
      },
    });
    void attemptPublish();
    // النافذة تبقى مفتوحة طوال الرفع والحفظ، وتُغلق في finishComposerAfterSuccess
    // فقط بعد نجاح الحفظ — لا تُصفَّر بيانات النموذج هنا كي تبقى إعادة المحاولة ممكنة.
  };

  const isFeedPath = path === '/' || path === '/feed';
  const isMessageThread = path.startsWith('/messages/');
  const isMessagesPath = path === '/messages' || isMessageThread;
  // لوحة الإدارة شاشة مستقلة: بلا شريط تنقل سفلي وبلا مساحة حجز له.
  const isAdminConsole = isAdminPanelPath(path);
  // الشريط العلوي يُعرض في هذه الصفحات الثلاث (شرط ظهوره كما كان: لا يتغيّر).
  const topBarRendered = !isMessagesPath && !isProfilePath && !isAdminConsole;
  // هل الهيدر ظاهر فعلاً؟ (الرئيسية: في التدفق الطبيعي دائماً؛ غيرها: ما لم يُخفَ)
  // — موضع مؤشر التحديث يُحسم منه: تحته حين يظهر، وقرب أعلى الشاشة حين يُخفى.
  // الإخفاء يبقى is-hidden على الشريط نفسه (لا يُفكّ ولا يُظهر بسبب مؤشر التحديث).
  const topBarVisible = topBarRendered && (isFeedPath || !chromeHidden);

  return (
    <div className={`app-frame min-h-screen bg-black text-white${isFeedPath ? ' is-feed' : ''} ${path === '/reels' ? 'is-reels' : ''} ${path === '/messages' || isMessageThread ? 'is-messages' : ''}${isMessageThread ? ' is-message-thread' : ''}${isProfilePath ? ' is-profile' : ''}`}>
      {topBarRendered && (
        <UnifiedTopBar
          hidden={isFeedPath ? false : chromeHidden}
          naturalFlow={isFeedPath}
          unreadCount={unreadCount}
          showNearbyButton={path === '/' || path === '/feed'}
          onOpenNearby={() => setNearbyUsersView({ restoreSession: false })}
          showStories={isFeedPath}
          showSettingsButton={path === '/profile'}
          onOpenSettings={() => setShowSettingsModal(true)}
          onOpenNotifications={() => { setRestoreNotificationsSuggestions(false); setShowNotifsModal(true); }}
          onOpenCreatePost={() => setShowPublishOptionsSheet(true)}
        />
      )}

      {/* مؤشر التحديث الموحّد: طبقة بصرية ثابتة بلا تدفق صفحات — لا تدفع المحتوى
          ولا تعترض اللمس، وتظهر أثناء التحديث الفعلي وحده في الصفحات الخمس.
          موضعه في الرئيسية يُقاس من شعار Ani نفسه في الهيدر (أسفله مباشرة)،
          ويبقى في البحث والريلز أسفل صف الهيدر كما كان. */}
      <AaniRefreshIndicator
        active={contentRefreshing}
        belowHeader={topBarVisible}
        anchor={isFeedPath ? 'logo' : 'header'}
      />

      <ShellOverlayControls
        showPublishOptionsSheet={showPublishOptionsSheet}
        onClosePublishOptionsSheet={() => setShowPublishOptionsSheet(false)}
        onCreateTextPost={() => {
          setDestination('feed');
          setVideoMentions([]);
          setShowCreateModal(true);
        }}
        onImagePickerStart={handleImagePickerStart}
        onImagePickerCancel={handleImagePickerCancel}
        onSelectPublishImages={handleSelectPublishImages}
        onSelectPublishVideo={handleSelectPublishVideo}
        onOpenMorePublishOptions={requestStoryComposer}
        showImagePreviewModal={showImagePreviewModal}
        imagePreviewImages={imagePreviewImages}
        onImagePreviewImagesChange={handleImagePreviewChange}
        onCloseImagePreview={closeImagePreview}
        caption={postText}
        onCaptionChange={setPostText}
        imageTags={imagePostTags}
        onImageTagsChange={setImagePostTags}
        imageDestination={destination}
        onImageDestinationChange={setDestination}
        onImagePublish={handleImagePublishDirect}
        showVideoPreviewModal={showVideoPreviewModal}
        videoPreviewUrl={fileType === 'video' ? filePreviews[0]?.url || null : null}
        videoTrim={videoTrim}
        videoCrop={videoCrop}
        videoCoverPreview={videoCoverPreview}
        onVideoTrimChange={setVideoTrim}
        onVideoCropChange={setVideoCrop}
        onVideoCoverChange={handleVideoCoverChange}
        onVideoMentionSelect={handleVideoMentionSelect}
        onVideoMentionDeselect={handleVideoMentionDeselect}
        initialVideoMentions={videoMentions}
        onCloseVideoPreview={closeVideoPreview}
        onNextVideoPreview={continueToVideoCaption}
        showCreateModal={showCreateModal}
        postText={postText}
        selectedFiles={selectedFiles}
        fileType={fileType}
        destination={destination}
        onDestinationChange={setDestination}
        filePreviews={filePreviews}
        isSubmitting={isSubmitting}
        createError={createError}
        initialCreateTags={initialCreateTags}
        music={pendingSound}
        // زر الإلغاء (X): يوقف المشغّل الموحّد فوراً ويفرغ الصوت المختار
        onClearMusic={() => { stopAudioEngine(); setPendingSound(null); }}
        autoSoundMedia={autoSoundMedia}
        onReplaceAutoMedia={replaceAutoSoundMedia}
        onClearAutoMedia={clearAutoSoundMedia}
        onPostTextChange={setPostText}
        onPickImage={handleComposePickImage}
        onPickVideo={handleComposePickVideo}
        onRemoveFile={index => {
          setSelectedFiles(files => files.filter((_, idx) => idx !== index));
          if (fileType === 'video') {
            clearVideoCover();
            setVideoTrim(null);
            setVideoCrop(null);
            setFileType(null);
            setDestination('feed');
          }
        }}
        onPublish={(tagContent, postDestination) => void handlePublish(tagContent, postDestination)}
        onCloseCreatePost={() => {
          // زر X متاح دائماً — حتى أثناء النشر: يُبطل المحاولة الجارية ويحرّر القفل
          // فوراً بدل ترك الواجهة معلقة على طلب لا ينتهي.
          publishAttemptRef.current += 1;
          publishLockRef.current = 0;
          activePublishAbortRef.current?.abort();
          activePublishAbortRef.current = null;
          composerPostIdRef.current = null;
          setIsSubmitting(false);
          setCreateError('');
          setShowCreateModal(false);
          setVideoMentions([]);
          setAutoSoundMedia(false);
          stopAudioEngine();
          setPendingSound(null);
          if (fileType === 'video') {
            setSelectedFiles([]);
            clearVideoCover();
            setVideoTrim(null);
            setVideoCrop(null);
            setFileType(null);
            setDestination('feed');
          }
        }}
        showSettingsModal={showSettingsModal}
        onCloseSettings={() => setShowSettingsModal(false)}
        profile={profile}
        onProfileUpdate={onProfileUpdate}
        onOpenNotifications={() => { setRestoreNotificationsSuggestions(false); setShowNotifsModal(true); }}
        onSignOut={handleSignOut}
        showNotifsModal={showNotifsModal}
        onCloseNotifications={() => {
          setShowNotifsModal(false);
          setRestoreNotificationsSuggestions(false);
        }}
        restoreNotificationsSuggestions={restoreNotificationsSuggestions}
        openFollowRequests={openFollowRequestsOnOpen}
        onOpenFollowRequestsHandled={acknowledgeOpenFollowRequests}
        onOpenFollowRequests={requestOpenFollowRequests}
        onOpenComments={onOpenComments}
        onOpenStory={onOpenStory}
        NotificationsModalComponent={NotificationsModalComponent}
        userId={userId}
      />
      <CallManager currentUserId={userId} currentProfile={profile} contact={null} />
      {followListView && (
        <FollowListView
          kind={followListView.kind}
          targetUserId={followListView.targetUserId}
          currentUserId={userId}
          restoreSession={followListView.restoreSession}
          onClose={() => setFollowListView(null)}
          onDismiss={() => setFollowListView(null)}
        />
      )}
      {nearbyUsersView && (
        <NearbyUsersSheet
          open
          restoreSession={nearbyUsersView.restoreSession === true}
          onClose={() => setNearbyUsersView(null)}
          currentUserId={userId}
          currentProfile={profile}
          onProfileUpdate={onProfileUpdate}
        />
      )}
      <SoundDetailSheet />
      <SoundPickerSheet />

      <div className="content-shell" style={{ paddingBottom: isMessageThread || isAdminConsole ? 0 : 'calc(6rem + env(safe-area-inset-bottom))' }}>
        <main
          ref={mainRef}
          className="main-content"
          onTouchStart={isProfileSubView ? handleSwipeStart : undefined}
          onTouchMove={isProfileSubView ? handleSwipeMove : undefined}
          onTouchEnd={isProfileSubView ? handleSwipeEnd : undefined}
          onTouchCancel={isProfileSubView ? handleSwipeEnd : undefined}
        >
          {children}
        </main>
        {!isMessageThread && !isAdminConsole && (
          <ShellBottomNav
            path={path}
            // الشريط السفلي مستقل عن الشريط العلوي: يظهر/يختفي حسب اتجاه
            // الإصبع في الرئيسية والريلز، ويبقى ظاهراً في الملف الشخصي.
            chromeHidden={isProfilePath ? false : bottomNavHidden}
            messagesUnreadCount={messagesUnreadCount}
            onNavigationTap={handleHomeNavigationTap}
          />
        )}
      </div>

      {/* مستضيف دائم لشريط القصص وعارضها: يبقى مُركَّباً في كل الصفحات (الرئيسية،
          الملف الشخصي، الرسائل...) فلا يبقى طلب فتح ستوري معلّقاً حتى العودة
          للرئيسية. شريط القصص نفسه يُعرض داخل الشريط العلوي عبر بوابة، والعارض
          طبقة مستقلة فوق الصفحة الحالية بلا أي تغيير في المسار. */}
      {headerStories && (
        <div className="story-viewer-host">
          {headerStories}
        </div>
      )}
    </div>
  );
}
