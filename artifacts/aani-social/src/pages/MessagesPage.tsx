import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'wouter';
import { Archive, ArrowLeft, ArrowRight, Ban, BellOff, Camera, Check, CheckCheck, ChevronDown, ChevronUp, Clock, Copy, Eye, FileText, Flag, Image as ImageIcon, MapPin, Menu, MessageCircle, Mic, MoreVertical, Pause, Pencil, Phone, Pin, Play, Plus, Reply, Search, Send, Smile, Trash2, Video, X } from 'lucide-react';
import { toast } from 'sonner';

import Avatar from '@/components/Avatar';
import FitSingleLineName from '@/components/FitSingleLineName';
import MessagesDiagnosticUI from '@/components/MessagesDiagnosticUI';
import { openCallPicker, startCallNow, type CallLogEventDetail, type CallLogOutcome, type CallMode } from '@/components/CallManager';
import ChatImageMessage, { CHAT_MEDIA_MESSAGE_PREFIX, hasViewedOnce, openedChatMediaContent, parseChatMediaMessage } from '@/components/ChatImageMessage';
import ChatMediaPicker, { type PendingChatMediaMessage } from '@/components/ChatMediaPicker';
import ChatVideoMessage from '@/components/ChatVideoMessage';
import { chatVideoPreviewText, chatVideoReplyPreviewText, parseChatVideoMessage } from '@/lib/chatVideo';
import MessageAttachmentSheet, { CHAT_DOCUMENT_MESSAGE_PREFIX, CHAT_LOCATION_MESSAGE_PREFIX, parseChatDocumentMessage, parseChatLocationMessage } from '@/components/MessageAttachmentSheet';
import ChatStickerMessage, { CHAT_STICKER_MESSAGE_PREFIX, parseChatStickerMessage, type ChatStickerPayload } from '@/components/ChatStickerMessage';
import ChatStickerPanel from '@/components/ChatStickerPanel';
import EmojiText from '@/components/TwemojiText';
import MessageSwipeReply from '@/components/MessageSwipeReply';
import SharedPostPreview from '@/components/SharedPostPreview';
import StoryDmCard, { type StoryRow as StoryDmCardStory } from '@/components/StoryDmCard';
import { hasLegacyStoryReplyTag, isStoryMentionMessage, isStoryReplyMessage, storyReplyText } from '@/lib/storyReplyMessages';
import StoryReplyCard from '@/components/stories/StoryReplyCard';
import { SignedImage, SignedVideo } from '@/components/SignedMedia';
import UserIdentity from '@/components/UserIdentity';
import VerifiedBadge from '@/components/VerifiedBadge';
import UsernamePopover from '@/components/UsernamePopover';
import { MessagesSkeleton, ListSkeleton } from '@/components/Skeletons';
import EmptyState from '@/components/EmptyState';
import ConversationComposerGate from '@/components/messages/ConversationComposerGate';
import { storageBucket, supabase, supabaseConfigured } from '@/lib/supabase';
import { notifyBlockChanged } from '@/lib/blockState';
import { readSessionScreenState, writeSessionScreenState } from '@/lib/sessionScreenState';
import {
  clearLegacyMutedIds,
  createConversationMuteStore,
  createConversationSettingsGateway,
  readLegacyMutedIds,
  type ConversationMuteStore,
} from '@/lib/messagesConversationSettings';
import {
  CHAT_VOICE_MESSAGE_PREFIX,
  VOICE_RECORDER_BITS_PER_SECOND,
  VOICE_RECORDER_MIME_CANDIDATES,
  isTrustedVoiceUrl,
  normalizeVoiceMimeType,
  parseVoiceMessage,
  pickVoiceRecorderMimeType,
  voiceMessageContent,
  type VoiceMessagePayload,
} from '@/lib/messagesVoice';
import { resolveMediaUrl } from '@/lib/mediaAccess';
import {
  claimVoicePlayback,
  failVoicePlayback,
  needsVoicePlaybackSourceRefresh,
  resolveVoicePlaybackSource,
  toggleVoicePlayback,
} from '@/lib/messagesVoicePlayback';
import { prepareVoiceMessageSource } from '@/lib/messagesVoiceServer';
import { readSeenStoryIds, SEEN_STORY_IDS_CHANGED_EVENT } from '@/lib/seenStories';
import { registerRealtimeReconnect } from '@/lib/realtimeReconnect';
import {
  REALTIME_CHANNEL_IDS,
  createRealtimeChannelSupervisor,
  type RealtimeChannelId,
} from '@/lib/realtimeChannelHealth';
import {
  applyRealtimeInboxDelete,
  applyRealtimeInboxInsert,
  buildLegacyMessagesInboxSummaries,
  compareInboxMessageRecency,
  createInboxRequestTracker,
  fetchMessagesInboxSummaries,
  isInboxMessageAtLeastAsNew,
  isMissingMessagesInboxDeliveryRpc,
  legacyInboxDeliveryMessageIds,
  mergeInboxConversationsWithRealtime,
  mergeMessageSnapshot,
  mergeRealtimeThreadMessages,
  messageBelongsToInboxThread,
  messagesInboxContactId,
  messagesInboxRealtimeInsertFilters,
  requestUnreadCounts as buildRequestUnreadCounts,
  shouldRefreshInboxForSentMessage,
  writeMessagesInboxCache,
  type RealtimeMessageSnapshot,
} from '@/lib/messagesInbox';
import {
  createMessagesPurgeScheduler,
  removeExpiredMessageRows,
  type MessagesPurgeScheduler,
} from '@/lib/messagesPurge';
import {
  createMessagesRealtimeEventDedupe,
  createMessagesRealtimeEventDispatcher,
  messagesRealtimeEventFromPayload,
  messagesRealtimeEvents,
} from '@/lib/messagesRealtimeEvents';
import {
  createOlderRequestTracker,
  initialOlderPageProgress,
  mergeThreadRows,
  messagesThreadFilter,
  overlayLocalReactions,
  progressAfterLatestPage,
  progressAfterOlderPage,
  reactionsForVisibleMessages,
  reactionsFromThreadRows,
  removeThreadRow,
  runThreadFirstPaint,
  shouldShowEmptyThreadMessage,
  type OlderPageProgress,
  type ThreadLoadStatus,
} from '@/lib/messagesThread';
import {
  cancelInitialThreadScroll,
  claimInitialThreadScroll,
  createInitialThreadScrollState,
  isCurrentThreadLoad,
  isThreadNearBottom,
  isUserInitiatedUpwardScroll,
  markInitialThreadServerLoaded,
  scrollTopAfterContentResize,
  scrollTopPreservingAnchor,
  shouldLoadOlderMessagesFromScroll,
  THREAD_SCROLL_EDGE_THRESHOLD,
} from '@/lib/messagesThreadScroll';
import {
  handleCurrentHiddenMessagesLookupFailure,
  loadHiddenMessageIds as loadHiddenMessageIdsFromQuery,
  loadVisibleMessagesWithHiddenIds,
  removeThreadCache,
  threadCacheKey,
} from '@/lib/messagesHidden';
import { cleanUsername, displayName, type Profile } from '@/lib/types';

import {
  captureRenderError,
  captureWebKitError,
  clearDiagnosticLog,
  diagnose,
  diagnoseAsync,
  DiagnosticEntry,
  DiagnosticStage,
  exposeDiagnosticLog,
  isDiagnosticMode,
  log,
  pushDiagnostic,
} from '@/lib/messagesDiagnostic';
import {
  decideBackToMessage,
  applyBackDecision,
  markInternalConversationEntry,
  isInternalConversationEntry,
  clearConversationEntry,
  clearPreviousPath,
  setPreviousPath,
  getPreviousPath,
} from '@/lib/messageBack';
import {
  MESSAGES_CONVERSATION_DELETED_EVENT,
  MESSAGES_MESSAGE_DELETED_EVENT,
  MESSAGES_REACTION_DELETED_EVENT,
  conversationDeletedBroadcastKey,
  conversationDeletedEventMatchesConversation,
  createMessagesDeleteBroadcastDedupe,
  enqueueConversationBroadcast,
  messageDeletedBroadcastKey,
  messageDeletedContactId,
  messageDeletedEventMatchesConversation,
  messagesConversationTopic,
  normalizeConversationDeletedBroadcast,
  normalizeMessageDeletedBroadcast,
  normalizeReactionDeletedBroadcast,
  reactionDeletedBroadcastKey,
  shouldBroadcastMessageDeletion,
  type QueuedConversationBroadcast,
} from '@/lib/messagesDeleteBroadcast';
import {
  ensureMessagesConversationMembership,
} from '@/lib/messagesConversationMembership';
import {
  openMessagesConversationChannel,
  type MessagesConversationChannelSession,
} from '@/lib/messagesConversationChannel';
import {
  MESSAGES_TYPING_EVENT,
  MESSAGES_TYPING_TTL_MS,
  createTypingContactsTracker,
  createTypingPublisher,
  normalizeTypingBroadcast,
  typingConversationIdsKey,
  typingEventMatchesConversation,
  type TypingContactsTracker,
  type TypingPublisher,
} from '@/lib/messagesTypingIndicator';
import {
  MESSAGE_REPORT_GENERIC_MESSAGE,
  submitMessageReport,
} from '@/lib/messagesReportTarget';

// module flag: clear previous path once per page load, not per remount
let hasClearedPreviousPathThisPageLoad = false;

type MessageSendState = 'pending' | 'sent' | 'failed';

interface MessageRow {
  id: string;
  sender_id: string;
  recipient_id: string;
  content: string;
  post_id: string | null;
  story_id: string | null;
  /** حقول بطاقة رد الستوري المحفوظة مع الرسالة (تظل بعد انتهاء صلاحية الستوري). */
  story_media_url?: string | null;
  story_thumbnail_url?: string | null;
  story_media_type?: string | null;
  /** علامة صريحة: true = رد ستوري، وليس مشاركة ستوري داخل DM. */
  story_reply?: boolean | null;
  created_at: string;
  delivered_at: string | null;
  read_at: string | null;
  reply_to_message_id?: string | null;
  sendState?: MessageSendState;
}

interface MessageReaction {
  user_id: string;
  emoji: string;
}

type VoiceRecordingStatus = 'idle' | 'requesting' | 'recording';

interface VoiceRecordingSession {
  pointerId: number;
  startX: number;
  userId: string;
  recipientId: string;
  replyToMessageId: string | null;
  cancelled: boolean;
  stream: MediaStream | null;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  startedAt: number | null;
}

/** تسجيل بقي في الجهاز بعد فشل التحويل على الخادم، جاهز لإعادة المحاولة. */
interface PendingVoiceRetry {
  messageId: string;
  blob: Blob;
  durationMs: number;
  localUrl: string;
  session: VoiceRecordingSession;
}

const CHAT_CALL_MESSAGE_PREFIX = '[aani-call:v1]';

type CallLogMessagePayload = Pick<CallLogEventDetail, 'callId' | 'mode' | 'outcome' | 'durationSeconds'>;

function isCallLogOutcome(value: unknown): value is CallLogOutcome {
  return value === 'completed' || value === 'declined' || value === 'missed' || value === 'busy';
}

function parseCallLogMessage(content: string): CallLogMessagePayload | null {
  if (!content.startsWith(CHAT_CALL_MESSAGE_PREFIX)) return null;
  try {
    const parsed: unknown = JSON.parse(content.slice(CHAT_CALL_MESSAGE_PREFIX.length));
    if (!isRecord(parsed)
      || typeof parsed.callId !== 'string'
      || !parsed.callId.trim()
      || parsed.callId.length > 160
      || (parsed.mode !== 'audio' && parsed.mode !== 'video')
      || !isCallLogOutcome(parsed.outcome)
      || typeof parsed.durationSeconds !== 'number'
      || !Number.isSafeInteger(parsed.durationSeconds)
      || parsed.durationSeconds < 0) return null;
    return {
      callId: parsed.callId,
      mode: parsed.mode,
      outcome: parsed.outcome,
      durationSeconds: parsed.durationSeconds,
    };
  } catch {
    return null;
  }
}

function callLogMessageContent(payload: CallLogMessagePayload): string {
  return `${CHAT_CALL_MESSAGE_PREFIX}${JSON.stringify(payload)}`;
}

function callLogModeLabel(mode: CallMode): string {
  return mode === 'video' ? 'فيديو' : 'صوتية';
}

function callLogOutcomeLabel(outcome: CallLogOutcome): string {
  if (outcome === 'completed') return 'مكالمة مكتملة';
  if (outcome === 'declined') return 'تم رفض المكالمة';
  if (outcome === 'busy') return 'خط مشغول';
  return 'مكالمة فائتة';
}

function formatVoiceDuration(durationMs: number): string {
  const totalSeconds = Math.floor(Math.max(0, durationMs) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function isMicrophonePermissionDenied(error: unknown): boolean {
  const name = error instanceof Error
    ? error.name
    : isRecord(error) && typeof error.name === 'string'
      ? error.name
      : '';
  const message = error instanceof Error
    ? error.message
    : isRecord(error) && typeof error.message === 'string'
      ? error.message
      : '';
  return /^(?:NotAllowedError|PermissionDeniedError|SecurityError)$/i.test(name)
    || /not allowed|permission (?:was )?denied|user denied|dismiss(?:ed|al)?/i.test(message);
}

/**
 * يفتح الميكروفون بقيود صوتية مناسبة للرسائل الصوتية: قناة واحدة (mono)،
 * إزالة الصدى، كبت الضجيج، والتحكم التلقائي بالمستوى. لا تُفرض القيود على
 * جهاز لا يدعمها: عند رفضها (OverconstrainedError) يُطلب الصوت وحده بدل
 * إفشال التسجيل، أما رفض الإذن فلا يُعاد طلبه.
 */
async function openVoiceInputStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('تسجيل الصوت غير مدعوم في هذا المتصفح.');
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: { ideal: 1 },
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (error) {
    if (isMicrophonePermissionDenied(error)) throw error;
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }
}

function VoiceMessagePlayer({ url, durationMs }: VoiceMessagePayload) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [isResolvingSource, setIsResolvingSource] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [mediaDurationMs, setMediaDurationMs] = useState(0);
  const loadingTimeoutRef = useRef<number | null>(null);
  const releaseClaimRef = useRef<(() => void) | null>(null);
  const retrySourceReadyRef = useRef(false);
  const retrySourceRefreshRef = useRef<Promise<string | null> | null>(null);
  const resolveSource = useCallback(
    () => resolveVoicePlaybackSource(url, resolveMediaUrl, isTrustedVoiceUrl),
    [url],
  );
  // مدة التسجيل الحقيقية المقاسة عند التسجيل أولاً؛ ومدة الوسيط بديل عند غيابها.
  const totalDurationMs = durationMs > 0 ? durationMs : mediaDurationMs;

  const clearLoadingTimeout = useCallback(() => {
    if (loadingTimeoutRef.current !== null) window.clearTimeout(loadingTimeoutRef.current);
    loadingTimeoutRef.current = null;
  }, []);

  const releasePlaybackClaim = useCallback(() => {
    releaseClaimRef.current?.();
    releaseClaimRef.current = null;
  }, []);

  const startLoadingTimeout = useCallback(() => {
    if (loadingTimeoutRef.current !== null) return;
    loadingTimeoutRef.current = window.setTimeout(() => {
      audioRef.current?.pause();
      setIsLoading(false);
      setIsPlaying(false);
      setHasError(true);
      releasePlaybackClaim();
      loadingTimeoutRef.current = null;
    }, 15_000);
  }, [clearLoadingTimeout, releasePlaybackClaim]);

  const stopPlaying = useCallback(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      try {
        audio.pause();
      } catch {
        /* العنصر قد يكون أفلت مرجعه */
      }
    }
    clearLoadingTimeout();
    setIsLoading(false);
    setIsPlaying(false);
    releasePlaybackClaim();
  }, [clearLoadingTimeout, releasePlaybackClaim]);

  useEffect(() => () => {
    releaseClaimRef.current?.();
    releaseClaimRef.current = null;
    if (loadingTimeoutRef.current !== null) window.clearTimeout(loadingTimeoutRef.current);
    // إيقاف الصوت وتفريغ المصدر عند مغادرة الرسالة حتى لا يستمر
    // تشغيل الرسالة الصوتية بعد الخروج من المحادثة.
    const audio = audioRef.current;
    if (!audio) return;
    try {
      audio.pause();
      audio.currentTime = 0;
      audio.removeAttribute('src');
      audio.load();
    } catch {
      /* العنصر قد يكون أفلت مرجعه بالفعل */
    }
  }, []);

  const claimPlayback = () => {
    if (!releaseClaimRef.current) {
      releaseClaimRef.current = claimVoicePlayback(stopPlaying);
    }
  };

  useEffect(() => {
    let active = true;
    retrySourceReadyRef.current = false;
    retrySourceRefreshRef.current = null;
    setPlaybackUrl(null);
    setIsResolvingSource(true);
    setHasError(false);
    void resolveSource().then(source => {
      if (!active) return;
      setPlaybackUrl(source);
      setHasError(!source);
      setIsResolvingSource(false);
    });
    return () => {
      active = false;
      retrySourceRefreshRef.current = null;
    };
  }, [resolveSource]);

  const refreshSourceForRetry = useCallback(() => {
    if (retrySourceRefreshRef.current) return;
    setIsResolvingSource(true);
    const pending = resolveSource();
    retrySourceRefreshRef.current = pending;
    void pending.then(source => {
      if (retrySourceRefreshRef.current !== pending) return;
      if (source) {
        setPlaybackUrl(source);
        retrySourceReadyRef.current = true;
      }
    }).catch(() => {
      if (retrySourceRefreshRef.current === pending) retrySourceReadyRef.current = false;
    }).finally(() => {
      if (retrySourceRefreshRef.current !== pending) return;
      retrySourceRefreshRef.current = null;
      setIsResolvingSource(false);
    });
  }, [resolveSource]);

  const handlePlaybackError = useCallback((error: unknown) => {
    clearLoadingTimeout();
    setHasError(true);
    retrySourceReadyRef.current = false;
    releasePlaybackClaim();
    console.warn('[messages] تعذر تشغيل/تحميل الرسالة الصوتية:', error);
    refreshSourceForRetry();
  }, [clearLoadingTimeout, refreshSourceForRetry, releasePlaybackClaim]);

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio || isResolvingSource) return;
    if (needsVoicePlaybackSourceRefresh(audio.paused, playbackUrl, hasError, retrySourceReadyRef.current)) {
      setIsResolvingSource(true);
      const refreshedUrl = await resolveSource();
      setIsResolvingSource(false);
      if (!refreshedUrl) {
        setHasError(true);
        return;
      }
      setPlaybackUrl(refreshedUrl);
      retrySourceReadyRef.current = true;
      // لا نؤخر audio.play() عبر await عند تجهيز/تجديد الرابط؛ يتطلب iOS Safari
      // تفعيلاً مباشراً من المستخدم؛ يجري التجديد استباقياً بعد الخطأ لتكفي
      // ضغطة واحدة عادةً لإعادة المحاولة. هذا المسار احتياطي إذا لم يكتمل التجديد.
      return;
    }
    if (audio.paused) {
      // رسالة واحدة تعمل في الوقت نفسه: تشغيل هذه يوقف السابقة.
      claimPlayback();
      startLoadingTimeout();
    }
    const result = await toggleVoicePlayback(
      audio,
      {
        onLoading: loading => setIsLoading(loading),
        onPlaying: playing => setIsPlaying(playing),
        onError: handlePlaybackError,
      },
      { reloadOnError: hasError },
    );
    if (result === 'error') return;
    if (hasError) setHasError(false);
    if (result !== 'playing') clearLoadingTimeout();
  };

  const seekPlayback = (value: string) => {
    const nextTimeMs = Number(value);
    if (!Number.isFinite(nextTimeMs)) return;
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration)) {
      try {
        audio.currentTime = nextTimeMs / 1000;
      } catch {
        /* metadata may not be ready yet */
      }
    }
    setCurrentTimeMs(nextTimeMs);
  };

  return (
    <>
      <button
        type="button"
        className={`messages-voice-play${hasError ? ' is-error' : ''}`}
        disabled={isResolvingSource}
        aria-label={hasError ? 'تعذر تشغيل الرسالة الصوتية، اضغط لإعادة المحاولة' : isPlaying ? 'إيقاف الرسالة الصوتية' : 'تشغيل الرسالة الصوتية'}
        onClick={() => { void togglePlayback(); }}
      >
        {isLoading || isResolvingSource ? <span className="messages-voice-spinner" aria-hidden="true" /> : isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
      </button>
      <div className="messages-voice-timeline">
        <input
          className="messages-voice-progress"
          type="range"
          min={0}
          max={Math.max(1, totalDurationMs)}
          step={100}
          value={Math.min(currentTimeMs, totalDurationMs)}
          disabled={!mediaDurationMs || hasError}
          aria-label="موضع الرسالة الصوتية"
          aria-valuetext={`${formatVoiceDuration(currentTimeMs)} من ${formatVoiceDuration(totalDurationMs)}`}
          onChange={event => seekPlayback(event.target.value)}
        />
        <time className="messages-voice-duration" dir="ltr">{formatVoiceDuration(totalDurationMs)}</time>
      </div>
      <audio
        ref={audioRef}
        className="messages-voice-hidden-audio"
        playsInline
        preload="metadata"
        src={playbackUrl ?? undefined}
        aria-hidden="true"
        tabIndex={-1}
        onPlay={() => { setHasError(false); retrySourceReadyRef.current = false; }}
        onPlaying={() => { clearLoadingTimeout(); setIsLoading(false); setIsPlaying(true); }}
        onWaiting={() => { setIsLoading(true); startLoadingTimeout(); }}
        onCanPlay={() => { clearLoadingTimeout(); setIsLoading(false); }}
        onPause={() => { clearLoadingTimeout(); setIsPlaying(false); setIsLoading(false); releasePlaybackClaim(); }}
        onTimeUpdate={event => setCurrentTimeMs(event.currentTarget.currentTime * 1000)}
        onLoadedMetadata={event => {
          const duration = event.currentTarget.duration;
          if (Number.isFinite(duration) && duration > 0) setMediaDurationMs(duration * 1000);
        }}
        onDurationChange={event => {
          const duration = event.currentTarget.duration;
          if (Number.isFinite(duration) && duration > 0) setMediaDurationMs(duration * 1000);
        }}
        onEnded={() => { clearLoadingTimeout(); setIsPlaying(false); setIsLoading(false); setCurrentTimeMs(0); releasePlaybackClaim(); }}
        onError={event => {
          // حدث المصدر يغطي 403 وHTML/JSON بدلاً من الملف وMIME/codec غير المدعوم.
          failVoicePlayback({
            onLoading: setIsLoading,
            onPlaying: setIsPlaying,
            onError: handlePlaybackError,
          }, event.currentTarget.error);
        }}
      />
    </>
  );
}

interface MessageActionState {
  message: MessageRow;
  mode: 'actions' | 'delete';
  rect: { top: number; left: number; width: number; height: number };
  rowMarkup: string;
  menuTop: number;
  menuLeft: number;
  reactionsTop: number;
  reactionsLeft: number;
}

type MessageRequestStatus = 'pending' | 'accepted' | 'declined';

interface ConversationSummary {
  profile: Profile;
  lastMessage: MessageRow | null;
  hasStory: boolean;
  hasUnseenStory: boolean;
  isRequest: boolean;
  requestRecipientId: string | null;
  requestStatus: MessageRequestStatus | null;
}

function isConversationRequestLocked(conversation: ConversationSummary | null | undefined): boolean {
  return Boolean(conversation && (
    conversation.isRequest
    || (conversation.requestStatus !== null && conversation.requestStatus !== 'accepted')
  ));
}

type InboxTab = 'messages' | 'requests';

// التثبيت والأرشفة محليان كما هما. الكتم ليس هنا: مصدره
// public.message_conversation_settings في Supabase لكل مستخدم.
type ConversationPreferences = {
  pinnedIds: string[];
  archivedIds: string[];
};

type ConversationPreferenceKey = keyof ConversationPreferences;

type ConversationContextState = {
  conversation: ConversationSummary;
  rect: { top: number; left: number; width: number; height: number };
  menuTop: number;
  menuRight: number;
};

type ConversationSheetView = 'menu' | 'timer';
type ConversationGalleryView = 'media' | 'shares';
type ConversationGalleryPreview =
  | { kind: 'media'; messageId: string; url: string; caption: string }
  | { kind: 'post'; messageId: string; postId: string; content: string };

const MESSAGE_EXPIRATION_OPTIONS: Array<{ seconds: number | null; label: string }> = [
  { seconds: 3600, label: '1 ساعة' },
  { seconds: 5 * 3600, label: '5 ساعات' },
  { seconds: 10 * 3600, label: '10 ساعات' },
  { seconds: 24 * 3600, label: '24 ساعة' },
  { seconds: 7 * 24 * 3600, label: '7 أيام' },
  { seconds: null, label: 'إيقاف المؤقت' },
];
const GLOBAL_MESSAGE_EXPIRATION_OPTIONS: Array<{ seconds: number | null; label: string }> = [
  { seconds: null, label: 'إيقاف التشغيل' },
  { seconds: 24 * 3600, label: '24 ساعة' },
  { seconds: 7 * 24 * 3600, label: '7 أيام' },
  { seconds: 90 * 24 * 3600, label: '90 يوماً' },
];

const PROFILE_FIELDS = 'id, username, full_name, display_name, avatar_url, is_verified';
const EMPTY_CONVERSATION_PREFERENCES: ConversationPreferences = {
  pinnedIds: [],
  archivedIds: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readConversationPreferences(userId: string): ConversationPreferences {
  if (typeof window === 'undefined') return EMPTY_CONVERSATION_PREFERENCES;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(`aani_message_preferences_${userId}`) || '{}');
    if (!isRecord(stored)) return EMPTY_CONVERSATION_PREFERENCES;
    const readIds = (value: unknown) => Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
    return {
      pinnedIds: readIds(stored.pinnedIds),
      archivedIds: readIds(stored.archivedIds),
    };
  } catch {
    return EMPTY_CONVERSATION_PREFERENCES;
  }
}

function writeConversationPreferences(userId: string, preferences: ConversationPreferences): void {
  try {
    // هذا الكاتب يخصّ التثبيت والأرشفة فقط. يبقى mutedIds القديم في التخزين
    // حتى ينجح ترحيل الكتم إلى Supabase، فلا يُفقد ما لم يُستورد بعد.
    const legacyMutedIds = readLegacyMutedIds(userId);
    const stored: Record<string, unknown> = { ...preferences };
    if (legacyMutedIds.length > 0) stored.mutedIds = legacyMutedIds;
    localStorage.setItem(`aani_message_preferences_${userId}`, JSON.stringify(stored));
  } catch {
    /* التخزين المحلي غير متاح */
  }
}

function updatePreferenceList(
  preferences: ConversationPreferences,
  key: ConversationPreferenceKey,
  contactId: string,
  enabled: boolean,
): ConversationPreferences {
  const ids = new Set(preferences[key]);
  if (enabled) ids.add(contactId);
  else ids.delete(contactId);
  return { ...preferences, [key]: [...ids] };
}

function isTransientNetworkError(error: unknown): boolean {
  const message = error instanceof Error
    ? error.message
    : isRecord(error) && typeof error.message === 'string'
      ? error.message
      : '';
  return error instanceof TypeError || /load failed|failed to fetch|network error|network request failed|connection (?:reset|closed|refused)|timed? out|timeout/i.test(message);
}

async function retrySupabaseQuery<T>(query: () => Promise<T>, maxAttempts = 3): Promise<T> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const result = await query();
      const error = isRecord(result) && 'error' in result ? result.error : null;
      if (!isTransientNetworkError(error) || attempt === maxAttempts - 1) return result;
    } catch (error) {
      if (!isTransientNetworkError(error) || attempt === maxAttempts - 1) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
  }
  throw new Error('تعذر الاتصال بالخادم.');
}

async function loadHiddenMessageIds(userId: string): Promise<Set<string>> {
  try {
    return await loadHiddenMessageIdsFromQuery(() => retrySupabaseQuery(async () => await supabase
      .from('message_hides')
      .select('message_id')
      .eq('user_id', userId)));
  } catch (error) {
    console.warn('[messages] تعذر جلب الرسائل المخفية:', error);
    throw error;
  }
}

function normalizeMessageRows(value: unknown): MessageRow[] {
  if (!Array.isArray(value)) return [];

  return (value as unknown[]).flatMap((item: unknown) => {
    if (!isRecord(item)
      || typeof item.id !== 'string'
      || typeof item.sender_id !== 'string'
      || typeof item.recipient_id !== 'string') {
      return [];
    }

    return [{
      id: item.id,
      sender_id: item.sender_id,
      recipient_id: item.recipient_id,
      content: typeof item.content === 'string' ? item.content : '',
      post_id: typeof item.post_id === 'string' ? item.post_id : null,
      story_id: typeof item.story_id === 'string' ? item.story_id : null,
      story_media_url: typeof item.story_media_url === 'string' ? item.story_media_url : null,
      story_thumbnail_url: typeof item.story_thumbnail_url === 'string' ? item.story_thumbnail_url : null,
      story_media_type: typeof item.story_media_type === 'string' ? item.story_media_type : null,
      story_reply: item.story_reply === true,
      created_at: typeof item.created_at === 'string' ? item.created_at : '',
      delivered_at: typeof item.delivered_at === 'string' ? item.delivered_at : null,
      read_at: typeof item.read_at === 'string' ? item.read_at : null,
      reply_to_message_id: typeof item.reply_to_message_id === 'string' ? item.reply_to_message_id : null,
    }];
  });
}

interface CachedMessageThread {
  messages: MessageRow[];
  reactionsByMessage: Record<string, MessageReaction[]>;
}

const conversationCacheKey = (userId: string) => `aani_messages_conversations_v1_${userId}`;
const MESSAGE_THREAD_CACHE_LIMIT = 300;
// حجم دفعة المحادثة: أحدث 60 رسالة عند الفتح، ثم 60 أقدم عند التمرير لأعلى.
const MESSAGE_THREAD_PAGE_SIZE = 60;

function readConversationCache(userId: string): ConversationSummary[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(conversationCacheKey(userId));
    if (!raw) return null;
    const stored: unknown = JSON.parse(raw);
    if (!Array.isArray(stored)) return null;
    return stored.flatMap((item): ConversationSummary[] => {
      if (!isRecord(item) || !isRecord(item.profile) || typeof item.profile.id !== 'string') return [];
      const lastMessage = item.lastMessage === null ? null : normalizeMessageRows([item.lastMessage])[0] || null;
      return [{
        profile: item.profile as unknown as Profile,
        lastMessage,
        hasStory: item.hasStory === true,
        hasUnseenStory: item.hasUnseenStory === true,
        isRequest: item.isRequest === true,
        requestRecipientId: typeof item.requestRecipientId === 'string' ? item.requestRecipientId : null,
        requestStatus: item.requestStatus === 'pending' || item.requestStatus === 'accepted' || item.requestStatus === 'declined'
          ? item.requestStatus
          : null,
      }];
    });
  } catch {
    return null;
  }
}

function readThreadCache(userId: string, contactId: string): CachedMessageThread | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(threadCacheKey(userId, contactId));
    if (!raw) return null;
    const stored: unknown = JSON.parse(raw);
    if (!isRecord(stored) || !Array.isArray(stored.messages)) return null;
    const messages = normalizeMessageRows(stored.messages).slice(-MESSAGE_THREAD_CACHE_LIMIT);
    const messageIds = new Set(messages.map(message => message.id));
    const reactionsByMessage: Record<string, MessageReaction[]> = {};
    if (Array.isArray(stored.reactions)) {
      stored.reactions.forEach((item: unknown) => {
        if (!isRecord(item)
          || typeof item.message_id !== 'string'
          || typeof item.user_id !== 'string'
          || typeof item.emoji !== 'string'
          || !messageIds.has(item.message_id)) return;
        (reactionsByMessage[item.message_id] ||= []).push({ user_id: item.user_id, emoji: item.emoji });
      });
    }
    return { messages, reactionsByMessage };
  } catch {
    return null;
  }
}

function writeConversationCache(userId: string, conversations: ConversationSummary[]): void {
  try {
    writeMessagesInboxCache(localStorage, conversationCacheKey(userId), conversations);
  } catch {
    /* التخزين المحلي غير متاح أو ممتلئ */
  }
}

function writeThreadCache(
  userId: string,
  contactId: string,
  messages: MessageRow[],
  reactionsByMessage: Record<string, MessageReaction[]>,
): void {
  const cachedMessages = messages
    .filter(message => message.sendState !== 'pending' && message.sendState !== 'failed')
    .slice(-MESSAGE_THREAD_CACHE_LIMIT);
  const messageIds = new Set(cachedMessages.map(message => message.id));
  const reactions = Object.entries(reactionsByMessage).flatMap(([messageId, rows]) => (
    messageIds.has(messageId)
      ? rows.map(reaction => ({ message_id: messageId, user_id: reaction.user_id, emoji: reaction.emoji }))
      : []
  ));
  try {
    localStorage.setItem(threadCacheKey(userId, contactId), JSON.stringify({ messages: cachedMessages, reactions }));
  } catch {
    /* التخزين المحلي غير متاح أو ممتلئ */
  }
}

function messageDeliveryErrorText(error: unknown): string {
  return isRecord(error) && typeof error.message === 'string' ? error.message : '';
}

async function queryMessageRows(
  filter: string,
  ascending: boolean,
  includeMetadata = false,
  page?: { limit: number; before?: { createdAt: string; id: string } },
): Promise<{ data: unknown; error: unknown | null }> {
  let includeDeliveryColumns = true;
  let includeMessageMetadata = includeMetadata;
  // عمود الردود يختلف بين البيئات: reply_to_message_id (ترحيل 20261205000000)
  // أو reply_to_id (الإنتاج القديم). المحاولة الأولى على العمود الحديث، ثم
  // القراءة من القديم مع إسناده إلى الاسم الحديث، ثم إسقاطه إن غاب الاثنان.
  let replySelect: string | null = includeMetadata ? 'reply_to_message_id' : null;
  let includeStoryReplyFlag = includeMetadata;
  let includeStoryReplyMedia = includeMetadata;

  // الحد الأقصى للمحاولات يغطي إسقاط كل مجموعة أعمدة اختيارية بالتتابع.
  for (let attempt = 0; attempt < 9; attempt += 1) {
    const fields = `id, sender_id, recipient_id, content${includeMessageMetadata ? ', post_id, story_id' : ''}${includeStoryReplyFlag ? ', story_reply' : ''}${includeStoryReplyMedia ? ', story_media_url, story_thumbnail_url, story_media_type' : ''}${replySelect ? `, ${replySelect}` : ''}, created_at${includeDeliveryColumns ? ', delivered_at, read_at' : ''}`;
    const result = await retrySupabaseQuery(async () => {
      let query = supabase
        .from('messages')
        .select(fields);
      if (page?.before) {
        const created = `"${page.before.createdAt.replace(/"/g, '\\"')}"`;
        const id = `"${page.before.id.replace(/"/g, '\\"')}"`;
        // اجمع نطاق المحادثات والمؤشر في تعبير واحد؛ استدعاء .or مرتين
        // ينشئ معاملَي or مكررين وقد يُسقط PostgREST أحدهما.
        const cursorFilter = `created_at.lt.${created},and(created_at.eq.${created},id.lt.${id})`;
        query = query.or(`and(or(${filter}),or(${cursorFilter}))`);
      } else {
        query = query.or(filter);
      }
      query = query
        .order('created_at', { ascending })
        .order('id', { ascending });
      if (page) query = query.limit(page.limit);
      return await query;
    });
    if (!result.error) return { data: result.data, error: null };

    const errorText = messageDeliveryErrorText(result.error);
    if (includeDeliveryColumns && /delivered_at|read_at/i.test(errorText)) {
      includeDeliveryColumns = false;
      continue;
    }
    if (includeStoryReplyMedia && /story_media_url|story_thumbnail_url|story_media_type/i.test(errorText)) {
      includeStoryReplyMedia = false;
      continue;
    }
    if (includeStoryReplyFlag && /story_reply/i.test(errorText)) {
      includeStoryReplyFlag = false;
      continue;
    }
    if (replySelect && /reply_to_/i.test(errorText)) {
      replySelect = replySelect === 'reply_to_message_id'
        ? 'reply_to_message_id:reply_to_id'
        : null;
      continue;
    }
    if (includeMessageMetadata && /post_id|story_id/i.test(errorText)) {
      includeMessageMetadata = false;
      continue;
    }
    return { data: null, error: result.error };
  }

  return { data: null, error: new Error('تعذر تحميل الرسائل.') };
}

async function queryAllMessageRows(
  filter: string,
  shouldContinue?: () => boolean,
): Promise<{ data: unknown[]; error: unknown | null }> {
  const pageSize = 1000;
  const rows: unknown[] = [];
  let before: { createdAt: string; id: string } | undefined;

  while (true) {
    if (shouldContinue && !shouldContinue()) return { data: rows, error: null };
    const result = await queryMessageRows(filter, false, false, { limit: pageSize, before });
    if (result.error) return { data: [], error: result.error };
    const pageRows = Array.isArray(result.data) ? result.data : [];
    rows.push(...pageRows);
    if (pageRows.length < pageSize) return { data: rows, error: null };

    const lastMessage = normalizeMessageRows([pageRows[pageRows.length - 1]])[0];
    if (!lastMessage || (before && before.createdAt === lastMessage.created_at && before.id === lastMessage.id)) {
      return { data: [], error: new Error('تعذر متابعة صفحات الرسائل القديمة.') };
    }
    before = { createdAt: lastMessage.created_at, id: lastMessage.id };
  }
}

function createMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
}

function isEditableTextMessage(message: MessageRow): boolean {
  const content = message.content.trim();
  return Boolean(content)
    && !message.post_id
    && !message.story_id
    && message.story_reply !== true
    && !message.story_media_url
    && !message.story_thumbnail_url
    && !message.story_media_type
    && !parseVoiceMessage(content)
    && !parseChatMediaMessage(content)
    && !parseChatStickerMessage(content)
    && !parseChatDocumentMessage(content)
    && !parseChatLocationMessage(content)
    && !content.startsWith(CHAT_VOICE_MESSAGE_PREFIX)
    && !content.startsWith(CHAT_STICKER_MESSAGE_PREFIX)
    && !content.startsWith(CHAT_DOCUMENT_MESSAGE_PREFIX)
    && !content.startsWith(CHAT_LOCATION_MESSAGE_PREFIX)
    && !content.startsWith(CHAT_CALL_MESSAGE_PREFIX)
    && !content.startsWith('[story:')
    && !hasLegacyStoryReplyTag(content)
    && !content.startsWith('[post:');
}

function MessageDeliveryStatus({ message }: { message: MessageRow }) {
  if (message.sendState === 'pending') {
    return <span className="messages-delivery-status is-pending" role="img" aria-label="قيد الإرسال" title="قيد الإرسال"><Clock /></span>;
  }
  if (message.sendState === 'failed') {
    return <span className="messages-delivery-status is-failed" role="img" aria-label="تعذر الإرسال" title="تعذر الإرسال"><X /></span>;
  }
  if (message.read_at) {
    return <span className="messages-delivery-status is-read" role="img" aria-label="تمت القراءة" title="تمت القراءة"><CheckCheck /></span>;
  }
  if (message.delivered_at) {
    return <span className="messages-delivery-status" role="img" aria-label="تم التوصيل" title="تم التوصيل"><CheckCheck /></span>;
  }
  return <span className="messages-delivery-status" role="img" aria-label="تم الإرسال" title="تم الإرسال"><Check /></span>;
}

function readConversationReadTimes(userId: string): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(`aani_message_read_at_${userId}`) || '{}');
    if (!isRecord(stored)) return {};
    return Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch {
    return {};
  }
}

function readRequestTabReadAt(userId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(`aani_message_requests_read_at_${userId}`);
  } catch {
    return null;
  }
}

function messagePreview(message: MessageRow | null, currentUserId: string): string {
  if (!message) return 'ابدأ محادثة جديدة';
  const content = message.content.trim();
  const mediaMessage = parseChatMediaMessage(content);
  const stickerMessage = parseChatStickerMessage(content);
  const voiceMessage = parseVoiceMessage(content);
  const chatVideoMessage = parseChatVideoMessage(content);
  const callLog = parseCallLogMessage(content);
  const documentMessage = parseChatDocumentMessage(content);
  const locationMessage = parseChatLocationMessage(content);
  let preview = content;
  // رسالة الفيديو أولاً: لا يظهر الوسم التقني ولا JSON في المعاينة.
  if (chatVideoMessage) return chatVideoPreviewText(message.sender_id === currentUserId);
  if (stickerMessage) preview = 'ملصق';
  else if (voiceMessage) preview = 'رسالة صوتية';
  else if (callLog) preview = callLog.outcome === 'completed'
    ? `مكالمة ${callLogModeLabel(callLog.mode)} · ${formatVoiceDuration(callLog.durationSeconds * 1000)}`
    : `${callLogOutcomeLabel(callLog.outcome)} · ${callLogModeLabel(callLog.mode)}`;
  else if (content.startsWith(CHAT_CALL_MESSAGE_PREFIX)) preview = 'سجل مكالمة';
  else if (documentMessage) preview = `مستند: ${documentMessage.name}`;
  else if (locationMessage) preview = locationMessage.note ? `موقع: ${locationMessage.note}` : 'موقع';
  else if (mediaMessage) {
    const hasOpened = mediaMessage.opened || hasViewedOnce(currentUserId, message.id);
    preview = mediaMessage.viewOnce
      ? (hasOpened ? 'صورة مؤقتة · تم الفتح' : 'صورة مؤقتة')
      : mediaMessage.caption || (mediaMessage.urls.length > 1 ? 'صور' : 'صورة');
  } else if (message.post_id || content.startsWith('[post:')) preview = 'مشاركة منشور';
  else if (isStoryReplyMessage(message)) preview = storyReplyText(message) || 'رد على قصة';
  else if (isStoryMentionMessage(content)) preview = 'أشار إليك في قصة';
  else if (content.startsWith('[story:')) preview = 'أرسل قصة';
  else if (!preview) preview = 'رسالة';
  return message.sender_id === currentUserId ? `أنت: ${preview}` : preview;
}

function replyMessagePreview(message: MessageRow): string {
  const content = message.content.trim();
  const mediaMessage = parseChatMediaMessage(content);
  const stickerMessage = parseChatStickerMessage(content);
  const voiceMessage = parseVoiceMessage(content);
  const chatVideoMessage = parseChatVideoMessage(content);
  const callLog = parseCallLogMessage(content);
  const documentMessage = parseChatDocumentMessage(content);
  const locationMessage = parseChatLocationMessage(content);
  let preview = content;
  // رد على رسالة فيديو: نص مفهوم بدل الوسم التقني أو JSON.
  if (chatVideoMessage) return chatVideoReplyPreviewText();
  if (stickerMessage) preview = 'ملصق';
  else if (voiceMessage) preview = 'رسالة صوتية';
  else if (callLog) preview = callLog.outcome === 'completed'
    ? `مكالمة ${callLogModeLabel(callLog.mode)} · ${formatVoiceDuration(callLog.durationSeconds * 1000)}`
    : `${callLogOutcomeLabel(callLog.outcome)} · ${callLogModeLabel(callLog.mode)}`;
  else if (content.startsWith(CHAT_CALL_MESSAGE_PREFIX)) preview = 'سجل مكالمة';
  else if (documentMessage) preview = `مستند: ${documentMessage.name}`;
  else if (locationMessage) preview = locationMessage.note ? `موقع: ${locationMessage.note}` : 'موقع';
  else if (mediaMessage) {
    preview = mediaMessage.viewOnce
      ? 'صورة مؤقتة'
      : mediaMessage.caption || (mediaMessage.urls.length > 1 ? 'صور' : 'صورة');
  } else if (message.post_id || content.startsWith('[post:')) preview = 'مشاركة منشور';
  else if (isStoryReplyMessage(message)) preview = storyReplyText(message) || 'رد على قصة';
  else if (isStoryMentionMessage(content)) preview = 'أشار إليك في قصة';
  else if (content.startsWith('[story:')) preview = 'أرسل قصة';
  else if (!preview) preview = 'رسالة';
  return preview.length > 140 ? `${preview.slice(0, 140)}…` : preview;
}

function isVideoMediaUrl(url: string): boolean {
  try {
    return /\.(?:mp4|mov|webm|m4v)$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function chatMediaStoragePath(url: string): string | null {
  try {
    const objectUrl = new URL(url);
    const pathPrefix = `/storage/v1/object/public/${storageBucket}/`;
    if (!objectUrl.pathname.startsWith(pathPrefix)) return null;
    return decodeURIComponent(objectUrl.pathname.slice(pathPrefix.length));
  } catch {
    return null;
  }
}

function formatConversationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (elapsedMinutes < 1) return 'الآن';
  if (elapsedMinutes < 60) return `${elapsedMinutes}د`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours}س`;
  const elapsedDays = Math.floor(elapsedHours / 24);
  if (elapsedDays < 7) return `${elapsedDays}ي`;
  return new Intl.DateTimeFormat('ar', { month: 'numeric', day: 'numeric' }).format(date);
}

function formatMessageTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ar', { hour: 'numeric', minute: '2-digit' }).format(date);
}

function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} كيلوبايت`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} ميغابايت`;
}

export default function MessagesPage({
  currentUserId,
  selectedId,
  onReshareStory,
  onOpenStories,
  onOpenStory,
}: {
  currentUserId: string;
  selectedId?: string;
  onReshareStory: (story: StoryDmCardStory) => void;
  onOpenStories: (profileId: string) => void;
  /** فتح القصة الأصلية بمعرّفها (رسائل الإشارة) عبر مسار العارض الحالي. */
  onOpenStory?: (storyId: string, ownerId: string) => void;
}) {
  const [path, setLocation] = useLocation();
  const [diagnosticMode, setDiagnosticMode] = useState(isDiagnosticMode());

  /**
   * يضبط علامة الدخول الداخلي كلما دخل المستخدم إلى محادثة عبر مسار داخلي
   * (قائمة الرسائل /messages أو محادثة سابقة /messages/:prevId)، ويمسحها عند
   * مغادرة سياق المحادثة أو عند أول تحميل للصفحة، ताकि لا تبقى العلامة قديمة
   * وتؤثر على فتح محادثة لاحقة من إشعار/رابط خارجي.
   *
   * يتم تتبع آخر مسار زاره المستخدم في sessionStorage وتُمسح عند أول تحميل
   * للصفحة، حتى لا تُستخدم قيمة قديمة بعد إعادة تحميل التطبيق أو مغادرته
   * وفتح رابط محادثة خارجي في التبويب نفسه.
   */
  useEffect(() => {
    if (!hasClearedPreviousPathThisPageLoad) {
      hasClearedPreviousPathThisPageLoad = true;
      clearPreviousPath();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const isConversationPath = path.startsWith('/messages/') && Boolean(selectedId);
    const previousPath = getPreviousPath();
    const previousIsInternalMessages =
      previousPath === '/messages' || previousPath?.startsWith('/messages/');

    // امسح أي علامة دخول داخلي قديمة قبل إعادة التقييم، ताकي لا تبقى من تحميل/جلسة سابقة.
    clearConversationEntry();

    if (isConversationPath && previousIsInternalMessages) {
      // دخول إلى محادثة من داخل التطبيق → علامة موثوقة للرجوع إلى مصدر داخلي مقصود.
      markInternalConversationEntry();
    }

    // حدث آخر مسار زاره المستخدم للتنقلات اللاحقة.
    setPreviousPath(path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, selectedId]);

  /**
   * العودة من المحادثة إلى واجهة سابقة باستهلاك انتقال المحادثة السابق
   * (إذا وجد) بدلاً من إضافة مدخل جديد إلى السجل يمنع حدوث دوامة التنقل.
   * عند فتح المحادثة مباشرة من إشعار/رابط خارجي (علامة دخول داخلي غير مضبوطة)،
   * يُستبدل المسار بـ /messages عبر replace بغض النظر عن طول سجل المتصفح، فلا
   * يُعاد المستخدم إلى صفحة خارجية أو وجهة غير مقصودة، ولا يُضاف سجل جديد.
   */
  const handleBackToMessages = useCallback(() => {
    const decision = decideBackToMessage({
      historyLength: window.history.length,
      internalEntry: isInternalConversationEntry(),
    });
    applyBackDecision(decision, {
      onConsume: () => window.history.back(),
      onReplace: (to) => setLocation(to, { replace: true }),
    });
  }, [setLocation]);

  const [initialConversationCache] = useState(() => readConversationCache(currentUserId));
  const [initialThreadCache] = useState(() => selectedId ? readThreadCache(currentUserId, selectedId) : null);
  const [currentProfile, setCurrentProfile] = useState<Profile | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>(() => initialConversationCache || []);
  const [conversationCacheReady, setConversationCacheReady] = useState(initialConversationCache !== null);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [thread, setThread] = useState<MessageRow[]>(() => initialThreadCache?.messages || []);
  const threadMessagesRef = useRef(thread);
  threadMessagesRef.current = thread;
  const [threadConversationId, setThreadConversationId] = useState<string | null>(() => selectedId || null);
  const [threadLoadStatus, setThreadLoadStatus] = useState<ThreadLoadStatus>(
    () => supabaseConfigured && selectedId ? 'loading' : 'loaded',
  );
  // هل توجد رسائل أقدم لم تُجلب بعد (تُطلب عند التمرير لأعلى).
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [olderMessagesLoading, setOlderMessagesLoading] = useState(false);
  const [olderMessagesError, setOlderMessagesError] = useState(false);
  const [threadCacheReady, setThreadCacheReady] = useState(Boolean(initialThreadCache));
  const [replyMessage, setReplyMessage] = useState<MessageRow | null>(null);
  const [editingMessage, setEditingMessage] = useState<MessageRow | null>(null);
  const [pendingMediaMessage, setPendingMediaMessage] = useState<PendingChatMediaMessage | null>(null);
  const [voiceRecordingStatus, setVoiceRecordingStatus] = useState<VoiceRecordingStatus>('idle');
  const [voiceRecordingElapsedMs, setVoiceRecordingElapsedMs] = useState(0);
  const [voiceSending, setVoiceSending] = useState(false);
  const [voiceRetry, setVoiceRetry] = useState<PendingVoiceRetry | null>(null);
  const [reactionsByMessage, setReactionsByMessage] = useState<Record<string, MessageReaction[]>>(() => initialThreadCache?.reactionsByMessage || {});
  const [messageAction, setMessageAction] = useState<MessageActionState | null>(null);
  const [emojiTargetMessage, setEmojiTargetMessage] = useState<MessageRow | null>(null);
  const [messageDeleteBusy, setMessageDeleteBusy] = useState(false);
  const [messageModerationBusy, setMessageModerationBusy] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [emojiPickerClosing, setEmojiPickerClosing] = useState(false);
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [threadOptionsOpen, setThreadOptionsOpen] = useState(false);
  const [threadOptionsView, setThreadOptionsView] = useState<ConversationSheetView>('menu');
  const [galleryView, setGalleryView] = useState<ConversationGalleryView | null>(null);
  const [galleryPreview, setGalleryPreview] = useState<ConversationGalleryPreview | null>(null);
  const [galleryForwardOpen, setGalleryForwardOpen] = useState(false);
  const [forwardRecipientId, setForwardRecipientId] = useState('');
  const [forwardBusy, setForwardBusy] = useState(false);
  const [messageExpirationSeconds, setMessageExpirationSeconds] = useState<number | null>(null);
  const [expirationSaving, setExpirationSaving] = useState(false);
  const [globalExpirationSeconds, setGlobalExpirationSeconds] = useState<number | null>(null);
  const [globalExpirationLoading, setGlobalExpirationLoading] = useState(false);
  const [globalExpirationSaving, setGlobalExpirationSaving] = useState(false);
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState('');
  const [threadSearchIndex, setThreadSearchIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<InboxTab>('messages');
  const activeTabOwnerRef = useRef<string>(currentUserId);
  const activeTabHydratedRef = useRef<boolean>(true);

  // استعادة تبويب صندوق الرسائل حسب currentUserId.
  // لا نعتمد على ترتيب التأثيرات وحده: نربط الحالة بمعرّف مالكها ونمنع
  // الكتابة أثناء الترطيب، فلا يُكتب تبويب حساب قديم تحت مفتاح حساب آخر.
  useEffect(() => {
    activeTabOwnerRef.current = currentUserId;
    activeTabHydratedRef.current = false;
    const saved = readSessionScreenState<InboxTab>(currentUserId, 'messages-active-tab', 'messages');
    if (saved === 'messages' || saved === 'requests') {
      setActiveTab(saved);
    } else {
      setActiveTab('messages');
    }
  }, [currentUserId]);

  useEffect(() => {
    if (!activeTabHydratedRef.current) {
      activeTabHydratedRef.current = true;
      return;
    }
    if (!currentUserId || activeTabOwnerRef.current !== currentUserId) return;
    writeSessionScreenState(currentUserId, 'messages-active-tab', activeTab);
  }, [activeTab, currentUserId]);
  const [searchTerm, setSearchTerm] = useState('');
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [globalMenuOpen, setGlobalMenuOpen] = useState(false);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastSelectedIds, setBroadcastSelectedIds] = useState<Set<string>>(() => new Set());
  const [broadcastSending, setBroadcastSending] = useState(false);
  const [mutualFollowers, setMutualFollowers] = useState<Profile[]>([]);
  const [mutualFollowersLoading, setMutualFollowersLoading] = useState(true);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [globalTimerOpen, setGlobalTimerOpen] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(() => new Set());
  const [readAtByContact, setReadAtByContact] = useState<Record<string, string>>(() => readConversationReadTimes(currentUserId));
  const [requestUnreadByContact, setRequestUnreadByContact] = useState<Record<string, number>>({});
  const [requestActionBusy, setRequestActionBusy] = useState(false);
  const [newMessageOpen, setNewMessageOpen] = useState(false);
  const [newMessageSearch, setNewMessageSearch] = useState('');
  const [newMessageProfiles, setNewMessageProfiles] = useState<Profile[]>([]);
  const [newMessageLoading, setNewMessageLoading] = useState(false);
  const [newMessageError, setNewMessageError] = useState<string | null>(null);
  const [conversationPreferences, setConversationPreferences] = useState<ConversationPreferences>(() => readConversationPreferences(currentUserId));
  // الكتم مصدره Supabase: هذه مجموعة محادثات المستخدم الحالي المكتومة، تُملأ
  // من القاعدة وRealtime ولا تُمزج مع التثبيت أو الأرشفة المحليين.
  const [mutedContactIds, setMutedContactIds] = useState<Set<string>>(() => new Set());
  const [muteSavingIds, setMuteSavingIds] = useState<Set<string>>(() => new Set());
  const conversationMuteStoreRef = useRef<ConversationMuteStore | null>(null);
  const [conversationContext, setConversationContext] = useState<ConversationContextState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConversationSummary | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [moderationBusy, setModerationBusy] = useState(false);
  const [partnerBlockState, setPartnerBlockState] = useState<'none' | 'blocked' | 'blocked_by'>('none');
  const [composerGateKey, setComposerGateKey] = useState(0);
  const threadRequestRef = useRef(0);
  const shouldFollowLatestRef = useRef(true);
  const initialThreadScrollStateRef = useRef(createInitialThreadScrollState(
    selectedId || null,
    Boolean(initialThreadCache?.messages.length),
  ));
  const previousThreadScrollContentRef = useRef({
    conversationId: selectedId || null,
    threadLength: initialThreadCache?.messages.length || 0,
    lastMessageId: initialThreadCache
      ? initialThreadCache.messages[initialThreadCache.messages.length - 1]?.id
      : undefined,
    pendingMediaId: null as string | null,
  });
  const userScrollActiveRef = useRef(false);
  const olderScrollIntentRef = useRef(false);
  const threadScrollIdleTimerRef = useRef<number | null>(null);
  const threadScrollAnchorRef = useRef<{ messageId: string; top: number; conversationId: string } | null>(null);
  // معرّف طلب الدفعة الأقدم منفصل عن threadRequestRef: تحميل المحادثة من
  // جديد (Realtime أو إعادة اتصال) يُبطله ويحرّر حالته، فلا يعلّق التحميل.
  const olderRequestTrackerRef = useRef(createOlderRequestTracker());
  // مؤشر الدفعة الأقدم من آخر صف خام أعادته القاعدة، لا من الصفوف المصفّاة،
  // مع عدد الدفعات المحمّلة كي لا يمسّ تحديث Realtime تقدّماً موجوداً.
  const olderProgressRef = useRef<OlderPageProgress>(initialOlderPageProgress());
  // كل زيادة تُعيد إنشاء قنوات Realtime من الصفر: القناة المغلقة تُزال من
  // عميل Realtime ولا تُعاد تلقائياً، وإعادة تشغيل الـsocket وحدها لا تكفي.
  const [realtimeEpoch, setRealtimeEpoch] = useState(0);
  // لكل قناة (القائمة والمحادثة) حالتها ومؤقت تعافيها المستقل.
  const realtimeChannelsRef = useRef(createRealtimeChannelSupervisor());
  const realtimeResubscribeTimerRef = useRef<number | null>(null);
  const realtimeResubscribeAtRef = useRef<number | null>(null);
  const contactsRequestTrackerRef = useRef(createInboxRequestTracker());
  const inboxSummaryRpcAvailabilityRef = useRef({ summaryMissing: false });
  const inboxDeliveryRpcMissingRef = useRef(false);
  const inboxDeliveryFallbackInFlightRef = useRef(false);
  const inboxDeliveryFallbackAtRef = useRef(0);
  // تنظيف الرسائل المنتهية في الخلفية: طلب واحد في الوقت نفسه، وغياب RPC
  // محفوظ لهذه الجلسة حتى لا يُعاد طلب فاشل مع كل تحديث.
  const purgeSchedulerRef = useRef<MessagesPurgeScheduler | null>(null);
  // الحدث الواحد قد يصل من قناة الصفحة ومن الحدث الداخلي القادم من Shell،
  // فيُطبَّق مرة واحدة فقط.
  const realtimeEventDedupeRef = useRef(createMessagesRealtimeEventDedupe());
  // أحداث حذف الرسائل والتفاعلات تصل عبر قناة المحادثة الخاصة، بمعرّفات فقط.
  const conversationBroadcastChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  // لا نُسقط حدثاً أُرسل قبل اكتمال الاشتراك: يُحتجز هنا ويُرسل عند SUBSCRIBED.
  const conversationBroadcastSubscribedRef = useRef(false);
  const conversationBroadcastQueueRef = useRef<QueuedConversationBroadcast[]>([]);
  const conversationDeleteBroadcastDedupeRef = useRef(createMessagesDeleteBroadcastDedupe());
  // مؤشر «جاري الكتابة»: ناشر الإشارات في المحادثة المفتوحة وحالة الطرف الآخر.
  const typingPublisherRef = useRef<TypingPublisher | null>(null);
  const typingContactTimerRef = useRef<number | null>(null);
  const [typingContactId, setTypingContactId] = useState<string | null>(null);
  // مؤشر «جاري الكتابة» في قائمة المحادثات: حالة لكل جهة اتصال، ومهلة TTL
  // مستقلة تُجدَّد مع كل إشارة، واشتراكات خاصة على موضوع المحادثة نفسه.
  const [typingInboxContacts, setTypingInboxContacts] = useState<Set<string>>(() => new Set());
  const typingInboxTrackerRef = useRef<TypingContactsTracker | null>(null);
  if (!typingInboxTrackerRef.current) {
    typingInboxTrackerRef.current = createTypingContactsTracker({
      onChange: contacts => setTypingInboxContacts(new Set(contacts)),
    });
  }
  const inboxTypingSessionsRef = useRef(new Map<string, MessagesConversationChannelSession>());
  const inboxTypingEpochRef = useRef(realtimeEpoch);
  const inboxTypingUserRef = useRef(currentUserId);
  const lifecycleResyncAtRef = useRef(0);
  const realtimeMessageRevisionRef = useRef(0);
  const realtimeInboxMessagesRef = useRef(new Map<string, RealtimeMessageSnapshot<MessageRow>>());
  const realtimeThreadMessagesRef = useRef(new Map<string, RealtimeMessageSnapshot<MessageRow>>());
  const seenRealtimeMessageIdsRef = useRef(new Set<string>());
  const knownConversationProfilesRef = useRef(new Map<string, Profile>(
    (initialConversationCache || []).map(conversation => [conversation.profile.id, conversation.profile] as [string, Profile]),
  ));
  const mutualContactIdsRef = useRef(new Set<string>());
  // معرّفات القصص النشطة لكل جهة اتصال: تُستخدم لتحديث حلقة «غير مشاهد»
  // فور مشاهدة القصص في شريط القصص دون إعادة تحميل قائمة المحادثات.
  const storyIdsByContactRef = useRef<Record<string, string[]>>({});
  const requestTabReadAtRef = useRef(readRequestTabReadAt(currentUserId));
  const readAtByContactRef = useRef(readAtByContact);
  readAtByContactRef.current = readAtByContact;
  const selectedIdRef = useRef(selectedId);
  const threadConversationIdRef = useRef(threadConversationId);
  threadConversationIdRef.current = threadConversationId;
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;
  const messagesViewRef = useRef<HTMLElement>(null);
  const threadListRef = useRef<HTMLDivElement>(null);
  // null means “no saved position”; 0 is a valid saved position (top of thread).
  const savedThreadScrollRef = useRef<number | null>(null);
  const previousThreadScrollTopRef = useRef(0);
  const previousThreadScrollSizeRef = useRef<{ scrollHeight: number; clientHeight: number } | null>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const threadSearchInputRef = useRef<HTMLInputElement>(null);
  const sheetDragStartYRef = useRef<number | null>(null);
  const editingMessageRef = useRef(editingMessage);
  editingMessageRef.current = editingMessage;
  const messageComposerRef = useRef<HTMLFormElement>(null);
  const voiceCancelButtonRef = useRef<HTMLButtonElement>(null);
  const voiceRecordingSessionRef = useRef<VoiceRecordingSession | null>(null);
  const voiceRecordingTimerRef = useRef<number | null>(null);
  const voiceObjectUrlsRef = useRef(new Set<string>());
  const voiceScrollLockRef = useRef(new Set<string>());
  const voiceScrollConfirmedRef = useRef(new Set<string>());
  const deletedMessageIdsRef = useRef(new Set<string>());
  const threadScrollTouchOriginRef = useRef<{ x: number; y: number } | null>(null);
  const emojiPickerCloseTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextConversationClickRef = useRef(false);
  const reactionsByMessageRef = useRef(reactionsByMessage);
  const reactionMutationVersionRef = useRef(new Map<string, number>());
  const pendingReactionByMessageRef = useRef(new Map<string, { version: number; emoji: string | null }>());
  const reactionWriteQueueRef = useRef(new Map<string, Promise<void>>());
  const messageActionOpenedAtRef = useRef(0);
  const commitReactionsByMessage = useCallback((next: Record<string, MessageReaction[]>) => {
    reactionsByMessageRef.current = next;
    setReactionsByMessage(next);
  }, []);

  // عرض السجل التشخيصي على النافذة فقط في وضع التشخيص (لا يُرسل للخادم).
  // يُعيد التعيين في كل رسم ليبقى مؤشراً إلى المصفوفة الحية `log`.
  // الاستمرار في وضع التشخيص عبر التنقل داخل التطبيق: إذا كان معامل ?aaniDiagnostic
  // موجوداً في الرابط الأولي، تُضبط علامة النافذة ताकि يبقى السجل متاحاً بعد تغيير المسار.
  useLayoutEffect(() => {
    if (typeof window !== 'undefined' && typeof URLSearchParams !== 'undefined') {
      if (new URLSearchParams(window.location.search).has('aaniDiagnostic')) {
        (window as unknown as { __aaniDiagnosticMode?: boolean }).__aaniDiagnosticMode = true;
      }
    }
    setDiagnosticMode(isDiagnosticMode());
    exposeDiagnosticLog();
  });

  // التقاط أخطاء WebKit runtime (window.onerror / رفض وعد غير معالج) وتسجيلها
  // في السجل التشخيصي مع stack للتشخيص المحلي فقط، دون contenuto رسائل أو أسرار
  // أو معرفات حسابات. لا يُSuppress أي خطأ—يُسجل فقط لمراجعة المطور.
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      captureWebKitError(event.error ?? new Error(event.message), `window.onerror:${event.filename}:${event.lineno}`);
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      captureWebKitError(event.reason, 'unhandledrejection');
    };
    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onError, true);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  useLayoutEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);
  useEffect(() => { setAttachmentOpen(false); }, [selectedId]);

  useEffect(() => {
    setPartnerBlockState('none');
    setComposerGateKey(key => key + 1);
  }, [selectedId]);

  useEffect(() => () => {
    if (emojiPickerCloseTimerRef.current !== null) window.clearTimeout(emojiPickerCloseTimerRef.current);
    if (threadScrollIdleTimerRef.current !== null) window.clearTimeout(threadScrollIdleTimerRef.current);
    if (voiceRecordingTimerRef.current !== null) window.clearInterval(voiceRecordingTimerRef.current);
    const session = voiceRecordingSessionRef.current;
    if (session) {
      session.cancelled = true;
      try {
        if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop();
      } catch {
        /* recorder already stopped */
      }
      session.stream?.getTracks().forEach(track => track.stop());
      voiceRecordingSessionRef.current = null;
    }
    voiceObjectUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    voiceObjectUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    if (!messageAction) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMessageAction(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [messageAction]);

  useEffect(() => {
    if (!threadOptionsOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setThreadOptionsOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [threadOptionsOpen]);

  useEffect(() => {
    if (!globalMenuOpen && !broadcastOpen && !archivedOpen && !globalTimerOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setGlobalMenuOpen(false);
      setBroadcastOpen(false);
      setArchivedOpen(false);
      setGlobalTimerOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [archivedOpen, broadcastOpen, globalMenuOpen, globalTimerOpen]);

  useEffect(() => {
    if (!galleryView) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [galleryView]);

  useEffect(() => {
    if (!galleryView) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (galleryForwardOpen) {
        setGalleryForwardOpen(false);
        setForwardRecipientId('');
      } else if (galleryPreview) setGalleryPreview(null);
      else setGalleryView(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [galleryForwardOpen, galleryPreview, galleryView]);

  useEffect(() => {
    if (!threadSearchOpen) return;
    window.requestAnimationFrame(() => threadSearchInputRef.current?.focus());
  }, [threadSearchOpen]);

  useEffect(() => {
    setConversationPreferences(readConversationPreferences(currentUserId));
  }, [currentUserId]);

  useEffect(() => {
    // تبديل المستخدم يبدأ من حالة فارغة: لا تُعرض لمحة عن إعدادات المستخدم
    // السابق قبل أن تصل صفوف المستخدم الحالي.
    setMutedContactIds(new Set());
    setMuteSavingIds(new Set());
    if (!supabaseConfigured) {
      conversationMuteStoreRef.current = null;
      return;
    }
    const store = createConversationMuteStore({
      viewerId: currentUserId,
      gateway: createConversationSettingsGateway(supabase),
      readLegacyMutedIds: () => readLegacyMutedIds(currentUserId),
      clearLegacyMutedIds: () => clearLegacyMutedIds(currentUserId),
    });
    conversationMuteStoreRef.current = store;
    const unsubscribe = store.subscribe(mutedIds => setMutedContactIds(new Set(mutedIds)));
    void store.initialize();

    // القناة تحمل الـepoch مثل قناة القائمة: إعادة الاتصال تُنشئ قناة جديدة
    // بدل إعادة استخدام قناة المفتاح نفسه. الفلتر يقصر الأحداث على صفوف
    // صاحب الإعداد، فلا يصل تغيير مستخدم آخر.
    const channel = supabase.channel(`messages-conversation-settings-${currentUserId}-${realtimeEpoch}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'message_conversation_settings',
        filter: `user_id=eq.${currentUserId}`,
      }, payload => {
        store.applyRealtimeRow(payload.new);
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'message_conversation_settings',
        filter: `user_id=eq.${currentUserId}`,
      }, payload => {
        store.applyRealtimeRow(payload.new);
      })
      .subscribe();

    // العودة إلى الواجهة أو استعادة الشبكة تُعيد القراءة من القاعدة، فما فات
    // أثناء الانقطاع لا يبقى ناقصاً. فشل Realtime لا يوقف التحميل ولا الحفظ.
    const resync = () => {
      void store.resync();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') resync();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', resync);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', resync);
      void supabase.removeChannel(channel);
      unsubscribe();
      store.dispose();
      conversationMuteStoreRef.current = null;
    };
  }, [currentUserId, realtimeEpoch]);

  useEffect(() => {
    if (!conversationCacheReady) return;
    writeConversationCache(currentUserId, conversations);
  }, [conversationCacheReady, conversations, currentUserId]);

  useEffect(() => {
    const handleMediaCaptionUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ caption?: string }>).detail;
      setText(typeof detail?.caption === 'string' ? detail.caption : '');
    };
    window.addEventListener('aani-chat-media-caption-update', handleMediaCaptionUpdate);
    return () => window.removeEventListener('aani-chat-media-caption-update', handleMediaCaptionUpdate);
  }, []);

  const markConversationRead = useCallback((contactId: string) => {
    const readAt = new Date().toISOString();
    const nextReadTimes = { ...readAtByContactRef.current, [contactId]: readAt };
    readAtByContactRef.current = nextReadTimes;
    setReadAtByContact(nextReadTimes);
    try {
      localStorage.setItem(`aani_message_read_at_${currentUserId}`, JSON.stringify(nextReadTimes));
    } catch {
      /* التخزين المحلي غير متاح */
    }
    setRequestUnreadByContact(current => {
      if (!(contactId in current)) return current;
      const next = { ...current };
      delete next[contactId];
      return next;
    });
    if (supabaseConfigured) {
      void (async () => {
        try {
          const { error } = await supabase.rpc('aani_mark_conversation_read', { p_sender_id: contactId });
          if (error) console.warn('[messages] تعذر تحديث حالة القراءة:', error);
        } catch (error) {
          console.warn('[messages] تعذر تحديث حالة القراءة:', error);
        }
      })();
    }
  }, [currentUserId]);

  const markRequestsTabSeen = () => {
    const readAt = new Date().toISOString();
    requestTabReadAtRef.current = readAt;
    setRequestUnreadByContact({});
    try {
      localStorage.setItem(`aani_message_requests_read_at_${currentUserId}`, readAt);
    } catch {
      /* التخزين المحلي غير متاح */
    }
  };

  const purgeExpiredMessages = useCallback(() => {
    if (!supabaseConfigured) return;
    if (!purgeSchedulerRef.current) {
      purgeSchedulerRef.current = createMessagesPurgeScheduler(
        async () => {
          const { data, error } = await supabase.rpc('aani_purge_expired_messages');
          return { data, error };
        },
        expiredIds => {
          // لا تظهر رسالة منتهية بعد اكتمال التنظيف، ولا تعود من استجابة جلب
          // بدأت قبل التنظيف: المعرّفات تُسجَّل فتُصفّى من أي نتيجة لاحقة.
          const expiredIdSet = new Set(expiredIds);
          expiredIds.forEach(id => deletedMessageIdsRef.current.add(id));
          setThread(current => removeExpiredMessageRows(current, expiredIdSet));
          setConversations(current => current.map(conversation => (
            conversation.lastMessage && expiredIdSet.has(conversation.lastMessage.id)
              ? { ...conversation, lastMessage: null }
              : conversation
          )));
        },
        error => console.warn('[messages] تعذر تنظيف الرسائل المؤقتة المنتهية:', error),
      );
    }
    // في الخلفية: التحميل لا ينتظر التنظيف. المتتبع يمنع الطلبات المتزامنة
    // ويكفّ عن الاستدعاء بعد تأكيد غياب الدالة في هذه الصفحة.
    purgeSchedulerRef.current.run();
  }, []);

  const markMessagesDelivered = useCallback(async (messageIds: string[]) => {
    if (!supabaseConfigured || messageIds.length === 0) return;
    for (let offset = 0; offset < messageIds.length; offset += 200) {
      try {
        const { error } = await supabase.rpc('aani_mark_messages_delivered', {
          p_message_ids: messageIds.slice(offset, offset + 200),
        });
        if (error) console.warn('[messages] تعذر تحديث حالة التوصيل:', error);
      } catch (error) {
        console.warn('[messages] تعذر تحديث حالة التوصيل:', error);
      }
    }
  }, []);

  const markInboxMessagesDelivered = useCallback(async () => {
    if (!supabaseConfigured) return;
    if (!inboxDeliveryRpcMissingRef.current) {
      try {
        const { error } = await supabase.rpc('aani_mark_inbox_messages_delivered');
        if (!error) return;
        if (!isMissingMessagesInboxDeliveryRpc(error)) {
          console.warn('[messages] تعذر تحديث حالة توصيل رسائل القائمة:', error);
          return;
        }
        inboxDeliveryRpcMissingRef.current = true;
      } catch (error) {
        if (!isMissingMessagesInboxDeliveryRpc(error)) {
          console.warn('[messages] تعذر تحديث حالة توصيل رسائل القائمة:', error);
          return;
        }
        inboxDeliveryRpcMissingRef.current = true;
      }
    }

    // عند غياب RPC في الإنتاج، لا نكرر فشل الاستدعاء مع كل تحديث للقائمة؛
    // نستخدم المسار القديم بمعرّفات محدودة ونترك INSERT المفتوح يُؤكَّد فوراً.
    const now = Date.now();
    if (inboxDeliveryFallbackInFlightRef.current
      || now - inboxDeliveryFallbackAtRef.current < 30_000) return;
    inboxDeliveryFallbackAtRef.current = now;
    inboxDeliveryFallbackInFlightRef.current = true;
    try {
      const [messagesResult, hiddenMessageIds] = await Promise.all([
        queryMessageRows(`recipient_id.eq.${currentUserId}`, false, false, { limit: 500 }),
        loadHiddenMessageIds(currentUserId),
      ]);
      if (messagesResult.error) throw messagesResult.error;
      const messageIds = legacyInboxDeliveryMessageIds(
        normalizeMessageRows(messagesResult.data),
        hiddenMessageIds,
        currentUserId,
      );
      await markMessagesDelivered(messageIds);
    } catch (error) {
      console.warn('[messages] تعذر تحديث حالة توصيل رسائل القائمة:', error);
    } finally {
      inboxDeliveryFallbackInFlightRef.current = false;
    }
  }, [currentUserId, markMessagesDelivered]);

  useLayoutEffect(() => {
    const input = messageInputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 132)}px`;
    input.scrollTop = input.scrollHeight;
  }, [text, selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const viewport = window.visualViewport;
    const syncVisualViewport = () => {
      userScrollActiveRef.current = false;
      olderScrollIntentRef.current = false;
      previousThreadScrollTopRef.current = threadListRef.current?.scrollTop ?? 0;
      const view = messagesViewRef.current;
      if (view) {
        view.style.setProperty('--messages-visual-viewport-height', `${Math.round(viewport?.height ?? window.innerHeight)}px`);
        view.style.setProperty('--messages-visual-viewport-top', `${Math.round(viewport?.offsetTop ?? 0)}px`);
      }
      const threadList = threadListRef.current;
      if (threadList) {
        previousThreadScrollSizeRef.current = {
          scrollHeight: threadList.scrollHeight,
          clientHeight: threadList.clientHeight,
        };
      }
    };

    syncVisualViewport();
    viewport?.addEventListener('resize', syncVisualViewport);
    viewport?.addEventListener('scroll', syncVisualViewport);
    window.addEventListener('resize', syncVisualViewport);
    return () => {
      viewport?.removeEventListener('resize', syncVisualViewport);
      viewport?.removeEventListener('scroll', syncVisualViewport);
      window.removeEventListener('resize', syncVisualViewport);
    };
  }, [selectedId]);

  const loadConversationList = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
    const requestId = contactsRequestTrackerRef.current.begin();
    const realtimeRevisionAtStart = realtimeMessageRevisionRef.current;
    if (!supabaseConfigured) {
      setCurrentProfile(null);
      setConversations([]);
      setMutualFollowers([]);
      setMutualFollowersLoading(false);
      return;
    }

    if (!quiet) {
      setContactsError(null);
      setMutualFollowersLoading(true);
    }
    pushDiagnostic(DiagnosticStage.CONVERSATION_LIST_LOAD, 'start');
    try {
      // تحميل القائمة لا ينتظر RPC تنظيف الرسائل: يبدأ التنظيف في الخلفية
      // بالتوازي مع الجلب، وكل معرّف ينتهي يُزال من العرض والكاش بعد عودته.
      purgeExpiredMessages();
      const readAtByContactSnapshot = readAtByContactRef.current;
      const requestTabReadAtSnapshot = requestTabReadAtRef.current;
      const [profileResult, summaryResult, followsResult, requestStatesResult] = await Promise.all([
        retrySupabaseQuery(async () => await supabase.from('profiles').select(PROFILE_FIELDS).eq('id', currentUserId).maybeSingle()),
        fetchMessagesInboxSummaries(
          args => retrySupabaseQuery(async () => await supabase.rpc('aani_get_messages_inbox_summaries', args)),
          readAtByContactSnapshot,
          requestTabReadAtSnapshot,
          value => normalizeMessageRows([value])[0] || null,
          () => retrySupabaseQuery(async () => await supabase.rpc('aani_get_messages_inbox_summaries')),
          async () => {
            const [messagesResult, hiddenMessageIds] = await Promise.all([
              queryAllMessageRows(
                `sender_id.eq.${currentUserId},recipient_id.eq.${currentUserId}`,
                () => contactsRequestTrackerRef.current.isCurrent(requestId),
              ),
              loadHiddenMessageIds(currentUserId),
            ]);
            if (messagesResult.error) {
              return { data: new Map(), error: messagesResult.error };
            }
            const messages = normalizeMessageRows(messagesResult.data);
            return {
              data: buildLegacyMessagesInboxSummaries(
                messages,
                hiddenMessageIds,
                currentUserId,
                readAtByContactSnapshot,
                requestTabReadAtSnapshot,
              ),
              error: null,
              deliveryMessageIds: legacyInboxDeliveryMessageIds(messages, hiddenMessageIds, currentUserId),
            };
          },
          inboxSummaryRpcAvailabilityRef.current,
        ),
        retrySupabaseQuery(async () => await supabase
          .from('follows')
          .select('follower_id, following_id')
          .or(`follower_id.eq.${currentUserId},following_id.eq.${currentUserId}`)),
        retrySupabaseQuery(async () => await supabase
          .from('message_conversation_requests')
          .select('participant_one_id, participant_two_id, recipient_id, status')
          .or(`participant_one_id.eq.${currentUserId},participant_two_id.eq.${currentUserId}`)),
      ]);

      if (!contactsRequestTrackerRef.current.isCurrent(requestId)) return;
      if (profileResult.error) throw profileResult.error;
      if (summaryResult.error) throw summaryResult.error;
      if (followsResult.error) throw followsResult.error;
      setContactsError(null);
      setCurrentProfile((profileResult.data || null) as Profile | null);
      if (summaryResult.usedFallback) {
        void markMessagesDelivered(summaryResult.deliveryMessageIds);
      } else {
        void markInboxMessagesDelivered();
      }

      const summariesByContact = new Map(summaryResult.data);
      summariesByContact.forEach((summary, contactId) => {
        const message = summary.lastMessage;
        if (!message) return;
        if (deletedMessageIdsRef.current.has(message.id)) {
          summariesByContact.delete(contactId);
          return;
        }
        const mediaMessage = parseChatMediaMessage(message.content);
        const safeMessage = mediaMessage?.viewOnce && (mediaMessage.opened || hasViewedOnce(currentUserId, message.id))
          ? { ...message, content: openedChatMediaContent(message.content) }
          : message;
        summariesByContact.set(contactId, { ...summary, lastMessage: safeMessage });
      });
      const contactIds = [...summariesByContact.keys()];
      if (selectedId && !contactIds.includes(selectedId)) contactIds.push(selectedId);

      const followingIds = new Set<string>();
      const followerIds = new Set<string>();
      (followsResult.data || []).forEach(follow => {
        if (follow.follower_id === currentUserId) followingIds.add(follow.following_id);
        if (follow.following_id === currentUserId) followerIds.add(follow.follower_id);
      });
      const mutualIds = [...followingIds].filter(id => followerIds.has(id) && id !== currentUserId);
      mutualContactIdsRef.current = new Set(mutualIds);
      const profileIds = [...new Set([...contactIds, ...mutualIds])];
      const [profilesResult, storiesResult] = await Promise.all([
        profileIds.length
          ? retrySupabaseQuery(async () => await supabase.from('profiles').select(PROFILE_FIELDS).in('id', profileIds))
          : Promise.resolve({ data: [], error: null }),
        contactIds.length
          ? retrySupabaseQuery(async () => await supabase.from('stories').select('id, user_id').in('user_id', contactIds).gt('expires_at', new Date().toISOString()))
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (!contactsRequestTrackerRef.current.isCurrent(requestId)) return;
      if (profilesResult.error) throw profilesResult.error;
      if (requestStatesResult.error) {
        console.warn('[messages] تعذر تحميل حالات طلبات المراسلة:', requestStatesResult.error);
      }
      const requestStateByContact = new Map<string, { recipientId: string; status: MessageRequestStatus }>();
      (requestStatesResult.data || []).forEach(row => {
        const participantOneId = typeof row.participant_one_id === 'string' ? row.participant_one_id : '';
        const participantTwoId = typeof row.participant_two_id === 'string' ? row.participant_two_id : '';
        const recipientId = typeof row.recipient_id === 'string' ? row.recipient_id : '';
        const status = row.status;
        if (!participantOneId || !participantTwoId || !recipientId
          || (status !== 'pending' && status !== 'accepted' && status !== 'declined')) return;
        const otherId = participantOneId === currentUserId ? participantTwoId : participantOneId;
        if (otherId !== currentUserId) requestStateByContact.set(otherId, { recipientId, status });
      });
      const storyRows = (storiesResult.data || []) as Array<{ id: string; user_id: string }>;
      const storyRowsByUser = new Map<string, Array<{ id: string; user_id: string }>>();
      storyRows.forEach(story => {
        const userStories = storyRowsByUser.get(story.user_id) || [];
        userStories.push(story);
        storyRowsByUser.set(story.user_id, userStories);
      });
      storyIdsByContactRef.current = Object.fromEntries(
        [...storyRowsByUser.entries()].map(([ownerId, stories]) => [ownerId, stories.map(story => story.id)]),
      );
      const seenStoryIds = readSeenStoryIds(currentUserId);
      const mutualIdSet = new Set(mutualIds);
      const profileById = new Map<string, Profile>(((profilesResult.data || []) as Profile[]).map(profile => [profile.id, profile] as [string, Profile]));
      profileById.forEach((profile, profileId) => knownConversationProfilesRef.current.set(profileId, profile));
      // المحظور B لا تقرأ RLS ملف A؛ نمنح المحادثة المفتوحة عبر رابط/إشعار
      // ملفاً بديلاً بلا اسم أو صورة كي تفتح الشاشة وتُظهر شريط «غير متوفر».
      if (selectedId && !profileById.has(selectedId)) {
        const placeholder: Profile = {
          id: selectedId,
          username: '',
          full_name: 'هذا الحساب غير متوفر',
          display_name: 'هذا الحساب غير متوفر',
          avatar_url: null,
          bio: '',
        };
        profileById.set(selectedId, placeholder);
        knownConversationProfilesRef.current.set(selectedId, placeholder);
      }
      setMutualFollowers(mutualIds.flatMap(id => {
        const profile = profileById.get(id);
        return profile ? [profile] : [];
      }));
      setMutualFollowersLoading(false);

      const nextConversations = contactIds.flatMap(contactId => {
        const profile = profileById.get(contactId);
        if (!profile) return [];
        const lastMessage = summariesByContact.get(contactId)?.lastMessage || null;
        const requestState = requestStateByContact.get(contactId);
        const storedIncomingRequest = Boolean(requestState?.recipientId === currentUserId && requestState.status !== 'accepted');
        const inferredIncomingRequest = Boolean(!requestState && lastMessage?.recipient_id === currentUserId && !mutualIdSet.has(contactId));
        const isRequest = storedIncomingRequest || inferredIncomingRequest;
        const contactStories = storyRowsByUser.get(contactId) || [];
        return [{
          profile,
          lastMessage,
          hasStory: contactStories.length > 0,
          hasUnseenStory: contactStories.some(story => !seenStoryIds.has(story.id)),
          isRequest,
          requestRecipientId: requestState?.recipientId || (inferredIncomingRequest ? currentUserId : null),
          requestStatus: requestState?.status || null,
        }];
      });
      const requestContactIds = new Set(nextConversations.filter(conversation => conversation.isRequest).map(conversation => conversation.profile.id));
      if (readAtByContactRef.current === readAtByContactSnapshot
        && requestTabReadAtRef.current === requestTabReadAtSnapshot
        && realtimeMessageRevisionRef.current === realtimeRevisionAtStart) {
        setRequestUnreadByContact(buildRequestUnreadCounts(summariesByContact, requestContactIds));
      }
      setConversations(current => mergeInboxConversationsWithRealtime(
        nextConversations,
        current,
        realtimeInboxMessagesRef.current,
        currentUserId,
        (contactId, message) => {
          const profile = knownConversationProfilesRef.current.get(contactId) || {
            id: contactId,
            username: contactId,
            full_name: '',
            avatar_url: null,
            bio: '',
          };
          const isRequest = message.recipient_id === currentUserId && !mutualContactIdsRef.current.has(contactId);
          return {
            profile,
            lastMessage: message,
            hasStory: false,
            hasUnseenStory: false,
            isRequest,
            requestRecipientId: isRequest ? currentUserId : null,
            requestStatus: null,
          };
        },
      ));
      realtimeInboxMessagesRef.current.forEach((snapshot, contactId) => {
        const fetchedConversation = nextConversations.find(conversation => conversation.profile.id === contactId);
        if (isInboxMessageAtLeastAsNew(fetchedConversation?.lastMessage, snapshot.message)) {
          realtimeInboxMessagesRef.current.delete(contactId);
        }
      });
      setConversationCacheReady(true);
      pushDiagnostic(DiagnosticStage.CONVERSATION_LIST_LOAD, 'end');
    } catch (error) {
      pushDiagnostic(DiagnosticStage.CONVERSATION_LIST_LOAD, 'error', error);
      if (!contactsRequestTrackerRef.current.isCurrent(requestId)) return;
      console.error('[messages] تعذر تحميل قائمة المحادثات:', error);
      setContactsError('تعذر تحميل المحادثات الآن. حاول مرة أخرى.');
      setMutualFollowersLoading(false);
    }
  }, [currentUserId, markInboxMessagesDelivered, markMessagesDelivered, purgeExpiredMessages, selectedId]);

  // حلقة القصص حول صور المحادثات: تنطفئ فور مشاهدة القصص في شريط القصص،
  // دون إعادة تحميل قائمة المحادثات من الشبكة.
  useEffect(() => {
    const syncStoryRings = () => {
      const seenStoryIds = readSeenStoryIds(currentUserId);
      const idsByContact = storyIdsByContactRef.current;
      setConversations(current => current.map(conversation => {
        const storyIds = idsByContact[conversation.profile.id] || [];
        if (!storyIds.length) return conversation;
        const hasUnseenStory = storyIds.some(storyId => !seenStoryIds.has(storyId));
        return conversation.hasUnseenStory === hasUnseenStory
          ? conversation
          : { ...conversation, hasUnseenStory };
      }));
    };

    window.addEventListener(SEEN_STORY_IDS_CHANGED_EVENT, syncStoryRings);
    return () => window.removeEventListener(SEEN_STORY_IDS_CHANGED_EVENT, syncStoryRings);
  }, [currentUserId]);

  // التفاعلات تُجلب في الخلفية بعد عرض الرسائل. نتيجة قديمة لا تلمس محادثة
  // تغيّرت أو طلباً أحدث، وتعديلات المستخدم المحلية والانتظارات المعلّقة تعلو
  // على نتيجة الخادم.
  const loadThreadReactions = useCallback(async (
    visibleMessages: MessageRow[],
    isCurrentRequest: () => boolean,
    reactionVersionsAtRequestStart: Map<string, number>,
  ) => {
    const visibleMessageIds = new Set(visibleMessages.map(message => message.id));
    type MessageReactionRow = { message_id: string; user_id: string; emoji: string };
    let reactionResult: { data: MessageReactionRow[] | null; error: unknown };
    try {
      reactionResult = visibleMessages.length
        ? await retrySupabaseQuery(async () => await supabase.from('message_reactions').select('message_id, user_id, emoji').in('message_id', visibleMessages.map(message => message.id)))
        : { data: [], error: null };
    } catch (error) {
      reactionResult = { data: null, error };
    }

    // المحادثة المفتوحة تغيّرت أو صار هناك تحميل أحدث: لا تُطبَّق النتيجة.
    if (!isCurrentRequest()) return;

    const pendingReactions = new Map<string, { emoji: string | null }>();
    pendingReactionByMessageRef.current.forEach(({ emoji }, messageId) => {
      pendingReactions.set(messageId, { emoji });
    });

    if (reactionResult.error) {
      console.warn('[messages] تعذر جلب تفاعلات الرسائل:', reactionResult.error);
    }
    // فشل الاستعلام يبقي التفاعلات المحلية للرسائل الظاهرة: الرسائل تبقى
    // معروضة ولا تتحول حالة تحميل المحادثة إلى خطأ.
    const nextReactions = overlayLocalReactions(
      reactionResult.error
        ? reactionsForVisibleMessages(reactionsByMessageRef.current, visibleMessageIds)
        : reactionsFromThreadRows(reactionResult.data, visibleMessageIds),
      {
        actorId: currentUserId,
        visibleMessageIds,
        mutationVersions: new Map(reactionMutationVersionRef.current),
        versionsAtRequestStart: reactionVersionsAtRequestStart,
        currentReactions: reactionsByMessageRef.current,
        pendingReactions,
      },
    );
    commitReactionsByMessage(nextReactions);
  }, [commitReactionsByMessage, currentUserId]);

  // نتيجة المرحلة الأولى: الرسائل الظاهرة بعد التحقق من الإخفاء والحذف.
  type ThreadFirstPaintData = {
    hiddenMessageIds: Set<string>;
    latestRows: MessageRow[];
    visibleMessages: MessageRow[];
  };

  const loadThread = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!supabaseConfigured || !selectedId || selectedIdRef.current !== selectedId) return;
    const conversationIdAtStart = selectedId;
    if (!quiet) {
      olderScrollIntentRef.current = false;
      setThreadLoadStatus('loading');
      setOlderMessagesError(false);
    }
    const requestId = ++threadRequestRef.current;
    const isCurrentRequest = () => isCurrentThreadLoad(
      requestId,
      threadRequestRef.current,
      conversationIdAtStart,
      selectedIdRef.current,
    );
    // تحميل كامل جديد للمحادثة يُبطل أي دفعة أقدم جارية ويحرّر حالتها، وإلا
    // بقيت واجهة التحميل معلّقة إن لم يعد ذلك الطلب هو الطلب الحالي.
    olderRequestTrackerRef.current.invalidate();
    setOlderMessagesLoading(false);
    const reactionVersionsAtRequestStart = new Map(reactionMutationVersionRef.current);
    const threadFilter = messagesThreadFilter(currentUserId, selectedId);

    await runThreadFirstPaint<ThreadFirstPaintData>({
      // المسار الأساسي: الرسائل والتحقق من الإخفاء. لا تُعرض رسالة قبل نجاح
      // التحقق (fail closed)، ولا يُنتظر استعلام التفاعلات.
      load: async () => {
        purgeExpiredMessages();
        // التحقق من الرسائل المخفية يبدأ مع طلب الرسائل نفسه، فلا يضيف زمنه
        // إلى زمن العرض.
        const hiddenMessageIdsRequest = loadHiddenMessageIds(currentUserId);
        // إن فشل طلب الرسائل أولاً فلا نترك وعد التحقق مرفوضاً بلا معالجة.
        hiddenMessageIdsRequest.catch(() => undefined);

        // أحدث دفعة فقط (مرتّبة تنازلياً من القاعدة) ثم تُعكس للعرض تصاعدياً.
        pushDiagnostic(DiagnosticStage.THREAD_QUERY_ROWS, 'start');
        const { data, error } = await queryMessageRows(
          threadFilter,
          false,
          true,
          { limit: MESSAGE_THREAD_PAGE_SIZE },
        );
        if (error) {
          pushDiagnostic(DiagnosticStage.THREAD_QUERY_ROWS, 'error', error);
          throw error;
        }
        pushDiagnostic(DiagnosticStage.THREAD_QUERY_ROWS, 'end');
        const latestRows = normalizeMessageRows(data);
        const { hiddenMessageIds, visibleMessages: hiddenFilteredLatestRows } = await loadVisibleMessagesWithHiddenIds(
          latestRows.slice().reverse(),
          () => hiddenMessageIdsRequest,
        );
        const visibleMessages = hiddenFilteredLatestRows
          .filter(message => !deletedMessageIdsRef.current.has(message.id))
          .map(message => {
            const mediaMessage = parseChatMediaMessage(message.content);
            return mediaMessage?.viewOnce && (mediaMessage.opened || hasViewedOnce(currentUserId, message.id))
              ? { ...message, content: openedChatMediaContent(message.content) }
              : message;
          });
        return { hiddenMessageIds, latestRows, visibleMessages };
      },

      // أول عرض: يُنفَّذ فور اكتمال جلب الرسائل والتحقق من الإخفاء.
      show: ({ hiddenMessageIds, latestRows, visibleMessages }) => {
        if (!isCurrentRequest()) return;
        pushDiagnostic(DiagnosticStage.THREAD_SHOW, 'start');
        // بعد تحميل دفعات أقدم لا نُعيد ضبط المؤشر ولا وجود الأقدم: تحديث
        // المحادثة يجلب أحدث صفحة فقط، فإعادة الضبط تُعيد جلب ما حُمّل سابقاً.
        const nextProgress = progressAfterLatestPage(olderProgressRef.current, latestRows, MESSAGE_THREAD_PAGE_SIZE);
        if (nextProgress !== olderProgressRef.current) {
          olderProgressRef.current = nextProgress;
          setHasOlderMessages(nextProgress.hasOlder);
        }
        visibleMessages.forEach(message => {
          if (voiceScrollLockRef.current.has(message.id)) voiceScrollConfirmedRef.current.add(message.id);
        });
        setThreadConversationId(conversationIdAtStart);
        const realtimeThreadMessages = [...realtimeThreadMessagesRef.current.values()]
          .map(snapshot => snapshot.message)
          .filter(message => messageBelongsToInboxThread(message, currentUserId, conversationIdAtStart)
            && !hiddenMessageIds.has(message.id)
            && !deletedMessageIdsRef.current.has(message.id));
        setThread(current => mergeRealtimeThreadMessages(
          current.filter(message => !hiddenMessageIds.has(message.id) && !deletedMessageIdsRef.current.has(message.id)),
          visibleMessages,
          realtimeThreadMessages,
          currentUserId,
          conversationIdAtStart,
          mergeThreadRows,
        ));
        const fetchedMessageIds = new Set(visibleMessages.map(message => message.id));
        realtimeThreadMessagesRef.current.forEach((_snapshot, messageId) => {
          if (hiddenMessageIds.has(messageId)
            || deletedMessageIdsRef.current.has(messageId)
            || fetchedMessageIds.has(messageId)) {
            realtimeThreadMessagesRef.current.delete(messageId);
          }
        });
        setThreadCacheReady(true);
        initialThreadScrollStateRef.current = markInitialThreadServerLoaded(
          initialThreadScrollStateRef.current,
          conversationIdAtStart,
        );
        setThreadLoadStatus('loaded');
        pushDiagnostic(DiagnosticStage.THREAD_SHOW, 'end');        void markMessagesDelivered(visibleMessages
          .filter(message => message.recipient_id === currentUserId && !message.delivered_at)
          .map(message => message.id));
      },

      // التفاعلات بعد العرض: لا تُنتظر، وفشلها لا يمس حالة المحادثة.
      loadReactions: ({ visibleMessages }) => {
        if (!isCurrentRequest()) return Promise.resolve();
        return loadThreadReactions(visibleMessages, isCurrentRequest, reactionVersionsAtRequestStart);
      },

      onLoadError: error => {
        if (handleCurrentHiddenMessagesLookupFailure(
          error,
          isCurrentRequest,
          lookupError => {
            setThreadLoadStatus('error');
            setThread([]);
            commitReactionsByMessage({});
            setThreadCacheReady(false);
            removeThreadCache(currentUserId, conversationIdAtStart);
            console.error('[messages] تعذر جلب المحادثة:', lookupError);
          },
        )) return;
        if (!isCurrentRequest()) return;
        if (!quiet || threadMessagesRef.current.length === 0) setThreadLoadStatus('error');
        console.error('[messages] تعذر جلب المحادثة:', error);
      },

      // فشل تطبيق التفاعلات لا يمس الرسائل المعروضة ولا حالة تحميل المحادثة.
      onReactionsError: error => {
        console.warn('[messages] تعذر تطبيق تفاعلات الرسائل:', error);
      },
    });
  }, [commitReactionsByMessage, currentUserId, loadThreadReactions, markMessagesDelivered, purgeExpiredMessages, selectedId]);

  // تحميل دفعة أقدم عند التمرير إلى أعلى المحادثة، مع الحفاظ على موضع القراءة.
  const loadOlderThread = useCallback(async () => {
    if (!supabaseConfigured
      || !selectedId
      || selectedIdRef.current !== selectedId
      || threadConversationId !== selectedId) return;
    const progressAtStart = olderProgressRef.current;
    if (olderRequestTrackerRef.current.isLoading() || !progressAtStart.hasOlder) return;
    const cursor = progressAtStart.cursor;
    if (!cursor) return;

    // معرّف خاص بهذه الدفعة، مستقل عن threadRequestRef: تحديث المحادثة من
    // Realtime لا يمنع هذا الطلب من تحرير راية التحميل التي يملكها.
    const conversationIdAtStart = selectedId;
    const olderRequestId = olderRequestTrackerRef.current.begin(conversationIdAtStart);
    const isStillCurrent = () => olderRequestTrackerRef.current.isCurrent(olderRequestId, selectedIdRef.current);

    setOlderMessagesLoading(true);
    setOlderMessagesError(false);
    shouldFollowLatestRef.current = false;
    initialThreadScrollStateRef.current = cancelInitialThreadScroll(initialThreadScrollStateRef.current, selectedId);
    olderScrollIntentRef.current = false;
    threadScrollAnchorRef.current = null;
    const threadFilter = messagesThreadFilter(currentUserId, selectedId);

    try {
      const { data, error } = await queryMessageRows(threadFilter, false, true, {
        limit: MESSAGE_THREAD_PAGE_SIZE,
        before: cursor,
      });
      if (!isStillCurrent()) return;
      if (error) throw error;

      const rawOlderRows = normalizeMessageRows(data);
      const { visibleMessages: hiddenFilteredOlderRows } = await loadVisibleMessagesWithHiddenIds(
        rawOlderRows.slice().reverse(),
        () => loadHiddenMessageIds(currentUserId),
      );
      if (!isStillCurrent()) return;
      const olderRows = hiddenFilteredOlderRows
        .filter(message => !deletedMessageIdsRef.current.has(message.id));

      // المؤشر يتقدم من الصفوف الخام حتى لو كانت الدفعة كلها مخفية أو محذوفة.
      const nextProgress = progressAfterOlderPage(olderProgressRef.current, rawOlderRows, MESSAGE_THREAD_PAGE_SIZE);
      olderProgressRef.current = nextProgress;

      // خذ المرساة بعد اكتمال الشبكة مباشرةً، لا من scrollHeight/scrollTop
      // قديمين؛ قد يكون حجم الـviewport أو موضع القراءة تغيّر أثناء الانتظار.
      const list = threadListRef.current;
      if (list) {
        const listTop = list.getBoundingClientRect().top + list.clientTop;
        const anchorRow = Array.from(list.querySelectorAll<HTMLElement>('[data-message-id]'))
          .find(row => row.getBoundingClientRect().bottom > listTop);
        const messageId = anchorRow?.dataset.messageId;
        if (anchorRow && messageId) {
          threadScrollAnchorRef.current = {
            messageId,
            top: anchorRow.getBoundingClientRect().top - listTop,
            conversationId: conversationIdAtStart,
          };
        }
      }
      setHasOlderMessages(nextProgress.hasOlder);
      setThread(current => mergeThreadRows(current, olderRows));
    } catch (error) {
      if (handleCurrentHiddenMessagesLookupFailure(error, isStillCurrent, lookupError => {
        setThreadLoadStatus('error');
        setThread([]);
        commitReactionsByMessage({});
        setThreadCacheReady(false);
        removeThreadCache(currentUserId, conversationIdAtStart);
        console.warn('[messages] تعذر تحميل رسائل أقدم:', lookupError);
      })) return;
      if (!isStillCurrent()) return;
      setOlderMessagesError(true);
      console.warn('[messages] تعذر تحميل رسائل أقدم:', error);
    } finally {
      // يحرّر هذا الطلب رايته دائماً إن كان هو الطلب الجاري، حتى لو تغيّر
      // threadRequestRef بسبب Realtime أو إعادة اتصال؛ ولا يلمس حالة طلب
      // أحدث ولا راية محادثة أخرى.
      if (olderRequestTrackerRef.current.finish(olderRequestId)) {
        setOlderMessagesLoading(false);
      }
    }
  }, [commitReactionsByMessage, currentUserId, selectedId, threadConversationId]);

  const markViewOnceMessageOpened = useCallback(async (messageId: string, urls: string[]) => {
    const targetMessage = thread.find(message => message.id === messageId);
    const targetMedia = targetMessage ? parseChatMediaMessage(targetMessage.content) : null;
    if (targetMessage?.recipient_id !== currentUserId || !targetMedia?.viewOnce || targetMedia.opened) return;

    setThread(current => current.map(message => message.id === messageId
      ? { ...message, content: openedChatMediaContent(message.content) }
      : message));
    setConversations(current => current.map(conversation => {
      const lastMessage = conversation.lastMessage;
      if (!lastMessage || lastMessage.id !== messageId) return conversation;
      return {
        ...conversation,
        lastMessage: {
          ...lastMessage,
          content: openedChatMediaContent(lastMessage.content),
        },
      };
    }));

    const objectPaths = [...new Set(urls.flatMap(url => {
      const path = chatMediaStoragePath(url);
      return path ? [path] : [];
    }))];
    if (objectPaths.length) {
      try {
        const { error: storageError } = await supabase.storage.from(storageBucket).remove(objectPaths);
        if (storageError) console.warn('[messages] تعذر حذف ملفات الصورة المؤقتة:', storageError);
      } catch (error) {
        console.warn('[messages] تعذر حذف ملفات الصورة المؤقتة:', error);
      }
    }

    try {
      const { error } = await supabase.rpc('aani_consume_view_once_message', { p_message_id: messageId });
      if (error) throw error;
    } catch (error) {
      console.warn('[messages] تعذر تحديث حالة الصورة المؤقتة على الخادم:', error);
    }
  }, [currentUserId, thread]);

  const realtimeRefreshTimerRef = useRef<number | null>(null);
  const realtimeRefreshThreadRef = useRef(false);
  const scheduleMessageRefresh = useCallback((includeThread: boolean) => {
    realtimeRefreshThreadRef.current = realtimeRefreshThreadRef.current || includeThread;
    if (realtimeRefreshTimerRef.current !== null) window.clearTimeout(realtimeRefreshTimerRef.current);
    realtimeRefreshTimerRef.current = window.setTimeout(() => {
      realtimeRefreshTimerRef.current = null;
      const refreshThread = realtimeRefreshThreadRef.current;
      realtimeRefreshThreadRef.current = false;
      void loadConversationList();
      if (refreshThread) void loadThread();
    }, 120);
  }, [loadConversationList, loadThread]);
  const clearScheduledMessageRefresh = useCallback(() => {
    if (realtimeRefreshTimerRef.current !== null) window.clearTimeout(realtimeRefreshTimerRef.current);
    realtimeRefreshTimerRef.current = null;
    realtimeRefreshThreadRef.current = false;
  }, []);

  // إعادة إنشاء قنوات Realtime عند استحقاق مؤقت أي قناة. القناة المغلقة
  // تُزال من عميل Realtime ولا تُعاد تلقائياً، والتأخير يمنع حلقة إعادة اتصال.
  const scheduleRealtimeResubscribe = useCallback(function schedule(retryAt: number) {
    const delayMs = Math.max(0, retryAt - Date.now());
    const pending = realtimeResubscribeTimerRef.current;
    if (pending !== null) {
      // مؤقت أقرب موجود: نبقيه ونكتفي به.
      const scheduledAt = realtimeResubscribeAtRef.current;
      if (scheduledAt !== null && scheduledAt <= retryAt) return;
      window.clearTimeout(pending);
    }

    realtimeResubscribeAtRef.current = retryAt;
    realtimeResubscribeTimerRef.current = window.setTimeout(() => {
      realtimeResubscribeTimerRef.current = null;
      realtimeResubscribeAtRef.current = null;
      // لا نُعيد الإنشاء إلا إذا كانت قناة مستحقة فعلاً وقت التنفيذ.
      if (realtimeChannelsRef.current.claimDueChannels(Date.now()).length > 0) {
        setRealtimeEpoch(epoch => epoch + 1);
        return;
      }
      // قناة أخرى ما زال مؤقتها بعيداً: نُعيد ضبط المؤقت لأقرب استحقاق.
      const next = realtimeChannelsRef.current.earliestRetryAt();
      if (next !== null) schedule(next);
    }, delayMs);
  }, []);

  // حالة قناة Realtime: عودة الـWebSocket وحدها لا تعني أن الاشتراك سليم.
  // كل حالة غير SUBSCRIBED تعني اشتراكاً غير موثوق: مزامنة تعويضية وإعادة
  // إنشاء مجدولة لهذه القناة وحدها، دون أن يمسّ ذلك القناة الأخرى.
  const handleRealtimeStatus = useCallback((
    channelId: RealtimeChannelId,
    token: number,
    status: string,
    includeThread: boolean,
    statusError?: unknown,
  ) => {
    if (status !== 'SUBSCRIBED' && statusError) {
      // أخطاء binding (ومنها mismatch في postgres_changes) تعني أن القناة
      // لم تصبح جاهزة، حتى لو كان WebSocket نفسه متصلاً.
      console.warn(`[messages] Realtime ${channelId} ${status}:`, statusError);
    }
    const decision = realtimeChannelsRef.current.handleStatus(channelId, token, status, Date.now());
    if (decision.resync) scheduleMessageRefresh(includeThread);
    if (decision.retryAt !== null) scheduleRealtimeResubscribe(decision.retryAt);
  }, [scheduleMessageRefresh, scheduleRealtimeResubscribe]);

  // صف محادثة مؤقت لرسالة من جهة لا صف لها في القائمة بعد؛ تُستبدل بياناتها
  // بالملف الكامل عند أول مزامنة.
  const createRealtimeConversation = useCallback((
    contactId: string,
    message: MessageRow,
  ): ConversationSummary => {
    const profile = knownConversationProfilesRef.current.get(contactId) || {
      id: contactId,
      username: contactId,
      full_name: '',
      avatar_url: null,
      bio: '',
    };
    const isRequest = message.recipient_id === currentUserId
      && !mutualContactIdsRef.current.has(contactId);
    return {
      profile,
      lastMessage: message,
      hasStory: false,
      hasUnseenStory: false,
      isRequest,
      requestRecipientId: isRequest ? currentUserId : null,
      requestStatus: null,
    };
  }, [currentUserId]);

  const handleRealtimeMessageInsert = useCallback((value: unknown) => {
    const normalizedMessage = normalizeMessageRows([value])[0];
    if (!normalizedMessage || deletedMessageIdsRef.current.has(normalizedMessage.id)) return;
    const mediaMessage = parseChatMediaMessage(normalizedMessage.content);
    const message = mediaMessage?.viewOnce && (mediaMessage.opened || hasViewedOnce(currentUserId, normalizedMessage.id))
      ? { ...normalizedMessage, content: openedChatMediaContent(normalizedMessage.content) }
      : normalizedMessage;
    const contactId = messagesInboxContactId(message, currentUserId);
    if (!contactId) return;

    const firstRealtimeDelivery = !seenRealtimeMessageIdsRef.current.has(message.id);
    if (firstRealtimeDelivery) {
      seenRealtimeMessageIdsRef.current.add(message.id);
      if (seenRealtimeMessageIdsRef.current.size > 1000) {
        const oldestId = seenRealtimeMessageIdsRef.current.values().next().value;
        if (oldestId !== undefined) seenRealtimeMessageIdsRef.current.delete(oldestId);
      }
      realtimeMessageRevisionRef.current += 1;
      const previousInboxMessage = realtimeInboxMessagesRef.current.get(contactId)?.message;
      const latestInboxMessage = previousInboxMessage
        && compareInboxMessageRecency(previousInboxMessage, message) > 0
        ? previousInboxMessage
        : message;
      realtimeInboxMessagesRef.current.set(contactId, { message: latestInboxMessage });
    }

    setConversations(current => applyRealtimeInboxInsert(
      current,
      message,
      currentUserId,
      createRealtimeConversation,
    ));
    setConversationCacheReady(true);

    if (firstRealtimeDelivery && message.recipient_id === currentUserId) {
      void markMessagesDelivered([message.id]);
      const conversation = conversationsRef.current.find(item => item.profile.id === contactId);
      const isRequest = conversation?.isRequest ?? !mutualContactIdsRef.current.has(contactId);
      const messageTime = Date.parse(message.created_at) || 0;
      const readCutoff = Math.max(
        Date.parse(readAtByContactRef.current[contactId] || '') || 0,
        Date.parse(requestTabReadAtRef.current || '') || 0,
      );
      if (isRequest && !message.read_at && messageTime > readCutoff) {
        setRequestUnreadByContact(current => ({
          ...current,
          [contactId]: (current[contactId] || 0) + 1,
        }));
      }
    }

    if (messageBelongsToInboxThread(message, currentUserId, selectedIdRef.current)) {
      if (!realtimeThreadMessagesRef.current.has(message.id)) {
        realtimeThreadMessagesRef.current.set(message.id, { message });
      }
      setThread(current => mergeRealtimeThreadMessages(
        current,
        [],
        [message],
        currentUserId,
        contactId,
        mergeThreadRows,
      ));
      if (threadConversationIdRef.current === contactId) setThreadCacheReady(true);
    }
  }, [createRealtimeConversation, currentUserId, markMessagesDelivered]);

  const invalidateRealtimeMessageLoads = useCallback(() => {
    contactsRequestTrackerRef.current.invalidate();
    threadRequestRef.current += 1;
    olderRequestTrackerRef.current.invalidate();
    setOlderMessagesLoading(false);
  }, []);

  const handleRealtimeMessageUpdate = useCallback((value: unknown) => {
    const normalizedMessage = normalizeMessageRows([value])[0];
    if (!normalizedMessage || deletedMessageIdsRef.current.has(normalizedMessage.id)) return;
    const contactId = messagesInboxContactId(normalizedMessage, currentUserId);
    if (!contactId) return;

    const conversationMessage = conversationsRef.current.find(item => item.profile.id === contactId)?.lastMessage;
    const cachedInboxMessage = realtimeInboxMessagesRef.current.get(contactId)?.message;
    let message = mergeMessageSnapshot(cachedInboxMessage, normalizedMessage);
    if (conversationMessage?.id === message.id) {
      message = mergeMessageSnapshot(conversationMessage, message);
    }
    const mediaMessage = parseChatMediaMessage(message.content);
    if (mediaMessage?.viewOnce && (mediaMessage.opened || hasViewedOnce(currentUserId, message.id))) {
      message = { ...message, content: openedChatMediaContent(message.content) };
    }

    realtimeMessageRevisionRef.current += 1;
    const previousSnapshot = realtimeInboxMessagesRef.current.get(contactId)?.message;
    if (!previousSnapshot
      || compareInboxMessageRecency(message, previousSnapshot) > 0
      || message.id === previousSnapshot.id) {
      realtimeInboxMessagesRef.current.set(contactId, { message });
    }
    const belongsToOpenThread = messageBelongsToInboxThread(message, currentUserId, selectedIdRef.current);
    if (belongsToOpenThread) realtimeThreadMessagesRef.current.set(message.id, { message });

    invalidateRealtimeMessageLoads();
    setConversations(current => {
      const contactConversation = current.find(conversation => conversation.profile.id === contactId);
      const currentLast = contactConversation?.lastMessage;
      if (currentLast?.id === message.id) {
        return current.map(conversation => (
          conversation.profile.id === contactId
            ? { ...conversation, lastMessage: mergeMessageSnapshot(currentLast, message) }
            : conversation
        ));
      }
      // قد تكون رسالة INSERT لهذه الرسالة قد فاتت: لا تُترك المعاينة أقدم من
      // رسالة مؤكدة من الخادم.
      if (!currentLast || compareInboxMessageRecency(message, currentLast) > 0) {
        return applyRealtimeInboxInsert(current, message, currentUserId, createRealtimeConversation);
      }
      return current;
    });
    if (belongsToOpenThread) {
      setThread(current => mergeThreadRows(current, [message]));
      if (threadConversationIdRef.current === contactId) setThreadCacheReady(true);
    }
    setConversationCacheReady(true);
  }, [createRealtimeConversation, currentUserId, invalidateRealtimeMessageLoads]);

  const clearRealtimeMessage = useCallback((messageId: unknown) => {
    if (typeof messageId !== 'string' || !messageId) return;
    deletedMessageIdsRef.current.add(messageId);
    realtimeThreadMessagesRef.current.delete(messageId);
    realtimeInboxMessagesRef.current.forEach((snapshot, contactId) => {
      if (snapshot.message.id === messageId) realtimeInboxMessagesRef.current.delete(contactId);
    });
    invalidateRealtimeMessageLoads();
    setThread(current => removeThreadRow(current, messageId));
    // آخر رسالة محذوفة تختفي من معاينة القائمة فوراً؛ المزامنة التالية ترجع
    // آخر رسالة متبقية فعلاً.
    setConversations(current => applyRealtimeInboxDelete(current, messageId));
    // تفاعلات الرسالة المحذوفة تُحذف تلقائياً في القاعدة (cascade)، فنُزيلها من
    // الكاش المحلي أيضاً بدل إبقائها معلّقة على رسالة غير موجودة.
    const nextReactions = { ...reactionsByMessageRef.current };
    if (nextReactions[messageId]) {
      delete nextReactions[messageId];
      commitReactionsByMessage(nextReactions);
    }
    setConversationCacheReady(true);
  }, [commitReactionsByMessage, invalidateRealtimeMessageLoads]);

  // حذف تفاعل مستخدم من الحالة المحلية (يصل عبر قناة المحادثة الخاصة).
  const removeMessageReaction = useCallback((messageId: string, userId: string) => {
    const rows = reactionsByMessageRef.current[messageId];
    if (!rows || !rows.some(reaction => reaction.user_id === userId)) return;

    const next = { ...reactionsByMessageRef.current };
    const remaining = rows.filter(reaction => reaction.user_id !== userId);
    if (remaining.length) next[messageId] = remaining;
    else delete next[messageId];
    commitReactionsByMessage(next);
  }, [commitReactionsByMessage]);

  // بث حدث على قناة المحادثة المفتوحة. إن لم يكتمل الاشتراك بعد يُحتجز الحدث
  // ويُرسل عند SUBSCRIBED بدل ضياعه، والمفتاح نفسه يُستبدل بأحدث حالة.
  const sendConversationBroadcast = useCallback((
    event: string,
    payload: Record<string, unknown>,
    key: string = event,
  ) => {
    const channel = conversationBroadcastChannelRef.current;

    if (!channel || !conversationBroadcastSubscribedRef.current) {
      // إشارة الكتابة لا تُحجز في الطابور: heartbeat أو إعادة الإعلان بعد
      // الاشتراك تغني عنها، فلا يُرسل حدث كتابة بعد انتهاء صلاحيته.
      if (event === MESSAGES_TYPING_EVENT) return;
      conversationBroadcastQueueRef.current = enqueueConversationBroadcast(
        conversationBroadcastQueueRef.current,
        { key, event, payload },
      );
      return;
    }

    void channel.send({ type: 'broadcast', event, payload }).then(result => {
      // نتيجة send قد تكون 'ok' أو 'timed out' أو 'error'، وكل ما ليس 'ok'
      // يعني أن الحدث لم يُرسل فعلياً، فيُسجّل بدل تجاهله بصمت.
      if (result !== 'ok') {
        console.warn(`[messages] تعذر إرسال حدث ${event}:`, result);
      }
    }).catch(error => {
      console.warn(`[messages] تعذر إرسال حدث ${event}:`, error);
    });
  }, []);

  const clearTypingContact = useCallback(() => {
    if (typingContactTimerRef.current !== null) window.clearTimeout(typingContactTimerRef.current);
    typingContactTimerRef.current = null;
    setTypingContactId(null);
  }, []);

  // ظهور المؤشر محدود بمهلة: إن انقطعت إشارات الطرف الآخر (إغلاق، فقدان شبكة،
  // خروج من المحادثة) يختفي المؤشر تلقائياً بدل أن يبقى معلّقاً.
  const showTypingContact = useCallback((contactId: string) => {
    if (typingContactTimerRef.current !== null) window.clearTimeout(typingContactTimerRef.current);
    setTypingContactId(contactId);
    typingContactTimerRef.current = window.setTimeout(() => {
      typingContactTimerRef.current = null;
      setTypingContactId(null);
    }, MESSAGES_TYPING_TTL_MS);
  }, []);

  // مسار واحد لتطبيق أحداث messages: قنوات MessagesPage نفسها والحدث الداخلي
  // القادم من Shell. الحدث نفسه قد يصل من المسارين، فلا يُطبَّق مرتين (لا رسالة
  // مكررة، ولا إيصال يُعاد إرساله).
  const applyRealtimeMessageEvent = useMemo(
    () => createMessagesRealtimeEventDispatcher({
      insert: handleRealtimeMessageInsert,
      update: handleRealtimeMessageUpdate,
      delete: clearRealtimeMessage,
    }, realtimeEventDedupeRef.current),
    [clearRealtimeMessage, handleRealtimeMessageInsert, handleRealtimeMessageUpdate],
  );

  // أحدث دوال المعالجة لمستمعات قنوات Realtime: تُقرأ وقت وصول الحدث، فلا
  // تُعاد إنشاء القناة عند تغيّر هوية دالة معالجة بسبب إعادة التصيير.
  const realtimeHandlersRef = useRef({
    loadConversationList,
    loadThread,
    applyRealtimeMessageEvent,
    handleRealtimeMessageInsert,
    handleRealtimeMessageUpdate,
    clearRealtimeMessage,
    invalidateRealtimeMessageLoads,
    scheduleMessageRefresh,
    clearScheduledMessageRefresh,
    handleRealtimeStatus,
    clearTypingContact,
    showTypingContact,
    removeMessageReaction,
  });
  realtimeHandlersRef.current = {
    loadConversationList,
    loadThread,
    applyRealtimeMessageEvent,
    handleRealtimeMessageInsert,
    handleRealtimeMessageUpdate,
    clearRealtimeMessage,
    invalidateRealtimeMessageLoads,
    scheduleMessageRefresh,
    clearScheduledMessageRefresh,
    handleRealtimeStatus,
    clearTypingContact,
    showTypingContact,
    removeMessageReaction,
  };

  useEffect(() => messagesRealtimeEvents.subscribe(event => {
    applyRealtimeMessageEvent(event);
    // الحدث الداخلي يحمل التغيير نفسه الذي تحمله قناة الصفحة؛ الجدولة
    // debounced إلى طلب واحد، فتقع مزامنة REST واحدة لكل دفعة أحداث.
    scheduleMessageRefresh(Boolean(selectedIdRef.current));
  }), [applyRealtimeMessageEvent, scheduleMessageRefresh]);

  useEffect(() => () => {
    if (realtimeResubscribeTimerRef.current !== null) {
      window.clearTimeout(realtimeResubscribeTimerRef.current);
      realtimeResubscribeTimerRef.current = null;
    }
    realtimeResubscribeAtRef.current = null;
  }, []);

  useEffect(() => {
    void realtimeHandlersRef.current.loadConversationList();
    if (!supabaseConfigured) return;
    // اسم القناة يحمل الـepoch: إعادة الإنشاء تُنتج قناة جديدة فعلاً بدل أن
    // يعيد العميل قناة قديمة ما زالت في قائمة قنواته.
    // القناة تُغلق عند إزالتها في التنظيف، ولا نعدّ ذلك فشلاً.
    let removedByUs = false;
    const token = realtimeChannelsRef.current.beginChannel('inbox');
    const insertFilters = messagesInboxRealtimeInsertFilters(currentUserId);
    const channel = supabase.channel(`messages-inbox-${currentUserId}-${realtimeEpoch}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: insertFilters.recipient,
      }, payload => {
        realtimeHandlersRef.current.applyRealtimeMessageEvent(messagesRealtimeEventFromPayload('INSERT', payload));
        realtimeHandlersRef.current.scheduleMessageRefresh(false);
      })
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: insertFilters.sender,
      }, payload => {
        const message = payload.new as { sender_id?: unknown; recipient_id?: unknown } | null;
        if (!shouldRefreshInboxForSentMessage(message, currentUserId)) return;
        realtimeHandlersRef.current.applyRealtimeMessageEvent(messagesRealtimeEventFromPayload('INSERT', payload));
        realtimeHandlersRef.current.scheduleMessageRefresh(false);
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `recipient_id=eq.${currentUserId}`,
      }, payload => {
        realtimeHandlersRef.current.applyRealtimeMessageEvent(messagesRealtimeEventFromPayload('UPDATE', payload));
        realtimeHandlersRef.current.scheduleMessageRefresh(false);
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `sender_id=eq.${currentUserId}`,
      }, payload => {
        realtimeHandlersRef.current.applyRealtimeMessageEvent(messagesRealtimeEventFromPayload('UPDATE', payload));
        realtimeHandlersRef.current.scheduleMessageRefresh(false);
      })
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'message_hides',
        filter: `user_id=eq.${currentUserId}`,
      }, payload => {
        realtimeHandlersRef.current.clearRealtimeMessage((payload.new as { message_id?: unknown } | null)?.message_id);
        realtimeHandlersRef.current.scheduleMessageRefresh(false);
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'message_conversation_requests',
        filter: `participant_one_id=eq.${currentUserId}`,
      }, () => realtimeHandlersRef.current.scheduleMessageRefresh(false))
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'message_conversation_requests',
        filter: `participant_two_id=eq.${currentUserId}`,
      }, () => realtimeHandlersRef.current.scheduleMessageRefresh(false))
      .subscribe((status, statusError) => {
        // SUBSCRIBED هو تأكيد binding postgres_changes، ويطلق مزامنة لسد فجوة
        // الأحداث قبل هذا التأكيد أو بعد عودة الاشتراك.
        if (removedByUs) return;
        realtimeHandlersRef.current.handleRealtimeStatus('inbox', token, status, false, statusError);
      });
    return () => {
      removedByUs = true;
      realtimeChannelsRef.current.markIntentionalClose('inbox', token);
      contactsRequestTrackerRef.current.invalidate();
      realtimeHandlersRef.current.clearScheduledMessageRefresh();
      void supabase.removeChannel(channel);
    };
  }, [currentUserId, realtimeEpoch]);

  useEffect(() => {
    if (!supabaseConfigured) return;
    const channel = supabase.channel('aani-online-presence', { config: { presence: { key: currentUserId } } });
    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState() as Record<string, Array<{ user_id?: string }>>;
      const ids = new Set<string>();
      Object.values(state).forEach(entries => entries.forEach(entry => {
        if (typeof entry.user_id === 'string') ids.add(entry.user_id);
      }));
      setOnlineUserIds(ids);
    });
    channel.subscribe(status => {
      if (status === 'SUBSCRIBED') {
        void channel.track({ user_id: currentUserId, online_at: new Date().toISOString() });
      }
    });
    return () => { void supabase.removeChannel(channel); };
  }, [currentUserId]);

  useLayoutEffect(() => {
    diagnose(DiagnosticStage.THREAD_RESET_LAYOUT, () => {
      setReplyMessage(null);
      if (editingMessageRef.current) setText('');
      editingMessageRef.current = null;
      setEditingMessage(null);
      setMessageAction(null);
      setEmojiTargetMessage(null);
      setThreadOptionsOpen(false);
      setThreadOptionsView('menu');
      setThreadSearchOpen(false);
      setThreadSearch('');
      setThreadSearchIndex(0);
      setMessageExpirationSeconds(null);
      const cachedThread = selectedId ? readThreadCache(currentUserId, selectedId) : null;
      const storedThreadScroll = selectedId
        ? readSessionScreenState<unknown>(currentUserId, `thread-scroll:${selectedId}`, null)
        : null;
      savedThreadScrollRef.current = typeof storedThreadScroll === 'number'
        && Number.isFinite(storedThreadScroll)
        && storedThreadScroll >= 0
        ? storedThreadScroll
        : null;
      initialThreadScrollStateRef.current = createInitialThreadScrollState(
        selectedId || null,
        Boolean(cachedThread?.messages.length),
      );
      setThreadConversationId(selectedId || null);
      previousThreadScrollTopRef.current = threadListRef.current?.scrollTop ?? 0;
      setThreadLoadStatus(supabaseConfigured && selectedId ? 'loading' : 'loaded');
      setThread(cachedThread?.messages || []);
      setHasOlderMessages(false);
      setOlderMessagesLoading(false);
      setOlderMessagesError(false);
      shouldFollowLatestRef.current = true;
      userScrollActiveRef.current = false;
      olderScrollIntentRef.current = false;
      threadScrollAnchorRef.current = null;
      threadScrollTouchOriginRef.current = null;
      if (threadScrollIdleTimerRef.current !== null) {
        window.clearTimeout(threadScrollIdleTimerRef.current);
        threadScrollIdleTimerRef.current = null;
      }
      olderRequestTrackerRef.current.invalidate();
      olderProgressRef.current = initialOlderPageProgress();
      setThreadCacheReady(Boolean(cachedThread));
      commitReactionsByMessage(cachedThread?.reactionsByMessage || {});
    });
  }, [commitReactionsByMessage, currentUserId, selectedId]);

  // لا نحفظ موضع تمرير المحادثة عند المغادرة من current scrollTop:
  // عند الانتقال بين محادثتين قد يكون list.scrollTop قد أصبح موضع المحادثة الجديدة،
  // فكتابته تحت معرّف المحادثة السابقة تفسد استعادة الموضع. الحفظ يتم
  // باستمرار عبر onScroll (بما في ذلك 0)، والتمييز null/0 يبقى صحيحاً.

  useEffect(() => {
    if (!selectedId) {
      pushDiagnostic(DiagnosticStage.THREAD_LOAD_START, 'start');
      threadRequestRef.current += 1;
      setThread([]);
      pushDiagnostic(DiagnosticStage.THREAD_LOAD_START, 'end');
      return;
    }

    // تحميل الخيط غير متزامن: تُسجل البداية والنهاية والخطأ بعد await عبر diagnoseAsync،
    // بحيث لا يختفي خطأ تحميل الرسائل من السجل التشخيصي عند الانتظار.
    void diagnoseAsync(DiagnosticStage.THREAD_LOAD_START, () => realtimeHandlersRef.current.loadThread());

    if (!supabaseConfigured) return;
    let removedByUs = false;
    const token = realtimeChannelsRef.current.beginChannel('thread');
      // الـepoch في اسم القناة يضمن قناة جديدة عند إعادة إنشاء الاشتراك.
      const channel = supabase.channel(`realtime-msgs-${currentUserId}-${selectedId}-${realtimeEpoch}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `sender_id=eq.${selectedId}`,
        }, payload => {
          realtimeHandlersRef.current.applyRealtimeMessageEvent(messagesRealtimeEventFromPayload('INSERT', payload));
          realtimeHandlersRef.current.scheduleMessageRefresh(true);
        })
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `recipient_id=eq.${selectedId}`,
        }, payload => {
          realtimeHandlersRef.current.applyRealtimeMessageEvent(messagesRealtimeEventFromPayload('INSERT', payload));
          realtimeHandlersRef.current.scheduleMessageRefresh(true);
        })
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `sender_id=eq.${selectedId}`,
        }, payload => {
          realtimeHandlersRef.current.applyRealtimeMessageEvent(messagesRealtimeEventFromPayload('UPDATE', payload));
          realtimeHandlersRef.current.scheduleMessageRefresh(true);
        })
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `recipient_id=eq.${selectedId}`,
        }, payload => {
          realtimeHandlersRef.current.applyRealtimeMessageEvent(messagesRealtimeEventFromPayload('UPDATE', payload));
          realtimeHandlersRef.current.scheduleMessageRefresh(true);
        })
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'message_reactions',
          filter: `user_id=eq.${currentUserId}`,
        }, () => realtimeHandlersRef.current.scheduleMessageRefresh(true))
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'message_reactions',
          filter: `user_id=eq.${selectedId}`,
        }, () => realtimeHandlersRef.current.scheduleMessageRefresh(true))
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'message_reactions',
          filter: `user_id=eq.${currentUserId}`,
        }, () => realtimeHandlersRef.current.scheduleMessageRefresh(true))
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'message_reactions',
          filter: `user_id=eq.${selectedId}`,
        }, () => realtimeHandlersRef.current.scheduleMessageRefresh(true))
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'message_hides',
          filter: `user_id=eq.${currentUserId}`,
        }, payload => {
          realtimeHandlersRef.current.clearRealtimeMessage((payload.new as { message_id?: unknown } | null)?.message_id);
          realtimeHandlersRef.current.scheduleMessageRefresh(true);
        })
        .subscribe((status, statusError) => {
          // فشل تأكيد postgres_changes يعالج كقناة غير موثوقة، مع تضمين السبب
          // التشخيصي الذي توفره Supabase دون إظهار خطأ واجهة للمستخدم.
          pushDiagnostic(DiagnosticStage.THREAD_REALTIME_SUBSCRIBE, status === 'SUBSCRIBED' ? 'end' : 'error', statusError);
          if (removedByUs) return;
          realtimeHandlersRef.current.handleRealtimeStatus('thread', token, status, true, statusError);
        });
      return () => {
        removedByUs = true;
        realtimeChannelsRef.current.markIntentionalClose('thread', token);
        threadRequestRef.current += 1;
        realtimeHandlersRef.current.clearScheduledMessageRefresh();
        void supabase.removeChannel(channel);
      };
  }, [currentUserId, selectedId, realtimeEpoch]);

  // قناة المحادثة الخاصة لأحداث الحذف والكتابة: لا نشترك في DELETE على messages
  // أو message_reactions في القنوات العامة، لأن الصف المحذوف قد يحمل محتوى
  // الرسالة. هنا تصل معرّفات فقط، ولا يمكن لغير طرفي المحادثة الانضمام إلى
  // الموضوع (سياسات Realtime Authorization على realtime.messages).
  useEffect(() => {
    return diagnose(DiagnosticStage.CONVERSATION_CHANNEL_SUBSCRIBE, () => {
      if (!supabaseConfigured || !currentUserId || !selectedId || selectedId === currentUserId) return undefined;

      const conversationId = selectedId;
      const topic = messagesConversationTopic(currentUserId, selectedId);
      let removedByUs = false;

      // قناة جديدة لكل محادثة: لا نعتبرها مشتركة حتى يؤكد SUBSCRIBED.
      conversationBroadcastSubscribedRef.current = false;
      conversationBroadcastQueueRef.current = [];

      // العضوية أولاً: لا اشتراك في القناة الخاصة قبل تأكيد سجل المحادثة، فلا
      // يُرفض الانضمام بعد فتح محادثة جديدة قبل أول رسالة.
      const session = openMessagesConversationChannel<ReturnType<typeof supabase.channel>>({
        ensureMembership: signal => diagnose(DiagnosticStage.CONVERSATION_MEMBERSHIP, () => ensureMessagesConversationMembership(currentUserId, conversationId, { signal })),
        isCancelled: () => removedByUs,
        removeChannel: channel => { void supabase.removeChannel(channel); },
        createChannel: onStatus => supabase.channel(topic, {
          config: { private: true, broadcast: { self: false } },
        })
        .on('broadcast', { event: MESSAGES_MESSAGE_DELETED_EVENT }, ({ payload }) => {
          const event = normalizeMessageDeletedBroadcast(payload);
          if (!event) return;
          // التحقق من هوية أطراف الحدث قبل أي تعديل على الحالة المحلية.
          if (!messageDeletedEventMatchesConversation(event, currentUserId, conversationId)) return;
          if (conversationDeleteBroadcastDedupeRef.current.isDuplicate(messageDeletedBroadcastKey(event))) return;

          realtimeHandlersRef.current.clearRealtimeMessage(event.messageId);
          const contactId = messageDeletedContactId(event, currentUserId);
          if (!contactId) return;
          // مزامنة واحدة مجمّعة بدل طلب لكل حدث عند حذف محادثة كاملة.
          realtimeHandlersRef.current.scheduleMessageRefresh(selectedIdRef.current === contactId);
        })
        .on('broadcast', { event: MESSAGES_REACTION_DELETED_EVENT }, ({ payload }) => {
          const event = normalizeReactionDeletedBroadcast(payload);
          if (!event) return;
          // لا نمسّ تفاعل رسالة لا تخص المحادثة المفتوحة.
          if (!threadMessagesRef.current.some(message => message.id === event.messageId)) return;
          if (conversationDeleteBroadcastDedupeRef.current.isDuplicate(reactionDeletedBroadcastKey(event))) return;
          realtimeHandlersRef.current.removeMessageReaction(event.messageId, event.userId);
        })
        .on('broadcast', { event: MESSAGES_TYPING_EVENT }, ({ payload }) => {
          const event = normalizeTypingBroadcast(payload);
          if (!event) return;
          // مؤشر الطرف الآخر في المحادثة المفتوحة فقط، ولا مؤشر المستخدم نفسه.
          if (!typingEventMatchesConversation(event, currentUserId, conversationId)) return;
          if (event.isTyping) realtimeHandlersRef.current.showTypingContact(event.userId);
          else realtimeHandlersRef.current.clearTypingContact();
        })
        .on('broadcast', { event: MESSAGES_CONVERSATION_DELETED_EVENT }, ({ payload }) => {
          const event = normalizeConversationDeletedBroadcast(payload);
          if (!event) return;
          if (!conversationDeletedEventMatchesConversation(event, currentUserId, conversationId)) return;
          if (conversationDeleteBroadcastDedupeRef.current.isDuplicate(conversationDeletedBroadcastKey(event))) return;

          // رسائل المحادثة حُذفت من القاعدة عبر RPC؛ نُفرّغ الخيط والكاش فوراً
          // بدل انتظار المزامنة التالية.
          realtimeHandlersRef.current.clearTypingContact();
          setThread([]);
          setThreadCacheReady(true);
          removeThreadCache(currentUserId, conversationId);
          realtimeHandlersRef.current.scheduleMessageRefresh(true);
        })
        .subscribe((status, statusError) => onStatus(status, statusError)),

        onSubscribed: channel => {
          // الآن فقط نعتبر القناة جاهزة، ونرسل ما احتُجز قبل اكتمال الاشتراك.
          conversationBroadcastSubscribedRef.current = true;
          conversationBroadcastChannelRef.current = channel;
          const queued = conversationBroadcastQueueRef.current;
          conversationBroadcastQueueRef.current = [];
          for (const item of queued) {
            void channel.send({ type: 'broadcast', event: item.event, payload: item.payload }).then(result => {
              if (result !== 'ok') {
                console.warn(`[messages] تعذر إرسال حدث مؤجل ${item.event}:`, result);
              }
            }).catch(error => {
              console.warn(`[messages] تعذر إرسال حدث مؤجل ${item.event}:`, error);
            });
          }
          // بدل إعادة إرسال إشارة كتابة قديمة من طابور منتهي الصلاحية: إن كان
          // المستخدم ما زال يكتب نُعلن حالة جديدة واحدة الآن.
          if (typingPublisherRef.current?.isTyping()) {
            void channel.send({
              type: 'broadcast',
              event: MESSAGES_TYPING_EVENT,
              payload: { userId: currentUserId, isTyping: true },
            }).catch(() => undefined);
          }
        },

        onNotSubscribed: (channel, status, statusError) => {
          conversationBroadcastSubscribedRef.current = false;
          if (conversationBroadcastChannelRef.current === channel) conversationBroadcastChannelRef.current = null;
          conversationBroadcastQueueRef.current = [];
          realtimeHandlersRef.current.clearTypingContact();
          if (statusError) {
            // قد تكون سياسات Realtime Authorization غير مطبقة بعد؛ المزامنة
            // التعويضية REST تبقى شبكة الأمان ولا نُظهر خطأ للمستخدم.
            console.warn(`[messages] تعذر الاتصال بقناة المحادثة (${status}):`, statusError);
          }
        },

        onUnavailable: () => {
          // لا عضوية أو استُنفدت المحاولات: الرسائل تبقى تعمل عبر REST، والمؤشر يبقى مخفياً.
          conversationBroadcastSubscribedRef.current = false;
          conversationBroadcastQueueRef.current = [];
          realtimeHandlersRef.current.clearTypingContact();
        },
      });

      return () => {
        removedByUs = true;
        // ترتيب التنظيف مهم: نوقف الكتابة أولاً والقناة ما زالت مرجعاً حياً،
        // ثم نفصل المرجع، ثم نزيل القناة. هكذا يصل إيقاف الكتابة إلى القناة الصحيحة.
        typingPublisherRef.current?.stop();
        realtimeHandlersRef.current.clearTypingContact();
        conversationBroadcastSubscribedRef.current = false;
        conversationBroadcastQueueRef.current = [];
        conversationBroadcastChannelRef.current = null;
        session.cancel();
      };
    });
  }, [currentUserId, realtimeEpoch, selectedId]);

  // نشر حدث حذف رسالة على قناة المحادثة المفتوحة (معرّفات فقط، بلا محتوى).
  const publishConversationMessageDeleted = useCallback((event: {
    messageId: string;
    senderId: string;
    recipientId: string;
  }) => {
    const otherId = event.senderId === currentUserId ? event.recipientId : event.senderId;
    if (selectedIdRef.current !== otherId) return;

    sendConversationBroadcast(
      MESSAGES_MESSAGE_DELETED_EVENT,
      { messageId: event.messageId, senderId: event.senderId, recipientId: event.recipientId },
      `message:${event.messageId}`,
    );
  }, [currentUserId, sendConversationBroadcast]);

  // نشر حذف تفاعل المستخدم نفسه على قناة المحادثة المفتوحة (معرّفات فقط).
  const publishConversationReactionDeleted = useCallback((messageId: string, otherId: string) => {
    if (selectedIdRef.current !== otherId) return;

    sendConversationBroadcast(
      MESSAGES_REACTION_DELETED_EVENT,
      { messageId, userId: currentUserId },
      `reaction:${messageId}:${currentUserId}`,
    );
  }, [currentUserId, sendConversationBroadcast]);

  // ناشر إشارات الكتابة على قناة المحادثة المفتوحة (معرّفات فقط، بلا صفوف).
  useEffect(() => {
    typingPublisherRef.current = createTypingPublisher({
      send: isTyping => sendConversationBroadcast(
        MESSAGES_TYPING_EVENT,
        { userId: currentUserId, isTyping },
        MESSAGES_TYPING_EVENT,
      ),
    });

    return () => {
      typingPublisherRef.current?.stop();
      typingPublisherRef.current = null;
    };
  }, [currentUserId, selectedId, sendConversationBroadcast]);

  // مسح النص يوقف المؤشر فوراً؛ إرسال الرسالة يُفرغ النص فتصله نفس الإشارة.
  useEffect(() => {
    if (!text.trim()) typingPublisherRef.current?.stop();
  }, [text]);

  useEffect(() => () => {
    if (typingContactTimerRef.current !== null) window.clearTimeout(typingContactTimerRef.current);
    typingContactTimerRef.current = null;
  }, []);

  // المزامنة التعويضية لا تعتمد على حدث Realtime: عند pageshow/focus، عودة
  // الشبكة، أو كل خمس دقائق أثناء بقاء الرسائل ظاهرة، تُجلب الفجوات من القاعدة.
  const resyncMessages = useCallback(() => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lifecycleResyncAtRef.current < 4_000) return;
    lifecycleResyncAtRef.current = now;

    try {
      if (supabaseConfigured && !supabase.realtime.isConnected()) supabase.realtime.connect();
    } catch {
      /* مزامنة REST أدناه تبقى صالحة حتى إن تعذرت إعادة الـsocket */
    }
    void loadConversationList({ quiet: true });
    if (selectedIdRef.current && !olderRequestTrackerRef.current.isLoading()) {
      void loadThread({ quiet: true });
    }

    // القناة التي بقيت ظاهرياً SUBSCRIBED لا يمكن اعتبارها دليلاً على عدم
    // فقد الأحداث؛ فحص الحالة يعالج القنوات التي أعلنت صراحةً عن الانقطاع.
    for (const channelId of REALTIME_CHANNEL_IDS) {
      const decision = realtimeChannelsRef.current.ensureHealthy(channelId, now);
      if (decision.retryAt !== null) scheduleRealtimeResubscribe(decision.retryAt);
    }
  }, [loadConversationList, loadThread, scheduleRealtimeResubscribe]);

  useEffect(() => registerRealtimeReconnect(resyncMessages), [resyncMessages]);

  // iOS Safari قد يستعيد صفحة من bfcache دون online أو SUBSCRIBED جديد؛ كما أن
  // Realtime لا يعيد تشغيل الأحداث التي فاتت أثناء بقاء socket ظاهرياً متصلاً.
  useEffect(() => {
    window.addEventListener('pageshow', resyncMessages);
    window.addEventListener('focus', resyncMessages);
    // لا نعيد تنزيل سجل الرسائل كله بوتيرة عالية عند غياب summary RPC؛ يظل
    // التعافي الفوري عبر focus/pageshow وRealtime، مع فحص دوري منخفض الوتيرة.
    const watchdog = window.setInterval(resyncMessages, 5 * 60_000);
    return () => {
      window.removeEventListener('pageshow', resyncMessages);
      window.removeEventListener('focus', resyncMessages);
      window.clearInterval(watchdog);
    };
  }, [resyncMessages]);

  useEffect(() => {
    if (!selectedId || !threadCacheReady) return;
    writeThreadCache(currentUserId, selectedId, thread, reactionsByMessage);
  }, [currentUserId, reactionsByMessage, selectedId, thread, threadCacheReady]);

  const lastThreadMessageId = thread[thread.length - 1]?.id;
  useEffect(() => {
    if (selectedId) markConversationRead(selectedId);
  }, [selectedId, lastThreadMessageId, markConversationRead]);

  const scrollThreadToBottom = useCallback((conversationId = selectedId) => {
    if (!conversationId
      || selectedIdRef.current !== conversationId
      || threadConversationId !== conversationId) return;
    const threadList = threadListRef.current;
    if (!threadList) return;
    olderScrollIntentRef.current = false;
    threadList.scrollTop = threadList.scrollHeight;
    previousThreadScrollSizeRef.current = {
      scrollHeight: threadList.scrollHeight,
      clientHeight: threadList.clientHeight,
    };
    shouldFollowLatestRef.current = true;
  }, [selectedId, threadConversationId]);

  const resetThreadScrollIdleTimer = useCallback(() => {
    if (threadScrollIdleTimerRef.current !== null) window.clearTimeout(threadScrollIdleTimerRef.current);
    threadScrollIdleTimerRef.current = window.setTimeout(() => {
      userScrollActiveRef.current = false;
      olderScrollIntentRef.current = false;
      threadScrollIdleTimerRef.current = null;
    }, 160);
  }, []);

  const markThreadUserScroll = useCallback((towardOlderMessages: boolean) => {
    userScrollActiveRef.current = true;
    olderScrollIntentRef.current = towardOlderMessages;
    if (towardOlderMessages) {
      shouldFollowLatestRef.current = false;
      initialThreadScrollStateRef.current = cancelInitialThreadScroll(
        initialThreadScrollStateRef.current,
        selectedIdRef.current,
      );
    }
    resetThreadScrollIdleTimer();
  }, [resetThreadScrollIdleTimer]);

  const scheduleVoiceThreadBottom = useCallback((recipientId: string, messageId: string) => {
    const keepBottomIfFollowing = () => {
      if (selectedIdRef.current === recipientId
        && voiceScrollLockRef.current.has(messageId)
        && shouldFollowLatestRef.current) {
        scrollThreadToBottom();
      }
    };
    window.requestAnimationFrame(() => {
      keepBottomIfFollowing();
      window.requestAnimationFrame(() => {
        keepBottomIfFollowing();
        voiceScrollLockRef.current.delete(messageId);
        voiceScrollConfirmedRef.current.delete(messageId);
      });
    });
  }, [scrollThreadToBottom]);

  useLayoutEffect(() => {
    const pendingAnchor = threadScrollAnchorRef.current;
    if (!pendingAnchor) return;
    if (pendingAnchor.conversationId !== selectedId) {
      threadScrollAnchorRef.current = null;
      return;
    }
    const list = threadListRef.current;
    const anchorRow = list
      ? Array.from(list.querySelectorAll<HTMLElement>('[data-message-id]'))
        .find(row => row.dataset.messageId === pendingAnchor.messageId)
      : null;
    if (list && anchorRow) {
      const listTop = list.getBoundingClientRect().top + list.clientTop;
      const anchorTop = anchorRow.getBoundingClientRect().top - listTop;
      list.scrollTop = scrollTopPreservingAnchor(list.scrollTop, pendingAnchor.top, anchorTop);
    }
    threadScrollAnchorRef.current = null;
  }, [thread, selectedId]);

  // Lazy-loaded media can enlarge historical rows after the one-time cache scroll.
  // Track row sizes so following readers stay at the latest edge without overriding manual reading.
  useLayoutEffect(() => {
    const list = threadListRef.current;
    if (!selectedId || threadConversationId !== selectedId || !list) {
      previousThreadScrollSizeRef.current = null;
      return;
    }

    const readScrollSize = () => ({
      scrollHeight: list.scrollHeight,
      clientHeight: list.clientHeight,
    });
    previousThreadScrollSizeRef.current = readScrollSize();
    if (typeof ResizeObserver === 'undefined') return;

    const observedRows = new WeakSet<Element>();
    const resizeObserver = new ResizeObserver(() => {
      if (threadListRef.current !== list || selectedIdRef.current !== selectedId) return;
      const previousSize = previousThreadScrollSizeRef.current;
      const nextSize = readScrollSize();
      if (previousSize) {
        const nextScrollTop = scrollTopAfterContentResize(
          list.scrollTop,
          previousSize,
          nextSize,
          shouldFollowLatestRef.current,
        );
        if (nextScrollTop !== list.scrollTop) list.scrollTop = nextScrollTop;
      }
      previousThreadScrollSizeRef.current = nextSize;
    });
    const observeRowsWithin = (node: Node) => {
      if (!(node instanceof Element)) return;
      const observeRow = (row: Element) => {
        if (observedRows.has(row)) return;
        observedRows.add(row);
        resizeObserver.observe(row);
      };
      if (node.matches('[data-message-id]')) observeRow(node);
      node.querySelectorAll('[data-message-id]').forEach(observeRow);
    };
    list.querySelectorAll('[data-message-id]').forEach(observeRowsWithin);
    const mutationObserver = typeof MutationObserver === 'undefined'
      ? null
      : new MutationObserver(records => {
        records.forEach(record => record.addedNodes.forEach(observeRowsWithin));
      });
    mutationObserver?.observe(list, { childList: true, subtree: true });

    return () => {
      resizeObserver.disconnect();
      mutationObserver?.disconnect();
    };
  }, [selectedId, threadConversationId]);

  useLayoutEffect(() => {
    if (threadConversationId !== selectedId) return;
    olderScrollIntentRef.current = false;
    previousThreadScrollTopRef.current = threadListRef.current?.scrollTop ?? 0;
  }, [thread, selectedId, threadConversationId]);

  useLayoutEffect(() => {
    if (!selectedId || threadConversationId !== selectedId) return;

    const pendingMediaId = pendingMediaMessage?.recipientId === selectedId ? pendingMediaMessage.id : null;
    const previousContent = previousThreadScrollContentRef.current;
    const contentChanged = previousContent.conversationId !== selectedId
      || previousContent.threadLength !== thread.length
      || previousContent.lastMessageId !== lastThreadMessageId
      || previousContent.pendingMediaId !== pendingMediaId;
    previousThreadScrollContentRef.current = {
      conversationId: selectedId,
      threadLength: thread.length,
      lastMessageId: lastThreadMessageId,
      pendingMediaId,
    };

    const initialClaim = claimInitialThreadScroll(
      initialThreadScrollStateRef.current,
      selectedId,
      threadConversationId,
      threadLoadStatus,
      thread.length > 0,
    );
    initialThreadScrollStateRef.current = initialClaim.state;
    if (initialClaim.completed) {
      if (initialClaim.shouldScroll) {
        const saved = savedThreadScrollRef.current;
        const list = threadListRef.current;
        // Distinguish “no saved position” (null) from a saved position of 0.
        // A saved 0 must be restored, not treated as a new conversation.
        if (saved !== null && list) {
          const applySavedScroll = () => {
            const currentList = threadListRef.current;
            if (!currentList) return;
            // Do not clamp early to the current (possibly incomplete) content
            // height; let the browser bound it and re-apply after layout/media.
            currentList.scrollTop = saved;
          };
          applySavedScroll();
          // Re-apply once layout/media have settled so a late height increase
          // does not leave the reader stuck below the intended position.
          window.requestAnimationFrame(() => {
            applySavedScroll();
            window.requestAnimationFrame(applySavedScroll);
          });
          shouldFollowLatestRef.current = isThreadNearBottom({
            scrollTop: saved,
            scrollHeight: list.scrollHeight,
            clientHeight: list.clientHeight,
          });
          savedThreadScrollRef.current = null;
        } else {
          shouldFollowLatestRef.current = true;
          scrollThreadToBottom(selectedId);
        }
      }
      return;
    }

    const phase = initialThreadScrollStateRef.current.phase;
    if (phase !== 'completed' && phase !== 'cancelled') return;
    if (contentChanged && shouldFollowLatestRef.current) scrollThreadToBottom(selectedId);
  }, [thread.length, lastThreadMessageId, pendingMediaMessage?.id, pendingMediaMessage?.recipientId, selectedId, threadConversationId, threadLoadStatus, scrollThreadToBottom]);

  useLayoutEffect(() => {
    if (!pendingMediaMessage
      || pendingMediaMessage.recipientId !== selectedId
      || !shouldFollowLatestRef.current) return;
    let secondFrame = 0;
    const keepLatestMessageVisible = () => {
      if (shouldFollowLatestRef.current) scrollThreadToBottom();
    };
    const firstFrame = window.requestAnimationFrame(() => {
      keepLatestMessageVisible();
      secondFrame = window.requestAnimationFrame(keepLatestMessageVisible);
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
    };
  }, [pendingMediaMessage?.id, pendingMediaMessage?.recipientId, selectedId, scrollThreadToBottom]);

  useLayoutEffect(() => {
    const hasPendingVoiceMessage = () => thread.some(message => voiceScrollLockRef.current.has(message.id));
    if (!hasPendingVoiceMessage()) return;

    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      if (hasPendingVoiceMessage() && shouldFollowLatestRef.current) scrollThreadToBottom();
      secondFrame = window.requestAnimationFrame(() => {
        if (hasPendingVoiceMessage() && shouldFollowLatestRef.current) scrollThreadToBottom();
        voiceScrollConfirmedRef.current.forEach(messageId => {
          voiceScrollConfirmedRef.current.delete(messageId);
          voiceScrollLockRef.current.delete(messageId);
        });
      });
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
    };
  }, [thread, scrollThreadToBottom]);

  useEffect(() => {
    if (!selectedId) return;
    const viewport = window.visualViewport;
    let resizeTimer: number | null = null;
    let animationFrame = 0;
    const keepLatestMessageVisible = () => {
      if (!shouldFollowLatestRef.current) return;
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        if (!shouldFollowLatestRef.current) return;
        animationFrame = window.requestAnimationFrame(() => {
          animationFrame = 0;
          if (shouldFollowLatestRef.current) scrollThreadToBottom();
        });
      }, 80);
    };

    viewport?.addEventListener('resize', keepLatestMessageVisible);
    window.addEventListener('resize', keepLatestMessageVisible);
    return () => {
      viewport?.removeEventListener('resize', keepLatestMessageVisible);
      window.removeEventListener('resize', keepLatestMessageVisible);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [selectedId, scrollThreadToBottom]);

  useEffect(() => {
    if (!newMessageOpen || !supabaseConfigured) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        setNewMessageLoading(true);
        setNewMessageError(null);
        try {
          const query = newMessageSearch.trim();
          let rows: Profile[] = [];
          if (query) {
            const pattern = `%${query}%`;
            const [usernameResult, fullNameResult, displayNameResult] = await Promise.all([
              retrySupabaseQuery(async () => await supabase.from('profiles').select(PROFILE_FIELDS).neq('id', currentUserId).ilike('username', pattern).limit(12)),
              retrySupabaseQuery(async () => await supabase.from('profiles').select(PROFILE_FIELDS).neq('id', currentUserId).ilike('full_name', pattern).limit(12)),
              retrySupabaseQuery(async () => await supabase.from('profiles').select(PROFILE_FIELDS).neq('id', currentUserId).ilike('display_name', pattern).limit(12)),
            ]);
            const error = usernameResult.error || fullNameResult.error || displayNameResult.error;
            if (error) throw error;
            rows = [
              ...((usernameResult.data || []) as Profile[]),
              ...((fullNameResult.data || []) as Profile[]),
              ...((displayNameResult.data || []) as Profile[]),
            ];
          } else {
            const { data, error } = await retrySupabaseQuery(async () => await supabase
              .from('profiles')
              .select(PROFILE_FIELDS)
              .neq('id', currentUserId)
              .order('username', { ascending: true })
              .limit(20));
            if (error) throw error;
            rows = (data || []) as Profile[];
          }

          const uniqueProfiles = [...new Map(rows.map(profile => [profile.id, profile])).values()].slice(0, 20);
          if (active) setNewMessageProfiles(uniqueProfiles);
        } catch (error) {
          if (!active) return;
          console.error('[messages] تعذر البحث عن حسابات للمراسلة:', error);
          setNewMessageProfiles([]);
          setNewMessageError('تعذر البحث عن الحسابات الآن.');
        } finally {
          if (active) setNewMessageLoading(false);
        }
      })();
    }, newMessageSearch.trim() ? 220 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [currentUserId, newMessageOpen, newMessageSearch]);

  const closeEmojiPicker = () => {
    if (!emojiPickerOpen) return;
    if (emojiPickerCloseTimerRef.current !== null) window.clearTimeout(emojiPickerCloseTimerRef.current);
    setEmojiPickerClosing(true);
    emojiPickerCloseTimerRef.current = window.setTimeout(() => {
      setEmojiPickerOpen(false);
      setEmojiPickerClosing(false);
      emojiPickerCloseTimerRef.current = null;
    }, 220);
  };

  const openEmojiPicker = () => {
    if (emojiPickerCloseTimerRef.current !== null) window.clearTimeout(emojiPickerCloseTimerRef.current);
    emojiPickerCloseTimerRef.current = null;
    setEmojiPickerClosing(false);
    setEmojiPickerOpen(true);
  };

  const insertComposerSymbol = (symbol: string) => {
    messageInputRef.current?.blur();
    setText(value => `${value}${symbol}`);
  };

  const openChatMediaPicker = () => {
    if (!selectedId || conversations.some(conversation => conversation.profile.id === selectedId && isConversationRequestLocked(conversation))) return;
    window.dispatchEvent(new CustomEvent('aani-open-chat-media-picker', { detail: { caption: text, recipientId: selectedId } }));
  };

  const cancelVoiceRecording = useCallback((session = voiceRecordingSessionRef.current) => {
    if (!session) return;
    session.cancelled = true;
    const isCurrentSession = voiceRecordingSessionRef.current === session;
    if (isCurrentSession) {
      voiceRecordingSessionRef.current = null;
      if (voiceRecordingTimerRef.current !== null) window.clearInterval(voiceRecordingTimerRef.current);
      voiceRecordingTimerRef.current = null;
      setVoiceRecordingStatus('idle');
      setVoiceRecordingElapsedMs(0);
    }
    try {
      if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop();
    } catch {
      /* recorder already stopped */
    }
    session.stream?.getTracks().forEach(track => track.stop());
    session.stream = null;
  }, []);

  const uploadRecordedVoice = async (
    session: VoiceRecordingSession,
    blob: Blob,
    durationMs: number,
    existing?: { messageId: string; localUrl: string },
  ) => {
    if (conversations.some(conversation => conversation.profile.id === session.recipientId && isConversationRequestLocked(conversation))) return;
    if (!normalizeVoiceMimeType(blob.type)) {
      toast.error('صيغة التسجيل الصوتي غير مدعومة على هذا الجهاز.');
      return;
    }
    const messageId = existing?.messageId ?? createMessageId();
    const localUrl = existing?.localUrl ?? URL.createObjectURL(blob);
    voiceObjectUrlsRef.current.add(localUrl);
    const localContent = voiceMessageContent(localUrl, durationMs);
    const createdAt = new Date().toISOString();
    const optimisticMessage: MessageRow = {
      id: messageId,
      sender_id: session.userId,
      recipient_id: session.recipientId,
      content: localContent,
      post_id: null,
      story_id: null,
      created_at: createdAt,
      delivered_at: null,
      read_at: null,
      reply_to_message_id: session.replyToMessageId,
      sendState: 'pending',
    };
    const isConversationOpen = selectedIdRef.current === session.recipientId;
    if (isConversationOpen) {
      voiceScrollLockRef.current.add(messageId);
      setThread(current => current.some(message => message.id === messageId)
        ? current
        : [...current, optimisticMessage]);
      setThreadCacheReady(true);
      if (shouldFollowLatestRef.current) {
        scrollThreadToBottom();
        window.requestAnimationFrame(() => {
          if (!shouldFollowLatestRef.current) return;
          scrollThreadToBottom();
          window.requestAnimationFrame(() => {
            if (shouldFollowLatestRef.current) scrollThreadToBottom();
          });
        });
      }
    }

    setVoiceSending(true);
    try {
      // التحويل والتحقق على الخادم فقط: لا يُرسل WebM/Opus الخام كرسالة صوتية،
      // ولا يُقبل حتى M4A الأصلي قبل تحويله والتحقق منه (FFmpeg + ffprobe).
      const prepared = await prepareVoiceMessageSource(blob, messageId);
      if (!prepared.ok) {
        // التسجيل يبقى في الجهاز مع حالة قابلة لإعادة المحاولة بدل إرسال
        // صيغة قد لا تُشغَّل على iPhone Safari.
        setVoiceRetry({ messageId, blob, durationMs, localUrl, session });
        if (selectedIdRef.current === session.recipientId) {
          setThread(current => current.map(message => message.id === messageId && message.sendState === 'pending'
            ? { ...message, sendState: 'failed' }
            : message));
        }
        if (isConversationOpen) scheduleVoiceThreadBottom(session.recipientId, messageId);
        console.warn('[messages] تعذر تجهيز الرسالة الصوتية على الخادم:', prepared.reason);
        toast.error(prepared.reason === 'empty-recording'
          ? 'لم يُسجَّل صوت. أعد التسجيل.'
          : 'تعذر تجهيز الرسالة الصوتية. التسجيل محفوظ ويمكنك إعادة المحاولة.');
        return;
      }

      console.info('[messages][voice-metrics]', prepared.metrics);
      if (prepared.source === 'direct-m4a') {
        // تشخيص صريح: التحويل الخادمي لم يعمل، فرُفع تسجيل iPhone كما هو.
        console.warn('[messages] رُفع تسجيل M4A مباشرة إلى ImageKit بعد تعذر التحويل على الخادم.');
      }
      const content = voiceMessageContent(prepared.url, durationMs);
      if (content.length > 4000) throw new Error('بيانات الرسالة الصوتية كبيرة جداً.');
      const { error } = await supabase.from('messages').insert({
        id: messageId,
        sender_id: session.userId,
        recipient_id: session.recipientId,
        content,
        ...(session.replyToMessageId ? { reply_to_message_id: session.replyToMessageId } : {}),
      });
      // إعادة محاولة بعد نجاح فعلي قد تصطدم بمفتاح مكرر (الصف أُنشئ والرد فُقد):
      // الصف موجود بالفعل، فتُعتبر المحاولة ناجحة بدل تكرار السجل.
      if (error && error.code !== '23505') throw error;
      if (selectedIdRef.current === session.recipientId) {
        setThread(current => current.map(message => message.id === messageId
          ? { ...message, content, sendState: 'sent' }
          : message));
      }
      setVoiceRetry(current => current?.messageId === messageId ? null : current);
      URL.revokeObjectURL(localUrl);
      voiceObjectUrlsRef.current.delete(localUrl);
      if (selectedIdRef.current === session.recipientId) void loadThread();
      void loadConversationList();
    } catch (error) {
      // الملف المرفوع (إن وُجد) مُسجَّل في سجل الرفع، وكنس اليتامى يحذفه بعد
      // مهلة إن بقي بلا مرجع. لا حذف يدوي هنا: الصف قد يكون نجح بعد فشل الشبكة.
      if (selectedIdRef.current === session.recipientId) {
        setThread(current => current.map(message => message.id === messageId && message.sendState === 'pending'
          ? { ...message, sendState: 'failed' }
          : message));
      }
      if (isConversationOpen) scheduleVoiceThreadBottom(session.recipientId, messageId);
      console.error('[messages] تعذر إرسال الرسالة الصوتية:', error);
      toast.error('تعذر إرسال الرسالة الصوتية. تحقق من الاتصال وحاول مرة أخرى.');
    } finally {
      setVoiceSending(false);
    }
  };

  const retryPendingVoice = async () => {
    const pending = voiceRetry;
    if (!pending || voiceSending) return;
    setVoiceRetry(null);
    setThread(current => current.map(message => message.id === pending.messageId
      ? { ...message, sendState: 'pending' }
      : message));
    await uploadRecordedVoice(pending.session, pending.blob, pending.durationMs, {
      messageId: pending.messageId,
      localUrl: pending.localUrl,
    });
  };

  const discardPendingVoice = () => {
    const pending = voiceRetry;
    if (!pending) return;
    URL.revokeObjectURL(pending.localUrl);
    voiceObjectUrlsRef.current.delete(pending.localUrl);
    voiceScrollLockRef.current.delete(pending.messageId);
    setThread(current => current.filter(message => message.id !== pending.messageId));
    setVoiceRetry(null);
  };

  const beginVoiceRecording = async (session: VoiceRecordingSession) => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('تسجيل الصوت غير مدعوم في هذا المتصفح.');
      }
      const stream = await openVoiceInputStream();
      if (session.cancelled || voiceRecordingSessionRef.current !== session) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      session.stream = stream;
      // الصيغة المطلوبة تُفحص قبل الطلب (MP4 أولاً ثم WebM/Opus)، وما يُسجَّل
      // فعلياً يُقرأ من recorder.mimeType بعد التوقف — لا نفترض النجاح.
      const supportsMimeType = (mimeType: string): boolean => {
        if (typeof MediaRecorder.isTypeSupported !== 'function') return true;
        try {
          return MediaRecorder.isTypeSupported(mimeType);
        } catch {
          return false;
        }
      };
      const primaryMimeType = pickVoiceRecorderMimeType(supportsMimeType);
      const candidateMimeTypes = [
        ...(primaryMimeType ? [primaryMimeType] : []),
        ...VOICE_RECORDER_MIME_CANDIDATES,
      ].filter((mimeType, index, list) => list.indexOf(mimeType) === index);
      let recorder: MediaRecorder | null = null;
      let requestedMimeType = '';
      for (const mimeType of candidateMimeTypes) {
        try {
          recorder = new MediaRecorder(stream, {
            mimeType,
            audioBitsPerSecond: VOICE_RECORDER_BITS_PER_SECOND,
          });
          requestedMimeType = mimeType;
          break;
        } catch {
          /* المرشح التالي */
        }
      }
      const activeRecorder = recorder || new MediaRecorder(stream, {
        audioBitsPerSecond: VOICE_RECORDER_BITS_PER_SECOND,
      });
      session.recorder = activeRecorder;
      activeRecorder.ondataavailable = event => {
        if (event.data.size > 0) session.chunks.push(event.data);
      };
      activeRecorder.onerror = () => {
        if (voiceRecordingSessionRef.current !== session) return;
        cancelVoiceRecording(session);
        toast.error('تعذر تسجيل الصوت. تحقق من إذن الميكروفون.');
      };
      activeRecorder.onstop = () => {
        session.stream?.getTracks().forEach(track => track.stop());
        session.stream = null;
        if (session.cancelled || voiceRecordingSessionRef.current !== session) return;
        voiceRecordingSessionRef.current = null;
        if (voiceRecordingTimerRef.current !== null) window.clearInterval(voiceRecordingTimerRef.current);
        voiceRecordingTimerRef.current = null;
        const durationMs = session.startedAt === null ? 0 : Date.now() - session.startedAt;
        setVoiceRecordingElapsedMs(durationMs);
        setVoiceRecordingStatus('idle');
        setReplyMessage(null);
        const mimeType = activeRecorder.mimeType || session.chunks.find(chunk => chunk.type)?.type || requestedMimeType;
        const recordingFormat = normalizeVoiceMimeType(mimeType);
        if (!recordingFormat) {
          toast.error('صيغة التسجيل الصوتي غير مدعومة على هذا الجهاز.');
          return;
        }
        const blob = new Blob(session.chunks, { type: recordingFormat.mimeType });
        if (!blob.size) {
          toast.info('لم يتم تسجيل صوت. اضغط مطولاً على الميكروفون ثم حاول مرة أخرى.');
          return;
        }
        void uploadRecordedVoice(session, blob, durationMs);
      };
      activeRecorder.start(180);
      session.startedAt = Date.now();
      setVoiceRecordingStatus('recording');
      voiceRecordingTimerRef.current = window.setInterval(() => {
        if (session.startedAt !== null) setVoiceRecordingElapsedMs(Date.now() - session.startedAt);
      }, 120);
    } catch (error) {
      const isCurrentSession = voiceRecordingSessionRef.current === session;
      cancelVoiceRecording(session);
      if (isCurrentSession) console.warn('[messages] تعذر بدء التسجيل الصوتي:', error);
      if (isMicrophonePermissionDenied(error)) {
        toast.info('يرجى السماح بالوصول إلى الميكروفون من إعدادات المتصفح لإرسال البصمة الصوتية');
      } else if (isCurrentSession && error instanceof Error && /غير مدعوم/.test(error.message)) {
        toast.info(error.message);
      } else if (isCurrentSession) {
        toast.error('تعذر بدء التسجيل الصوتي. حاول مرة أخرى وتحقق من إعدادات المتصفح.');
      }
    }
  };

  const startVoiceRecording = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0) || voiceRecordingSessionRef.current) return;
    if (!supabaseConfigured || !selectedId || conversations.some(conversation => conversation.profile.id === selectedId && isConversationRequestLocked(conversation))) {
      toast.error('افتح محادثة مقبولة واتصل بالإنترنت لتسجيل رسالة صوتية.');
      return;
    }
    event.preventDefault();
    messageInputRef.current?.blur();
    const session: VoiceRecordingSession = {
      pointerId: event.pointerId,
      startX: event.clientX,
      userId: currentUserId,
      recipientId: selectedId,
      replyToMessageId: replyMessage?.id || null,
      cancelled: false,
      stream: null,
      recorder: null,
      chunks: [],
      startedAt: null,
    };
    voiceRecordingSessionRef.current = session;
    try {
      messageComposerRef.current?.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is not available in every browser */
    }
    if (emojiPickerCloseTimerRef.current !== null) window.clearTimeout(emojiPickerCloseTimerRef.current);
    emojiPickerCloseTimerRef.current = null;
    setEmojiPickerOpen(false);
    setEmojiPickerClosing(false);
    setEmojiTargetMessage(null);
    setReplyMessage(null);
    setVoiceRecordingElapsedMs(0);
    setVoiceRecordingStatus('requesting');
    void beginVoiceRecording(session);
  };

  const handleVoicePointerMove = (event: ReactPointerEvent<HTMLFormElement>) => {
    const session = voiceRecordingSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const offset = event.clientX - session.startX;
    if (offset <= -96) cancelVoiceRecording(session);
  };

  const finishVoiceRecording = (event: ReactPointerEvent<HTMLFormElement>) => {
    const session = voiceRecordingSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const cancelRect = voiceCancelButtonRef.current?.getBoundingClientRect();
    if (cancelRect
      && event.clientX >= cancelRect.left
      && event.clientX <= cancelRect.right
      && event.clientY >= cancelRect.top
      && event.clientY <= cancelRect.bottom) {
      cancelVoiceRecording(session);
      return;
    }
    if (!session.recorder || session.recorder.state !== 'recording') {
      cancelVoiceRecording(session);
      return;
    }
    try {
      session.recorder.stop();
    } catch {
      cancelVoiceRecording(session);
    }
  };

  useEffect(() => {
    const session = voiceRecordingSessionRef.current;
    if (session && session.recipientId !== selectedId) cancelVoiceRecording(session);
  }, [cancelVoiceRecording, selectedId]);

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = text.trim();
    if (!supabaseConfigured || !selectedId || !content || sending
      || conversations.some(conversation => conversation.profile.id === selectedId && isConversationRequestLocked(conversation))) {
      closeEmojiPicker();
      return;
    }

    const recipientId = selectedId;
    // الإرسال يُنهي الكتابة فوراً عند الطرف الآخر، قبل أي انتظار للشبكة.
    typingPublisherRef.current?.stop();
    if (editingMessage) {
      const messageToEdit = editingMessage;
      if (messageToEdit.sender_id !== currentUserId || !isEditableTextMessage(messageToEdit)) {
        setEditingMessage(null);
        toast.error('لا يمكن تعديل هذا النوع من الرسائل.');
        return;
      }
      setSending(true);
      closeEmojiPicker();
      try {
        const { data, error } = await supabase
          .from('messages')
          .update({ content })
          .eq('id', messageToEdit.id)
          .eq('sender_id', currentUserId)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('Message edit was not authorized or the message no longer exists.');
        if (selectedIdRef.current === recipientId) {
          setThread(current => current.map(message => message.id === messageToEdit.id
            ? { ...message, content }
            : message));
          setEditingMessage(null);
          setText('');
        }
        void loadConversationList();
        toast.success('تم تعديل الرسالة');
      } catch (error) {
        console.error('[messages] تعذر تعديل الرسالة:', error);
        toast.error('تعذر تعديل الرسالة. تأكد من تطبيق صلاحيات تعديل الرسائل في Supabase.');
      } finally {
        setSending(false);
      }
      return;
    }

    const optimisticMessage: MessageRow = {
      id: createMessageId(),
      sender_id: currentUserId,
      recipient_id: recipientId,
      content,
      post_id: null,
      story_id: null,
      created_at: new Date().toISOString(),
      delivered_at: null,
      read_at: null,
      reply_to_message_id: replyMessage?.id || null,
      sendState: 'pending',
    };
    setThread(current => current.some(message => message.id === optimisticMessage.id)
      ? current
      : [...current, optimisticMessage]);
    setText('');
    setReplyMessage(null);
    setSending(true);
    closeEmojiPicker();

    try {
      const { error } = await supabase.from('messages').insert({
        id: optimisticMessage.id,
        sender_id: currentUserId,
        recipient_id: recipientId,
        content,
        ...(replyMessage ? { reply_to_message_id: replyMessage.id } : {}),
      });
      if (error) throw error;
      setThreadCacheReady(true);
      setThread(current => current.map(message => message.id === optimisticMessage.id
        ? { ...message, sendState: 'sent' }
        : message));
      void loadConversationList();
    } catch (error) {
      console.error('[messages] تعذر إرسال الرسالة:', error);
      setThread(current => current.map(message => message.id === optimisticMessage.id && message.sendState === 'pending'
        ? { ...message, sendState: 'failed' }
        : message));
      toast.error('تعذر إرسال الرسالة. تحقق من الاتصال وحاول مرة أخرى.');
    } finally {
      setSending(false);
    }
  };

  const sendSticker = async (sticker: ChatStickerPayload) => {
    if (!supabaseConfigured || !selectedId || sending
      || conversations.some(conversation => conversation.profile.id === selectedId && isConversationRequestLocked(conversation))) {
      toast.error('تعذر إرسال الملصق. تحقق من قبول طلب المراسلة والاتصال.');
      return;
    }
    const content = `${CHAT_STICKER_MESSAGE_PREFIX}${JSON.stringify(sticker)}`;
    if (content.length > 4000) {
      toast.error('بيانات الملصق كبيرة جداً.');
      return;
    }

    setSending(true);
    try {
      const { error } = await supabase.from('messages').insert({
        sender_id: currentUserId,
        recipient_id: selectedId,
        content,
        ...(replyMessage ? { reply_to_message_id: replyMessage.id } : {}),
      });
      if (error) throw error;
      setReplyMessage(null);
      await Promise.all([loadThread(), loadConversationList()]);
    } catch (error) {
      console.error('[messages] تعذر إرسال الملصق:', error);
      toast.error('تعذر إرسال الملصق. تحقق من الاتصال وحاول مرة أخرى.');
    } finally {
      setSending(false);
    }
  };

  const tabConversations = useMemo(() => (
    activeTab === 'requests'
      ? conversations.filter(conversation => !conversationPreferences.archivedIds.includes(conversation.profile.id) && conversation.isRequest)
      : conversations.filter(conversation => !conversationPreferences.archivedIds.includes(conversation.profile.id) && !conversation.isRequest)
  ), [activeTab, conversations, conversationPreferences.archivedIds]);
  const archivedConversations = useMemo(() => conversations
    .filter(conversation => conversationPreferences.archivedIds.includes(conversation.profile.id))
    .sort((left, right) => Date.parse(right.lastMessage?.created_at || '') - Date.parse(left.lastMessage?.created_at || '')),
  [conversations, conversationPreferences.archivedIds]);
  const orderedTabConversations = useMemo(() => [...tabConversations].sort((left, right) => (
    Number(conversationPreferences.pinnedIds.includes(right.profile.id)) - Number(conversationPreferences.pinnedIds.includes(left.profile.id))
  )), [conversationPreferences.pinnedIds, tabConversations]);
  const searchNeedle = searchTerm.trim().toLocaleLowerCase();
  const matchingConversationCount = tabConversations.filter(conversation => (
    `${displayName(conversation.profile)} ${conversation.profile.username || ''}`.toLocaleLowerCase().includes(searchNeedle)
  )).length;
  const requestCount = Object.entries(requestUnreadByContact).reduce((total, [contactId, count]) => (
    total + (conversationPreferences.archivedIds.includes(contactId) ? 0 : count)
  ), 0);
  const archivedCount = conversations.filter(conversation => conversationPreferences.archivedIds.includes(conversation.profile.id)).length;
  const selectedConversation = conversations.find(conversation => conversation.profile.id === selectedId) || null;
  const target = selectedConversation?.profile || null;
  const selectedPendingMediaMessage = pendingMediaMessage?.recipientId === selectedId ? pendingMediaMessage : null;
  const threadSearchMatches = useMemo(() => {
    const needle = threadSearch.trim().toLocaleLowerCase();
    return needle
      ? thread.filter(message => (
        isStoryReplyMessage(message) ? storyReplyText(message) : message.content
      ).toLocaleLowerCase().includes(needle))
      : [];
  }, [thread, threadSearch]);
  const sharedMessages = thread.filter(message => Boolean(message.post_id) || message.content.trim().startsWith('[post:'));
  const forwardableConversations = conversations.filter(conversation => conversation.profile.id !== selectedId);
  const mediaGalleryItems = thread.flatMap(message => {
    const media = parseChatMediaMessage(message.content);
    if (!media || media.viewOnce) return [];
    return media.urls.map((url, index) => ({ message, url, index, caption: media.caption }));
  });

  // معرّفات المحادثات الظاهرة في القائمة الرئيسية فقط (بلا المؤرشفة ولا
  // الطلبات)، بمفتاح نصي مستقر فلا تُعاد الاشتراكات عند تحديث القائمة نفسه.
  const inboxTypingContactKey = useMemo(() => typingConversationIdsKey(
    conversations
      .filter(conversation => !conversation.isRequest
        && conversation.profile.id !== currentUserId
        && !conversationPreferences.archivedIds.includes(conversation.profile.id))
      .map(conversation => conversation.profile.id),
  ), [conversations, conversationPreferences.archivedIds, currentUserId]);

  // إشارات الكتابة في القائمة: اشتراك خاص لكل محادثة ظاهرة على موضوعها نفسه
  // (سياسات Realtime Authorization تسمح لطرفي المحادثة فقط). المحادثة المفتوحة
  // تُستثنى لأن قناتها قائمة وتغذّي بطاقتها عبر typingContactId، فلا اشتراك
  // مكرر ولا حدث مزدوج. كل قناة تُفتح بعد تجهيز عضوية المحادثة نفسها.
  useEffect(() => {
    if (!supabaseConfigured || !currentUserId) return;

    const sessions = inboxTypingSessionsRef.current;
    const tracker = typingInboxTrackerRef.current;

    // epoch جديد أو مستخدم آخر يعني أن القنوات السابقة لم تعد صالحة.
    if (inboxTypingEpochRef.current !== realtimeEpoch || inboxTypingUserRef.current !== currentUserId) {
      inboxTypingEpochRef.current = realtimeEpoch;
      inboxTypingUserRef.current = currentUserId;
      sessions.forEach(session => session.cancel());
      sessions.clear();
      tracker?.clearAll();
    }

    const desired = new Set(inboxTypingContactKey ? inboxTypingContactKey.split(',') : []);
    for (const [contactId, session] of sessions) {
      // المحادثة المفتوحة الآن تتولاها قناة الخيط، فلا نُبقي اشتراكاً مكرراً لها.
      if (desired.has(contactId) && contactId !== selectedId) continue;
      sessions.delete(contactId);
      session.cancel();
      tracker?.clear(contactId);
    }

    for (const contactId of desired) {
      if (contactId === currentUserId || contactId === selectedId) continue;
      if (sessions.has(contactId)) continue;
      const session = openMessagesConversationChannel<ReturnType<typeof supabase.channel>>({
        ensureMembership: signal => ensureMessagesConversationMembership(currentUserId, contactId, { signal }),
        removeChannel: channel => { void supabase.removeChannel(channel); },
        createChannel: onStatus => supabase
          .channel(messagesConversationTopic(currentUserId, contactId), {
            config: { private: true, broadcast: { self: false } },
          })
          .on('broadcast', { event: MESSAGES_TYPING_EVENT }, ({ payload }) => {
            const event = normalizeTypingBroadcast(payload);
            if (!event || !typingEventMatchesConversation(event, currentUserId, contactId)) return;
            if (event.isTyping) tracker?.mark(contactId);
            else tracker?.clear(contactId);
          })
          .subscribe((status, statusError) => onStatus(status, statusError)),
        onSubscribed: () => undefined,
        onNotSubscribed: () => tracker?.clear(contactId),
        onUnavailable: () => tracker?.clear(contactId),
      });
      sessions.set(contactId, session);
    }
  }, [currentUserId, inboxTypingContactKey, realtimeEpoch, selectedId]);

  // مغادرة صفحة الرسائل تُغلق اشتراكات القائمة وتلغي مؤقتاتها.
  useEffect(() => () => {
    inboxTypingSessionsRef.current.forEach(session => session.cancel());
    inboxTypingSessionsRef.current.clear();
    typingInboxTrackerRef.current?.clearAll();
  }, []);

  const decideMessageRequest = async (status: 'accepted' | 'declined') => {
    const conversation = selectedConversation;
    if (!conversation?.isRequest || !selectedId || requestActionBusy) return;
    if (status === 'accepted' && conversation.requestStatus === 'declined') return;
    if (!supabaseConfigured) {
      toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }

    setRequestActionBusy(true);
    try {
      const { error } = await supabase.rpc('aani_set_message_conversation_request', {
        p_other_user_id: selectedId,
        p_status: status,
      });
      if (error) throw error;
      setConversations(current => current.map(item => item.profile.id === selectedId
        ? { ...item, isRequest: status === 'declined', requestStatus: status }
        : item));
      setRequestUnreadByContact(current => {
        if (!(selectedId in current)) return current;
        const next = { ...current };
        delete next[selectedId];
        return next;
      });
      if (status === 'accepted') {
        setActiveTab('messages');
        toast.success('تم قبول طلب المراسلة ونقل المحادثة إلى الرسائل');
      } else {
        toast.success('تم رفض طلب المراسلة');
      }
      await loadConversationList();
    } catch (error) {
      console.error('[messages] تعذر تحديث طلب المراسلة:', error);
      toast.error('تعذر تحديث الطلب. تأكد من تطبيق ترحيل طلبات المراسلة في Supabase.');
    } finally {
      setRequestActionBusy(false);
    }
  };

  const deleteDeclinedMessageRequest = async () => {
    const conversation = selectedConversation;
    if (!conversation || conversation.requestStatus !== 'declined' || !selectedId || requestActionBusy) return;
    if (!supabaseConfigured) {
      toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }

    setRequestActionBusy(true);
    try {
      const { error } = await supabase.rpc('aani_delete_declined_message_request', { p_other_user_id: selectedId });
      if (error) throw error;
      setConversations(current => current.filter(item => item.profile.id !== selectedId));
      setRequestUnreadByContact(current => {
        if (!(selectedId in current)) return current;
        const next = { ...current };
        delete next[selectedId];
        return next;
      });
      setThread([]);
      handleBackToMessages();
      toast.success('تم حذف المحادثة نهائياً');
    } catch (error) {
      console.error('[messages] تعذر حذف طلب المراسلة المرفوض:', error);
      toast.error('تعذر حذف المحادثة. تأكد من تطبيق ترحيل طلبات المراسلة في Supabase.');
    } finally {
      setRequestActionBusy(false);
    }
  };

  useEffect(() => {
    const rows = threadListRef.current?.querySelectorAll<HTMLElement>('[data-message-id]');
    if (!rows) return;
    if (!threadSearchOpen || threadSearchMatches.length === 0) {
      rows.forEach(row => row.classList.remove('is-search-match'));
      return;
    }
    const targetMessage = threadSearchMatches[Math.min(threadSearchIndex, threadSearchMatches.length - 1)];
    if (!targetMessage) return;
    rows.forEach(row => row.classList.toggle('is-search-match', row.dataset.messageId === targetMessage.id));
    const targetRow = Array.from(rows).find(row => row.dataset.messageId === targetMessage.id);
    targetRow?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [threadSearchIndex, threadSearchMatches, threadSearchOpen]);

  useEffect(() => {
    if (!selectedId || !supabaseConfigured) return;
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('aani_get_message_expiration', { p_other_user_id: selectedId });
        if (error) throw error;
        if (active) setMessageExpirationSeconds(typeof data === 'number' ? data : null);
      } catch (error) {
        if (active) console.warn('[messages] تعذر تحميل مدة المحادثة المؤقتة:', error);
      }
    })();
    return () => { active = false; };
  }, [selectedId]);

  useEffect(() => {
    let active = true;
    if (!supabaseConfigured) {
      setGlobalExpirationSeconds(null);
      return () => { active = false; };
    }
    setGlobalExpirationLoading(true);
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('aani_get_global_message_expiration');
        if (error) throw error;
        if (active) setGlobalExpirationSeconds(typeof data === 'number' ? data : null);
      } catch (error) {
        if (active) console.warn('[messages] تعذر تحميل مؤقت المحادثات العام:', error);
      } finally {
        if (active) setGlobalExpirationLoading(false);
      }
    })();
    return () => { active = false; };
  }, [currentUserId]);

  useEffect(() => {
    if ((!selectedId || messageExpirationSeconds === null) && globalExpirationSeconds === null) return;
    if (!supabaseConfigured) return;
    const timer = window.setInterval(() => { purgeExpiredMessages(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [globalExpirationSeconds, messageExpirationSeconds, purgeExpiredMessages, selectedId]);

  const setConversationPreference = (key: ConversationPreferenceKey, contactId: string, enabled: boolean) => {
    setConversationPreferences(current => {
      const next = updatePreferenceList(current, key, contactId, enabled);
      writeConversationPreferences(currentUserId, next);
      return next;
    });
  };

  const openConversationSheet = () => {
    setThreadOptionsView('menu');
    setThreadOptionsOpen(true);
  };

  const openConversationGallery = (view: ConversationGalleryView) => {
    setThreadOptionsView('menu');
    setThreadOptionsOpen(false);
    setGalleryForwardOpen(false);
    setForwardRecipientId('');
    setGalleryPreview(null);
    setGalleryView(view);
  };

  const closeConversationGallery = () => {
    setGalleryForwardOpen(false);
    setForwardRecipientId('');
    setGalleryPreview(null);
    setGalleryView(null);
  };

  const forwardGalleryPreview = async () => {
    if (!galleryPreview || !forwardRecipientId || forwardBusy) return;
    if (!supabaseConfigured) {
      toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }

    const content = galleryPreview.kind === 'media'
      ? `${CHAT_MEDIA_MESSAGE_PREFIX}${JSON.stringify({ urls: [galleryPreview.url], caption: galleryPreview.caption, viewOnce: false })}`
      : galleryPreview.content;
    const payload: { sender_id: string; recipient_id: string; content: string; post_id?: string } = {
      sender_id: currentUserId,
      recipient_id: forwardRecipientId,
      content,
      ...(galleryPreview.kind === 'post' ? { post_id: galleryPreview.postId } : {}),
    };

    setForwardBusy(true);
    try {
      let { error } = await supabase.from('messages').insert(payload);
      if (error && payload.post_id && ((error as { code?: string }).code === '42703' || /post_id/i.test(error.message || ''))) {
        const legacyPayload = { ...payload };
        delete legacyPayload.post_id;
        ({ error } = await supabase.from('messages').insert(legacyPayload));
      }
      if (error) throw error;
      setGalleryForwardOpen(false);
      setForwardRecipientId('');
      toast.success('تمت إعادة إرسال العنصر');
      void loadConversationList();
    } catch (error) {
      console.error('[messages] تعذرت إعادة إرسال العنصر:', error);
      toast.error('تعذرت إعادة إرسال العنصر. تحقق من الاتصال وحاول مجدداً.');
    } finally {
      setForwardBusy(false);
    }
  };

  const jumpToGalleryMessage = () => {
    if (!galleryPreview) return;
    const messageId = galleryPreview.messageId;
    setGalleryForwardOpen(false);
    setForwardRecipientId('');
    setGalleryPreview(null);
    setGalleryView(null);
    setThreadOptionsOpen(false);
    window.requestAnimationFrame(() => {
      const rows = threadListRef.current?.querySelectorAll<HTMLElement>('[data-message-id]');
      const targetRow = Array.from(rows || []).find(row => row.dataset.messageId === messageId);
      if (!targetRow) return;
      targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
      targetRow.classList.add('is-gallery-target');
      window.setTimeout(() => targetRow.classList.remove('is-gallery-target'), 2200);
    });
  };

  const updateMessageExpiration = async (seconds: number | null) => {
    if (!selectedId || expirationSaving) return;
    if (!supabaseConfigured) {
      toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }
    setExpirationSaving(true);
    try {
      const { error } = await supabase.rpc('aani_set_message_expiration', {
        p_other_user_id: selectedId,
        p_duration_seconds: seconds,
      });
      if (error) throw error;
      setMessageExpirationSeconds(seconds);
      toast.success(seconds === null ? 'تم إيقاف مؤقت الرسائل' : 'تم تحديث مؤقت المحادثة للرسائل الجديدة');
    } catch (error) {
      console.error('[messages] تعذر تحديث مؤقت المحادثة:', error);
      toast.error('تعذر تحديث المؤقت. تأكد من تطبيق تحديث الرسائل المؤقتة في Supabase.');
    } finally {
      setExpirationSaving(false);
    }
  };

  const updateGlobalMessageExpiration = async (seconds: number | null) => {
    if (globalExpirationSaving || globalExpirationLoading) return;
    if (!supabaseConfigured) {
      toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }
    setGlobalExpirationSaving(true);
    try {
      const { error } = await supabase.rpc('aani_set_global_message_expiration', {
        p_duration_seconds: seconds,
      });
      if (error) throw error;
      setGlobalExpirationSeconds(seconds);
      toast.success(seconds === null ? 'تم إيقاف المؤقت العام' : 'تم تطبيق المؤقت العام على الرسائل الجديدة في جميع المحادثات');
    } catch (error) {
      console.error('[messages] تعذر تحديث مؤقت المحادثات العام:', error);
      toast.error('تعذر تحديث المؤقت العام. تحقق من تطبيق تحديث الرسائل في قاعدة البيانات.');
    } finally {
      setGlobalExpirationSaving(false);
    }
  };

  const openConversationContextMenu = (conversation: ConversationSummary, targetRect: DOMRect) => {
    const rect = {
      top: targetRect.top,
      left: targetRect.left,
      width: targetRect.width,
      height: targetRect.height,
    };
    const menuHeight = 6 * 48 + 16;
    const belowTop = rect.top + rect.height + 8;
    const menuTop = belowTop + menuHeight <= window.innerHeight - 12
      ? belowTop
      : Math.max(12, rect.top - menuHeight - 8);
    setConversationContext({ conversation, rect, menuTop, menuRight: 12 });
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  const handleConversationAction = async (
    action: 'pin' | 'archive' | 'mute' | 'block' | 'report' | 'delete',
    conversation: ConversationSummary,
  ) => {
    const contactId = conversation.profile.id;
    const name = displayName(conversation.profile);
    setConversationContext(null);

    if (action === 'delete') {
      setDeleteTarget(conversation);
      return;
    }
    if (action === 'pin') {
      const pinned = conversationPreferences.pinnedIds.includes(contactId);
      setConversationPreference('pinnedIds', contactId, !pinned);
      toast.success(pinned ? 'تم إلغاء تثبيت المحادثة' : 'تم تثبيت المحادثة');
      return;
    }
    if (action === 'archive') {
      const archived = conversationPreferences.archivedIds.includes(contactId);
      setConversationPreference('archivedIds', contactId, !archived);
      if (archived) {
        setActiveTab(conversation.isRequest ? 'requests' : 'messages');
      } else {
        setActiveTab('messages');
        if (selectedId === contactId) handleBackToMessages();
      }
      toast.success(archived ? 'تم إلغاء أرشفة المحادثة' : 'تمت أرشفة المحادثة');
      return;
    }
    if (action === 'mute') {
      // الكتم يُحفظ في Supabase: لا رسالة نجاح قبل نجاح الحفظ.
      if (!supabaseConfigured) {
        toast.error('قاعدة البيانات غير مهيأة.');
        return;
      }
      const store = conversationMuteStoreRef.current;
      if (!store || muteSavingIds.has(contactId)) return;
      const wasMuted = mutedContactIds.has(contactId);
      setMuteSavingIds(current => new Set(current).add(contactId));
      try {
        const result = await store.setMuted(contactId, !wasMuted);
        if (result.ok) {
          toast.success(result.muted ? 'تم كتم المحادثة' : 'تم إلغاء كتم المحادثة');
        } else {
          // فشل الشبكة: تبقى الحالة السابقة معروضة، فلا نجاح كاذب.
          toast.error(result.muted ? 'تعذر إلغاء كتم المحادثة.' : 'تعذر كتم المحادثة.');
        }
      } finally {
        setMuteSavingIds(current => {
          if (!current.has(contactId)) return current;
          const next = new Set(current);
          next.delete(contactId);
          return next;
        });
      }
      return;
    }

    if (!supabaseConfigured) {
      toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }
    if (action === 'block') {
      if (!window.confirm(`هل تريد حظر ${name}؟ سيُمنع الحساب من التواصل معك.`)) return;
      if (moderationBusy) return;
      setModerationBusy(true);
      try {
        const { error } = await supabase.rpc('aani_block_user', { p_blocked_user_id: contactId });
        if (error) throw error;
        notifyBlockChanged({ actorId: currentUserId, targetId: contactId, blocked: true });
        if (selectedId === contactId) {
          setPartnerBlockState('blocked');
          setComposerGateKey(key => key + 1);
          await Promise.all([loadConversationList({ quiet: true }), loadThread({ quiet: true })]);
        } else {
          await loadConversationList();
        }
        toast.success('تم حظر الحساب');
      } catch (error) {
        console.error('[messages] تعذر حظر الحساب:', error);
        toast.error('تعذر حظر الحساب. تحقق من تطبيق تحديث إجراءات مشاهدي الستوري.');
      } finally {
        setModerationBusy(false);
      }
      return;
    }

    const details = window.prompt(`ما سبب الإبلاغ عن ${name}؟`);
    if (details === null) return;
    const normalizedDetails = details.trim();
    if (!normalizedDetails) {
      toast.error('اكتب سبباً للإبلاغ عن الحساب.');
      return;
    }
    if (normalizedDetails.length > 1000) {
      toast.error('يجب ألا يتجاوز سبب البلاغ 1000 حرف.');
      return;
    }
    if (moderationBusy) return;
    setModerationBusy(true);
    try {
      const { error } = await supabase.from('user_reports').insert({
        reporter_id: currentUserId,
        reported_user_id: contactId,
        category: 'other',
        details: normalizedDetails,
      });
      if (error?.code === '23505') {
        toast.info('سبق أن أبلغت عن هذا الحساب.');
        return;
      }
      if (error) throw error;
      toast.success('تم إرسال البلاغ لمراجعة الحساب.');
    } catch (error) {
      console.error('[messages] تعذر إرسال بلاغ الحساب:', error);
      toast.error('تعذر إرسال البلاغ. تحقق من تطبيق تحديث إجراءات مشاهدي الستوري.');
    } finally {
      setModerationBusy(false);
    }
  };

  const deleteConversation = async (forEveryone: boolean) => {
    const conversation = deleteTarget;
    if (!conversation || deleteBusy) return;
    if (!supabaseConfigured) {
      toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }

    setDeleteBusy(true);
    try {
      const { error } = await supabase.rpc(
        forEveryone ? 'aani_delete_message_conversation_for_everyone' : 'aani_hide_message_conversation',
        { p_other_user_id: conversation.profile.id },
      );
      if (error) throw error;
      // حذف المحادثة لدى الجميع يمسّ رسائل الطرفين في القاعدة؛ يُبلَّغ الطرف
      // الآخر فوراً ليفرّغ المحادثة المفتوحة لديه. الحذف الشخصي يبقى محلياً.
      // لا يُبث إلا إن كانت المحادثة المحذوفة هي المفتوحة على قناتها الحالية.
      if (forEveryone && selectedIdRef.current === conversation.profile.id) {
        const eventId = createMessageId();
        sendConversationBroadcast(
          MESSAGES_CONVERSATION_DELETED_EVENT,
          { userId: currentUserId, eventId },
          `conversation-deleted:${eventId}`,
        );
      }
      setDeleteTarget(null);
      if (selectedId === conversation.profile.id) {
        setThread([]);
        handleBackToMessages();
      }
      await loadConversationList();
      toast.success(forEveryone ? 'تم حذف المحادثة لدى الجميع' : 'تم حذف المحادثة من قائمتك');
    } catch (error) {
      console.error('[messages] تعذر حذف المحادثة:', error);
      toast.error('تعذر حذف المحادثة. تأكد من تطبيق تحديث أدوات المحادثات في Supabase.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const openMessageActionMenu = (message: MessageRow, sourceElement: HTMLElement) => {
    if (message.sendState === 'pending' || message.sendState === 'failed') return;
    const row = sourceElement.matches('.messages-message-row')
      ? sourceElement
      : sourceElement.querySelector('.messages-message-row');
    if (!(row instanceof HTMLElement)) return;
    const content = row.querySelector('.messages-bubble, .messages-rich-message, .messages-image-message, .messages-sticker-message') || row;
    const rect = content.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const canEditMessage = message.sender_id === currentUserId && isEditableTextMessage(message);
    const menuWidth = Math.min(260, window.innerWidth - 24);
    const actionMenuHeight = (canEditMessage ? 5 : 4) * 46 + 20;
    const reactionHeight = 46;
    const reactionGap = 8;
    const minMenuTop = 12 + reactionHeight + reactionGap;
    const maxMenuTop = Math.max(minMenuTop, window.innerHeight - actionMenuHeight - 12);
    const belowMenuTop = rect.bottom + 12 + reactionHeight + reactionGap;
    const aboveMenuTop = rect.top - actionMenuHeight - 12;
    const preferredMenuTop = belowMenuTop + actionMenuHeight <= window.innerHeight - 12
      ? belowMenuTop
      : aboveMenuTop >= minMenuTop ? aboveMenuTop : minMenuTop;
    const menuTop = Math.max(minMenuTop, Math.min(maxMenuTop, preferredMenuTop));
    const menuLeft = Math.max(12, Math.min(window.innerWidth - menuWidth - 12, rect.left + rect.width / 2 - menuWidth / 2));
    const reactionsWidth = Math.min(300, window.innerWidth - 24);
    const reactionsTop = menuTop - reactionHeight - reactionGap;
    const reactionsLeft = Math.max(12, Math.min(window.innerWidth - reactionsWidth - 12, rect.left + rect.width / 2 - reactionsWidth / 2));
    messageActionOpenedAtRef.current = Date.now();
    setMessageAction({
      message,
      mode: 'actions',
      rect: { top: rowRect.top, left: rowRect.left, width: rowRect.width, height: rowRect.height },
      rowMarkup: row.outerHTML,
      menuTop,
      menuLeft,
      reactionsTop,
      reactionsLeft,
    });
  };

  const toggleMessageReaction = (message: MessageRow, emoji: string) => {
    if (!supabaseConfigured || message.sendState === 'pending' || message.sendState === 'failed' || !emoji || emoji.length > 32) {
      if (!supabaseConfigured) toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }

    const previousRows = [...(reactionsByMessageRef.current[message.id] || [])];
    const existing = previousRows.find(reaction => reaction.user_id === currentUserId);
    const nextEmoji = existing?.emoji === emoji ? null : emoji;
    const nextRows = previousRows.filter(reaction => reaction.user_id !== currentUserId);
    if (nextEmoji) nextRows.push({ user_id: currentUserId, emoji: nextEmoji });
    const optimisticReactions = { ...reactionsByMessageRef.current };
    if (nextRows.length) optimisticReactions[message.id] = nextRows;
    else delete optimisticReactions[message.id];
    commitReactionsByMessage(optimisticReactions);

    const version = (reactionMutationVersionRef.current.get(message.id) || 0) + 1;
    reactionMutationVersionRef.current.set(message.id, version);
    pendingReactionByMessageRef.current.set(message.id, { version, emoji: nextEmoji });
    const previousWrite = reactionWriteQueueRef.current.get(message.id) || Promise.resolve();
    const write = previousWrite.catch(() => undefined).then(async () => {
      if (nextEmoji === null) {
        await retrySupabaseQuery(async () => {
          const result = await supabase.from('message_reactions').delete().eq('message_id', message.id).eq('user_id', currentUserId);
          if (result.error) throw result.error;
          return result;
        });
        publishConversationReactionDeleted(
          message.id,
          message.sender_id === currentUserId ? message.recipient_id : message.sender_id,
        );
      } else {
        await retrySupabaseQuery(async () => {
          const result = await supabase.from('message_reactions').upsert({
            message_id: message.id,
            user_id: currentUserId,
            emoji: nextEmoji,
          }, { onConflict: 'message_id,user_id' });
          if (result.error) throw result.error;
          return result;
        });
      }
      if (pendingReactionByMessageRef.current.get(message.id)?.version === version) {
        pendingReactionByMessageRef.current.delete(message.id);
      }
    });
    reactionWriteQueueRef.current.set(message.id, write);
    void write.catch(error => {
      console.warn('[messages] تعذر تحديث تفاعل الرسالة بعد إعادة المحاولة:', error);
    }).finally(() => {
      if (reactionWriteQueueRef.current.get(message.id) === write) reactionWriteQueueRef.current.delete(message.id);
    });
  };

  const copyMessage = async (message: MessageRow) => {
    const mediaMessage = parseChatMediaMessage(message.content);
    const stickerMessage = parseChatStickerMessage(message.content);
    const voiceMessage = parseVoiceMessage(message.content);
    const callLog = parseCallLogMessage(message.content);
    const documentMessage = parseChatDocumentMessage(message.content);
    const locationMessage = parseChatLocationMessage(message.content);
    const content = message.content.trim();
    const textToCopy = callLog
      ? `${callLogOutcomeLabel(callLog.outcome)} · مكالمة ${callLogModeLabel(callLog.mode)}`
      : content.startsWith(CHAT_CALL_MESSAGE_PREFIX)
        ? 'سجل مكالمة'
      : voiceMessage
        ? 'رسالة صوتية'
        : mediaMessage
          ? mediaMessage.caption || 'صورة'
      : stickerMessage
        ? 'ملصق'
      : documentMessage
        ? `مستند: ${documentMessage.name}`
      : locationMessage
        ? `موقع: ${locationMessage.latitude}, ${locationMessage.longitude}${locationMessage.note ? ` · ${locationMessage.note}` : ''}`
        : isStoryReplyMessage(message)
          ? storyReplyText(message)
          : message.post_id || content.startsWith('[post:')
            ? 'مشاركة منشور'
            : isStoryMentionMessage(content)
              ? 'أشار إليك في قصة'
              : content.startsWith('[story:') ? 'أرسل قصة' : content;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
      await navigator.clipboard.writeText(textToCopy);
      setMessageAction(null);
      toast.success('تم نسخ الرسالة');
    } catch (error) {
      console.warn('[messages] تعذر نسخ الرسالة:', error);
      toast.error('تعذر النسخ. اسمح بالوصول إلى الحافظة وحاول مرة أخرى.');
    }
  };

  const reportMessage = async (message: MessageRow) => {
    setMessageAction(null);
    if (!supabaseConfigured) {
      toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }
    const details = window.prompt('ما سبب الإبلاغ عن هذه الرسالة؟');
    if (details === null) return;
    const normalizedDetails = details.trim();
    if (!normalizedDetails) {
      toast.error('اكتب سبباً للإبلاغ عن الرسالة.');
      return;
    }
    if (normalizedDetails.length > 1000) {
      toast.error('يجب ألا يتجاوز سبب البلاغ 1000 حرف.');
      return;
    }
    setMessageModerationBusy(true);
    try {
      // المعرّف المعروض قد يأتي من خيط مخزّن أو لقطة Realtime أو صف حُذف/
      // أُخفي منذ التحميل: يُعاد جلب الصف من messages ويُتحقق من الطرفين،
      // ويُمرَّر معرّف القاعدة نفسه. عند الفشل لا يُستدعى RPC إطلاقاً.
      const outcome = await submitMessageReport(supabase, {
        messageId: message.id,
        currentUserId,
        details: normalizedDetails,
      });
      if (outcome.status === 'sent') {
        toast.success('تم إرسال بلاغ الرسالة للمراجعة.');
        return;
      }
      if (outcome.status === 'duplicate') {
        toast.info('سبق أن أبلغت عن هذه الرسالة.');
        return;
      }
      toast.error(outcome.message);
    } catch (error) {
      console.error('[messages] تعذر الإبلاغ عن الرسالة:', error);
      toast.error(MESSAGE_REPORT_GENERIC_MESSAGE);
    } finally {
      setMessageModerationBusy(false);
    }
  };

  const deleteMessage = async (forEveryone: boolean) => {
    const message = messageAction?.message;
    if (!message || messageDeleteBusy) return;
    if (!supabaseConfigured) {
      toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }
    if (forEveryone && message.sender_id !== currentUserId) {
      toast.error('يمكن لمرسل الرسالة فقط حذفها لدى الجميع.');
      return;
    }

    setMessageDeleteBusy(true);
    try {
      const { error } = await supabase.rpc(
        forEveryone ? 'aani_delete_message_for_everyone' : 'aani_hide_message',
        { p_message_id: message.id },
      );
      if (error) throw error;
      // الحذف الشخصي (إخفاء لدى المستخدم) لا يغيّر ما يراه الطرف الآخر.
      if (shouldBroadcastMessageDeletion(forEveryone ? 'everyone' : 'me')) {
        publishConversationMessageDeleted({
          messageId: message.id,
          senderId: message.sender_id,
          recipientId: message.recipient_id,
        });
      }
      // حذف الملف الصوتي من ImageKit يُجدول داخل قاعدة البيانات عبر Trigger
      // aani_queue_deleted_message_media (AFTER DELETE على messages) وهو المسار
      // الوحيد؛ لا نداء من العميل بعد الـRPC لأن الصف لم يعد موجوداً.
      deletedMessageIdsRef.current.add(message.id);
      setThread(current => current.filter(item => item.id !== message.id));
      const nextReactions = { ...reactionsByMessageRef.current };
      delete nextReactions[message.id];
      commitReactionsByMessage(nextReactions);
      setMessageAction(null);
      await Promise.all([loadThread(), loadConversationList()]);
      toast.success(forEveryone ? 'تم حذف الرسالة لدى الجميع' : 'تم حذف الرسالة من محادثتك');
    } catch (error) {
      console.error('[messages] تعذر حذف الرسالة:', error);
      toast.error('تعذر حذف الرسالة. تأكد من تطبيق تحديث تفاعلات الرسائل في Supabase.');
    } finally {
      setMessageDeleteBusy(false);
    }
  };

  const openNewMessage = () => {
    setUserMenuOpen(false);
    setNewMessageSearch('');
    setNewMessageProfiles([]);
    setNewMessageError(null);
    setNewMessageOpen(true);
  };

  const openBroadcastMessage = () => {
    setGlobalMenuOpen(false);
    setBroadcastText('');
    setBroadcastSelectedIds(new Set());
    setBroadcastOpen(true);
  };

  const sendBroadcastMessage = async () => {
    const content = broadcastText.trim();
    const recipientIds = mutualFollowers
      .filter(person => broadcastSelectedIds.has(person.id))
      .map(person => person.id);
    if (!content || recipientIds.length === 0 || broadcastSending) return;
    if (content.length > 4000) {
      toast.error('لا يمكن أن تتجاوز الرسالة 4000 حرفاً.');
      return;
    }
    if (!supabaseConfigured) {
      toast.error('قاعدة البيانات غير مهيأة.');
      return;
    }

    setBroadcastSending(true);
    const failedIds: string[] = [];
    let sentCount = 0;
    try {
      for (const recipientId of recipientIds) {
        try {
          const { error } = await supabase.from('messages').insert({
            sender_id: currentUserId,
            recipient_id: recipientId,
            content,
          });
          if (error) throw error;
          sentCount += 1;
        } catch (error) {
          console.warn('[messages] تعذر إرسال الرسالة الجماعية إلى حساب:', recipientId, error);
          failedIds.push(recipientId);
        }
      }

      if (sentCount > 0) void loadConversationList();
      if (failedIds.length > 0) {
        setBroadcastSelectedIds(new Set(failedIds));
        toast.error(`أُرسلت الرسالة إلى ${sentCount} وتعذر إرسالها إلى ${failedIds.length}. يمكنك إعادة المحاولة للمحددين.`);
      } else {
        toast.success(`تم إرسال الرسالة إلى ${sentCount} من المتابعين المتبادلين.`);
        setBroadcastOpen(false);
        setBroadcastText('');
        setBroadcastSelectedIds(new Set());
      }
    } finally {
      setBroadcastSending(false);
    }
  };
  pushDiagnostic(DiagnosticStage.RENDER_START, 'start');

  // RENDER_END يُسجّل بعد Commit React فعلياً (بعد تعديلات DOM)، وليس عند
  // نهاية تنفيذ دالة المكون، لأن الوصول إلى نهاية الدالة لا يعني اكتمال
  // الريندر. يُوضع في useLayoutEffect الذي يعمل متزامناً بعد الالتزام.
  useLayoutEffect(() => {
    pushDiagnostic(DiagnosticStage.RENDER_END, 'end');
  }, []);

  return (
    <section
      ref={messagesViewRef}
      className="messages-view"
      dir="rtl"
      onPointerDown={event => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest('.messages-composer, .messages-bubble, .messages-rich-message, .messages-image-message, .messages-sticker-message, .messages-sender-avatar, button, a, input, textarea, [role="button"], [role="menuitem"]')) return;
        messageInputRef.current?.blur();
      }}
    >
      <div className={`messages-layout${selectedId ? ' is-thread-open' : ''}`}>
        <aside className="messages-sidebar">
          <header className="messages-side-header">
            <div className="messages-side-top-row">
              <div className="messages-search-wrap">
                <Search size={19} aria-hidden="true" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={event => setSearchTerm(event.target.value)}
                  placeholder="ابحث"
                  aria-label="ابحث في المحادثات"
                />
                {searchTerm && (
                  <button type="button" aria-label="مسح البحث" onClick={() => setSearchTerm('')}>
                    <X size={16} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className="messages-menu-button"
                aria-label="خيارات الرسائل"
                aria-haspopup="dialog"
                aria-expanded={globalMenuOpen}
                onClick={() => setGlobalMenuOpen(true)}
              >
                <Menu size={22} strokeWidth={2} />
              </button>
              <div className="messages-account-wrap">
                <button
                  type="button"
                  className="messages-account-trigger"
                  aria-label="قائمة الحساب"
                  aria-expanded={userMenuOpen}
                  data-testid="messages-account-trigger"
                  onClick={() => setUserMenuOpen(value => !value)}
                >
                  <ChevronDown size={18} className={`messages-chevron${userMenuOpen ? ' is-open' : ''}`} />
                </button>
                {userMenuOpen && (
                  <div className="messages-account-menu">
                    <span className="messages-menu-caption">الحساب الحالي</span>
                    <div
                      onClick={() => {
                        setUserMenuOpen(false);
                        setLocation('/profile');
                      }}
                      className="messages-profile-link relative cursor-pointer"
                      data-name-row="true"
                    >
                      <Link
                        href="/profile"
                        aria-label="الملف الشخصي"
                        className="absolute inset-0 z-0 rounded-lg"
                        onClick={event => {
                          event.stopPropagation();
                          setUserMenuOpen(false);
                        }}
                      />
                      <div className="pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-[10px]">
                        <Avatar profile={currentProfile} />
                        <span
                          className={`${(currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0 flex-1`}
                          data-name-row="true"
                        >
                          <FitSingleLineName
                            text={displayName(currentProfile)}
                            className={`min-w-0 max-w-full${(currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true ? ' user-identity-name' : ''}`}
                            contentClassName="text-right"
                            keepBadgeInline={(currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true}
                          >
                            {displayName(currentProfile)}
                          </FitSingleLineName>
                          {(currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true ? (
                            <span className="user-identity-badge">
                              <VerifiedBadge />
                            </span>
                          ) : null}
                        </span>
                        <span className="messages-menu-username" dir="ltr">{currentProfile?.username ? <>@{<UsernamePopover userId={currentProfile.id} username={cleanUsername(currentProfile.username)}>{cleanUsername(currentProfile.username)}</UsernamePopover>}</> : ''}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          <div className="messages-tabs" role="tablist" aria-label="أقسام الرسائل">
            <button type="button" role="tab" aria-selected={activeTab === 'messages'} className={`messages-tab${activeTab === 'messages' ? ' active' : ''}`} onClick={() => setActiveTab('messages')}>الرسائل</button>
            <button type="button" role="tab" aria-selected={activeTab === 'requests'} className={`messages-tab${activeTab === 'requests' ? ' active' : ''}`} onClick={() => {
              setActiveTab('requests');
              markRequestsTabSeen();
            }}>
              <span>الطلبات</span>
              {requestCount > 0 && <span className="messages-tab-badge">{requestCount > 99 ? '99+' : requestCount}</span>}
            </button>
          </div>

          <div className="messages-list-wrap">
            {contactsError && conversations.length === 0 && (
              <div className="messages-list-status" role="alert">
                <span>{contactsError}</span>
                <button type="button" onClick={() => void loadConversationList()}>إعادة المحاولة</button>
              </div>
            )}
            {orderedTabConversations.map(conversation => {
              const isUnread = Boolean(conversation.lastMessage
                && conversation.lastMessage.sender_id !== currentUserId
                && !conversation.lastMessage.read_at
                && Date.parse(conversation.lastMessage.created_at) > (Date.parse(readAtByContact[conversation.profile.id] || '') || 0));
              const matchesSearch = `${displayName(conversation.profile)} ${conversation.profile.username || ''}`
                .toLocaleLowerCase()
                .includes(searchNeedle);
              const isOnline = onlineUserIds.has(conversation.profile.id);
              const isPinned = conversationPreferences.pinnedIds.includes(conversation.profile.id);
              const isMuted = mutedContactIds.has(conversation.profile.id);
              const isTyping = typingContactId === conversation.profile.id
                || typingInboxContacts.has(conversation.profile.id);
              return (
                <Link
                  key={conversation.profile.id}
                  href={`/messages/${encodeURIComponent(conversation.profile.id)}`}
                  hidden={!matchesSearch}
                  aria-current={selectedId === conversation.profile.id ? 'page' : undefined}
                  onPointerDown={event => {
                    if (event.button !== 0) return;
                    suppressNextConversationClickRef.current = false;
                    cancelLongPress();
                    longPressOriginRef.current = { x: event.clientX, y: event.clientY };
                    const rect = event.currentTarget.getBoundingClientRect();
                    longPressTimerRef.current = window.setTimeout(() => {
                      longPressTimerRef.current = null;
                      suppressNextConversationClickRef.current = true;
                      openConversationContextMenu(conversation, rect);
                    }, 450);
                  }}
                  onPointerMove={event => {
                    const origin = longPressOriginRef.current;
                    if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) cancelLongPress();
                  }}
                  onPointerUp={cancelLongPress}
                  onPointerLeave={cancelLongPress}
                  onPointerCancel={cancelLongPress}
                  onContextMenu={event => {
                    event.preventDefault();
                    cancelLongPress();
                    openConversationContextMenu(conversation, event.currentTarget.getBoundingClientRect());
                  }}
                  onClick={event => {
                    if (suppressNextConversationClickRef.current) {
                      event.preventDefault();
                      event.stopPropagation();
                      suppressNextConversationClickRef.current = false;
                      return;
                    }
                    markConversationRead(conversation.profile.id);
                  }}
                  className={`messages-chat-item${selectedId === conversation.profile.id ? ' active' : ''}${isUnread ? ' unread' : ''}${isPinned ? ' is-pinned' : ''}`}
                >
                  <span
                    className={`messages-avatar-wrap${conversation.hasStory ? ' has-story' : ''}${conversation.hasStory && !conversation.hasUnseenStory ? ' is-story-seen' : ''}${isOnline ? ' is-online' : ''}`}
                    role={conversation.hasStory ? 'button' : undefined}
                    tabIndex={conversation.hasStory ? 0 : undefined}
                    aria-label={conversation.hasStory ? `عرض قصة ${displayName(conversation.profile)}` : undefined}
                    onClick={event => {
                      if (!conversation.hasStory) return;
                      event.preventDefault();
                      event.stopPropagation();
                      onOpenStories(conversation.profile.id);
                      setLocation('/feed');
                    }}
                    onKeyDown={event => {
                      if (!conversation.hasStory || (event.key !== 'Enter' && event.key !== ' ')) return;
                      event.preventDefault();
                      event.stopPropagation();
                      onOpenStories(conversation.profile.id);
                      setLocation('/feed');
                    }}
                  >
                    <span className="messages-avatar-inner"><Avatar profile={conversation.profile} large /></span>
                    {isOnline && <span className="messages-online-dot" aria-label="متصل الآن" />}
                  </span>
                  <span className="messages-chat-copy">
                    <span className="messages-chat-topline" data-name-row="true">
                      <span className={`messages-chat-name${isUnread ? ' is-unread' : ''}`}>
                        <span
                          className={`${(conversation.profile as { is_verified?: boolean }).is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0 flex-1`}
                          data-name-row="true"
                        >
                          <FitSingleLineName
                            text={displayName(conversation.profile)}
                            className={`min-w-0 max-w-full${(conversation.profile as { is_verified?: boolean }).is_verified === true ? ' user-identity-name' : ''}`}
                            contentClassName="text-right"
                            keepBadgeInline={(conversation.profile as { is_verified?: boolean }).is_verified === true}
                          >
                            {displayName(conversation.profile)}
                          </FitSingleLineName>
                          {(conversation.profile as { is_verified?: boolean }).is_verified === true ? (
                            <span className="user-identity-badge">
                              <VerifiedBadge />
                            </span>
                          ) : null}
                        </span>
                        {isPinned && <Pin size={13} aria-label="مثبتة" />}
                        {isMuted && <BellOff size={13} aria-label="مكتومة" />}
                      </span>
                      <time className="messages-chat-time" dateTime={conversation.lastMessage?.created_at || undefined}>
                        {conversation.lastMessage ? formatConversationTime(conversation.lastMessage.created_at) : ''}
                      </time>
                    </span>
                    <span className="messages-chat-preview-row">
                      {isTyping ? (
                        <span className="messages-chat-preview is-typing" role="status" aria-live="polite">جاري الكتابة...</span>
                      ) : (
                        <span className={`messages-chat-preview${isUnread ? ' is-unread' : ''}`}>{messagePreview(conversation.lastMessage, currentUserId)}</span>
                      )}
                      {isUnread && <span className="messages-unread-dot" aria-label="رسالة غير مقروءة" />}
                    </span>
                  </span>
                </Link>
              );
            })}
            {(!contactsError || conversations.length > 0) && tabConversations.length > 0 && matchingConversationCount === 0 && (
              <EmptyState className="py-6" />
            )}
            {(!contactsError || conversations.length > 0) && tabConversations.length === 0 && (
              <div className="messages-list-empty">
                <EmptyState className="py-6" />
                {activeTab === 'messages' && <button type="button" onClick={openNewMessage}>إرسال رسالة</button>}
              </div>
            )}
          </div>
        </aside>

        <main className={`messages-chat-area${selectedId ? ' is-open' : ''}`}>
          {!selectedId ? (
            <div className="messages-empty-state">
              <div className="messages-empty-icon"><MessageCircle size={34} strokeWidth={1.5} /></div>
              <h1>رسائلك</h1>
              <p>أرسل صوراً ورسائل خاصة مع الأصدقاء.</p>
              <button type="button" onClick={openNewMessage}>إرسال رسالة</button>
            </div>
          ) : (
            <>
              <header className="messages-thread-header">
                <button type="button" className="messages-mobile-back" aria-label="العودة إلى قائمة الرسائل" onClick={handleBackToMessages}>
                  <ArrowLeft size={22} />
                </button>
                {target ? (
                  <div
                    onClick={() => setLocation(`/profile/${encodeURIComponent(target.id)}`)}
                    className="messages-thread-person relative cursor-pointer"
                  >
                    <Link
                      href={`/profile/${encodeURIComponent(target.id)}`}
                      aria-label={`ملف ${displayName(target)}`}
                      className="absolute inset-0 z-0"
                      onClick={event => event.stopPropagation()}
                    />
                    <div className="pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-[11px]">
                      <Avatar profile={target} />
                      <UserIdentity
                        userId={target.id}
                        name={displayName(target)}
                        username={target.username}
                        verified={(target as { is_verified?: boolean }).is_verified === true}
                        className="min-w-0"
                        nameClassName="text-sm font-semibold text-white"
                        usernameClassName="text-xs text-[#a8a8a8]"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="messages-thread-person">
                    <Avatar />
                    <span className="messages-thread-placeholder">المحادثة</span>
                  </div>
                )}
                <div className="messages-thread-actions">
                  <button
                    type="button"
                    aria-label="اتصال صوتي أو فيديو"
                    onClick={() => openCallPicker(target)}
                    disabled={isConversationRequestLocked(selectedConversation) || partnerBlockState !== 'none'}
                  >
                    <Phone size={20} />
                  </button>
                  <button
                    type="button"
                    aria-label="خيارات المحادثة"
                    aria-expanded={threadOptionsOpen}
                    onClick={openConversationSheet}
                  >
                    <MoreVertical size={21} />
                  </button>
                </div>
              </header>
              {threadSearchOpen && (
                <div className="messages-thread-searchbar" role="search" dir="rtl">
                  <Search size={19} aria-hidden="true" />
                  <input
                    ref={threadSearchInputRef}
                    type="search"
                    value={threadSearch}
                    placeholder="ابحث في المحادثة"
                    aria-label="ابحث في رسائل المحادثة"
                    onChange={event => { setThreadSearch(event.target.value); setThreadSearchIndex(0); }}
                    onKeyDown={event => {
                      if (event.key === 'Enter' && threadSearchMatches.length) {
                        event.preventDefault();
                        setThreadSearchIndex(index => (index + (event.shiftKey ? threadSearchMatches.length - 1 : 1)) % threadSearchMatches.length);
                      }
                      if (event.key === 'Escape') {
                        setThreadSearchOpen(false);
                        setThreadSearch('');
                      }
                    }}
                  />
                  <span className="messages-thread-search-count">{threadSearchMatches.length ? `${Math.min(threadSearchIndex + 1, threadSearchMatches.length)} / ${threadSearchMatches.length}` : '0 / 0'}</span>
                  <button type="button" aria-label="النتيجة السابقة" disabled={!threadSearchMatches.length} onClick={() => setThreadSearchIndex(index => (index + threadSearchMatches.length - 1) % threadSearchMatches.length)}><ChevronUp size={18} /></button>
                  <button type="button" aria-label="النتيجة التالية" disabled={!threadSearchMatches.length} onClick={() => setThreadSearchIndex(index => (index + 1) % threadSearchMatches.length)}><ChevronDown size={18} /></button>
                  <button type="button" aria-label="إغلاق البحث" onClick={() => { setThreadSearchOpen(false); setThreadSearch(''); setThreadSearchIndex(0); }}><X size={18} /></button>
                </div>
              )}
              <div
                ref={threadListRef}
                className="messages-thread-list"
                aria-live="polite"
                onScroll={event => {
                  const threadList = event.currentTarget;
                  // لا تعالج ولا تحفظ حدثاً من محادثة لم تعد هي المحادثة الحالية.
                  if (
                    !selectedId
                    || selectedIdRef.current !== selectedId
                    || threadConversationId !== selectedId
                  ) {
                    return;
                  }
                  const metrics = {
                    scrollTop: threadList.scrollTop,
                    scrollHeight: threadList.scrollHeight,
                    clientHeight: threadList.clientHeight,
                  };
                  const previousScrollTop = previousThreadScrollTopRef.current;
                  const hasUpwardScrollIntent = isUserInitiatedUpwardScroll(
                    previousScrollTop,
                    metrics.scrollTop,
                    userScrollActiveRef.current,
                    olderScrollIntentRef.current,
                  );
                  previousThreadScrollTopRef.current = metrics.scrollTop;
                  const previousScrollSize = previousThreadScrollSizeRef.current;
                  if (!previousScrollSize
                    || (previousScrollSize.scrollHeight === metrics.scrollHeight
                      && previousScrollSize.clientHeight === metrics.clientHeight)) {
                    previousThreadScrollSizeRef.current = {
                      scrollHeight: metrics.scrollHeight,
                      clientHeight: metrics.clientHeight,
                    };
                  }
                  olderScrollIntentRef.current = false;

                  if (userScrollActiveRef.current) {
                    shouldFollowLatestRef.current = isThreadNearBottom(metrics);
                    resetThreadScrollIdleTimer();
                  }
                  if (hasUpwardScrollIntent) {
                    initialThreadScrollStateRef.current = cancelInitialThreadScroll(
                      initialThreadScrollStateRef.current,
                      selectedId,
                    );
                  }
                  // لا تُكتب حالة محادثة قبل انتهاء استعادة موضعها الأول (أو إلغائها
                  // بتفاعل المستخدم)، حتى لا يمحو تمرير عابر الموضع المحفوظ.
                  const initialPhase = initialThreadScrollStateRef.current.phase;
                  if (currentUserId && (initialPhase === 'completed' || initialPhase === 'cancelled')) {
                    writeSessionScreenState(
                      currentUserId,
                      `thread-scroll:${selectedId}`,
                      metrics.scrollTop,
                    );
                  }
                  const voiceMessageIsUploading = thread.some(message => voiceScrollLockRef.current.has(message.id));
                  if (voiceMessageIsUploading
                    && shouldFollowLatestRef.current
                    && threadList.scrollHeight - threadList.clientHeight - threadList.scrollTop > 1) {
                    scrollThreadToBottom(selectedId);
                  }
                  const shouldLoadOlder = shouldLoadOlderMessagesFromScroll(
                    metrics,
                    hasOlderMessages,
                    olderRequestTrackerRef.current.isLoading(),
                    hasUpwardScrollIntent,
                    THREAD_SCROLL_EDGE_THRESHOLD,
                  );
                  if (shouldLoadOlder) void loadOlderThread();
                }}
                onWheel={event => {
                  if (event.deltaY !== 0) markThreadUserScroll(event.deltaY < 0);
                  messageInputRef.current?.blur();
                }}
                onTouchStart={event => {
                  const touch = event.touches[0];
                  threadScrollTouchOriginRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
                  olderScrollIntentRef.current = false;
                }}
                onTouchMove={event => {
                  const origin = threadScrollTouchOriginRef.current;
                  const touch = event.touches[0];
                  if (!origin || !touch) return;
                  const deltaX = Math.abs(touch.clientX - origin.x);
                  const deltaY = Math.abs(touch.clientY - origin.y);
                  if (deltaY > 8 && deltaY > deltaX) {
                    markThreadUserScroll(touch.clientY > origin.y);
                    messageInputRef.current?.blur();
                    threadScrollTouchOriginRef.current = { x: touch.clientX, y: touch.clientY };
                  }
                }}
                onTouchEnd={() => { threadScrollTouchOriginRef.current = null; }}
                onTouchCancel={() => { threadScrollTouchOriginRef.current = null; }}
              >
                {threadLoadStatus === 'error' && (
                  <div className="messages-list-status" role="alert">
                    <span>تعذر تحميل رسائل المحادثة الآن.</span>
                    <button type="button" onClick={() => void loadThread()}>إعادة المحاولة</button>
                  </div>
                )}
                {olderMessagesError && (
                  <div className="messages-list-status" role="alert">
                    <span>تعذر تحميل الرسائل الأقدم الآن.</span>
                    <button type="button" onClick={() => void loadOlderThread()}>إعادة المحاولة</button>
                  </div>
                )}
                {shouldShowEmptyThreadMessage(thread.length, threadLoadStatus, hasOlderMessages) && !selectedPendingMediaMessage && (
                  <div className="messages-thread-start">أرسل أول رسالة لبدء المحادثة.</div>
                )}
                {thread.map((message, index) => {
                  const isMine = message.sender_id === currentUserId;
                  const showSenderAvatar = !isMine && (
                    index === thread.length - 1 || thread[index + 1]?.sender_id !== message.sender_id
                  );
                  const content = message.content.trim();
                  const isSharedPost = Boolean(message.post_id) || content.startsWith('[post:');
                  const storyFromColumn = message.story_id ? String(message.story_id) : null;
                  const storyFromContent = content.startsWith('[story:') ? content.slice(7).split(']')[0] : null;
                  const sharedStoryId = storyFromColumn || storyFromContent;
                  const isStoryReply = isStoryReplyMessage(message);
                  const isSharedStory = Boolean(sharedStoryId) && !isSharedPost && !isStoryReply;
                  // رسالة إشارة: نفس بطاقة الستوري لكن بمعاينة مصغّرة بعنوان «تمت الإشارة إليك».
                  const isStoryMention = isSharedStory && isStoryMentionMessage(content);
                  // صاحب الستوري: إن كنت أنا الرادّ فهو الطرف الآخر، وإن كان الرادّ
                  // الطرف الآخر فأنا صاحب الستوري.
                  const storyReplyOwnerId = isMine ? target?.id ?? null : currentUserId;
                  const mediaMessage = parseChatMediaMessage(content);
                  const stickerMessage = parseChatStickerMessage(content);
                  const voiceMessage = parseVoiceMessage(content);
                  const chatVideoMessage = parseChatVideoMessage(content);
                  const callLogMessage = parseCallLogMessage(content);
                  const documentMessage = parseChatDocumentMessage(content);
                  const locationMessage = parseChatLocationMessage(content);
                  const messageReactions = reactionsByMessage[message.id] || [];
                  const reactionCounts = Object.entries(messageReactions.reduce<Record<string, MessageReaction[]>>((grouped, reaction) => {
                    (grouped[reaction.emoji] ||= []).push(reaction);
                    return grouped;
                  }, {}));
                  const repliedMessage = message.reply_to_message_id
                    ? thread.find(item => item.id === message.reply_to_message_id) || null
                    : null;
                  const replyPreview = message.reply_to_message_id ? (
                    <div className="messages-reply-inline">
                      <span
                        className={`${(repliedMessage?.sender_id === currentUserId ? (currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true : (target as { is_verified?: boolean } | null | undefined)?.is_verified === true) ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                        data-name-row="true"
                      >
                        <FitSingleLineName
                          text={repliedMessage ? (repliedMessage.sender_id === currentUserId ? displayName(currentProfile) : displayName(target)) : 'رسالة محذوفة'}
                          className={`min-w-0 max-w-full${(repliedMessage?.sender_id === currentUserId ? (currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true : (target as { is_verified?: boolean } | null | undefined)?.is_verified === true) ? ' user-identity-name' : ''}`}
                          contentClassName="reply-inline-name text-right"
                          keepBadgeInline={repliedMessage?.sender_id === currentUserId ? (currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true : (target as { is_verified?: boolean } | null | undefined)?.is_verified === true}
                        >
                          {repliedMessage ? (repliedMessage.sender_id === currentUserId ? displayName(currentProfile) : displayName(target)) : 'رسالة محذوفة'}
                        </FitSingleLineName>
                        {(repliedMessage?.sender_id === currentUserId ? (currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true : (target as { is_verified?: boolean } | null | undefined)?.is_verified === true) ? (
                          <span className="user-identity-badge">
                            <VerifiedBadge />
                          </span>
                        ) : null}
                      </span>
                      <span>{repliedMessage ? replyMessagePreview(repliedMessage) : 'لم تعد هذه الرسالة متاحة'}</span>
                    </div>
                  ) : null;
                  return (
                    <MessageSwipeReply
                      key={message.id}
                      isMine={isMine}
                      onLongPress={element => openMessageActionMenu(message, element)}
                      onContextMenu={event => {
                        event.preventDefault();
                        openMessageActionMenu(message, event.currentTarget);
                      }}
                      onReply={() => {
                        setMessageAction(null);
                        if (editingMessage) {
                          setEditingMessage(null);
                          setText('');
                        }
                        setReplyMessage(message);
                        window.requestAnimationFrame(() => messageInputRef.current?.focus());
                      }}
                    >
                      <div
                        className={`messages-message-row${isMine ? ' is-mine' : ' is-theirs'}${messageReactions.length ? ' has-reactions' : ''}${isStoryReply ? ' has-story-reply' : ''}`}
                        dir={isStoryReply ? 'ltr' : undefined}
                        data-message-id={message.id}
                      >
                        <div className="messages-message-body">
                          {isSharedPost ? (
                            <>
                              {replyPreview}
                              <div className="messages-rich-message messages-shared-post-message"><SharedPostPreview postId={message.post_id} content={message.content} /></div>
                            </>
                          ) : isSharedStory ? (
                            <>
                              {replyPreview}
                              <div className="messages-rich-message">
                                <StoryDmCard
                                  storyId={String(sharedStoryId)}
                                  currentUserId={currentUserId}
                                  senderName={target ? displayName(target) : undefined}
                                  mention={isStoryMention}
                                  mentionLabel={isMine ? 'أشرت إلى صديق في قصتك' : 'تمت الإشارة إليك'}
                                  onOpenStory={isStoryMention && sharedStoryId
                                    ? () => onOpenStory?.(String(sharedStoryId), message.sender_id)
                                    : undefined}
                                  onAddToStory={story => {
                                    onReshareStory(story);
                                    setLocation('/feed');
                                  }}
                                />
                              </div>
                            </>
                          ) : chatVideoMessage ? (
                            <div className={`messages-bubble messages-voice-bubble${isMine ? ' is-mine' : ' is-theirs'}`}>
                              {replyPreview}
                              <ChatVideoMessage
                                messageId={message.id}
                                payload={chatVideoMessage}
                                isMine={isMine}
                                createdAt={message.created_at}
                              />
                            </div>
                          ) : voiceMessage ? (
                            <div className={`messages-bubble messages-voice-bubble${isMine ? ' is-mine' : ' is-theirs'}`}>
                              {replyPreview}
                              <div className="messages-voice-line">
                                <VoiceMessagePlayer url={voiceMessage.url} durationMs={voiceMessage.durationMs} />
                                <span className="messages-bubble-footer">
                                  <time className="messages-bubble-time" dateTime={message.created_at}>{formatMessageTime(message.created_at)}</time>
                                  {isMine && <MessageDeliveryStatus message={message} />}
                                </span>
                              </div>
                            </div>
                          ) : callLogMessage || content.startsWith(CHAT_CALL_MESSAGE_PREFIX) ? (
                            <div
                              className={`messages-bubble messages-call-log${isMine ? ' is-mine' : ' is-theirs'}${callLogMessage?.outcome === 'completed' ? ' is-completed' : ' is-missed'}`}
                              style={{
                                minWidth: 'min(225px, 100%)',
                                maxWidth: 'min(320px, 82vw)',
                                padding: 12,
                                border: `1px solid ${callLogMessage?.outcome === 'completed' ? 'rgba(52, 199, 89, .42)' : 'rgba(255, 59, 48, .38)'}`,
                                background: callLogMessage?.outcome === 'completed' ? 'rgba(36, 168, 106, .2)' : 'rgba(229, 72, 77, .16)',
                                color: callLogMessage?.outcome === 'completed' ? '#e2ffed' : '#ffe5e4',
                                whiteSpace: 'normal',
                              }}
                            >
                              {replyPreview}
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <span
                                  aria-hidden="true"
                                  style={{
                                    width: 38,
                                    height: 38,
                                    flex: '0 0 38px',
                                    display: 'grid',
                                    placeItems: 'center',
                                    borderRadius: '50%',
                                    background: callLogMessage?.outcome === 'completed' ? 'rgba(52, 199, 89, .22)' : 'rgba(255, 59, 48, .2)',
                                  }}
                                >
                                  {callLogMessage?.mode === 'video' ? <Video size={19} /> : <Phone size={19} />}
                                </span>
                                <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
                                  <strong>{callLogMessage ? `مكالمة ${callLogModeLabel(callLogMessage.mode)}` : 'سجل مكالمة'}</strong>
                                  <span style={{ fontSize: 12, opacity: .88 }}>
                                    {callLogMessage ? callLogOutcomeLabel(callLogMessage.outcome) : 'بيانات المكالمة غير متاحة'}
                                  </span>
                                  {callLogMessage?.outcome === 'completed' && (
                                    <span style={{ fontSize: 12, opacity: .88 }} dir="rtl">
                                      المدة {formatVoiceDuration(callLogMessage.durationSeconds * 1000)}
                                    </span>
                                  )}
                                </span>
                                {callLogMessage && (
                                  <button
                                    type="button"
                                    aria-label={`إعادة الاتصال، مكالمة ${callLogModeLabel(callLogMessage.mode)}`}
                                    disabled={isConversationRequestLocked(selectedConversation) || partnerBlockState !== 'none'}
                                    onClick={event => {
                                      event.stopPropagation();
                                      startCallNow(callLogMessage.mode, target);
                                    }}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: 5,
                                      padding: '8px 10px',
                                      border: '1px solid rgba(255,255,255,.18)',
                                      borderRadius: 18,
                                      background: callLogMessage.outcome === 'completed' ? 'rgba(52,199,89,.22)' : 'rgba(255,255,255,.1)',
                                      color: 'inherit',
                                      font: 'inherit',
                                      fontSize: 12,
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    <Phone size={15} /> إعادة الاتصال
                                  </button>
                                )}
                              </div>
                              <span className="messages-bubble-footer" style={{ display: 'flex', marginTop: 8 }}>
                                <time className="messages-bubble-time" dateTime={message.created_at}>{formatMessageTime(message.created_at)}</time>
                                {isMine && <MessageDeliveryStatus message={message} />}
                              </span>
                            </div>
                          ) : stickerMessage ? (
                            <>
                              {replyPreview}
                              <ChatStickerMessage payload={stickerMessage} />
                            </>
                          ) : mediaMessage ? (
                            <>
                              {replyPreview}
                              <ChatImageMessage
                                messageId={message.id}
                                currentUserId={currentUserId}
                                payload={mediaMessage}
                                isMine={isMine}
                                createdAt={message.created_at}
                                onViewOnceOpened={(messageId, urls) => { void markViewOnceMessageOpened(messageId, urls); }}
                              />
                            </>
                          ) : documentMessage ? (
                            <div className={`messages-bubble messages-special-attachment${isMine ? ' is-mine' : ' is-theirs'}`}>
                              {replyPreview}
                              <a className="messages-document-card" href={documentMessage.url} target="_blank" rel="noreferrer" download={documentMessage.name}>
                                <FileText size={25} aria-hidden="true" />
                                <span><strong>{documentMessage.name}</strong><small>{formatAttachmentSize(documentMessage.size)}</small></span>
                              </a>
                              <span className="messages-bubble-footer">
                                <time className="messages-bubble-time" dateTime={message.created_at}>{formatMessageTime(message.created_at)}</time>
                                {isMine && <MessageDeliveryStatus message={message} />}
                              </span>
                            </div>
                          ) : locationMessage ? (
                            <div className={`messages-bubble messages-special-attachment${isMine ? ' is-mine' : ' is-theirs'}`}>
                              {replyPreview}
                              <a className="messages-location-card" href={`https://www.openstreetmap.org/?mlat=${locationMessage.latitude}&mlon=${locationMessage.longitude}#map=16/${locationMessage.latitude}/${locationMessage.longitude}`} target="_blank" rel="noreferrer">
                                <MapPin size={25} aria-hidden="true" />
                                <span><strong>الموقع</strong>{locationMessage.note && <small>{locationMessage.note}</small>}</span>
                              </a>
                              <span className="messages-bubble-footer">
                                <time className="messages-bubble-time" dateTime={message.created_at}>{formatMessageTime(message.created_at)}</time>
                                {isMine && <MessageDeliveryStatus message={message} />}
                              </span>
                            </div>
                          ) : isStoryReply ? (
                            <div className={`messages-story-reply-align${isMine ? ' is-mine' : ' is-theirs'}`}>
                              <StoryReplyCard
                                storyId={message.story_id ?? null}
                                mediaUrl={message.story_media_url ?? null}
                                thumbnailUrl={message.story_thumbnail_url ?? null}
                                mediaType={message.story_media_type ?? null}
                                isMine={isMine}
                                header={replyPreview}
                                onOpen={message.story_id && storyReplyOwnerId
                                  ? () => {
                                    onOpenStories(storyReplyOwnerId);
                                    setLocation('/feed');
                                  }
                                  : undefined}
                              >
                                <div className={`messages-bubble messages-story-reply-text${isMine ? ' is-mine' : ' is-theirs'}`} dir="rtl">
                                  <span className="messages-bubble-content">
                                    <EmojiText text={storyReplyText(message)} />
                                  </span>
                                  <span className="messages-bubble-footer">
                                    <time className="messages-bubble-time" dateTime={message.created_at}>{formatMessageTime(message.created_at)}</time>
                                    {isMine && <MessageDeliveryStatus message={message} />}
                                  </span>
                                </div>
                              </StoryReplyCard>
                            </div>
                          ) : (
                            <div className={`messages-bubble${isMine ? ' is-mine' : ' is-theirs'}`}>
                              {replyPreview}
                              <span className="messages-bubble-content">
                                {content.startsWith('[story:') ? 'أرسل لك قصة' : <EmojiText text={message.content} />}
                              </span>
                              <span className="messages-bubble-footer">
                                <time className="messages-bubble-time" dateTime={message.created_at}>{formatMessageTime(message.created_at)}</time>
                                {isMine && <MessageDeliveryStatus message={message} />}
                              </span>
                            </div>
                          )}
                          {reactionCounts.length > 0 && (
                            <div className="messages-reaction-badges" role="group" aria-label="تفاعلات الرسالة">
                              {reactionCounts.map(([emoji, reactions]) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  className={reactions.some(reaction => reaction.user_id === currentUserId) ? 'is-mine' : ''}
                                  aria-label={`${emoji}، ${reactions.length} تفاعل`}
                                  onClick={event => {
                                    event.stopPropagation();
                                    void toggleMessageReaction(message, emoji);
                                  }}
                                >
                                  <EmojiText text={emoji} />
                                  {reactions.length > 1 && <span>{reactions.length}</span>}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        {!isMine && (
                          <span className="messages-sender-avatar" aria-hidden="true">
                            {showSenderAvatar && <Avatar profile={target} />}
                          </span>
                        )}
                      </div>
                    </MessageSwipeReply>
                  );
                })}
                {selectedPendingMediaMessage && (
                  <div key={selectedPendingMediaMessage.id} className="messages-message-row is-mine">
                    <div className="messages-image-message messages-media-pending" aria-label={selectedPendingMediaMessage.isUploading ? 'جارٍ رفع الصور' : 'تم رفع الصور'}>
                      <div className={`messages-image-grid messages-media-pending-grid${selectedPendingMediaMessage.urls.length > 1 ? ' has-multiple' : ''}`}>
                        {selectedPendingMediaMessage.urls.map((url, index) => (
                          <SignedImage
                            key={`${selectedPendingMediaMessage.id}-${index}`}
                            src={url}
                            alt={`صورة مرسلة ${index + 1}`}
                            onLoad={() => {
                              if (shouldFollowLatestRef.current) scrollThreadToBottom();
                            }}
                          />
                        ))}
                        <span
                          className={`messages-media-pending-indicator${selectedPendingMediaMessage.isUploading ? '' : ' is-complete'}`}
                          role={selectedPendingMediaMessage.isUploading ? 'status' : undefined}
                          aria-hidden={!selectedPendingMediaMessage.isUploading}
                          aria-label="جارٍ رفع الصور"
                        >
                          <span className="messages-media-pending-spinner" />
                        </span>
                      </div>
                      {selectedPendingMediaMessage.caption && (
                        <div className="messages-image-caption messages-bubble is-mine"><EmojiText text={selectedPendingMediaMessage.caption} /></div>
                      )}
                    </div>
                  </div>
                )}
              </div>
              {selectedConversation && (
                <div
                  className={`messages-typing-indicator${selectedConversation && typingContactId === selectedConversation.profile.id ? ' is-visible' : ''}`}
                  role="status"
                  aria-live="polite"
                  aria-hidden={!(selectedConversation && typingContactId === selectedConversation.profile.id)}
                  dir="rtl"
                >
                  <span className="messages-typing-label">جاري الكتابة</span>
                  <span className="messages-typing-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                </div>
              )}
              {selectedConversation?.isRequest ? (
                  <div className="messages-request-banner" role="group" aria-label="إجراء طلب المراسلة" dir="rtl">
                    <div className="messages-request-message" data-name-row="true">
                      {selectedConversation.requestStatus === 'declined' ? (
                        <span>تم رفض طلب المراسلة</span>
                      ) : (
                        <>
                          <span
                            className={`${(selectedConversation.profile as { is_verified?: boolean }).is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                            data-name-row="true"
                          >
                            <FitSingleLineName
                              text={displayName(selectedConversation.profile)}
                              className={`min-w-0 max-w-full${(selectedConversation.profile as { is_verified?: boolean }).is_verified === true ? ' user-identity-name' : ''}`}
                              contentClassName="text-right text-sm font-semibold text-[var(--messages-primary)]"
                              keepBadgeInline={(selectedConversation.profile as { is_verified?: boolean }).is_verified === true}
                            >
                              {displayName(selectedConversation.profile)}
                            </FitSingleLineName>
                            {(selectedConversation.profile as { is_verified?: boolean }).is_verified === true ? (
                              <span className="user-identity-badge">
                                <VerifiedBadge />
                              </span>
                            ) : null}
                          </span>
                          <span>يرغب في مراسلتك</span>
                        </>
                      )}
                    </div>
                  <div className="messages-request-actions">
                    {selectedConversation.requestStatus === 'declined' ? (
                      <button type="button" className="messages-request-delete" onClick={() => void deleteDeclinedMessageRequest()} disabled={requestActionBusy}>
                        حذف المحادثة
                      </button>
                    ) : (
                      <>
                        <button type="button" className="messages-request-accept" onClick={() => void decideMessageRequest('accepted')} disabled={requestActionBusy}>
                          قبول
                        </button>
                        <button type="button" className="messages-request-decline" onClick={() => void decideMessageRequest('declined')} disabled={requestActionBusy}>
                          رفض
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : selectedConversation?.requestStatus && selectedConversation.requestRecipientId !== currentUserId && selectedConversation.requestStatus !== 'accepted' ? (
                <div className="messages-request-banner" role="status" dir="rtl">
                  <p>{selectedConversation.requestStatus === 'pending'
                    ? 'طلب المراسلة بانتظار القبول. لا يمكنك إرسال رسائل أخرى الآن.'
                    : 'تم رفض طلب المراسلة؛ لا يمكنك إرسال رسائل في هذه المحادثة.'}</p>
                </div>
              ) : selectedConversation ? (
                <ConversationComposerGate
                  key={`${selectedConversation.profile.id}:${composerGateKey}`}
                  partnerId={selectedConversation.profile.id}
                  viewerId={currentUserId}
                  onBlockStateChange={setPartnerBlockState}
                  onUnblocked={() => {
                    notifyBlockChanged({ actorId: currentUserId, targetId: selectedConversation.profile.id, blocked: false });
                    setPartnerBlockState('none');
                    setComposerGateKey(key => key + 1);
                    void Promise.all([loadConversationList({ quiet: true }), loadThread({ quiet: true })]);
                  }}
                >
                <form
                ref={messageComposerRef}
                className={`messages-composer${replyMessage || editingMessage ? ' has-reply' : ''}${emojiPickerOpen ? ' is-emoji-panel-open' : ''}${voiceRecordingStatus !== 'idle' ? ' is-recording' : ''}`}
                onSubmit={sendMessage}
                onPointerMove={handleVoicePointerMove}
                onPointerUp={finishVoiceRecording}
                onPointerCancel={event => {
                  const session = voiceRecordingSessionRef.current;
                  if (session?.pointerId === event.pointerId) cancelVoiceRecording(session);
                }}
              >
                {voiceRetry && selectedId === voiceRetry.session.recipientId && (
                  <div className="messages-voice-retry" role="alert" dir="rtl">
                    <div className="messages-voice-retry-copy">
                      <strong>تعذر تجهيز الرسالة الصوتية</strong>
                      <span>التسجيل محفوظ. أعد المحاولة أو احذفه.</span>
                    </div>
                    <div className="messages-voice-retry-actions">
                      <button
                        type="button"
                        className="messages-voice-retry-action"
                        onClick={() => { void retryPendingVoice(); }}
                        disabled={voiceSending}
                      >
                        {voiceSending ? 'جارٍ التحويل...' : 'إعادة المحاولة'}
                      </button>
                      <button
                        type="button"
                        className="messages-voice-retry-discard"
                        onClick={discardPendingVoice}
                        disabled={voiceSending}
                      >
                        حذف
                      </button>
                    </div>
                  </div>
                )}
                {editingMessage && (
                  <div className="messages-reply-preview messages-edit-preview">
                    <div className="messages-reply-preview-copy">
                      <strong>تعديل الرسالة</strong>
                      <span>سيتم حفظ التغييرات على رسالتك</span>
                    </div>
                    <button
                      type="button"
                      aria-label="إلغاء التعديل"
                      onClick={() => {
                        setEditingMessage(null);
                        setText('');
                      }}
                    >
                      <X size={17} />
                    </button>
                  </div>
                )}
                {replyMessage && (
                  <div className="messages-reply-preview">
                    <div className="messages-reply-preview-copy">
                      <span
                        className={`${(replyMessage.sender_id === currentUserId ? (currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true : (target as { is_verified?: boolean } | null | undefined)?.is_verified === true) ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                        data-name-row="true"
                      >
                        <span>الرد على</span>
                        <FitSingleLineName
                          text={replyMessage.sender_id === currentUserId ? displayName(currentProfile) : displayName(target)}
                          className={`min-w-0 max-w-full${(replyMessage.sender_id === currentUserId ? (currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true : (target as { is_verified?: boolean } | null | undefined)?.is_verified === true) ? ' user-identity-name' : ''}`}
                          contentClassName="reply-preview-name text-right"
                          keepBadgeInline={replyMessage.sender_id === currentUserId ? (currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true : (target as { is_verified?: boolean } | null | undefined)?.is_verified === true}
                        >
                          {replyMessage.sender_id === currentUserId ? displayName(currentProfile) : displayName(target)}
                        </FitSingleLineName>
                        {(replyMessage.sender_id === currentUserId ? (currentProfile as { is_verified?: boolean } | null | undefined)?.is_verified === true : (target as { is_verified?: boolean } | null | undefined)?.is_verified === true) ? (
                          <span className="user-identity-badge">
                            <VerifiedBadge />
                          </span>
                        ) : null}
                      </span>
                      <span>{replyMessagePreview(replyMessage)}</span>
                    </div>
                    <button type="button" aria-label="إلغاء الرد" onClick={() => setReplyMessage(null)}>
                      <X size={17} />
                    </button>
                  </div>
                )}
                {voiceRecordingStatus !== 'idle' ? (
                  <div className="messages-voice-recording" role="group" aria-label="تسجيل رسالة صوتية">
                    <button
                      ref={voiceCancelButtonRef}
                      type="button"
                      className="messages-voice-cancel"
                      aria-label="إلغاء التسجيل الصوتي"
                      title="إلغاء التسجيل"
                      onClick={() => cancelVoiceRecording()}
                    >
                      <Trash2 size={19} />
                    </button>
                    <div className="messages-voice-recording-copy">
                      <div className="messages-voice-recording-status">
                        <span className={`messages-voice-recording-dot${voiceRecordingStatus === 'recording' ? ' is-active' : ''}`} />
                        <span role="status">{voiceRecordingStatus === 'requesting' ? 'الميكروفون' : 'جارٍ التسجيل'}</span>
                        <time dir="ltr">{formatVoiceDuration(voiceRecordingElapsedMs)}</time>
                      </div>
                      <div className={`messages-voice-waveform${voiceRecordingStatus === 'recording' ? ' is-active' : ''}`} aria-hidden="true">
                        {[7, 13, 19, 10, 23, 15, 8, 18, 25, 12, 20, 9, 16, 24, 11, 18, 7, 14].map((height, index) => (
                          <span key={index} style={{ height: `${height}px`, animationDelay: `${index * 35}ms` }} />
                        ))}
                      </div>
                    </div>
                    <span className="messages-voice-mic-indicator" aria-label="التسجيل نشط"><Mic size={20} /></span>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="messages-composer-control messages-composer-attach"
                      aria-label="المرفقات"
                      aria-haspopup="dialog"
                      onClick={() => setAttachmentOpen(true)}
                    >
                      <Plus size={24} />
                    </button>
                    <div className="messages-composer-field">
                      <textarea
                        ref={messageInputRef}
                        value={text}
                        onChange={event => {
                          const nextText = event.target.value;
                          setText(nextText);
                          // الكتابة تُعلن فقط بنص غير فارغ، وفي محادثة محددة فعلاً.
                          if (nextText.trim() && selectedIdRef.current) typingPublisherRef.current?.notifyTyping();
                          else typingPublisherRef.current?.stop();
                        }}
                        onBlur={() => typingPublisherRef.current?.stop()}
                        onFocus={() => {
                          if (!shouldFollowLatestRef.current) return;
                          scrollThreadToBottom();
                          window.requestAnimationFrame(() => {
                            if (shouldFollowLatestRef.current) scrollThreadToBottom();
                          });
                        }}
                        onKeyDown={event => {
                          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                            event.preventDefault();
                            event.currentTarget.form?.requestSubmit();
                          }
                        }}
                        placeholder={editingMessage ? 'عدّل رسالتك...' : 'اكتب رسالة...'}
                        aria-label={editingMessage ? 'تعديل الرسالة' : 'اكتب رسالة'}
                        autoComplete="off"
                        enterKeyHint="send"
                        rows={1}
                      />
                    </div>
                    <div className="messages-composer-actions">
                      <button
                        type="button"
                        className="messages-composer-control messages-composer-emoji"
                        aria-label="إيموجي وملصقات"
                        aria-haspopup="dialog"
                        aria-expanded={emojiPickerOpen}
                        onClick={openEmojiPicker}
                      >
                        <Smile size={19} />
                      </button>
                      {text.length === 0 && !editingMessage ? (
                        <>
                          <button
                            type="button"
                            className="messages-composer-control messages-composer-empty-action messages-composer-mic"
                            aria-label="اضغط مطولاً لتسجيل رسالة صوتية"
                            title="اضغط مطولاً لتسجيل رسالة صوتية"
                            onPointerDown={startVoiceRecording}
                            onContextMenu={event => event.preventDefault()}
                          >
                            <Mic size={22} />
                          </button>
                          <button type="button" className="messages-composer-control messages-composer-empty-action" aria-label="اختيار صورة أو التقاط صورة" onClick={openChatMediaPicker}>
                            <Camera size={22} />
                          </button>
                        </>
                      ) : (
                        <button
                          type="submit"
                          className="messages-composer-control messages-composer-send"
                          aria-label={editingMessage ? 'حفظ التعديل' : 'إرسال الرسالة'}
                          title={editingMessage ? 'حفظ التعديل' : undefined}
                          disabled={!text.trim() || sending}
                          onMouseDown={event => {
                            if (document.activeElement === messageInputRef.current) event.preventDefault();
                          }}
                          onPointerDown={event => {
                            if (document.activeElement === messageInputRef.current) event.preventDefault();
                          }}
                        >
                          {editingMessage ? <Check size={20} /> : <Send size={20} />}
                        </button>
                      )}
                    </div>
                  </>
                )}
                {emojiPickerOpen && voiceRecordingStatus === 'idle' && (
                  <ChatStickerPanel
                    currentUserId={currentUserId}
                    closing={emojiPickerClosing}
                    onClose={() => {
                      setEmojiTargetMessage(null);
                      closeEmojiPicker();
                    }}
                    onInsertEmoji={emoji => {
                      const targetMessage = emojiTargetMessage;
                      if (targetMessage) {
                        setEmojiTargetMessage(null);
                        closeEmojiPicker();
                        void toggleMessageReaction(targetMessage, emoji);
                      } else {
                        insertComposerSymbol(emoji);
                      }
                    }}
                    onSendSticker={sticker => { void sendSticker(sticker); }}
                  />
                )}
                </form>
                </ConversationComposerGate>
              ) : null}
            </>
          )}
        </main>
      </div>

      {selectedConversation && !isConversationRequestLocked(selectedConversation) && (
        <ChatMediaPicker
          currentUserId={currentUserId}
          recipientId={selectedId}
          onSendStart={message => setPendingMediaMessage(message)}
          onUploaded={(pendingId, recipientId, urls) => {
            setPendingMediaMessage(current => current?.id === pendingId && current.recipientId === recipientId
              ? { ...current, urls, isUploading: false }
              : current);
          }}
          onSent={async (pendingId, recipientId) => {
            const refreshes: Promise<void>[] = [loadConversationList()];
            if (recipientId === selectedIdRef.current) refreshes.push(loadThread());
            await Promise.all(refreshes);
            setPendingMediaMessage(current => current?.id === pendingId ? null : current);
          }}
          onSendFailed={pendingId => setPendingMediaMessage(current => current?.id === pendingId ? null : current)}
        />
      )}

      {selectedConversation && !isConversationRequestLocked(selectedConversation) && (
        <MessageAttachmentSheet
          key={selectedConversation.profile.id}
          open={attachmentOpen}
          currentUserId={currentUserId}
          recipientId={selectedConversation.profile.id}
          replyToMessageId={replyMessage?.id}
          onClose={() => setAttachmentOpen(false)}
          onSent={async () => {
            setReplyMessage(null);
            await Promise.all([loadThread(), loadConversationList()]);
          }}
        />
      )}

      {selectedConversation && createPortal(
        <div
          className={`messages-bottom-sheet-backdrop${threadOptionsOpen ? ' is-open' : ''}`}
          role="presentation"
          aria-hidden={!threadOptionsOpen}
          onClick={() => setThreadOptionsOpen(false)}
        >
          <section
            className={`messages-bottom-sheet${threadOptionsOpen ? ' is-open' : ''}`}
            role="dialog"
            aria-modal={threadOptionsOpen}
            aria-label="خيارات المحادثة"
            dir="rtl"
            onClick={event => event.stopPropagation()}
          >
            <div
              className="messages-bottom-sheet-handle-area"
              onPointerDown={event => {
                sheetDragStartYRef.current = event.clientY;
                try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer capture is optional */ }
              }}
              onPointerUp={event => {
                const startY = sheetDragStartYRef.current;
                sheetDragStartYRef.current = null;
                if (startY !== null && event.clientY - startY > 55) setThreadOptionsOpen(false);
              }}
              onPointerCancel={() => { sheetDragStartYRef.current = null; }}
            >
              <span className="messages-bottom-sheet-handle" />
            </div>

            {threadOptionsView === 'menu' ? (
              <div className="messages-bottom-sheet-content messages-bottom-sheet-menu" role="menu" aria-label="إجراءات المحادثة">
                <button type="button" role="menuitem" onClick={() => {
                  setThreadOptionsOpen(false);
                  setThreadSearch('');
                  setThreadSearchIndex(0);
                  setThreadSearchOpen(true);
                }}>
                  <Search size={21} /><span>البحث</span>
                </button>
                <button type="button" role="menuitem" onClick={() => setThreadOptionsView('timer')}>
                  <Clock size={21} /><span>مؤقت (محادثة مؤقتة)</span>
                </button>
                <button type="button" role="menuitem" onClick={() => openConversationGallery('media')}>
                  <ImageIcon size={21} /><span>عرض الوسائط</span>
                </button>
                <button type="button" role="menuitem" onClick={() => openConversationGallery('shares')}>
                  <FileText size={21} /><span>عرض المشاركات</span>
                </button>
                <button type="button" role="menuitem" disabled={moderationBusy} onClick={() => {
                  setThreadOptionsOpen(false);
                  void handleConversationAction('block', selectedConversation);
                }}>
                  <Ban size={21} /><span>الحظر</span>
                </button>
                <button type="button" role="menuitem" disabled={moderationBusy} className="is-destructive" onClick={() => {
                  setThreadOptionsOpen(false);
                  void handleConversationAction('report', selectedConversation);
                }}>
                  <Flag size={21} /><span>الإبلاغ</span>
                </button>
                <button type="button" role="menuitem" className="is-destructive" disabled={deleteBusy} onClick={() => {
                  setThreadOptionsOpen(false);
                  void handleConversationAction('delete', selectedConversation);
                }}>
                  <Trash2 size={21} /><span>الحذف</span>
                </button>
              </div>
            ) : (
              <>
                <header className="messages-bottom-sheet-subheader" dir="rtl">
                  <button type="button" aria-label="العودة إلى خيارات المحادثة" onClick={() => setThreadOptionsView('menu')}><ArrowLeft size={20} /></button>
                  <h2>محادثة مؤقتة</h2>
                  <span aria-hidden="true" />
                </header>
                <div className="messages-bottom-sheet-content messages-expiration-options" dir="rtl">
                  <p>اختر مدة اختفاء الرسائل الجديدة في هذه المحادثة.</p>
                  {MESSAGE_EXPIRATION_OPTIONS.map(option => (
                    <button
                      key={option.seconds ?? 'off'}
                      type="button"
                      className={messageExpirationSeconds === option.seconds ? 'is-selected' : ''}
                      disabled={expirationSaving}
                      onClick={() => { void updateMessageExpiration(option.seconds); }}
                    >
                      <span>{option.label}</span>
                      {messageExpirationSeconds === option.seconds && <Check size={19} />}
                    </button>
                  ))}
                  <small>يسري المؤقت على الرسائل التي تُرسل بعد تفعيل المدة.</small>
                </div>
              </>
            )}
          </section>
        </div>,
        document.body,
      )}

      {galleryView && createPortal(
        <section
          className="messages-gallery-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={galleryPreview ? 'معاينة عنصر مشترك' : galleryView === 'media' ? 'عرض الوسائط' : 'عرض المشاركات'}
          dir="rtl"
        >
          <header className="messages-gallery-header">
            <div className="messages-gallery-header-actions">
              <button
                type="button"
                aria-label={galleryPreview ? 'العودة إلى المعرض' : 'إغلاق المعرض'}
                onClick={() => galleryPreview ? setGalleryPreview(null) : closeConversationGallery()}
              >
                <X size={23} />
              </button>
              {galleryPreview && (
                <>
                  <button type="button" aria-label="إعادة إرسال العنصر" onClick={() => {
                    setForwardRecipientId('');
                    setGalleryForwardOpen(true);
                  }}>
                    <Send size={19} />
                  </button>
                  <button type="button" aria-label="الانتقال إلى الرسالة الأصلية" onClick={jumpToGalleryMessage}>
                    <span className="messages-gallery-jump-icon"><Eye /><ArrowRight /></span>
                  </button>
                </>
              )}
            </div>
            <h1>{galleryPreview ? galleryPreview.kind === 'media' ? 'معاينة الوسائط' : 'معاينة المشاركة' : galleryView === 'media' ? 'عرض الوسائط' : 'عرض المشاركات'}</h1>
          </header>
          {galleryPreview ? (
            <div className="messages-gallery-preview-scroll">
              {galleryPreview.kind === 'media' ? (
                <figure className="messages-gallery-preview-media">
                  {isVideoMediaUrl(galleryPreview.url) ? (
                    <SignedVideo src={galleryPreview.url} controls playsInline preload="metadata" aria-label="معاينة فيديو مشترك" />
                  ) : (
                    <SignedImage src={galleryPreview.url} alt="معاينة صورة مشتركة" />
                  )}
                  {galleryPreview.caption && <figcaption>{galleryPreview.caption}</figcaption>}
                </figure>
              ) : (
                <SharedPostPreview postId={galleryPreview.postId} content={galleryPreview.content} variant="preview" />
              )}
            </div>
          ) : (
            <div className="messages-gallery-scroll">
              {galleryView === 'media' ? (
                mediaGalleryItems.length === 0 ? (
                  <EmptyState className="py-10" />
                ) : (
                  <div className="messages-gallery-grid">
                    {mediaGalleryItems.map(({ message, url, index, caption }) => (
                      <button
                        type="button"
                        key={`${message.id}-${index}`}
                        className="messages-gallery-media-tile"
                        aria-label={isVideoMediaUrl(url) ? 'معاينة فيديو مشترك' : 'معاينة صورة مشتركة'}
                        onClick={() => setGalleryPreview({ kind: 'media', messageId: message.id, url, caption })}
                      >
                        {isVideoMediaUrl(url) ? (
                          <>
                            <SignedVideo src={url} muted playsInline preload="metadata" aria-hidden="true" />
                            <span className="messages-gallery-video-badge"><Play size={13} fill="currentColor" /></span>
                          </>
                        ) : (
                          <SignedImage src={url} alt="صورة مشتركة في المحادثة" loading="lazy" />
                        )}
                      </button>
                    ))}
                  </div>
                )
              ) : sharedMessages.length === 0 ? (
                <EmptyState className="py-10" />
              ) : (
                <div className="messages-gallery-grid">
                  {sharedMessages.map(message => {
                    const postId = message.post_id || message.content.match(/^\[post:(\S+)\]/)?.[1] || '';
                    return (
                      <SharedPostPreview
                        key={message.id}
                        postId={postId}
                        content={message.content}
                        variant="gallery"
                        onPreview={() => setGalleryPreview({ kind: 'post', messageId: message.id, postId, content: message.content })}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {galleryForwardOpen && galleryPreview && (
            <div
              className="messages-gallery-forward-backdrop"
              role="presentation"
              onClick={() => {
                if (forwardBusy) return;
                setGalleryForwardOpen(false);
                setForwardRecipientId('');
              }}
            >
              <section
                className="messages-gallery-forward-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="messages-gallery-forward-title"
                onClick={event => event.stopPropagation()}
              >
                <header>
                  <h2 id="messages-gallery-forward-title">إعادة إرسال العنصر</h2>
                  <button type="button" aria-label="إغلاق" disabled={forwardBusy} onClick={() => {
                    setGalleryForwardOpen(false);
                    setForwardRecipientId('');
                  }}>
                    <X size={20} />
                  </button>
                </header>
                <div className="messages-gallery-forward-list">
                  {forwardableConversations.length === 0 ? (
                    <EmptyState className="py-6" />
                  ) : forwardableConversations.map(conversation => (
                    <button
                      type="button"
                      key={conversation.profile.id}
                      className={forwardRecipientId === conversation.profile.id ? 'is-selected' : ''}
                      aria-pressed={forwardRecipientId === conversation.profile.id}
                      onClick={() => setForwardRecipientId(conversation.profile.id)}
                      data-name-row="true"
                    >
                      <Avatar profile={conversation.profile} />
                      <span
                        className={`${(conversation.profile as { is_verified?: boolean }).is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0 flex-1`}
                        data-name-row="true"
                      >
                        <FitSingleLineName
                          text={displayName(conversation.profile)}
                          className={`min-w-0 max-w-full${(conversation.profile as { is_verified?: boolean }).is_verified === true ? ' user-identity-name' : ''}`}
                          contentClassName="text-right"
                          keepBadgeInline={(conversation.profile as { is_verified?: boolean }).is_verified === true}
                        >
                          {displayName(conversation.profile)}
                        </FitSingleLineName>
                        {(conversation.profile as { is_verified?: boolean }).is_verified === true ? (
                          <span className="user-identity-badge">
                            <VerifiedBadge />
                          </span>
                        ) : null}
                      </span>
                      {forwardRecipientId === conversation.profile.id && <Check size={18} />}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="messages-gallery-forward-submit"
                  disabled={!forwardRecipientId || forwardBusy}
                  onClick={() => { void forwardGalleryPreview(); }}
                >
                  {forwardBusy ? 'جارٍ الإرسال...' : 'إرسال'}
                </button>
              </section>
            </div>
          )}
        </section>,
        document.body,
      )}

      {messageAction && createPortal(
        <div
          className="messages-message-action-backdrop"
          role="presentation"
          onClick={event => {
            if (Date.now() - messageActionOpenedAtRef.current < 500) {
              event.preventDefault();
              return;
            }
            setMessageAction(null);
          }}
        >
          <div
            className="messages-message-action-focus"
            aria-hidden="true"
            style={{
              top: messageAction.rect.top,
              left: messageAction.rect.left,
              width: messageAction.rect.width,
              height: messageAction.rect.height,
            }}
            dangerouslySetInnerHTML={{ __html: messageAction.rowMarkup }}
          />
          <div
            className="messages-message-action-reactions"
            role="toolbar"
            aria-label="تفاعلات سريعة"
            style={{ top: messageAction.reactionsTop, left: messageAction.reactionsLeft }}
            onClick={event => event.stopPropagation()}
          >
            {['❤️', '😂', '😮', '😢', '😡', '👍'].map(emoji => (
              <button
                key={emoji}
                type="button"
                aria-label={`تفاعل ${emoji}`}
                onClick={() => {
                  setMessageAction(null);
                  void toggleMessageReaction(messageAction.message, emoji);
                }}
              >
                <EmojiText text={emoji} />
              </button>
            ))}
            <button
              type="button"
              aria-label="فتح منتقي الإيموجي الكامل"
              onClick={() => {
                setEmojiTargetMessage(messageAction.message);
                setMessageAction(null);
                openEmojiPicker();
              }}
            >
              <Plus size={20} />
            </button>
          </div>
          <section
            className="messages-message-action-menu"
            role="menu"
            aria-label={messageAction.mode === 'delete' ? 'خيارات حذف الرسالة' : 'إجراءات الرسالة'}
            style={{ top: messageAction.menuTop, left: messageAction.menuLeft }}
            onClick={event => event.stopPropagation()}
          >
            {messageAction.mode === 'actions' ? (
              <>
                {messageAction.message.sender_id === currentUserId && isEditableTextMessage(messageAction.message) && (
                  <button type="button" role="menuitem" onClick={() => {
                    const selectedMessage = messageAction.message;
                    setMessageAction(null);
                    setReplyMessage(null);
                    setEditingMessage(selectedMessage);
                    setText(selectedMessage.content);
                    closeEmojiPicker();
                    window.requestAnimationFrame(() => messageInputRef.current?.focus());
                  }}>
                    <Pencil size={18} />
                    <span>تعديل</span>
                  </button>
                )}
                <button type="button" role="menuitem" onClick={() => {
                  const selectedMessage = messageAction.message;
                  setMessageAction(null);
                  if (editingMessage) {
                    setEditingMessage(null);
                    setText('');
                  }
                  setReplyMessage(selectedMessage);
                  window.requestAnimationFrame(() => messageInputRef.current?.focus());
                }}>
                  <Reply size={18} />
                  <span>رد</span>
                </button>
                <button type="button" role="menuitem" onClick={() => void copyMessage(messageAction.message)}>
                  <Copy size={18} />
                  <span>نسخ</span>
                </button>
                <button type="button" role="menuitem" disabled={messageModerationBusy || messageAction.message.sender_id === currentUserId} title={messageAction.message.sender_id === currentUserId ? 'يمكن الإبلاغ عن رسائل الطرف الآخر فقط' : undefined} onClick={() => void reportMessage(messageAction.message)}>
                  <Flag size={18} />
                  <span>إبلاغ</span>
                </button>
                <button type="button" role="menuitem" className="is-destructive" onClick={() => setMessageAction(current => current ? { ...current, mode: 'delete' } : current)}>
                  <Trash2 size={18} />
                  <span>حذف</span>
                </button>
              </>
            ) : (
              <>
                <div className="messages-message-action-title">حذف الرسالة</div>
                <button type="button" role="menuitem" disabled={messageDeleteBusy} onClick={() => void deleteMessage(false)}>
                  <Trash2 size={17} />
                  <span>الحذف لدي</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="is-destructive"
                  disabled={messageDeleteBusy || messageAction.message.sender_id !== currentUserId}
                  title={messageAction.message.sender_id !== currentUserId ? 'يمكن لمرسل الرسالة فقط حذفها لدى الجميع' : undefined}
                  onClick={() => void deleteMessage(true)}
                >
                  <Trash2 size={17} />
                  <span>الحذف لدى الجميع</span>
                </button>
                <button type="button" role="menuitem" className="messages-message-action-cancel" disabled={messageDeleteBusy} onClick={() => setMessageAction(current => current ? { ...current, mode: 'actions' } : current)}>
                  <span>رجوع</span>
                </button>
              </>
            )}
          </section>
        </div>,
        document.body,
      )}

      {conversationContext && createPortal(
        <div className="messages-context-backdrop" role="presentation" onClick={() => setConversationContext(null)}>
          <div
            className="messages-chat-item messages-context-focus"
            style={{
              top: conversationContext.rect.top,
              left: conversationContext.rect.left,
              width: conversationContext.rect.width,
              height: conversationContext.rect.height,
            }}
            aria-hidden="true"
          >
            <span className="messages-avatar-wrap">
              <span className="messages-avatar-inner"><Avatar profile={conversationContext.conversation.profile} large /></span>
            </span>
            <span className="messages-chat-copy">
              <span className="messages-chat-name">
                <span
                  className={`${(conversationContext.conversation.profile as { is_verified?: boolean }).is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0 flex-1`}
                  data-name-row="true"
                >
                  <FitSingleLineName
                    text={displayName(conversationContext.conversation.profile)}
                    className={`min-w-0 max-w-full${(conversationContext.conversation.profile as { is_verified?: boolean }).is_verified === true ? ' user-identity-name' : ''}`}
                    contentClassName="text-right"
                    keepBadgeInline={(conversationContext.conversation.profile as { is_verified?: boolean }).is_verified === true}
                  >
                    {displayName(conversationContext.conversation.profile)}
                  </FitSingleLineName>
                  {(conversationContext.conversation.profile as { is_verified?: boolean }).is_verified === true ? (
                    <span className="user-identity-badge">
                      <VerifiedBadge />
                    </span>
                  ) : null}
                </span>
              </span>
              <span className="messages-chat-preview">{messagePreview(conversationContext.conversation.lastMessage, currentUserId)}</span>
            </span>
          </div>
          <section
            className="messages-context-menu"
            role="menu"
            aria-label={`إجراءات محادثة ${displayName(conversationContext.conversation.profile)}`}
            style={{ top: conversationContext.menuTop, right: conversationContext.menuRight }}
            onClick={event => event.stopPropagation()}
          >
            <button type="button" role="menuitem" onClick={() => void handleConversationAction('pin', conversationContext.conversation)}>
              <Pin size={18} />
              <span>{conversationPreferences.pinnedIds.includes(conversationContext.conversation.profile.id) ? 'إلغاء التثبيت' : 'تثبيت'}</span>
            </button>
            <button type="button" role="menuitem" onClick={() => void handleConversationAction('archive', conversationContext.conversation)}>
              <Archive size={18} />
              <span>{conversationPreferences.archivedIds.includes(conversationContext.conversation.profile.id) ? 'إلغاء الأرشفة' : 'أرشفة'}</span>
            </button>
            <button type="button" role="menuitem" onClick={() => void handleConversationAction('mute', conversationContext.conversation)}>
              <BellOff size={18} />
              <span>{mutedContactIds.has(conversationContext.conversation.profile.id) ? 'إلغاء الكتم' : 'كتم'}</span>
            </button>
            <button type="button" role="menuitem" disabled={moderationBusy} onClick={() => void handleConversationAction('block', conversationContext.conversation)}>
              <Ban size={18} />
              <span>حظر</span>
            </button>
            <button type="button" role="menuitem" disabled={moderationBusy} onClick={() => void handleConversationAction('report', conversationContext.conversation)}>
              <Flag size={18} />
              <span>إبلاغ</span>
            </button>
            <button type="button" role="menuitem" className="is-destructive" onClick={() => void handleConversationAction('delete', conversationContext.conversation)}>
              <Trash2 size={18} />
              <span>حذف</span>
            </button>
          </section>
        </div>,
        document.body,
      )}

      {deleteTarget && createPortal(
        <div className="messages-delete-backdrop" role="presentation" onClick={() => { if (!deleteBusy) setDeleteTarget(null); }}>
          <section
            className="messages-delete-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="messages-delete-title"
            aria-describedby="messages-delete-description"
            onClick={event => event.stopPropagation()}
          >
            <h2 id="messages-delete-title">حذف المحادثة؟</h2>
            <div id="messages-delete-description" className="messages-delete-description" data-name-row="true">
              <span>اختر طريقة حذف محادثتك مع</span>
              <span
                className={`${(deleteTarget.profile as { is_verified?: boolean }).is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                data-name-row="true"
              >
                <FitSingleLineName
                  text={displayName(deleteTarget.profile)}
                  className={`min-w-0 max-w-full${(deleteTarget.profile as { is_verified?: boolean }).is_verified === true ? ' user-identity-name' : ''}`}
                  contentClassName="text-right text-[13px] font-semibold text-[var(--messages-primary)]"
                  keepBadgeInline={(deleteTarget.profile as { is_verified?: boolean }).is_verified === true}
                >
                  {displayName(deleteTarget.profile)}
                </FitSingleLineName>
                {(deleteTarget.profile as { is_verified?: boolean }).is_verified === true ? (
                  <span className="user-identity-badge">
                    <VerifiedBadge />
                  </span>
                ) : null}
              </span>
              <span>.</span>
            </div>
            <button type="button" disabled={deleteBusy} onClick={() => void deleteConversation(false)}>حذف لدي</button>
            <button type="button" className="is-destructive" disabled={deleteBusy} onClick={() => void deleteConversation(true)}>حذف لدى الجميع</button>
            <small>الحذف لدى الجميع يزيل كل رسائل هذه المحادثة للطرفين.</small>
            <button type="button" className="messages-delete-cancel" disabled={deleteBusy} onClick={() => setDeleteTarget(null)}>إلغاء</button>
          </section>
        </div>,
        document.body,
      )}

      {newMessageOpen && (
        <div className="messages-modal-backdrop" role="presentation" onClick={() => setNewMessageOpen(false)}>
          <section className="messages-new-modal" role="dialog" aria-modal="true" aria-labelledby="messages-new-title" onClick={event => event.stopPropagation()}>
            <header className="messages-modal-header">
              <h2 id="messages-new-title">رسالة جديدة</h2>
              <button type="button" aria-label="إغلاق" onClick={() => setNewMessageOpen(false)}><X size={20} /></button>
            </header>
            <div className="messages-modal-search">
              <label htmlFor="messages-new-search">إلى:</label>
              <input
                id="messages-new-search"
                value={newMessageSearch}
                onChange={event => setNewMessageSearch(event.target.value)}
                placeholder="ابحث عن حساب"
                autoFocus
              />
            </div>
            <div className="messages-new-results">
              {newMessageLoading && <MessagesSkeleton count={5} />}
              {newMessageError && !newMessageLoading && <div className="messages-list-status" role="alert">{newMessageError}</div>}
              {!newMessageLoading && !newMessageError && newMessageProfiles.map(person => {
                const openConversation = () => {
                  setNewMessageOpen(false);
                  setLocation(`/messages/${encodeURIComponent(person.id)}`);
                };
                return (
                <div
                  key={person.id}
                  onClick={openConversation}
                  className="messages-new-person relative"
                >
                  <button
                    type="button"
                    aria-label={`مراسلة ${displayName(person)}`}
                    className="absolute inset-0 z-0 cursor-pointer rounded-lg"
                  />
                  <div className="pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-3">
                    <Avatar profile={person} large />
                    <UserIdentity
                      userId={person.id}
                      name={displayName(person)}
                      username={person.username}
                      verified={(person as { is_verified?: boolean }).is_verified === true}
                      className="min-w-0 flex-1"
                      nameClassName="text-sm font-semibold text-white"
                      usernameClassName="text-xs text-[#a8a8a8]"
                    />
                  </div>
                </div>
                );
              })}
              {!newMessageLoading && !newMessageError && newMessageProfiles.length === 0 && (
                <EmptyState className="py-6" />
              )}
            </div>
          </section>
        </div>
      )}
      {globalMenuOpen && createPortal(
        <div className="messages-global-menu-backdrop" role="presentation" onClick={() => setGlobalMenuOpen(false)}>
          <section
            className="messages-global-menu"
            role="dialog"
            aria-modal="true"
            aria-labelledby="messages-global-menu-title"
            dir="rtl"
            onClick={event => event.stopPropagation()}
          >
            <header>
              <h2 id="messages-global-menu-title">خيارات الرسائل</h2>
              <button type="button" aria-label="إغلاق" onClick={() => setGlobalMenuOpen(false)}><X size={20} /></button>
            </header>
            <div className="messages-global-menu-options">
              <button type="button" onClick={openBroadcastMessage}>
                <Send size={20} />
                <span>رسالة جماعية</span>
                <ArrowLeft size={17} />
              </button>
              <button type="button" onClick={() => { setGlobalMenuOpen(false); setGlobalTimerOpen(true); }}>
                <Clock size={20} />
                <span>مؤقت المحادثات</span>
                <ArrowLeft size={17} />
              </button>
              <button type="button" onClick={() => { setGlobalMenuOpen(false); setArchivedOpen(true); }}>
                <Archive size={20} />
                <span>المحادثات المؤرشفة</span>
                {archivedCount > 0 && <span className="messages-global-menu-count">{archivedCount}</span>}
                <ArrowLeft size={17} />
              </button>
            </div>
          </section>
        </div>,
        document.body,
      )}

      {broadcastOpen && createPortal(
        <div
          className="messages-fullscreen-overlay messages-broadcast-overlay"
          role="presentation"
          onClick={() => { if (!broadcastSending) setBroadcastOpen(false); }}
        >
          <section
            className="messages-fullscreen-panel messages-broadcast-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="messages-broadcast-title"
            dir="rtl"
            onClick={event => event.stopPropagation()}
          >
            <header className="messages-fullscreen-header">
              <h1 id="messages-broadcast-title">رسالة جماعية</h1>
              <button type="button" aria-label="إغلاق" disabled={broadcastSending} onClick={() => setBroadcastOpen(false)}><X size={22} /></button>
            </header>
            <div className="messages-broadcast-select-all">
              <label>
                <input
                  type="checkbox"
                  checked={mutualFollowers.length > 0 && mutualFollowers.every(person => broadcastSelectedIds.has(person.id))}
                  disabled={mutualFollowersLoading || mutualFollowers.length === 0 || broadcastSending}
                  onChange={event => setBroadcastSelectedIds(event.currentTarget.checked
                    ? new Set(mutualFollowers.map(person => person.id))
                    : new Set())}
                />
                <span>تحديد الكل</span>
              </label>
              <span>{broadcastSelectedIds.size} محدد</span>
            </div>
            <div className="messages-broadcast-list">
              {mutualFollowersLoading && <MessagesSkeleton count={5} />}
              {!mutualFollowersLoading && mutualFollowers.length === 0 && (
                <div className="messages-list-empty"><EmptyState className="py-6" /></div>
              )}
              {!mutualFollowersLoading && mutualFollowers.map(person => {
                const toggleBroadcastPerson = () => {
                  if (broadcastSending) return;
                  setBroadcastSelectedIds(current => {
                    const next = new Set(current);
                    if (next.has(person.id)) next.delete(person.id);
                    else next.add(person.id);
                    return next;
                  });
                };
                return (
                <div
                  key={person.id}
                  onClick={toggleBroadcastPerson}
                  className="messages-broadcast-person relative"
                >
                  <input
                    type="checkbox"
                    aria-label={`تحديد ${displayName(person)}`}
                    checked={broadcastSelectedIds.has(person.id)}
                    disabled={broadcastSending}
                    onClick={event => event.stopPropagation()}
                    onChange={event => {
                      const checked = event.currentTarget.checked;
                      setBroadcastSelectedIds(current => {
                        const next = new Set(current);
                        if (checked) next.add(person.id);
                        else next.delete(person.id);
                        return next;
                      });
                    }}
                  />
                  <Avatar profile={person} large />
                  <UserIdentity
                    userId={person.id}
                    name={displayName(person)}
                    username={person.username}
                    verified={(person as { is_verified?: boolean }).is_verified === true}
                    className="min-w-0 flex-1"
                    nameClassName="text-sm font-semibold text-white"
                    usernameClassName="text-xs text-[#a8a8a8]"
                  />
                </div>
                );
              })}
            </div>
            <form className="messages-broadcast-composer" onSubmit={event => { event.preventDefault(); void sendBroadcastMessage(); }}>
              <textarea
                value={broadcastText}
                maxLength={4000}
                placeholder="اكتب رسالتك..."
                aria-label="نص الرسالة الجماعية"
                disabled={broadcastSending}
                onChange={event => setBroadcastText(event.target.value)}
              />
              <button
                type="submit"
                disabled={broadcastSending || mutualFollowersLoading || !broadcastText.trim() || broadcastSelectedIds.size === 0}
                aria-label="إرسال الرسالة الجماعية"
              >
                <Send size={20} />
                <span>{broadcastSending ? 'جارٍ الإرسال...' : 'إرسال'}</span>
              </button>
            </form>
          </section>
        </div>,
        document.body,
      )}

      {globalTimerOpen && createPortal(
        <div className="messages-fullscreen-overlay messages-timer-overlay" role="presentation" onClick={() => setGlobalTimerOpen(false)}>
          <section
            className="messages-fullscreen-panel messages-global-timer-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="messages-global-timer-title"
            dir="rtl"
            onClick={event => event.stopPropagation()}
          >
            <header className="messages-fullscreen-header">
              <h1 id="messages-global-timer-title">مؤقت المحادثات</h1>
              <button type="button" aria-label="إغلاق" onClick={() => setGlobalTimerOpen(false)}><X size={22} /></button>
            </header>
            <div className="messages-global-timer-content">
              <p>اختر مدة حذف الرسائل الجديدة تلقائياً في جميع محادثاتك.</p>
              {globalExpirationLoading ? <ListSkeleton count={3} /> : GLOBAL_MESSAGE_EXPIRATION_OPTIONS.map(option => (
                <button
                  key={option.seconds ?? 'off'}
                  type="button"
                  className={globalExpirationSeconds === option.seconds ? 'is-selected' : ''}
                  disabled={globalExpirationSaving}
                  onClick={() => { void updateGlobalMessageExpiration(option.seconds); }}
                >
                  <span>{option.label}</span>
                  {globalExpirationSeconds === option.seconds && <Check size={19} />}
                </button>
              ))}
              <small>يسري الاختيار على الرسائل الجديدة في جميع المحادثات.</small>
            </div>
          </section>
        </div>,
        document.body,
      )}

      {archivedOpen && createPortal(
        <div className="messages-fullscreen-overlay messages-archive-overlay" role="presentation" onClick={() => setArchivedOpen(false)}>
          <section
            className="messages-fullscreen-panel messages-archive-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="messages-archive-title"
            dir="rtl"
            onClick={event => event.stopPropagation()}
          >
            <header className="messages-fullscreen-header">
              <h1 id="messages-archive-title">المحادثات المؤرشفة</h1>
              <button type="button" aria-label="إغلاق" onClick={() => setArchivedOpen(false)}><X size={22} /></button>
            </header>
            <p className="messages-archive-note">تبقى المحادثات هنا بهدوء حتى عند وصول رسائل جديدة.</p>
            <div className="messages-archive-list">
              {archivedConversations.length === 0 ? (
                <div className="messages-list-empty"><EmptyState className="py-6" /></div>
              ) : archivedConversations.map(conversation => (
                <div className="messages-archive-item" key={conversation.profile.id}>
                  <Link
                    href={`/messages/${encodeURIComponent(conversation.profile.id)}`}
                    className="messages-archive-person"
                    onClick={() => { setArchivedOpen(false); markConversationRead(conversation.profile.id); }}
                    data-name-row="true"
                  >
                    <Avatar profile={conversation.profile} large />
                    <span className="messages-archive-copy">
                      <span
                        className={`${(conversation.profile as { is_verified?: boolean }).is_verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                        data-name-row="true"
                      >
                        <FitSingleLineName
                          text={displayName(conversation.profile)}
                          className={`min-w-0 max-w-full${(conversation.profile as { is_verified?: boolean }).is_verified === true ? ' user-identity-name' : ''}`}
                          contentClassName="text-right text-[14px] font-bold"
                          keepBadgeInline={(conversation.profile as { is_verified?: boolean }).is_verified === true}
                        >
                          {displayName(conversation.profile)}
                        </FitSingleLineName>
                        {(conversation.profile as { is_verified?: boolean }).is_verified === true ? (
                          <span className="user-identity-badge">
                            <VerifiedBadge />
                          </span>
                        ) : null}
                      </span>
                      <span className="messages-archive-preview">{messagePreview(conversation.lastMessage, currentUserId)}</span>
                    </span>
                    <time>{conversation.lastMessage ? formatConversationTime(conversation.lastMessage.created_at) : ''}</time>
                  </Link>
                  <button
                    type="button"
                    className="messages-archive-restore"
                    aria-label={`إلغاء أرشفة ${displayName(conversation.profile)}`}
                    title="إلغاء الأرشفة"
                    onClick={() => {
                      setConversationPreference('archivedIds', conversation.profile.id, false);
                      toast.success('تم إلغاء أرشفة المحادثة');
                    }}
                  >
                    <Archive size={17} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>,
        document.body,
      )}

      {/* واجهة تشخيص مؤقتة: تُعرض فقط عند تفعيل ?aaniDiagnostic — لا تظهر للمستخدمين العاديين. */}
      <MessagesDiagnosticUI diagnosticMode={diagnosticMode} />

    </section>
  );
}
