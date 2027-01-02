import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  Bell, Heart, MessageSquare, Phone, Repeat2, X,
  type LucideIcon,
} from 'lucide-react';

import FollowRequestsSection from '@/components/FollowRequestsSection';
import ProfileAvatar from '@/components/ProfileAvatar';
import { SignedImage } from '@/components/SignedMedia';
import FitSingleLineName from '@/components/FitSingleLineName';
import VerifiedBadge from '@/components/VerifiedBadge';
import { ListSkeleton, NotificationsSkeleton } from '@/components/Skeletons';
import UserSuggestionCard from '@/components/UserSuggestionCard';
import {
  createSuggestionSeed,
  fetchUserSuggestions,
  filterDismissedSuggestions,
  isSuggestionsRequestCurrent,
  mergeSuggestionPages,
  type UserSuggestion,
} from '@/lib/userSuggestions';
import { OPEN_INCOMING_CALL_EVENT } from '@/components/CallManager';
import { useOverlayBack } from '@/hooks/useOverlayBack';
import { releaseOverlayBackForNavigation } from '@/lib/overlayBack';
import EmptyState from '@/components/EmptyState';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { subscribeBlockChanged } from '@/lib/blockState';
import {
  LEGACY_NOTIFICATION_TYPE_FILTER,
  isLegacyMessageCallNotification,
  shouldHandleRealtimeNotification,
} from '@/lib/notificationVisibility';
import type { NotificationItem } from '@/lib/appShared';
import {
  applyNotificationReadUpdate,
  createNotificationRealtimeBatcher,
  getNotificationsReadGeneration,
  invalidateNotificationsCache,
  markNotificationsCacheRead,
  mergeNotificationInsert,
  readNotificationsCache,
  releaseNotificationsCacheReadLock,
  writeNotificationsCache,
} from '@/lib/notificationsCache';
import { displayName, formatDate, type Profile, type ProfileNotificationSettings } from '@/lib/types';
import { ADMIN_BROADCAST_TITLE, ADMIN_BROADCAST_TYPE } from '@/modules/admin-broadcast/adminBroadcast';

type NotificationsModalProps = {
  isOpen: boolean;
  onClose: () => void;
  currentUserId: string;
  onOpenComments: (postId: string, commentId?: string) => void;
  onOpenStory: (storyId: string, ownerId: string) => void;
  notificationSettings?: ProfileNotificationSettings | null;
  language?: 'ar' | 'en';
  openFollowRequests?: boolean;
  onOpenFollowRequestsHandled?: () => void;
  onOpenFollowRequests?: () => void;
  /**
   * إعادة فتح الشاشة على سياق الاقتراحات المحفوظ (رجوع من ملف شخصي فُتح من
   * بطاقة اقتراح): التبويب والقائمة والتخطيّات والتمرير بلا جلسة جديدة.
   */
  restoreSuggestionsSession?: boolean;
  /**
   * إعادة فتح الشاشة على جلسة الإشعارات المحفوظة (رجوع من وجهة داخلية فُتحت
   * من إشعار): القسم والقائمة والترتيب وموضع التمرير بلا جلب صفحة أولى.
   */
  restoreNotificationsSession?: boolean;
  /** يُستدعى مرة واحدة بعد استهلاك إشارة استعادة الإشعارات. */
  onNotificationsRestoreHandled?: () => void;
  /**
   * خيار هارنس الاختبار وحده: يُظهر إشعارات الرسائل/المكالمات القديمة التي
   * تُخفيها القائمة العامة عمداً، لاختبار الرجوع من وجهتي المحادثة والمكالمة.
   * القيمة الافتراضية false فلا يتغيّر سلوك التطبيق.
   */
  includeLegacyMessageCallNotifications?: boolean;
};

type NotificationEntry = NotificationItem & {
  reference_id?: string | null;
  comment_id?: string | null;
  post_id?: string | null;
  metadata?: Record<string, unknown> | null;
};

type NotificationDisplayEntry = NotificationEntry & {
  aggregateCount: number;
};

type NotificationReferenceRow = {
  id: string;
  reference_id?: string | null;
  entity_id?: string | null;
  actor_id?: string | null;
  comment_id?: string | null;
};

/**
 * أعمدة notifications المقروءة هنا. القائمة الديناميكية (loadRows) تمنع
 * postgrest-js من استنتاج شكل الصف، فيُحدَّد الناتج صراحةً عبر .returns.
 */
type NotificationRow = {
  id: string;
  content: string;
  type: string;
  is_read: boolean;
  created_at: string;
  content_kind?: string | null;
  metadata?: Record<string, unknown> | null;
};

type NotificationTarget =
  | { kind: 'post'; postId: string; contentKind?: string | null }
  | { kind: 'comment'; postId: string; commentId: string | null }
  | { kind: 'story'; storyId: string; ownerId: string }
  | { kind: 'profile'; userId: string }
  | { kind: 'followRequests' }
  | { kind: 'conversation'; userId: string }
  | { kind: 'call'; callerId: string; callId: string | null };

type NotificationFilter = 'all' | 'likes' | 'comments' | 'follows' | 'suggestions' | 'none';

const PAGE_SIZE = 20;
/** حجم صفحة الاقتراحات مستقل عن صفحات الإشعارات. */
const SUGGESTIONS_PAGE_SIZE = 20;

/**
 * سياق جلسة «الاقتراحات» المحفوظ قبل فتح ملف شخصي من بطاقة اقتراح.
 *
 * يُخزَّن في الذاكرة لكل حساب (مثل جلسة قائمة المتابعين والأشخاص القريبين)،
 * فتُستعاد القائمة نفسها بترتيبها وتخطيّاتها وآخر صفحة محمّلة ومكان التمرير
 * نفسه عند الرجوع — بلا جلسة اقتراحات جديدة ولا جلب بلا داعٍ.
 */
type SuggestionsSessionState = {
  activeFilter: NotificationFilter;
  suggestions: UserSuggestion[];
  dismissedSuggestionIds: string[];
  seed: string;
  offset: number;
  hasMore: boolean;
  scrollTop: number;
};

const suggestionsSessionByUser = new Map<string, SuggestionsSessionState>();
/**
 * هل خرج المستخدم من بطاقة اقتراح نحو ملف شخصي، وما زال الرجوع يستحق إعادة
 * فتح «الاقتراحات»؟ احتياط لا يعتمد على بقاء history.state في WebView:
 * الرجوع من مسار الملف الشخصي يعيد الفتح حتى لو فُقد سياق المدخل.
 */
let pendingSuggestionRestore = false;

/**
 * جلسة قائمة الإشعارات المحفوظة لكل حساب قبل الانتقال من شاشة الإشعارات إلى
 * وجهة داخلية (ملف شخصي، منشور، تعليق، ريلز، قصة، محادثة، مكالمة): القسم
 * المختار والقائمة بترتيبها وآخر صفحة محمّلة ومكان التمرير نفسه.
 */
type NotificationsSessionState = {
  activeFilter: NotificationFilter;
  items: NotificationEntry[];
  scrollTop: number;
  offset: number;
  hasMore: boolean;
  /** صاحب الجلسة: تمنع استعادة جلسة حساب آخر. */
  userId: string;
  /** رقم الجلسة: يمنع استعادة جلسة قديمة لا تطابق نية الرجوع الحالية. */
  token: number;
};

const notificationsSessionByUser = new Map<string, NotificationsSessionState>();
/**
 * هل خرج المستخدم من الإشعارات نحو وجهة داخلية، وما زال الرجوع يستحق إعادة
 * فتحها؟ احتياط لا يعتمد على بقاء history.state في WebView: الرجوع من مسار
 * الوجهة يعيد فتح الإشعارات حتى لو فُقد سياق المدخل. مسار الوجهة يُحفظ كي لا
 * تُستعاد الجلسة في رجوع/انتقال لا علاقة له بها، والنية مربوطة بمعرّف المستخدم
 * ورقم الجلسة كي لا تُستعاد جلسة حساب آخر أو جلسة قديمة.
 */
let pendingNotificationsRestore = false;
let pendingNotificationsRestoreTarget = '';
let pendingNotificationsRestoreUserId = '';
let pendingNotificationsRestoreToken = 0;
let notificationsSessionSequence = 0;

const clearPendingNotificationsRestore = () => {
  pendingNotificationsRestore = false;
  pendingNotificationsRestoreTarget = '';
  pendingNotificationsRestoreUserId = '';
  pendingNotificationsRestoreToken = 0;
};

const DEFAULT_NOTIFICATION_SETTINGS: ProfileNotificationSettings = {
  messages: true,
  followers: true,
  interactions: true,
  stories: true,
};

const FILTER_TABS: Array<{ id: NotificationFilter; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'likes', label: 'الإعجابات' },
  { id: 'comments', label: 'التعليقات' },
  { id: 'follows', label: 'المتابعات' },
  { id: 'suggestions', label: 'الاقتراحات' },
];

const storyMetadata = (item: NotificationEntry): Record<string, unknown> | null => (
  item.metadata && typeof item.metadata === 'object' ? item.metadata : null
);

const storyMetadataString = (item: NotificationEntry, key: string): string | null => {
  const value = storyMetadata(item)?.[key];
  return typeof value === 'string' && value ? value : null;
};

const isStoryNotification = (item: NotificationEntry) => {
  // المصدر الأول: بيانات منظمة (metadata/content_kind)، لأن content في ردود
  // الستوري صار نص الرد نفسه ولم يعد يحتوي كلمة "ستوري" بالضرورة.
  const kind = storyMetadataString(item, 'kind');
  if (kind && kind.startsWith('story')) return true;
  if (storyMetadataString(item, 'story_id')) return true;
  if (item.content_kind === 'story') return true;
  if (item.type === 'story' || item.type === 'story_like') return true;
  // احتياط للسجلات القديمة التي كُتبت يدوياً قبل metadata.
  return ['like', 'reply', 'mention'].includes(item.type) && /ستوري|قصة|قصتك/i.test(item.content || '');
};

// تصفية سجلات قديمة لا تظهر في القائمة العامة:
// الرسائل والمكالمات القديمة تُدار خارج قائمة الإشعارات (تبويب الرسائل/المكالمات).
// الأنواع تأتي من lib/notificationVisibility (مصدر واحد مشترك مع العدّاد وRealtime).
// النصوص هنا احتياط لسجلات قديمة لا يحمل نوعها أحد الأنواع المثبتة.
const SUPPRESSED_NOTIFICATION_PATTERNS = ['مكالمة صوتية', 'أرسل لك رسالة'];

const isSuppressedLegacyNotification = (
  item: NotificationEntry,
  includeLegacyMessageCall = false,
): boolean => {
  if (!includeLegacyMessageCall && isLegacyMessageCallNotification(item.type)) return true;
  const text = `${item.content || ''}`;
  return SUPPRESSED_NOTIFICATION_PATTERNS.some(pattern => text.includes(pattern));
};

const notificationAction = (item: NotificationEntry, aggregateCount = 1) => {
  if (item.type === ADMIN_BROADCAST_TYPE) return item.content || '';
  if (storyMetadataString(item, 'kind') === 'highlight_reply') return 'ردّ على أبرز قصصك';
  if (item.type === 'like' && aggregateCount > 1) {
    const target = isStoryNotification(item)
      ? 'قصتك'
      : item.comment_id ? 'تعليقك' : 'منشورك';
    return `و ${Intl.NumberFormat('ar-IQ').format(aggregateCount - 1)} آخرين أعجبوا بـ${target}`;
  }

  if (isStoryNotification(item)) {
    if (item.type === 'like') return 'أعجب بقصتك';
    if (item.type === 'reply') return 'ردّ على قصتك';
    return item.content || 'تفاعل مع قصتك';
  }
  if (item.type === 'like') return item.comment_id ? 'أعجب بتعليقك' : 'أعجب بمنشورك';

  const actions: Record<string, string> = {
    repost: 'أعاد نشر منشورك أو ريلز',
    comment: 'علّق على منشورك',
    reply: 'ردّ على تعليقك',
    follow: 'بدأ بمتابعتك',
    mention: 'أشار إليك في تعليق',
    message: 'أرسل لك رسالة',
    new_message: 'أرسل لك رسالة',
    call: item.content || 'اتصل بك',
    incoming_call: item.content || 'اتصل بك',
  };
  return actions[item.type] || item.content || 'أرسل لك إشعاراً جديداً';
};

const getLikeAggregationKey = (item: NotificationEntry) => {
  if (item.type !== 'like') return null;
  const referenceId = item.reference_id || item.entity_id || item.post_id;
  if (isStoryNotification(item)) return referenceId ? `story:${referenceId}` : null;
  if (item.comment_id) return `comment:${item.comment_id}`;
  return referenceId ? `post:${referenceId}` : null;
};

const aggregateNotifications = (items: NotificationEntry[]): NotificationDisplayEntry[] => {
  const aggregated: NotificationDisplayEntry[] = [];
  const groupIndexByKey = new Map<string, number>();
  const actorIdsByKey = new Map<string, Set<string>>();

  items.forEach(item => {
    const key = getLikeAggregationKey(item);
    if (!key) {
      aggregated.push({ ...item, aggregateCount: 1 });
      return;
    }

    const actorKey = item.actor_id || item.id;
    const groupIndex = groupIndexByKey.get(key);
    if (groupIndex === undefined) {
      groupIndexByKey.set(key, aggregated.length);
      actorIdsByKey.set(key, new Set([actorKey]));
      aggregated.push({ ...item, aggregateCount: 1 });
      return;
    }

    const actorIds = actorIdsByKey.get(key)!;
    if (actorIds.has(actorKey)) return;
    actorIds.add(actorKey);
    aggregated[groupIndex] = {
      ...aggregated[groupIndex],
      aggregateCount: aggregated[groupIndex].aggregateCount + 1,
    };
  });

  return aggregated;
};

const getNotificationTarget = (item: NotificationEntry, currentUserId: string): NotificationTarget | null => {
  // رد على عنصر Highlight بلا قصة أصلية: نفتح ملف صاحبه بدل تمرير معرّف
  // Highlight إلى مسار منشور/ستوري غير مطابق.
  if (storyMetadataString(item, 'kind') === 'highlight_reply') {
    const ownerId = storyMetadataString(item, 'story_owner_id');
    return ownerId ? { kind: 'profile', userId: ownerId } : null;
  }
  // ردود/إعجابات الستوري تحمل story_id في metadata؛ نُقدّمه على reference_id.
  const referenceId = storyMetadataString(item, 'story_id')
    || item.reference_id
    || item.entity_id;
  if (isStoryNotification(item) && referenceId) {
    const ownerId = storyMetadataString(item, 'story_owner_id')
      || (item.type === 'mention' || item.type === 'story' ? item.actor_id : currentUserId);
    return ownerId ? { kind: 'story', storyId: referenceId, ownerId } : null;
  }

  if (item.type === 'comment' || item.type === 'reply') {
    const postId = item.post_id || referenceId;
    return postId ? { kind: 'comment', postId, commentId: item.comment_id || null } : null;
  }

  if (['follow', 'followed', 'new_follower'].includes(item.type) && item.actor_id) {
    return { kind: 'profile', userId: item.actor_id };
  }

  if (item.type === 'follow_request') return { kind: 'followRequests' };

  if (['message', 'new_message'].includes(item.type) && item.actor_id) {
    return { kind: 'conversation', userId: item.actor_id };
  }

  if (['call', 'incoming_call'].includes(item.type) && item.actor_id) {
    return { kind: 'call', callerId: item.actor_id, callId: referenceId || null };
  }

  // إعجاب بتعليق (يحمل comment_id): يُفتح على التعليق نفسه، لا على المنشور فقط —
  // متوافق مع معالج التنبيه اللحظي في Shell.tsx.
  if (item.type === 'like' && item.comment_id) {
    const postId = item.post_id || referenceId;
    return postId ? { kind: 'comment', postId, commentId: item.comment_id } : null;
  }

  if ((item.type === 'like' || item.type === 'repost') && (referenceId || item.post_id)) {
    return { kind: 'post', postId: referenceId || item.post_id!, contentKind: item.content_kind || null };
  }

  return null;
};

const getFilterForNotification = (item: NotificationEntry): NotificationFilter => {
  // الإعجابات تشمل: المنشورات بأنواعها والريلز والتعليقات والقصص
  if (item.type === 'like') return 'likes';
  // التعليقات تشمل: التعليقات والردود عليها
  if (item.type === 'comment' || item.type === 'reply') return 'comments';
  // المتابعات تشمل: إشعارات المتابعة الجديدة
  if (['follow', 'followed', 'new_follower'].includes(item.type)) return 'follows';
  // بقية الأنواع (الإعادات، الإشارات، ...) تظهر في تبويب «الكل» فقط
  return 'none';
};

const getPreferenceCategory = (item: NotificationEntry): keyof ProfileNotificationSettings => {
  if (isStoryNotification(item)) return 'stories';
  if (['follow', 'followed', 'follow_request', 'new_follower'].includes(item.type)) return 'followers';
  if (['message', 'new_message', 'call', 'incoming_call'].includes(item.type)) return 'messages';
  return 'interactions';
};

function ActionBadge({ item }: { item: NotificationEntry }) {
  let Icon: LucideIcon = Bell;
  let label = 'إشعار';
  let color = '#c98a66';
  let isStory = false;

  if (isStoryNotification(item)) {
    label = 'قصة';
    color = '#eccc68';
    isStory = true;
  } else if (item.type === 'like') {
    Icon = Heart;
    label = 'إعجاب';
    color = '#ff4757';
  } else if (item.type === 'comment' || item.type === 'reply') {
    Icon = MessageSquare;
    label = 'تعليق';
    color = '#70a1ff';
  } else if (item.type === 'repost') {
    Icon = Repeat2;
    label = 'إعادة نشر';
    color = '#2ed573';
  } else if (['message', 'new_message'].includes(item.type)) {
    Icon = MessageSquare;
    label = 'رسالة';
    color = '#70a1ff';
  } else if (['call', 'incoming_call'].includes(item.type)) {
    Icon = Phone;
    label = 'مكالمة';
    color = '#2ed573';
  }

  return (
    <span
      aria-label={label}
      role="img"
      className="absolute bottom-0 left-[-6px] z-[2] grid h-5 w-5 place-items-center"
      style={{ color, filter: 'drop-shadow(0px 2px 4px rgba(0,0,0,0.8))' }}
    >
      {isStory ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 2a10 10 0 0 1 10 10" />
        </svg>
      ) : (
        <Icon size={16} strokeWidth={2.5} style={item.type === 'like' ? { fill: 'rgba(255, 71, 87, 0.2)' } : undefined} />
      )}
    </span>
  );
}

function NotificationAvatar({ item }: { item: NotificationEntry }) {
  return (
    <span className="relative mt-0.5 grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#242424] text-[#858585]">
      <ProfileAvatar
        src={item.actor?.avatar_url}
        alt=""
        className="w-11 h-11 rounded-full object-cover shrink-0"
        deferUntilVisible
      />
      <ActionBadge item={item} />
    </span>
  );
}

function StoryNotificationThumbnail({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [url]);
  if (!url || failed) return null;
  return (
    <span className="h-14 w-10 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-white/[0.04]">
      <SignedImage
        src={url}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        deferUntilVisible
        className="h-full w-full object-cover"
        onFinalError={() => setFailed(true)}
        onUnavailable={() => setFailed(true)}
      />
    </span>
  );
}

export default function NotificationsModal({
  isOpen,
  onClose,
  currentUserId,
  onOpenComments,
  onOpenStory,
  notificationSettings = DEFAULT_NOTIFICATION_SETTINGS,
  language = 'ar',
  openFollowRequests = false,
  onOpenFollowRequestsHandled,
  onOpenFollowRequests,
  restoreSuggestionsSession = false,
  restoreNotificationsSession = false,
  onNotificationsRestoreHandled,
  includeLegacyMessageCallNotifications = false,
}: NotificationsModalProps) {
  // التمرير الافتراضي لا يعالج null، فنُطبّع القيمة هنا قبل كل استخدام
  const settings = notificationSettings ?? DEFAULT_NOTIFICATION_SETTINGS;
  // زر الرجوع (الهاتف/المتصفح) يغلق الإشعارات ويعيدك لنفس المكان.
  // في الإغلاق باستعادة السياق يُستبدل المدخل الحالي بدل دفع مدخل مكرر
  // (الرجوع من ملف شخصي فُتح من بطاقة اقتراح يعيد فتح الشاشة نفسها).
  useOverlayBack(isOpen, onClose, {
    replaceHistory: restoreSuggestionsSession === true || restoreNotificationsSession === true,
  });
  const [path, setLocation] = useLocation();
  const [items, setItems] = useState<NotificationEntry[]>([]);
  // مرجع أحدث عناصر معروضة: تُبنى عليه تحديثات الكاش والـRealtime بلا إغلاق قديم.
  const itemsRef = useRef<NotificationEntry[]>([]);
  itemsRef.current = items;
  const replaceItems = useCallback((next: NotificationEntry[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [activeFilter, setActiveFilter] = useState<NotificationFilter>('all');
  const listRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadMoreRef = useRef<(() => void) | null>(null);
  const cleanupAttemptedUsersRef = useRef(new Set<string>());
  // مجموعة معرفات القراءة التلقائية لجلسة الفتحة الحالية والحساب الحالي وحدها:
  // تُلتقط قبل أول await لـRPC وتبقى حتى إغلاق النافذة أو تبديل الحساب.
  // تُستخدم لحفظ نقاط التمييز في العرض وعدم تحويل INSERT جديد إلى مقروء.
  const autoReadSessionRef = useRef<{
    userId: string;
    ids: Set<string>;
    status: 'pending' | 'succeeded';
  } | null>(null);
  // تحديثات Realtime التي تصل أثناء تنفيذ القراءة التلقائية.
  // تُعاد معالجتها إذا فشل RPC والتحديث الاحتياطي معاً.
  const pendingAutoReadUpdatesRef = useRef(new Map<string, boolean>());
  const isSessionAutoRead = (id: string): boolean => {
    const session = autoReadSessionRef.current;
    return session !== null && session.userId === currentUserId && session.ids.has(id);
  };
  // إشارة جاهزية الصفحة الأولى/الكاش/الجلسة المستعادة لهذه الفتحة والحساب الحالي:
  // لا تُنفَّذ القراءة التلقائية قبل أن تعرف الجلسة أي إشعارات تعرضها، ولا تتكرر
  // عند تغيّر blockRefreshToken أو إعادة التصيير.
  const [autoReadReadyUserId, setAutoReadReadyUserId] = useState<string | null>(null);

  // اقتراحات المستخدمين: حالة وصفحات مستقلة تماماً عن الإشعارات.
  const [suggestions, setSuggestions] = useState<UserSuggestion[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsLoadingMore, setSuggestionsLoadingMore] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState('');
  const [suggestionsHasMore, setSuggestionsHasMore] = useState(true);
  const [dismissedSuggestionIds, setDismissedSuggestionIds] = useState<Set<string>>(() => new Set());
  // بذرة جلسة واحدة تُثبَّت لكل صفحات الاقتراحات حتى إغلاق الشاشة.
  const suggestionsSeedRef = useRef('');
  const suggestionsSessionRef = useRef(0);
  const suggestionsOffsetRef = useRef(0);
  const suggestionsLoadingRef = useRef(false);
  // كل جلب يأخذ رقماً: طلب قديم انتهى متأخراً لا يمسّ جلسة أحدث.
  const suggestionsRequestRef = useRef(0);
  const suggestionsHasMoreRef = useRef(true);
  const suggestionsRequestedRef = useRef(false);
  // استعادة سياق الاقتراحات عند الرجوع من ملف شخصي فُتح من بطاقة اقتراح.
  const restoreSuggestionsRef = useRef(false);
  const [restoreScrollTarget, setRestoreScrollTarget] = useState<number | null>(null);
  const [blockRefreshToken, setBlockRefreshToken] = useState(0);

  // الحظر يزيل صاحب الحساب من الإشعارات والاقتراحات المحمّلة فوراً، ورفع
  // الحظر يعيد الجلب من الخادم فتُستعاد الإشعارات والاقتراحات.
  useEffect(() => subscribeBlockChanged(detail => {
    if (detail.actorId && detail.actorId !== currentUserId) return;
    suggestionsSessionByUser.delete(currentUserId);
    if (detail.blocked) {
      const merged = itemsRef.current.filter(item => item.actor_id !== detail.targetId);
      replaceItems(merged);
      writeNotificationsCache<NotificationEntry>(currentUserId, {
        items: merged,
        offset: notificationOffsetRef.current,
        hasMore: notificationHasMoreRef.current,
      });
      setSuggestions(current => current.filter(row => row.id !== detail.targetId));
    } else {
      // رفع الحظر: الكاش يبقى للعرض الفوري لكنه يصبح قديماً، فيُعاد جلب الصفحة
      // الأولى بهدوء بعد زيادة blockRefreshToken.
      invalidateNotificationsCache(currentUserId);
      setBlockRefreshToken(token => token + 1);
    }
  }), [currentUserId, replaceItems]);

  // إشارة جاهزية القراءة التلقائية ومجموعة معرفاتها خاصة بفتح النافذة والحساب الحالي وحدهما.
  useEffect(() => {
    setAutoReadReadyUserId(null);
    autoReadSessionRef.current = null;
    pendingAutoReadUpdatesRef.current.clear();
  }, [isOpen, currentUserId]);

  // استعادة جلسة الإشعارات عند الرجوع من وجهة داخلية فُتحت من إشعار.
  const notificationOffsetRef = useRef(0);
  const notificationHasMoreRef = useRef(true);
  const [restoreNotificationScroll, setRestoreNotificationScroll] = useState<number | null>(null);
  const restoreNotificationsRef = useRef(false);
  // هل استُهلكت إشارة الاستعادة في هذه الفتحة؟ (تمنع الاستهلاك المكرر والفتح مرتين)
  const notificationsRestoreConsumedRef = useRef(false);
  // رقم آخر جلسة إشعارات حُفظت، لربط نية الرجوع بها ومنع استعادة جلسة قديمة.
  const savedNotificationsTokenRef = useRef(0);
  // هل انتهت استعادة تمرير هذه الفتحة؟ يمنع إعادة تطبيق الموضع القديم عند
  // أي إعادة رسم لاحقة للقائمة (وصول عناصر جديدة مثلاً).
  const notificationsScrollRestoreFinishedRef = useRef(false);

  /** حفظ جلسة الإشعارات الحالية للحساب: القسم والقائمة وآخر صفحة محمّلة والتمرير. */
  const saveNotificationsSession = useCallback(() => {
    const token = ++notificationsSessionSequence;
    savedNotificationsTokenRef.current = token;
    notificationsSessionByUser.set(currentUserId, {
      activeFilter,
      items,
      scrollTop: listRef.current?.scrollTop ?? 0,
      offset: notificationOffsetRef.current,
      hasMore: notificationHasMoreRef.current,
      userId: currentUserId,
      token,
    });
  }, [currentUserId, activeFilter, items]);

  /** استعادة الجلسة المحفوظة بلا جلب صفحة أولى؛ تعيد false إن لم توجد جلسة صالحة. */
  const restoreNotificationsState = useCallback(() => {
    // نية الرجوع لحساب آخر لا تستعيد جلسة هذا الحساب.
    if (pendingNotificationsRestore
      && pendingNotificationsRestoreUserId
      && pendingNotificationsRestoreUserId !== currentUserId) {
      return false;
    }
    const saved = notificationsSessionByUser.get(currentUserId);
    if (!saved) return false;
    if (saved.userId !== currentUserId) {
      notificationsSessionByUser.delete(currentUserId);
      return false;
    }
    // جلسة قديمة لا تطابق نية الرجوع الحالية: لا تُستعاد ولا تبقى للاستعمال لاحقاً.
    if (pendingNotificationsRestore
      && pendingNotificationsRestoreToken
      && saved.token !== pendingNotificationsRestoreToken) {
      notificationsSessionByUser.delete(currentUserId);
      return false;
    }
    // تُستهلك الجلسة مرة واحدة فلا تُستعاد في رجوع لاحق لا علاقة له بها.
    notificationsSessionByUser.delete(currentUserId);

    setActiveFilter(saved.activeFilter);
    replaceItems(saved.items);

    notificationOffsetRef.current = saved.offset;
    notificationHasMoreRef.current = saved.hasMore;

    setHasMore(saved.hasMore);
    setLoading(false);
    setLoadingMore(false);
    setError('');

    setRestoreNotificationScroll(saved.scrollTop);
    restoreNotificationsRef.current = true;

    return true;
  }, [currentUserId, replaceItems]);

  useEffect(() => {
    if (!isOpen) return undefined;
    // استعادة الجلسة المحفوظة (رجوع من وجهة فُتحت من إشعار): لا تُصفَّر القائمة
    // ولا تُطلب الصفحة الأولى، وتستمر التخطيّات من آخر صفحة محمّلة.
    const restoring = restoreNotificationsRef.current;
    restoreNotificationsRef.current = false;
    if (!supabaseConfigured) {
      setError('إعدادات Supabase غير مكتملة.');
      replaceItems([]);
      setLoading(false);
      setHasMore(false);
      return undefined;
    }

    let active = true;
    // كاش الذاكرة لهذا الحساب وحده: تُعرض نسخته فوراً بلا تحميل فارغ.
    const cached = readNotificationsCache<NotificationEntry>(currentUserId);
    let nextOffset = restoring
      ? notificationOffsetRef.current
      : cached
        ? cached.offset
        : 0;
    let canLoadMore = restoring
      ? notificationHasMoreRef.current
      : cached
        ? cached.hasMore
        : true;
    let pageRequestInProgress = false;
    let realtimeRefreshPending = false;
    if (restoring) {
      setAutoReadReadyUserId(currentUserId);
      setLoading(false);
      setLoadingMore(false);
      setError('');
      setReadError('');
    } else if (cached) {
      setAutoReadReadyUserId(currentUserId);
      replaceItems(cached.items);
      notificationOffsetRef.current = cached.offset;
      notificationHasMoreRef.current = cached.hasMore;
      setHasMore(cached.hasMore);
      setLoading(false);
      setLoadingMore(false);
      setError('');
      setReadError('');
    } else {
      replaceItems([]);
      setLoading(true);
      setLoadingMore(false);
      setHasMore(true);
      setError('');
      setReadError('');
      notificationOffsetRef.current = 0;
      notificationHasMoreRef.current = true;
    }

    let fetchPage: (offset: number, replace: boolean, quiet?: boolean) => Promise<void>;
    fetchPage = async (offset: number, replace: boolean, quiet = false) => {
      if (!active || pageRequestInProgress || (!replace && offset !== 0 && !canLoadMore)) return;
      // رقم جيل القراءة التلقائية وقت بدء الطلب (للتتبع؛ الحماية الفعلية بأقفال الكاش).
      const readGenerationAtStart = getNotificationsReadGeneration(currentUserId);
      pageRequestInProgress = true;
      if (replace && !quiet) setLoading(true);
      else if (!replace) setLoadingMore(true);
      setError('');

      try {
        // الاستبعاد في الاستعلام نفسه: سجلات الرسائل/المكالمات القديمة لا تظهر
        // في القائمة ولا تستهلك صفحات التحميل.
        const loadRows = (columns: string) => supabase
          .from('notifications')
          .select(columns)
          .eq('user_id', currentUserId)
          .not('type', 'in', LEGACY_NOTIFICATION_TYPE_FILTER)
          .neq('type', 'follow_request')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(offset, offset + PAGE_SIZE - 1)
          .returns<NotificationRow[]>();

        let { data, error: queryError } = await loadRows('id,content,type,is_read,created_at,content_kind,metadata');
        // احتياط لقاعدة لم يُطبَّق عليها ترحيل metadata بعد.
        if (queryError && /metadata/i.test(queryError.message || '')) {
          ({ data, error: queryError } = await loadRows('id,content,type,is_read,created_at,content_kind'));
        }
        // احتياط لقاعدة لم يُطبَّق عليها ترحيل content_kind بعد.
        if (queryError && /content_kind/i.test(queryError.message || '')) {
          ({ data, error: queryError } = await loadRows('id,content,type,is_read,created_at'));
        }
        if (!active) return;
        if (queryError) {
          setError(queryError.message);
          if (replace) replaceItems([]);
          return;
        }

        let rows = (data || []) as NotificationEntry[];
        try {
          let refs: NotificationReferenceRow[] = [];
          const referenceResult = await supabase
            .from('notifications')
            .select('id,reference_id,entity_id,actor_id,comment_id')
            .eq('user_id', currentUserId)
            .not('type', 'in', LEGACY_NOTIFICATION_TYPE_FILTER)
            .neq('type', 'follow_request')
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(offset, offset + PAGE_SIZE - 1);

          if (!referenceResult.error) {
            refs = (referenceResult.data || []) as NotificationReferenceRow[];
          } else {
            const entityResult = await supabase
              .from('notifications')
              .select('id,entity_id,actor_id,comment_id')
              .eq('user_id', currentUserId)
              .not('type', 'in', LEGACY_NOTIFICATION_TYPE_FILTER)
              .neq('type', 'follow_request')
              .order('created_at', { ascending: false })
              .order('id', { ascending: false })
              .range(offset, offset + PAGE_SIZE - 1);
            if (!entityResult.error) refs = (entityResult.data || []) as NotificationReferenceRow[];
          }
          if (!active) return;

          if (refs.length) {
            const refMap = new Map(refs.map(row => [row.id, row]));
            rows = rows.map(item => {
              const row = refMap.get(item.id);
              return {
                ...item,
                reference_id: row?.reference_id || row?.entity_id || null,
                entity_id: row?.entity_id || item.entity_id || null,
                actor_id: row?.actor_id || item.actor_id || null,
                comment_id: row?.comment_id || item.comment_id || null,
              };
            });
          }

          const actorIds = Array.from(new Set(rows.map(item => item.actor_id).filter((id): id is string => Boolean(id))));
          if (actorIds.length) {
            const { data: profiles } = await supabase
              .from('profiles')
              .select('id,username,full_name,display_name,avatar_url,gender,is_verified')
              .in('id', actorIds);
            if (!active) return;
            const profileMap = new Map(((profiles || []) as Profile[]).map(person => [person.id, person]));
            rows = rows.map(item => item.actor_id
              ? { ...item, actor: profileMap.get(item.actor_id) || null }
              : item);
          }

          const commentIds = Array.from(new Set(rows
            .map(item => item.comment_id)
            .filter((id): id is string => Boolean(id))));
          if (commentIds.length) {
            const { data: comments } = await supabase
              .from('comments')
              .select('id,post_id')
              .in('id', commentIds);
            if (!active) return;
            const postIdByCommentId = new Map(((comments || []) as Array<{ id: string; post_id: string }>).map(comment => [comment.id, comment.post_id]));
            rows = rows.map(item => item.comment_id && postIdByCommentId.has(item.comment_id)
              ? { ...item, post_id: postIdByCommentId.get(item.comment_id) || null }
              : item);
          }
        } catch (enrichError) {
          console.warn('[notifications] تعذر إثراء الإشعارات:', enrichError);
        }

        if (!active) return;
        const currentItems = itemsRef.current;
        const existingIds = new Set(currentItems.map(item => item.id));
        // نسخة العرض: تحافظ على حالة القراءة القديمة فقط للمعرّفات المشمولة
        // بالقراءة التلقائية في الجلسة الحالية (تبقى نقاط التمييز حتى الإغلاق).
        // الإشعارات الجديدة غير المشمولة تتبع is_read الذي أعاده الخادم.
        const existingReadById = new Map(currentItems.map(item => [item.id, item.is_read]));
        const displayedRows = rows.map(item => {
          if (isSessionAutoRead(item.id) && existingReadById.has(item.id)) {
            const existingRead = existingReadById.get(item.id);
            return existingRead !== undefined && existingRead !== item.is_read
              ? { ...item, is_read: existingRead }
              : item;
          }
          return item;
        });
        const rowIds = new Set(displayedRows.map(item => item.id));
        // تحديث الصفحة الأولى لا يُسقط الصفحات المحمّلة سابقاً ولا ترتيبها:
        // تُضاف العناصر المحفوظة غير الموجودة في نتيجة الخادم ثم يُعاد الترتيب.
        const displayedMerged = replace
          ? [...displayedRows, ...currentItems.filter(item => !rowIds.has(item.id))]
          : [...currentItems, ...displayedRows.filter(item => !existingIds.has(item.id))];
        displayedMerged.sort((left, right) => (
          (Date.parse(right.created_at) || 0) - (Date.parse(left.created_at) || 0)
          || right.id.localeCompare(left.id)
        ));
        replaceItems(displayedMerged);
        nextOffset = Math.max(nextOffset, offset + (data || []).length);
        canLoadMore = (data || []).length === PAGE_SIZE;
        // مؤشرات الترقيم تُحدَّث بعد كل جلب ناجح كي تستمر «المزيد» من المكان الصحيح.
        notificationOffsetRef.current = nextOffset;
        notificationHasMoreRef.current = canLoadMore;
        setHasMore(canLoadMore);
        // نسخة الكاش مفصولة عن نسخة العرض: تُبنى من بيانات الخادم والصفحات
        // المحفوظة، ثم تفرض writeNotificationsCache أقفال القراءة التلقائية
        // (فتبقى is_read=true للمقفول، وتأخذ الجديدة قيمة الخادم).
        const savedCache = readNotificationsCache<NotificationEntry>(currentUserId);
        const cacheById = new Map<string, NotificationEntry>();
        const cacheSeed = replace
          ? [...(savedCache?.items ?? []), ...currentItems]
          : currentItems;
        for (const item of cacheSeed) cacheById.set(item.id, item);
        for (const item of rows) {
          const previous = cacheById.get(item.id);
          cacheById.set(item.id, previous ? { ...previous, ...item } : item);
        }
        const cacheMerged = Array.from(cacheById.values());
        cacheMerged.sort((left, right) => (
          (Date.parse(right.created_at) || 0) - (Date.parse(left.created_at) || 0)
          || right.id.localeCompare(left.id)
        ));
        writeNotificationsCache<NotificationEntry>(currentUserId, {
          items: cacheMerged,
          offset: nextOffset,
          hasMore: canLoadMore,
        }, Date.now(), { readGenerationAtStart });
        // أي جلب ناجح للصفحة الأولى يثبت جاهزية الحساب،
        // حتى لو بدأ الطلب من Realtime قبل انتهاء التنظيف الأولي.
        if (offset === 0) setAutoReadReadyUserId(currentUserId);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'تعذر تحميل الإشعارات.');
      } finally {
        pageRequestInProgress = false;
        if (active) {
          setLoading(false);
          setLoadingMore(false);
          if (realtimeRefreshPending) {
            realtimeRefreshPending = false;
            void fetchPage(0, false);
          }
        }
      }
    };

    const loadMore = () => { void fetchPage(nextOffset, nextOffset === 0); };
    loadMoreRef.current = loadMore;

    const loadInitialPage = async (quiet: boolean, skipFetch = false) => {
      if (!cleanupAttemptedUsersRef.current.has(currentUserId)) {
        cleanupAttemptedUsersRef.current.add(currentUserId);
        try {
          const { error: cleanupError } = await supabase.rpc('aani_cleanup_old_notifications');
          if (cleanupError) console.warn('[notifications] تعذر حذف الإشعارات القديمة:', cleanupError);
        } catch (cleanupError) {
          console.warn('[notifications] تعذر حذف الإشعارات القديمة:', cleanupError);
        }
      }
      if (!active || skipFetch) return;
      await fetchPage(0, true, quiet);
    };

    // تجميع أحداث INSERT المتقاربة في تحديث واحد: لا طلب صفحة أولى لكل حدث،
    // ومعالجة الطلب المتداخل عبر pageRequestInProgress/realtimeRefreshPending تبقى كما هي.
    const realtimeBatcher = createNotificationRealtimeBatcher(() => {
      if (!active) return;
      if (pageRequestInProgress) realtimeRefreshPending = true;
      else void fetchPage(0, false);
    });

    if (restoring) {
      // استعادة الجلسة المحفوظة كما هي بلا جلب صفحة أولى.
    } else if (cached) {
      // نسخة حديثة: عرض فوري بلا طلب. نسخة قديمة: عرض فوري ثم تحديث هادئ واحد.
      void loadInitialPage(!cached.fresh, cached.fresh);
    } else {
      void loadInitialPage(false);
    }
    const channel = supabase.channel(`aani-notifications-modal-${currentUserId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${currentUserId}`,
      }, payload => {
        // إشعارات الرسائل/المكالمات القديمة لا تدخل القائمة ولا تُعيد الجلب.
        const inserted = payload.new as Partial<NotificationEntry> | null;
        const insertedType = inserted?.type;
        if (!shouldHandleRealtimeNotification(insertedType)) return;
        // طلبات المتابعة لها قسمها المستقل ولا تدخل قائمة الإشعارات (كما في الاستعلام).
        if (insertedType === 'follow_request') return;
        // تحديث الكاش والحالة المعروضة فوراً بلا انتظار الجلب.
        if (inserted && typeof inserted.id === 'string' && typeof inserted.created_at === 'string') {
          const entry: NotificationEntry = {
            ...(inserted as NotificationEntry),
            content: typeof inserted.content === 'string' ? inserted.content : '',
            type: typeof inserted.type === 'string' ? inserted.type : '',
            is_read: inserted.is_read === true,
            created_at: inserted.created_at,
          };
          const merged = mergeNotificationInsert(itemsRef.current, entry);
          replaceItems(merged);
          writeNotificationsCache<NotificationEntry>(currentUserId, {
            items: merged,
            offset: notificationOffsetRef.current,
            hasMore: notificationHasMoreRef.current,
          });
        }
        // دفعة واحدة لكل الأحداث المتقاربة (لا طلب صفحة أولى لكل حدث).
        realtimeBatcher.schedule();
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${currentUserId}`,
      }, payload => {
        const updated = payload.new as { id?: unknown; is_read?: unknown };
        if (typeof updated.id !== 'string' || typeof updated.is_read !== 'boolean') return;
        // أثناء انتظار RPC نؤجل UPDATE للعناصر المشمولة.
        // عند النجاح تبقى نقاط التمييز في العرض حتى الإغلاق.
        // عند فشل المسارين نعيد تطبيق هذه التحديثات بدلاً من فقدانها.
        const readSession = autoReadSessionRef.current;
        if (
          readSession
          && readSession.userId === currentUserId
          && readSession.ids.has(updated.id)
        ) {
          if (readSession.status === 'pending') {
            pendingAutoReadUpdatesRef.current.set(updated.id, updated.is_read);
          }
          return;
        }
        // إشعار جديد غير مشمول (أو لم تنجح قراءته التلقائية): يصل تحديث الخادم
        // إلى العرض والكاش كما هو.
        const merged = applyNotificationReadUpdate(itemsRef.current, updated.id, updated.is_read);
        replaceItems(merged);
        writeNotificationsCache<NotificationEntry>(currentUserId, {
          items: merged,
          offset: notificationOffsetRef.current,
          hasMore: notificationHasMoreRef.current,
        });
      })
      .subscribe();
    return () => {
      active = false;
      realtimeBatcher.cancel();
      if (loadMoreRef.current === loadMore) loadMoreRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [isOpen, currentUserId, blockRefreshToken]);

  useEffect(() => {
    // تبويب الاقتراحات له تحميله المستقل؛ مراقب الإشعارات لا يعمل فيه.
    if (!isOpen || activeFilter === 'suggestions' || !hasMore || loading || loadingMore || error) return undefined;
    const root = listRef.current;
    const target = sentinelRef.current;
    if (!root || !target || typeof IntersectionObserver === 'undefined') return undefined;

    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) loadMoreRef.current?.();
    }, { root, rootMargin: '120px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [activeFilter, error, hasMore, isOpen, items.length, loading, loadingMore]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  // القراءة التلقائية: تُنفذ بعد جاهزية بيانات الحساب الحالي فقط.
  // تبقى نقاط التمييز في العرض خلال الجلسة، ويصبح الكاش مقروءاً عند النجاح.
  useEffect(() => {
    if (
      !isOpen
      || !supabaseConfigured
      || !currentUserId
      || autoReadReadyUserId !== currentUserId
    ) {
      return undefined;
    }
    let active = true;
    const currentCache = readNotificationsCache<NotificationEntry>(currentUserId);
    const includedIds = new Set<string>([
      ...itemsRef.current.map(item => item.id),
      ...(currentCache?.items.map(item => item.id) ?? []),
    ]);
    const readSession: {
      userId: string;
      ids: Set<string>;
      status: 'pending' | 'succeeded';
    } = {
      userId: currentUserId,
      ids: includedIds,
      status: 'pending',
    };
    autoReadSessionRef.current = readSession;
    pendingAutoReadUpdatesRef.current.clear();
    void (async () => {
      let marked = false;
      try {
        const { error: rpcError } = await supabase.rpc('mark_all_notifications_as_read');
        if (rpcError) throw rpcError;
        marked = true;
      } catch {
        // لا نبدأ مساراً احتياطياً بعد إغلاق النافذة أو تبديل الحساب.
        if (!active) return;
        try {
          // المسار الاحتياطي يجب أن يحدّث فقط الإشعارات التي كانت
          // موجودة عند بداية جلسة القراءة التلقائية.
          // لا نسمح لإشعار وصل أثناء انتظار RPC بأن يصبح مقروءاً تلقائياً.
          if (includedIds.size > 0) {
            const { error: updateError } = await supabase
              .from('notifications')
              .update({ is_read: true })
              .eq('user_id', currentUserId)
              .in('id', Array.from(includedIds))
              .eq('is_read', false);
            if (updateError) throw updateError;
          }
          marked = true;
        } catch {
          // فشل المسارين: تحرير جلسة القراءة وإعادة أحداث UPDATE المؤجلة.
          if (active && autoReadSessionRef.current === readSession) {
            autoReadSessionRef.current = null;
            const deferredUpdates = Array.from(
              pendingAutoReadUpdatesRef.current.entries(),
            );
            pendingAutoReadUpdatesRef.current.clear();
            if (deferredUpdates.length > 0) {
              let merged = itemsRef.current;
              for (const [id, isRead] of deferredUpdates) {
                merged = applyNotificationReadUpdate(merged, id, isRead);
              }
              replaceItems(merged);
              writeNotificationsCache<NotificationEntry>(currentUserId, {
                items: merged,
                offset: notificationOffsetRef.current,
                hasMore: notificationHasMoreRef.current,
              });
            }
            setReadError('تعذر تحديث حالة قراءة الإشعارات.');
          }
          return;
        }
      }
      if (!active || !marked || autoReadSessionRef.current !== readSession) return;
      // النجاح: لا نغير العرض الحالي؛ نثبت حالة الجلسة ناجحة ونحدّث الكاش.
      readSession.status = 'succeeded';
      pendingAutoReadUpdatesRef.current.clear();
      markNotificationsCacheRead(currentUserId, Array.from(includedIds));
      setReadError('');
    })();
    return () => {
      active = false;
    };
  }, [isOpen, currentUserId, autoReadReadyUserId]);

  /**
   * جلب صفحة اقتراحات واحدة. مستقل عن الإشعارات: لا يعدّل items ولا منطقها،
   * ولا يُستدعى إلا وتبويب «الاقتراحات» مختار.
   */
  const loadSuggestionsPage = useCallback(async (offset: number, replace: boolean) => {
    if (suggestionsLoadingRef.current) return;
    if (!replace && !suggestionsHasMoreRef.current) return;
    if (!supabaseConfigured) {
      setSuggestionsError('إعدادات Supabase غير مكتملة.');
      setSuggestionsHasMore(false);
      suggestionsHasMoreRef.current = false;
      return;
    }

    const ticket = {
      session: suggestionsSessionRef.current,
      request: ++suggestionsRequestRef.current,
    };
    // صاحب الحق في تعديل الحالة الآن: نفس الجلسة ونفس الطلب.
    const isCurrent = () => isSuggestionsRequestCurrent(ticket, {
      session: suggestionsSessionRef.current,
      request: suggestionsRequestRef.current,
    });
    suggestionsLoadingRef.current = true;
    if (replace) setSuggestionsLoading(true);
    else setSuggestionsLoadingMore(true);
    setSuggestionsError('');

    try {
      const rows = await fetchUserSuggestions({
        limit: SUGGESTIONS_PAGE_SIZE,
        offset,
        seed: suggestionsSeedRef.current,
      });
      if (!isCurrent()) return;
      setSuggestions(current => (replace
        ? rows
        : mergeSuggestionPages(current, rows)));
      suggestionsOffsetRef.current = replace ? rows.length : suggestionsOffsetRef.current + rows.length;
      // صفحة أقل من الحجم الكامل = نهاية القائمة، ولا تُطلب صفحة أخرى.
      const hasMore = rows.length === SUGGESTIONS_PAGE_SIZE;
      suggestionsHasMoreRef.current = hasMore;
      setSuggestionsHasMore(hasMore);
    } catch (loadError) {
      // خطأ طلب قديم لا يلوّث جلسة أحدث.
      if (!isCurrent()) return;
      setSuggestionsError(loadError instanceof Error ? loadError.message : 'تعذر تحميل الاقتراحات.');
    } finally {
      // لا تُحرَّر علامة التحميل إلا إن كان هذا الطلب ما زال صاحبها؛
      // وإلا فطلب أحدث يعمل الآن ولا يجوز إيقاف حالته.
      if (isCurrent()) {
        suggestionsLoadingRef.current = false;
        setSuggestionsLoading(false);
        setSuggestionsLoadingMore(false);
      }
    }
  }, []);

  // استعادة سياق «الاقتراحات» المحفوظ عند الرجوع من ملف شخصي فُتح من بطاقة
  // اقتراح: التبويب نفسه والقائمة بترتيبها وتخطيّاتها وآخر صفحة محمّلة، والجلب
  // مثبَّت فلا تُفتح جلسة اقتراحات جديدة ولا تُطلب صفحة أولى بلا داعٍ.
  useLayoutEffect(() => {
    if (!isOpen) {
      restoreSuggestionsRef.current = false;
      return;
    }
    if (!restoreSuggestionsSession || restoreSuggestionsRef.current) return;
    restoreSuggestionsRef.current = true;
    pendingSuggestionRestore = false;
    const saved = suggestionsSessionByUser.get(currentUserId);
    suggestionsSessionByUser.delete(currentUserId);
    // طلب أي جلسة سابقة يسقط حقه في تعديل الحالة من هذه اللحظة.
    suggestionsSessionRef.current += 1;
    suggestionsRequestRef.current += 1;
    suggestionsLoadingRef.current = false;
    setSuggestionsLoading(false);
    setSuggestionsLoadingMore(false);
    setSuggestionsError('');
    setActiveFilter('suggestions');
    if (!saved) {
      // لا سياق محفوظ: جلسة اقتراحات جديدة كالمعتاد.
      suggestionsSeedRef.current = createSuggestionSeed();
      suggestionsOffsetRef.current = 0;
      suggestionsHasMoreRef.current = true;
      suggestionsRequestedRef.current = false;
      setSuggestions([]);
      setSuggestionsHasMore(true);
      setDismissedSuggestionIds(new Set());
      setRestoreScrollTarget(null);
      return;
    }
    suggestionsSeedRef.current = saved.seed;
    suggestionsOffsetRef.current = saved.offset;
    suggestionsHasMoreRef.current = saved.hasMore;
    suggestionsRequestedRef.current = true;
    setSuggestions(saved.suggestions);
    setDismissedSuggestionIds(new Set(saved.dismissedSuggestionIds));
    setSuggestionsHasMore(saved.hasMore);
    setRestoreScrollTarget(saved.scrollTop);
  }, [currentUserId, isOpen, restoreSuggestionsSession]);

  // فتح الشاشة من جديد = جلسة اقتراحات جديدة: بذرة جديدة، صفحات من الصفر،
  // وتخطيات فارغة. بيانات الإشعارات ومنطقها لا تُمسّ. وفي الاستعادة لا تُمسّ
  // الجلسة المحفوظة (تتولاها الاستعادة أعلاه).
  useEffect(() => {
    if (!isOpen) return undefined;
    if (restoreSuggestionsSession) return undefined;
    pendingSuggestionRestore = false;
    // فتح يدوي جديد: لا يبقى سياق اقتراحات قديم من زيارة سابقة.
    suggestionsSessionByUser.delete(currentUserId);
    suggestionsSessionRef.current += 1;
    // طلب أي جلسة سابقة يسقط حقه في تعديل الحالة من هذه اللحظة.
    suggestionsRequestRef.current += 1;
    suggestionsSeedRef.current = createSuggestionSeed();
    suggestionsOffsetRef.current = 0;
    suggestionsLoadingRef.current = false;
    suggestionsHasMoreRef.current = true;
    suggestionsRequestedRef.current = false;
    setSuggestions([]);
    setSuggestionsLoading(false);
    setSuggestionsLoadingMore(false);
    setSuggestionsError('');
    setSuggestionsHasMore(true);
    setDismissedSuggestionIds(new Set());
    return undefined;
  }, [isOpen, currentUserId, restoreSuggestionsSession, blockRefreshToken]);

  // احتياط الرجوع من ملف شخصي فُتح من بطاقة اقتراح: إن فُقد aaniOverlayRestore
  // من history.state (WebView/استعادة جلسة) نُطلق حدث الاستعادة بأنفسنا عند
  // مغادرة مسار الملف الشخصي، ما دام السياق المحفوظ موجوداً.
  useEffect(() => {
    const onPopstate = (event: PopStateEvent) => {
      if (!pendingSuggestionRestore) return;
      const stateRestore = (event.state as { aaniOverlayRestore?: unknown } | null)?.aaniOverlayRestore;
      if (stateRestore) return; // overlayBack يتولى الإطلاق من حالة المدخل.
      if (window.location.pathname.startsWith('/profile')) return;
      const saved = suggestionsSessionByUser.get(currentUserId);
      if (!saved) return;
      pendingSuggestionRestore = false;
      window.dispatchEvent(new CustomEvent('aani:restore-overlay', {
        detail: { type: 'notifications-suggestions', scrollTop: saved.scrollTop },
      }));
    };
    window.addEventListener('popstate', onPopstate);
    return () => window.removeEventListener('popstate', onPopstate);
  }, [currentUserId]);

  // مغادرة مسار الملف الشخصي بأي وجهة أخرى (لا رجوع) تُلغي نية استعادة
  // الاقتراحات، فلا تُفتح لاحقاً في رجوع لا علاقة له بها. التأجيل ضروري لأن
  // Wouter قد يعالج popstate ويُحدّث المسار قبل مستمع الاحتياط أدناه؛ لو صفّرنا
  // النية فوراً هنا لفقدها الرجوع مع فقدان aaniOverlayRestore.
  useEffect(() => {
    if (!pendingSuggestionRestore) return undefined;
    if (path.startsWith('/profile')) return undefined;
    const timer = window.setTimeout(() => {
      if (!pendingSuggestionRestore) return;
      if (!window.location.pathname.startsWith('/profile')) pendingSuggestionRestore = false;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [path]);

  // مغادرة مسار الوجهة الذي خرجنا إليه من الإشعارات بتنقّل جديد (لا رجوع) تُلغي
  // نية استعادة الإشعارات، فلا تُفتح لاحقاً في رجوع لا علاقة له بها. التأجيل صفر
  // ضروري لأن Wouter قد يعالج popstate ويُحدّث المسار قبل مستمع الاحتياط.
  useEffect(() => {
    if (!pendingNotificationsRestore) return undefined;
    // نية حساب آخر لا تُبقي نية هذا الحساب معلّقة.
    if (pendingNotificationsRestoreUserId && pendingNotificationsRestoreUserId !== currentUserId) {
      clearPendingNotificationsRestore();
      return undefined;
    }
    if (!pendingNotificationsRestoreTarget || path === pendingNotificationsRestoreTarget) return undefined;
    const timer = window.setTimeout(() => {
      if (!pendingNotificationsRestore) return;
      if (pendingNotificationsRestoreTarget && window.location.pathname === pendingNotificationsRestoreTarget) return;
      // تنقّل جديد لا رجوع يُلغي نية الاستعادة وحدها؛ الجلسة المحفوظة تُستهلك
      // عند الاستعادة أو تُنسى عند الفتح اليدوي.
      clearPendingNotificationsRestore();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentUserId, path]);

  // استهلاك إشارة استعادة الإشعارات مرة واحدة: تُستعاد الجلسة المحفوظة ثم
  // تُصفَّر الإشارة في Shell كي لا تؤثر في الفتح اليدوي اللاحق.
  useLayoutEffect(() => {
    if (!isOpen) {
      notificationsRestoreConsumedRef.current = false;
      notificationsScrollRestoreFinishedRef.current = false;
      return;
    }
    if (!restoreNotificationsSession || notificationsRestoreConsumedRef.current) return;
    notificationsRestoreConsumedRef.current = true;
    notificationsScrollRestoreFinishedRef.current = false;
    restoreNotificationsState();
    clearPendingNotificationsRestore();
  }, [currentUserId, isOpen, restoreNotificationsSession, restoreNotificationsState]);

  useEffect(() => {
    if (!isOpen || !restoreNotificationsSession || !notificationsRestoreConsumedRef.current) return;
    onNotificationsRestoreHandled?.();
  }, [isOpen, onNotificationsRestoreHandled, restoreNotificationsSession]);

  // فتح الشاشة يدوياً = جلسة إشعارات جديدة: تُنسى الجلسة المحفوظة ونية الرجوع
  // (الاستعادة من الرجوع تتولاها الإشارة أعلاه ولا تُمسّ هنا).
  useEffect(() => {
    if (!isOpen) return undefined;
    if (restoreNotificationsSession || notificationsRestoreConsumedRef.current) return undefined;
    clearPendingNotificationsRestore();
    notificationsSessionByUser.delete(currentUserId);
    notificationOffsetRef.current = 0;
    notificationHasMoreRef.current = true;
    notificationsScrollRestoreFinishedRef.current = false;
    setRestoreNotificationScroll(null);
    return undefined;
  }, [currentUserId, isOpen, restoreNotificationsSession]);

  // احتياط الرجوع عند فقدان aaniOverlayRestore من history.state: إن كنا قد خرجنا
  // من الإشعارات إلى وجهة داخلية ثم رجعنا إلى مسار آخر فالرجوع يعيد فتح
  // الإشعارات من جلستها المحفوظة، بشرط أن تكون الجلسة والنية لهذا الحساب.
  useEffect(() => {
    const onPopstate = (event: PopStateEvent) => {
      if (!pendingNotificationsRestore) return;
      if (pendingNotificationsRestoreUserId !== currentUserId) return;
      const stateRestore = (event.state as { aaniOverlayRestore?: unknown } | null)?.aaniOverlayRestore;
      if (stateRestore) return; // overlayBack يتولى الإطلاق من حالة المدخل.
      const targetPath = pendingNotificationsRestoreTarget;
      if (targetPath && window.location.pathname === targetPath) return;
      const saved = notificationsSessionByUser.get(currentUserId);
      if (!saved || saved.userId !== currentUserId) {
        clearPendingNotificationsRestore();
        return;
      }
      if (pendingNotificationsRestoreToken && saved.token !== pendingNotificationsRestoreToken) {
        clearPendingNotificationsRestore();
        return;
      }
      clearPendingNotificationsRestore();
      window.dispatchEvent(new CustomEvent('aani:restore-overlay', {
        detail: { type: 'notifications', userId: currentUserId, token: saved.token },
      }));
    };
    window.addEventListener('popstate', onPopstate);
    return () => window.removeEventListener('popstate', onPopstate);
  }, [currentUserId]);

  // إعادة مكان تمرير قائمة الإشعارات نفسه بعد أن تُرسم القائمة المستعادة.
  useLayoutEffect(() => {
    if (
      restoreNotificationScroll === null
      || !isOpen
      || activeFilter === 'suggestions'
      || notificationsScrollRestoreFinishedRef.current
    ) {
      return undefined;
    }
    const target = restoreNotificationScroll;
    const startedAt = Date.now();
    let timer = 0;
    const list = listRef.current;
    const apply = () => {
      const element = listRef.current;
      if (element) element.scrollTop = target;
    };
    let resizeObserver: ResizeObserver | null = null;
    // أي تفاعل من المستخدم مع القائمة يوقف الاستعادة فوراً حتى لا تقاوم حركته.
    const stopOnUser = () => {
      notificationsScrollRestoreFinishedRef.current = true;
      resizeObserver?.disconnect();
      if (timer) window.clearTimeout(timer);
    };
    list?.addEventListener('pointerdown', stopOnUser, { once: true });
    list?.addEventListener('touchstart', stopOnUser, { once: true, passive: true });
    list?.addEventListener('wheel', stopOnUser, { once: true, passive: true });
    list?.addEventListener('keydown', stopOnUser, { once: true });
    if (typeof ResizeObserver === 'function' && list) {
      resizeObserver = new ResizeObserver(apply);
      resizeObserver.observe(list);
    }
    // مثبّت خفيف كل 100ms لوقت قصير بدل حلقة rAF: بعض المتصفحات (WebKit)
    // تعيد ضبط التمرير بعد إطار الرجوع، ثم يترك المستخدم أو تحميل المزيد
    // القائمة تتحرك بحرية بعد انتهاء التثبيت.
    const retry = () => {
      if (notificationsScrollRestoreFinishedRef.current) return;
      apply();
      if (Date.now() - startedAt >= 700) {
        notificationsScrollRestoreFinishedRef.current = true;
        resizeObserver?.disconnect();
        return;
      }
      timer = window.setTimeout(retry, 100);
    };
    apply();
    timer = window.setTimeout(retry, 100);
    return () => {
      resizeObserver?.disconnect();
      if (timer) window.clearTimeout(timer);
      list?.removeEventListener('pointerdown', stopOnUser);
      list?.removeEventListener('touchstart', stopOnUser);
      list?.removeEventListener('wheel', stopOnUser);
      list?.removeEventListener('keydown', stopOnUser);
    };
  }, [activeFilter, isOpen, items.length, restoreNotificationScroll]);

  // إعادة مكان التمرير نفسه بعد أن تُرسم القائمة المستعادة.
  useLayoutEffect(() => {
    if (restoreScrollTarget === null || !isOpen) return undefined;
    const startedAt = Date.now();
    let frame = 0;
    const apply = () => {
      const list = listRef.current;
      if (list) list.scrollTop = restoreScrollTarget;
    };
    const done = () => {
      const list = listRef.current;
      return Boolean(list) && Math.abs(list!.scrollTop - restoreScrollTarget) <= 1;
    };
    // القائمة المستعادة تُبنى بعد الرسم؛ راقب تغيّر حجمها أيضاً فلا يُترك
    // التمرير صفراً إذا وصل المحتوى متأخراً عن إطار واحد.
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function' && listRef.current) {
      resizeObserver = new ResizeObserver(apply);
      resizeObserver.observe(listRef.current);
    }
    const attempt = () => {
      apply();
      if (done()) {
        resizeObserver?.disconnect();
        setRestoreScrollTarget(null);
        return;
      }
      if (Date.now() - startedAt >= 3_000) {
        resizeObserver?.disconnect();
        setRestoreScrollTarget(null);
        return;
      }
      frame = window.requestAnimationFrame(attempt);
    };
    frame = window.requestAnimationFrame(attempt);
    return () => {
      resizeObserver?.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [activeFilter, isOpen, restoreScrollTarget, suggestions.length]);

  /**
   * حفظ سياق «الاقتراحات» قبل مغادرة الشاشة نحو ملف شخصي: القائمة والترتيب،
   * التخطيّات، البذرة، عدد الصفحات المحمّلة، ومكان التمرير. لا يُحفظ شيء إن لم
   * تكن جلسة اقتراحات قد بدأت (فتح من تبويب آخر لا يُنشئ سياقاً).
   */
  const saveSuggestionsSession = useCallback((scrollTop: number) => {
    if (!suggestionsRequestedRef.current) return;
    suggestionsSessionByUser.set(currentUserId, {
      activeFilter: 'suggestions',
      suggestions,
      dismissedSuggestionIds: Array.from(dismissedSuggestionIds),
      seed: suggestionsSeedRef.current,
      offset: suggestionsOffsetRef.current,
      hasMore: suggestionsHasMoreRef.current,
      scrollTop,
    });
  }, [currentUserId, dismissedSuggestionIds, suggestions]);

  // التحميل عند اختيار تبويب «الاقتراحات» فقط — لا جلب في بقية التبويبات.
  useEffect(() => {
    if (!isOpen || activeFilter !== 'suggestions') return;
    if (suggestionsRequestedRef.current) return;
    suggestionsRequestedRef.current = true;
    void loadSuggestionsPage(0, true);
  }, [activeFilter, isOpen, loadSuggestionsPage]);

  // تخطٍّ محلي للجلسة: البطاقة تختفي فوراً ولا تعود في صفحات لاحقة.
  const dismissSuggestion = (userId: string) => {
    setDismissedSuggestionIds(previous => {
      const next = new Set(previous);
      next.add(userId);
      return next;
    });
  };

  const visibleSuggestions = useMemo(
    () => filterDismissedSuggestions(suggestions, dismissedSuggestionIds),
    [dismissedSuggestionIds, suggestions],
  );

  const visibleItems = useMemo(() => {
    const aggregated = aggregateNotifications(items)
      .filter(item => !isSuppressedLegacyNotification(item, includeLegacyMessageCallNotifications))
      .filter(item => item.type === ADMIN_BROADCAST_TYPE || settings[getPreferenceCategory(item)] !== false);
    return activeFilter === 'all'
      ? aggregated
      : aggregated.filter(item => getFilterForNotification(item) === activeFilter);
  }, [activeFilter, includeLegacyMessageCallNotifications, items, settings]);

  const markNotificationRead = async (item: NotificationEntry) => {
    if (item.is_read) return;
    // جيل القراءة التلقائية وقت بدء التحديث الفردي: إن نجحت قراءة تلقائية
    // أحدث أثناء الطلب فلا يرجع العنصر إلى false عند فشل التحديث الفردي.
    const readGenerationAtStart = getNotificationsReadGeneration(currentUserId);
    const markRead = (isRead: boolean) => {
      const merged = applyNotificationReadUpdate(itemsRef.current, item.id, isRead);
      replaceItems(merged);
      // تراجع القراءة الفردية الفاشلة يحرر قفل القراءة التلقائية لهذا العنصر وحده
      // حتى يعود is_read=false في الكاش، بلا تأثير على بقية العناصر.
      if (!isRead) releaseNotificationsCacheReadLock(currentUserId, item.id);
      writeNotificationsCache<NotificationEntry>(currentUserId, {
        items: merged,
        offset: notificationOffsetRef.current,
        hasMore: notificationHasMoreRef.current,
      }, Date.now(), isRead ? {} : { releaseReadLockIds: [item.id] });
    };
    markRead(true);
    if (!supabaseConfigured) return;
    const { error: updateError } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', item.id)
      .eq('user_id', currentUserId);
    if (updateError) {
      if (getNotificationsReadGeneration(currentUserId) === readGenerationAtStart) {
        markRead(false);
      }
      setReadError('تعذر حفظ حالة الإشعار كمقروء. حاول مرة أخرى.');
    }
  };

  /**
   * كتابة سياق استعادة الإشعارات في مدخل التاريخ الحالي ووسم نية الرجوع إليه:
   * يعيد الرجوع (زر الرجوع أو سحب الحافة) فتح الإشعارات على جلستها المحفوظة
   * بدل الهبوط على الرئيسية. يُستدعى قبل أي تنقّل خارج الشاشة.
   */
  const markNotificationsRestoreEntry = (targetPath: string) => {
    const token = savedNotificationsTokenRef.current;
    // المقارنة تُجرى على المسار وحده (بلا استعلام/هاش) لأن مسار Wouter هو pathname.
    const targetPathname = targetPath.split(/[?#]/)[0] || targetPath;
    pendingNotificationsRestore = true;
    pendingNotificationsRestoreTarget = targetPathname;
    pendingNotificationsRestoreUserId = currentUserId;
    pendingNotificationsRestoreToken = token;
    try {
      window.history.replaceState(
        {
          ...(window.history.state || {}),
          aaniOverlayRestore: { type: 'notifications', userId: currentUserId, token },
        },
        '',
      );
    } catch {
      /* تجاهل فشل الوصول إلى التاريخ */
    }
  };

  /** حفظ الجلسة الحالية ثم وسم مدخل التاريخ للرجوع إليها. */
  const prepareNotificationsRestore = (targetPath: string) => {
    saveNotificationsSession();
    markNotificationsRestoreEntry(targetPath);
  };

  // فتح ملف شخصي من داخل الإشعارات: حرر مدخل حرس الرجوع الخاص بالنافذة أولاً
  // (وإلا استهلكه إلغاء تسجيل النافذة عبر history.back() عند الإغلاق فأبطل التنقل
  // وأعاد المستخدم للشاشة السابقة)، ثم ابدأ التنقل، ثم أغلق النافذة. تُحفظ جلسة
  // الإشعارات قبل الإغلاق كي يعيد الرجوع القسم والقائمة والتمرير نفسها.
  const navigateToProfile = (userId: string, restoreSuggestions = false) => {
    if (!userId) return;
    pendingSuggestionRestore = restoreSuggestions;
    if (!restoreSuggestions) prepareNotificationsRestore(`/profile/${encodeURIComponent(userId)}`);
    releaseOverlayBackForNavigation();
    setLocation(`/profile/${encodeURIComponent(userId)}`);
    onClose();
  };

  /**
   * فتح ملف شخصي من بطاقة اقتراح: يُحفظ سياق «الاقتراحات» أولاً، ثم يُكتب في
   * مدخل التاريخ الحالي سياق الاستعادة كي يعيد الرجوع (زر الرجوع أو سحب الحافة)
   * فتح الإشعارات على تبويب «الاقتراحات» بالقائمة والتمرير نفسيهما، بدل الهبوط
   * على الصفحة السابقة. فتح الملفات من بقية التبويبات لا يمرّ من هنا فيبقى كما هو.
   */
  const openSuggestionProfile = (userId: string) => {
    if (!userId) return;
    const scrollTop = listRef.current?.scrollTop ?? 0;
    saveSuggestionsSession(scrollTop);
    if (suggestionsRequestedRef.current) {
      try {
        window.history.replaceState(
          {
            ...(window.history.state || {}),
            aaniOverlayRestore: { type: 'notifications-suggestions', scrollTop },
          },
          '',
        );
      } catch {
        /* تجاهل فشل الوصول إلى التاريخ */
      }
    }
    navigateToProfile(userId, true);
  };

  const activateNotification = (item: NotificationEntry) => {
    void markNotificationRead(item);
    // إشعار الإدارة العام ليس له صاحب/مرجع اجتماعي: يُعلَّم مقروءاً ويغلق الجرس ثم الرئيسية.
    if (item.type === ADMIN_BROADCAST_TYPE) {
      releaseOverlayBackForNavigation();
      onClose();
      setLocation('/feed');
      return;
    }
    // إشعارات المتابعة: توجيه مباشر إلى ملف الشخص الذي قام بالمتابعة (actor_id)
    if (['follow', 'followed', 'new_follower', 'started_following'].includes(item.type)) {
      navigateToProfile(item.actor_id || item.reference_id || item.entity_id || '');
      return;
    }
    const target = getNotificationTarget(item, currentUserId);
    if (!target) return;

    if (target.kind === 'followRequests') {
      onOpenFollowRequests?.();
      return;
    }

    if (target.kind === 'profile') {
      navigateToProfile(target.userId);
      return;
    }

    // حفظ جلسة الإشعارات قبل إغلاق النافذة (قائمة الشاشة تُفكّ عند الإغلاق)
    saveNotificationsSession();
    releaseOverlayBackForNavigation();
    onClose();
    if (target.kind === 'post') {
      // فتح المحتوى الحقيقي: الريلز في مشغّل الريلز الخاص بها،
      // وبقية المنشورات في صفحة المنشور بشكله الكامل (Post Modal).
      // نوع المحتوى يُستنتَج من جدول posts مباشرة بدل عمود content_kind.
      void (async () => {
        let isReel = false;
        try {
          if (supabaseConfigured) {
            const { data: postRow } = await supabase
              .from('posts')
              .select('type')
              .eq('id', target.postId)
              .maybeSingle();
            isReel = postRow?.type === 'reel';
          }
        } catch {
          // في حال التعذر نفتح المنشور بصيغته العادية
        }
        const destination = isReel
          ? `/reels?openReel=${encodeURIComponent(target.postId)}`
          : `/post/${encodeURIComponent(target.postId)}`;
        markNotificationsRestoreEntry(destination);
        setLocation(destination);
      })();
    } else if (target.kind === 'comment') {
      const query = target.commentId
        ? `commentId=${encodeURIComponent(target.commentId)}`
        : 'showComments=1';
      const destination = `/post/${encodeURIComponent(target.postId)}?${query}`;
      markNotificationsRestoreEntry(destination);
      onOpenComments(target.postId, target.commentId || undefined);
      setLocation(destination);
    } else if (target.kind === 'story') {
      markNotificationsRestoreEntry('/feed');
      onOpenStory(target.storyId, target.ownerId);
      setLocation('/feed');
    } else if (target.kind === 'call') {
      const destination = `/messages/${encodeURIComponent(target.callerId)}`;
      markNotificationsRestoreEntry(destination);
      setLocation(destination);
      window.dispatchEvent(new CustomEvent(OPEN_INCOMING_CALL_EVENT, {
        detail: { callerId: target.callerId, callId: target.callId },
      }));
    } else {
      const destination = `/messages/${encodeURIComponent(target.userId)}`;
      markNotificationsRestoreEntry(destination);
      setLocation(destination);
    }
  };

  if (!isOpen) return null;

  const renderCard = (item: NotificationDisplayEntry) => {
    const isAdminBroadcast = item.type === ADMIN_BROADCAST_TYPE;
    const actorName = isAdminBroadcast ? ADMIN_BROADCAST_TITLE : displayName(item.actor);
    const action = isAdminBroadcast ? '' : notificationAction(item, item.aggregateCount);
    const profileHref = item.actor_id ? `/profile/${encodeURIComponent(item.actor_id)}` : null;
    const replyText = storyMetadataString(item, 'story_reply_text');
    const thumbnailUrl = storyMetadataString(item, 'story_thumbnail_url');

    return (
      <article
        key={item.id}
        role="button"
        tabIndex={0}
        onClick={event => {
          // تجنّب الازدواجية عند الضغط على زر الملف الشخصي أو أزرار البطاقة
          if ((event.target as HTMLElement).closest('a, button')) return;
          activateNotification(item);
        }}
        onKeyDown={event => {
          if ((event.key === 'Enter' || event.key === ' ') && !(event.target as HTMLElement).closest('a, button')) {
            event.preventDefault();
            activateNotification(item);
          }
        }}
        className={`aani-notifications-card relative flex min-h-[80px] w-full cursor-pointer select-none items-center gap-3 rounded-[20px] border border-white/[0.04] px-3 py-3 text-right transition-transform duration-150 active:scale-[0.985] ${item.is_read ? 'bg-[#141414] text-[#8e8e93]' : 'bg-[#1a1a1a] text-[#f4f4f5]'}`}
      >
        {item.is_read === false && (
          <span
            aria-hidden="true"
            className="absolute left-[14px] top-1/2 z-10 h-[7px] w-[7px] -translate-y-1/2 rounded-full bg-[#c98a66] [box-shadow:0_0_8px_#c98a66]"
          />
        )}
        {profileHref ? (
          <Link
            href={profileHref}
            onClick={event => {
              event.preventDefault();
              event.stopPropagation();
              // الصورة أيضاً تفتح الملف الشخصي بنفس تسلسل البطاقة الموحّد:
              // حفظ الجلسة ← تحرير حرس الرجوع ← التوجيه ← إغلاق النافذة
              if (['follow', 'followed', 'new_follower', 'started_following'].includes(item.type)) {
                activateNotification(item);
                return;
              }
              void markNotificationRead(item);
              navigateToProfile(item.actor_id || '');
            }}
            aria-label={`الانتقال إلى ملف ${actorName}`}
            className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#e6a17b]"
          >
            <NotificationAvatar item={item} />
          </Link>
        ) : <NotificationAvatar item={item} />}
        <button
          type="button"
          onClick={() => activateNotification(item)}
          aria-label={isAdminBroadcast ? `${ADMIN_BROADCAST_TITLE}: ${item.content}` : `${actorName} ${action}`}
          className="flex min-w-0 flex-1 items-center border-0 bg-transparent p-0 pl-4 text-right outline-none focus-visible:ring-2 focus-visible:ring-[#e6a17b]"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] leading-6" data-name-row="true">
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-1 gap-y-0.5">
                <span
                  className={`${item.actor?.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                  data-name-row="true"
                >
                  <FitSingleLineName
                    text={actorName}
                    className={`min-w-0 max-w-full${item.actor?.is_verified === true ? ' user-identity-name' : ''}`}
                    contentClassName="font-bold"
                    keepBadgeInline={item.actor?.is_verified === true}
                  >
                    {actorName}
                  </FitSingleLineName>
                  {item.actor?.is_verified === true ? (
                    <span className="user-identity-badge">
                      <VerifiedBadge />
                    </span>
                  ) : null}
                </span>
                {action ? <span>{action}</span> : null}
              </span>
            </span>
            {isAdminBroadcast ? (
              <span className="mt-0.5 block whitespace-pre-wrap break-words text-[13px] leading-5 text-[#e4e4e7]">
                {item.content}
              </span>
            ) : null}
            {replyText && (
              <span className="mt-0.5 block whitespace-pre-wrap break-words text-[13px] leading-5 text-[#e4e4e7] [display:-webkit-box] [-webkit-line-clamp:3] [-webkit-box-orient:vertical] overflow-hidden">
                {replyText}
              </span>
            )}
            <span className="mt-1 flex items-center justify-between gap-2" style={{ fontFamily: "'Tajawal', sans-serif" }}>
              {item.aggregateCount > 1 ? (
                <span aria-label={`إجمالي ${item.aggregateCount} تفاعلات`} className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#aaa]">
                  {Intl.NumberFormat('ar-IQ').format(item.aggregateCount)}
                </span>
              ) : <span />}
              <time className="block text-left text-[11px] text-[#8e8e93]/80">{formatDate(item.created_at)}</time>
            </span>
          </span>
        </button>
        <StoryNotificationThumbnail url={thumbnailUrl} />
      </article>
    );
  };

  return (
    <div className="aani-notifications-page fixed inset-0 z-[150] overflow-hidden bg-[#0a0a0a] text-[#f4f4f5]" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="aani-notifications-title"
        className="relative z-[1] mx-auto flex h-full w-full max-w-[560px] flex-col border-x border-white/[0.04]"
      >
        <header className="relative flex min-h-[65px] shrink-0 items-center justify-center border-b border-white/[0.07] px-4" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
          <h1 id="aani-notifications-title" className="flex items-center gap-2 text-[21px] font-bold">
            <Bell size={20} className="text-[#c98d73]" />
            <span>الإشعارات</span>
          </h1>
          <button type="button" onClick={onClose} className="absolute right-4 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-xl text-[#8e8e93] transition hover:bg-white/[0.05] hover:text-white" aria-label="إغلاق الإشعارات">
            <X size={22} />
          </button>
        </header>

        {settings.followers !== false && (
          <FollowRequestsSection
            currentUserId={currentUserId}
            dir={language === 'ar' ? 'rtl' : 'ltr'}
            openInitially={openFollowRequests}
            onOpenInitiallyHandled={onOpenFollowRequestsHandled}
          />
        )}

        <div
          role="tablist"
          aria-label="تصفية الإشعارات"
          className="flex shrink-0 flex-nowrap gap-1 border-b border-white/[0.06] px-3 py-2"
        >
          {FILTER_TABS.map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeFilter === tab.id}
              onClick={() => {
                setActiveFilter(tab.id);
                // تبديل القسم تفاعل مستخدم: لا تُعاد استعادة تمرير قسم آخر فوقه.
                setRestoreNotificationScroll(null);
              }}
              className={`min-h-9 flex-1 basis-0 min-w-0 whitespace-nowrap rounded-full px-3.5 text-center text-[11px] font-semibold transition sm:text-xs ${activeFilter === tab.id ? 'bg-white/[0.12] text-white' : 'text-[#8e8e93] hover:bg-white/[0.05] hover:text-white'}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div
          ref={listRef}
          className="aani-notifications-list flex flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain px-4 pb-6 pt-4"
          style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}
          onScroll={event => {
            const element = event.currentTarget;
            // سياق الاقتراحات يُحدَّث مع التمرير كي يُستعاد المكان نفسه عند الرجوع.
            if (activeFilter === 'suggestions') saveSuggestionsSession(element.scrollTop);
            if (element.scrollHeight - element.scrollTop - element.clientHeight > 120) return;
            if (activeFilter === 'suggestions') {
              if (suggestionsError || suggestionsLoadingRef.current || !suggestionsHasMoreRef.current) return;
              void loadSuggestionsPage(suggestionsOffsetRef.current, false);
              return;
            }
            loadMoreRef.current?.();
          }}
        >
          {activeFilter === 'suggestions' ? (
            <>
              {suggestionsLoading && suggestions.length === 0 && (
                <ListSkeleton count={5} avatarClass="h-11 w-11" />
              )}
              {suggestionsError && (
                <div role="alert" className="mb-1 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">
                  <p>تعذر تحميل الاقتراحات: {suggestionsError}</p>
                  <button
                    type="button"
                    onClick={() => void loadSuggestionsPage(0, true)}
                    className="mt-2 rounded-full px-4 py-2 text-xs text-[#c98d73] hover:bg-white/[0.05]"
                  >
                    إعادة المحاولة
                  </button>
                </div>
              )}
              {!suggestionsLoading && !suggestionsError && visibleSuggestions.length === 0 && (
                <p role="status" className="py-10 text-center text-sm text-[#8e8e93]">لا توجد اقتراحات حالياً</p>
              )}
              {visibleSuggestions.map(user => (
                <UserSuggestionCard
                  key={user.id}
                  user={user}
                  currentUserId={currentUserId}
                  onOpenProfile={openSuggestionProfile}
                  onDismiss={dismissSuggestion}
                  onResolved={dismissSuggestion}
                />
              ))}
              {suggestionsLoadingMore && <ListSkeleton count={2} compact avatarClass="h-9 w-9" className="opacity-70" />}
              {!suggestionsHasMore && !suggestionsError && !suggestionsLoading && visibleSuggestions.length > 0 && (
                <p role="status" className="py-2 text-center text-[11px] text-[#8e8e93]/80">لا مزيد من الاقتراحات</p>
              )}
            </>
          ) : (
            <>
              {loading && items.length === 0 && <NotificationsSkeleton count={5} />}
              {error && <p role="alert" className="mb-1 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">تعذر تحميل الإشعارات: {error}</p>}
              {readError && <p role="status" className="mb-1 rounded-xl border border-amber-400/20 bg-amber-400/[0.05] p-3 text-xs text-amber-100">{readError}</p>}
              {!loading && !error && visibleItems.length === 0 && (
                <EmptyState className="py-10" />
              )}
              {visibleItems.map(renderCard)}
              {loadingMore && <NotificationsSkeleton count={2} className="pt-2 opacity-70" />}
              {error && hasMore && (
                <button type="button" onClick={() => loadMoreRef.current?.()} className="mx-auto rounded-full px-4 py-2 text-xs text-[#c98d73] hover:bg-white/[0.05]">إعادة المحاولة</button>
              )}
              <div ref={sentinelRef} aria-hidden="true" className="h-px shrink-0" />
            </>
          )}
        </div>
      </section>
    </div>
  );
}
