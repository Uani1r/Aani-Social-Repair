import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';

import FeedPostCard from '../components/FeedPostCard';
import AdFrame from '@/components/ads/AdFrame';
import { FeedSkeleton } from '@/components/Skeletons';
import EmptyState from '@/components/EmptyState';
import { fetchAdsSettings, planAdSlots } from '@/lib/ads';
import type { AdsSettings } from '@/lib/ads/types';
import { firstMediaUrlOfPost, preloadMediaList } from '@/lib/mediaPreload';
import { isHorizontalGestureArea } from '@/lib/appShared';
import { usePosts } from '@/hooks/usePosts';
import { getPendingPosts, removePendingPost, retryPendingPost, subscribePendingPosts, type PendingPost } from '@/lib/pendingPosts';
import { getPostDestination } from '@/lib/types';

const savedFeedScrollPositions = new Map<string, number>();

/**
 * يحفظ الموضع في الذاكرة دائماً. الكتابة إلى sessionStorage اختيارية لأنها
 * متزامنة؛ أثناء التمرير تُحدَّث الذاكرة وحدها، والكتابة تحدث عند مغادرة الصفحة.
 */
const saveFeedScrollPosition = (userId: string, scrollTop: number, persist = true) => {
  savedFeedScrollPositions.set(userId, scrollTop);
  if (!persist) return;
  try {
    window.sessionStorage.setItem(`aani:feed-scroll:${userId}`, String(scrollTop));
  } catch {
    // Keep the in-memory position when session storage is unavailable.
  }
};

const getSavedFeedScrollPosition = (userId: string) => {
  const inMemoryPosition = savedFeedScrollPositions.get(userId) || 0;
  try {
    return Number(window.sessionStorage.getItem(`aani:feed-scroll:${userId}`)) || inMemoryPosition;
  } catch {
    return inMemoryPosition;
  }
};

const getPageScrollTop = () => Math.max(
  0,
  window.scrollY || 0,
  document.documentElement.scrollTop || 0,
  document.body.scrollTop || 0,
);

const hasOpenFeedDialog = () => Boolean(document.querySelector(
  '[role="dialog"]:not([aria-hidden="true"]):not([aria-modal="false"]):not([data-state="closed"])',
));

interface FeedPageProps {
  userId: string;
  onOpenComments: (postId: string) => void;
}

export default function FeedPage({
  userId,
  onOpenComments,
}: FeedPageProps) {
  const { posts, loading, refresh, error } = usePosts('feed', undefined, userId);
  // التحديث اليدوي الصريح (زر التحديث أو السحب للتحديث) يستدعي refresh(false,
  // 'initial') فتطبَّق الدفعة الجديدة مباشرةً في الرئيسية. أحداث Realtime من جدول
  // reposts لم تعد تستدعي refresh أصلاً (انظر lib/interactions/realtime.ts).
  const [pendingPosts, setPendingPosts] = useState<PendingPost[]>(getPendingPosts);
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const pullGestureRef = useRef<{ x: number; y: number; lastX: number; lastY: number; pathLength: number } | null>(null);
  const refreshingRef = useRef(false);
  const feedMountedRef = useRef(false);
  const refreshIndicatorTimerRef = useRef<number | null>(null);
  const initialScrollTopRef = useRef(getSavedFeedScrollPosition(userId));
  const loadingRef = useRef(loading);
  loadingRef.current = loading;

  useEffect(() => subscribePendingPosts(() => setPendingPosts(getPendingPosts())), []);

  useEffect(() => {
    const saveScrollPosition = () => {
      if (!loadingRef.current && !hasOpenFeedDialog()) {
        saveFeedScrollPosition(userId, getPageScrollTop());
      }
    };
    // أثناء التمرير: الذاكرة فقط (بلا كتابة تخزين متزامنة تُسبب تقطيع التمرير).
    const trackScrollPosition = () => {
      if (loadingRef.current || hasOpenFeedDialog()) return;
      saveFeedScrollPosition(userId, getPageScrollTop(), false);
    };
    // عند مغادرة الصفحة أو إخفاء التطبيق: يُثبَّت الموضع في التخزين.
    const persistScrollPosition = () => {
      if (loadingRef.current || hasOpenFeedDialog()) return;
      saveFeedScrollPosition(userId, getPageScrollTop());
    };
    window.addEventListener('scroll', trackScrollPosition, { passive: true });
    window.addEventListener('pagehide', persistScrollPosition);
    return () => {
      persistScrollPosition();
      window.removeEventListener('scroll', trackScrollPosition);
      window.removeEventListener('pagehide', persistScrollPosition);
    };
  }, [userId]);

  useEffect(() => {
    if (loading) return;
    const savedScrollTop = Math.max(getSavedFeedScrollPosition(userId), initialScrollTopRef.current);
    if (savedScrollTop <= 0) return;
    const frame = window.requestAnimationFrame(() => {
      if (hasOpenFeedDialog()) return;
      window.scrollTo({ top: savedScrollTop, behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loading, userId]);

  const userPendingPosts = useMemo(
    () => pendingPosts.filter(item => item.post.user_id === userId && getPostDestination(item.post) === 'feed'),
    [pendingPosts, userId],
  );
  // قوائم مشتقة محفوظة: تغيّر حالة السحب للتحديث لا يُنشئ مصفوفات جديدة،
  // فلا تُعاد بطاقات المنشورات رسمياً مع كل حركة إصبع أثناء السحب لأسفل.
  const visiblePosts = useMemo(() => [
    ...userPendingPosts.map(item => item.post),
    ...posts.filter(post => !userPendingPosts.some(item => item.id === post.id)),
  ], [userPendingPosts, posts]);
  const feedVideoPosts = useMemo(() => visiblePosts.filter(post => post.type === 'reel'), [visiblePosts]);
  const feedVideoIndexById = useMemo(
    () => new Map(feedVideoPosts.map((post, index) => [post.id, index] as const)),
    [feedVideoPosts],
  );
  const pendingById = useMemo(
    () => new Map(userPendingPosts.map(item => [item.id, item] as const)),
    [userPendingPosts],
  );

  // إعلانات الصفحة الرئيسية: الإعدادات والسقف من الخادم، والمواضع تُحسب محلياً
  // من الإعدادات وحدها. أي فشل قراءة = لا إعلان ولا تأثير على المنشورات.
  const [adsSettings, setAdsSettings] = useState<AdsSettings | null>(null);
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
  const adSlots = useMemo(() => planAdSlots({
    settings: adsSettings,
    placement: 'home_feed',
    itemCount: visiblePosts.length,
  }), [adsSettings, visiblePosts.length]);

  // تحميل مسبق لأول 9 وسائط في التغذية (صور + تهيئة الفيديوهات)
  // حتى تفتح البطاقات فوراً من ذاكرة المتصفح بلا انتظار الشبكة.
  const preloadSignatureRef = useRef('');
  useEffect(() => {
    if (loading) return;
    const signature = visiblePosts.slice(0, 9).map(post => post.id).join(',');
    if (preloadSignatureRef.current === signature) return;
    preloadSignatureRef.current = signature;
    preloadMediaList(visiblePosts.slice(0, 9).map(firstMediaUrlOfPost));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, visiblePosts]);

  const refreshFeed = useCallback(async () => {
    if (refreshingRef.current || loading) return;
    refreshingRef.current = true;
    setIsRefreshing(true);
    setPullDistance(52);
    const startedAt = Date.now();

    try {
      // تحديث يدوي صريح (زر التحديث أو السحب للتحديث): جلب غير صامت (applyMode =
      // 'initial') فيُطبَّق الترتيب الجديد على الرئيسية مباشرةً بدل تأجيله بسبب
      // وجود دفعة حالية. أحداث Realtime لم تعد تستدعي refresh ولا تغيّر القائمة.
      await refresh(false, 'initial');
    } finally {
      const delay = Math.max(0, 350 - (Date.now() - startedAt));
      if (refreshIndicatorTimerRef.current) window.clearTimeout(refreshIndicatorTimerRef.current);
      refreshIndicatorTimerRef.current = window.setTimeout(() => {
        refreshingRef.current = false;
        refreshIndicatorTimerRef.current = null;
        if (!feedMountedRef.current) return;
        setIsRefreshing(false);
        setPullDistance(0);
      }, delay);
    }
  }, [loading, refresh]);

  useEffect(() => {
    feedMountedRef.current = true;
    return () => {
      feedMountedRef.current = false;
      refreshingRef.current = false;
      if (refreshIndicatorTimerRef.current) window.clearTimeout(refreshIndicatorTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onFeedRefresh = () => void refreshFeed();
    window.addEventListener('aani:feed-refresh', onFeedRefresh);
    return () => window.removeEventListener('aani:feed-refresh', onFeedRefresh);
  }, [refreshFeed]);

  const handlePullTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    const touch = event.touches[0];
    if (
      !touch
      || event.touches.length !== 1
      || loading
      || refreshingRef.current
      || !target
      || target.closest('button, a, input, textarea, select, [role="dialog"], [contenteditable="true"], .story-strip')
      || isHorizontalGestureArea(target)
    ) {
      pullGestureRef.current = null;
      return;
    }

    const scrollTop = Math.max(
      0,
      window.scrollY || 0,
      document.documentElement.scrollTop || 0,
      document.body.scrollTop || 0,
    );
    if (scrollTop > 2) {
      pullGestureRef.current = null;
      return;
    }

    pullGestureRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      lastX: touch.clientX,
      lastY: touch.clientY,
      pathLength: 0,
    };
    setPullDistance(0);
  };

  const handlePullTouchMove = (event: React.TouchEvent<HTMLElement>) => {
    const start = pullGestureRef.current;
    const touch = event.touches[0];
    if (!start || !touch || event.touches.length !== 1) {
      pullGestureRef.current = null;
      return;
    }

    const segmentX = touch.clientX - start.lastX;
    const segmentY = touch.clientY - start.lastY;
    pullGestureRef.current = {
      ...start,
      lastX: touch.clientX,
      lastY: touch.clientY,
      pathLength: start.pathLength + Math.hypot(segmentX, segmentY),
    };

    const deltaY = touch.clientY - start.y;
    const deltaX = touch.clientX - start.x;
    const nextDistance = deltaY > 0 && deltaY >= Math.abs(deltaX) * 0.55 ? Math.min(72, deltaY) : 0;
    // تحديث المؤشر بخطوات صغيرة فقط: حركة إصبع مستمرة بلا إعادة رسم لكل بكسل.
    setPullDistance(previous => (Math.abs(previous - nextDistance) < 3 ? previous : nextDistance));
  };

  const handlePullTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    const start = pullGestureRef.current;
    pullGestureRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) {
      setPullDistance(0);
      return;
    }

    const deltaY = touch.clientY - start.y;
    const deltaX = touch.clientX - start.x;
    const finalSegment = Math.hypot(touch.clientX - start.lastX, touch.clientY - start.lastY);
    const totalTravel = start.pathLength + finalSegment;
    const shouldRefresh = deltaY >= 72
      && deltaY >= Math.abs(deltaX) * 0.55
      && totalTravel >= 80;

    if (shouldRefresh) {
      void refreshFeed();
    } else {
      setPullDistance(0);
    }
  };

  const handlePullTouchCancel = () => {
    pullGestureRef.current = null;
    setPullDistance(0);
  };

  // قائمة المنشورات محفوظة كعناصر React: تغيير حالة مؤشر السحب لا يعيد رسم
  // البطاقات ولا وسائطها، فيبقى التمرير العمودي والصورة طبيعيين.
  const feedList = useMemo(() => (
    <div className="posts-list space-y-3 content-fade-in">
      {visiblePosts.map((post, index) => {
        const pending = pendingById.get(post.id);
        return (
          <Fragment key={`${post.id}:${post.reposter_id || 'original'}`}>
            <FeedPostCard
              post={post}
              currentUserId={userId}
              isMainFeed
              feedVideoPosts={post.type === 'reel' ? feedVideoPosts : undefined}
              initialVideoIndex={feedVideoIndexById.get(post.id) ?? 0}
              onRefresh={() => void refresh()}
              onOpenComments={onOpenComments}
              pendingState={pending}
              onRetryPending={() => retryPendingPost(post.id)}
              onDismissPending={() => removePendingPost(post.id)}
            />
            {adSlots.includes(index) ? (
              <AdFrame placement="home_feed" settings={adsSettings} />
            ) : null}
          </Fragment>
        );
      })}
    </div>
  ), [visiblePosts, pendingById, adSlots, adsSettings, userId, refresh, onOpenComments, feedVideoPosts, feedVideoIndexById]);

  return (
    <section
      className="new-view relative w-full"
      style={{ overscrollBehaviorY: 'contain' }}
      onTouchStart={handlePullTouchStart}
      onTouchMove={handlePullTouchMove}
      onTouchEnd={handlePullTouchEnd}
      onTouchCancel={handlePullTouchCancel}
    >
      {(pullDistance > 0 || isRefreshing) && (
        <div
          className="pointer-events-none flex items-center justify-center overflow-hidden transition-[height] duration-150"
          style={{ height: isRefreshing ? 48 : Math.min(48, pullDistance) }}
          role={isRefreshing ? 'status' : undefined}
          aria-label={isRefreshing ? 'جارٍ تحديث المنشورات' : 'اسحب لأسفل للتحديث'}
        >
          <Loader2
            size={20}
            className={`text-pink-400 ${isRefreshing ? 'animate-spin' : 'transition-transform'}`}
            style={isRefreshing ? undefined : { transform: `rotate(${Math.min(300, pullDistance * 4)}deg)` }}
          />
        </div>
      )}

      {loading && <FeedSkeleton count={3} />}

      {!loading && error && (
        <div role="alert" data-video-test-visible="true" className="empty-state card border border-rose-500/30 rounded-2xl bg-zinc-900/70 p-6 text-center">
          <h2 className="text-white font-bold text-base mb-2">تعذر تحميل المنشورات</h2>
          <p className="text-zinc-400 text-xs mb-4">{error}</p>
          <button type="button" onClick={() => void refresh()} className="rounded-full bg-pink-600 px-4 py-2 text-xs font-semibold text-white">
            إعادة المحاولة
          </button>
        </div>
      )}

      {!loading && !error && visiblePosts.length === 0 && (
        <EmptyState className="card rounded-2xl p-8" />
      )}

      {visiblePosts.length > 0 && feedList}
    </section>
  );
}
