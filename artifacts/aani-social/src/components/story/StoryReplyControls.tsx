import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Eye, Loader2, Repeat2, Send } from 'lucide-react';

import type { StoryViewerProps } from './types';

type FloatingHeart = {
  id: number;
  left: number;
  top: number;
  dx: number;
  rot: number;
  size: number;
  delay: number;
};

type StoryReplyControlsProps = Pick<
  StoryViewerProps,
  | 'currentStory'
  | 'showUI'
  | 'isStoryOwner'
  | 'isArchivedStory'
  | 'replyKeyboardInset'
  | 'replyText'
  | 'isSendingReply'
  | 'isLiked'
  | 'isLikeSaving'
  | 'onOpenStoryViews'
  | 'onReshareArchivedStory'
  | 'onSendReply'
  | 'onReplyTextChange'
  | 'onReplyFocusChange'
  | 'onToggleLike'
>;

export default function StoryReplyControls({
  currentStory,
  showUI,
  isStoryOwner,
  isArchivedStory,
  replyKeyboardInset,
  replyText,
  isSendingReply,
  isLiked,
  isLikeSaving,
  onOpenStoryViews,
  onReshareArchivedStory,
  onSendReply,
  onReplyTextChange,
  onReplyFocusChange,
  onToggleLike,
}: StoryReplyControlsProps) {
  const replyInputRef = useRef<HTMLInputElement | null>(null);
  const likeButtonRef = useRef<HTMLButtonElement | null>(null);
  const pendingLikeRef = useRef(false);
  const heartTimersRef = useRef<Set<number>>(new Set());
  const [floatingHearts, setFloatingHearts] = useState<FloatingHeart[]>([]);
  const [likePulseKey, setLikePulseKey] = useState(0);

  const sendReplyOnce = () => {
    replyInputRef.current?.blur();
    onReplyFocusChange(false);
    onSendReply();
  };

  const spawnFloatingHearts = () => {
    const rect = likeButtonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const originX = rect.left + rect.width / 2;
    const originY = rect.top + rect.height / 2;
    const batch = Array.from({ length: 6 }, (_, index) => {
      const size = 14 + Math.random() * 14;
      return {
        id: Date.now() + index,
        left: originX - size / 2,
        top: originY - size / 2,
        dx: (Math.random() - 0.5) * 70,
        rot: (Math.random() - 0.5) * 45,
        size,
        delay: index * 0.06,
      };
    });
    setFloatingHearts(previous => [...previous, ...batch]);
    const timer = window.setTimeout(() => {
      const ids = new Set(batch.map(heart => heart.id));
      setFloatingHearts(previous => previous.filter(heart => !ids.has(heart.id)));
      heartTimersRef.current.delete(timer);
    }, 1250);
    heartTimersRef.current.add(timer);
  };

  useEffect(() => {
    if (isLiked && pendingLikeRef.current) {
      pendingLikeRef.current = false;
      setLikePulseKey(key => key + 1);
      spawnFloatingHearts();
    } else if (!isLiked && !isLikeSaving) {
      pendingLikeRef.current = false;
    }
  }, [isLiked, isLikeSaving]);

  useEffect(() => {
    pendingLikeRef.current = false;
  }, [currentStory.id]);

  useEffect(() => () => {
    heartTimersRef.current.forEach(timer => window.clearTimeout(timer));
    heartTimersRef.current.clear();
  }, []);

  const hasReplyText = replyText.trim().length > 0;

  return (
    <>
      {isStoryOwner && <div className="absolute inset-x-0 bottom-0 z-[25] h-24" aria-hidden="true" />}

      {showUI && isStoryOwner && isArchivedStory && (
        <button
          type="button"
          onClick={event => {
            event.stopPropagation();
            onReshareArchivedStory();
          }}
          aria-label="إعادة نشر القصة"
          className="absolute right-4 z-30 flex h-10 items-center gap-2 rounded-full border border-white/25 bg-black/55 px-3 text-[11px] font-semibold text-white shadow-lg backdrop-blur-md"
          style={{ bottom: 'calc(0.65rem + env(safe-area-inset-bottom))' }}
        >
          <Repeat2 size={15} /> إعادة نشر
        </button>
      )}

      {showUI && isStoryOwner && (
        <button
          type="button"
          onClick={() => onOpenStoryViews()}
          aria-label="عرض مشاهدات الستوري"
          title="عرض المشاهدات"
          className="absolute left-1/2 z-30 flex h-10 w-10 -translate-x-1/2 items-center justify-center text-white drop-shadow-[0_1px_5px_rgba(0,0,0,0.9)]"
          style={{ bottom: 'calc(0.65rem + env(safe-area-inset-bottom))' }}
        >
          <Eye size={23} />
        </button>
      )}

      {showUI && !isStoryOwner && (
        <>
          <style>{`
            @keyframes storyHeartPop {
              0% { transform: scale(1); }
              50% { transform: scale(1.22); }
              100% { transform: scale(1); }
            }
            .story-heart-pop { animation: storyHeartPop 360ms ease; }
            @keyframes storyFloatUpHeart {
              0% { opacity: 1; transform: translate(0, 0) scale(0.6) rotate(0deg); }
              50% { opacity: 0.9; transform: translate(var(--dx), -65px) scale(1.15) rotate(var(--rot)); }
              100% { opacity: 0; transform: translate(calc(var(--dx) * 1.4), -135px) scale(0.8) rotate(calc(var(--rot) * 1.3)); }
            }
            .floating-heart { position: fixed; pointer-events: none; z-index: 9999; animation: storyFloatUpHeart 1.1s ease-out forwards; }
          `}</style>
          <div
            dir="rtl"
            className="absolute inset-x-0 bottom-0 z-30 flex w-full items-center gap-3 bg-transparent px-3 py-2"
            style={{ paddingBottom: `calc(0.75rem + env(safe-area-inset-bottom) + ${replyKeyboardInset}px)` }}
            onClick={event => event.stopPropagation()}
          >
            <button
              ref={likeButtonRef}
              type="button"
              onClick={() => {
                if (!isLiked) pendingLikeRef.current = true;
                onToggleLike();
              }}
              disabled={isLikeSaving}
              aria-label={isLiked ? 'إلغاء الإعجاب بالستوري' : 'الإعجاب بالستوري'}
              aria-pressed={isLiked}
              className="relative flex shrink-0 select-none items-center justify-center border-0 bg-transparent p-1 outline-none transition-transform duration-200 active:scale-75 disabled:opacity-50"
            >
              {isLikeSaving ? (
                <Loader2 size={24} className="animate-spin text-white" />
              ) : (
                <svg
                  key={likePulseKey}
                  className={`h-7 w-7 transition-all duration-300 ${likePulseKey > 0 ? 'story-heart-pop' : ''}`}
                  viewBox="0 0 24 24"
                  fill={isLiked ? '#ff3040' : 'none'}
                  stroke={isLiked ? '#ff3040' : 'white'}
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                </svg>
              )}
            </button>

            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-white/[0.45] bg-black/20 px-3 py-1.5 backdrop-blur-md transition-colors duration-200 focus-within:border-white/80">
              <button
                type="button"
                onClick={sendReplyOnce}
                disabled={!hasReplyText || isSendingReply}
                aria-label="إرسال الرد"
                className={`flex h-7 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 active:scale-90 disabled:opacity-50 ${
                  hasReplyText ? 'bg-white text-black shadow-sm' : 'bg-transparent text-white'
                }`}
              >
                {isSendingReply ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Send size={18} strokeWidth={2} fill={hasReplyText ? 'currentColor' : 'none'} />
                )}
              </button>
              <input
                key={currentStory.id}
                ref={replyInputRef}
                type="text"
                placeholder="رد على الستوري..."
                aria-label="اكتب رداً على الستوري"
                maxLength={3900}
                value={replyText}
                disabled={isSendingReply}
                onFocus={() => onReplyFocusChange(true)}
                onBlur={() => onReplyFocusChange(false)}
                onChange={event => onReplyTextChange(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    sendReplyOnce();
                  }
                }}
                className="min-w-0 flex-1 border-0 bg-transparent py-1 text-right text-sm text-white outline-none placeholder-white/70 disabled:opacity-60"
              />
            </div>
          </div>

          {floatingHearts.length > 0 && (
            <div className="pointer-events-none fixed inset-0 z-[9999]" aria-hidden="true">
              {floatingHearts.map(heart => (
                <span
                  key={heart.id}
                  className="floating-heart"
                  style={{
                    left: heart.left,
                    top: heart.top,
                    '--dx': `${heart.dx}px`,
                    '--rot': `${heart.rot}deg`,
                    animationDelay: `${heart.delay}s`,
                  } as CSSProperties}
                >
                  <svg width={heart.size} height={heart.size} viewBox="0 0 24 24" fill="#ff3040">
                    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                  </svg>
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
