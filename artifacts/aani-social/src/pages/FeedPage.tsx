import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import FeedPostCard from '../components/FeedPostCard';
import AdFrame from '@/components/ads/AdFrame';
import { FeedSkeleton } from '@/components/Skeletons';
import EmptyState from '@/components/EmptyState';
import { fetchAdsSettings, planAdSlots } from '@/lib/ads';
import type { AdsSettings } from '@/lib/ads/types';
import { firstMediaUrlOfPost, preloadMediaList } from '@/lib/mediaPreload';
import { requestContentRefresh } from '@/lib/contentRefresh';
import { usePullRefresh } from '@/hooks/usePullRefresh';
import { usePosts } from '@/hooks/usePosts';
import { getPendingPosts, removePendingPost, retryPendingPost, subscribePendingPosts, type PendingPost } from '@/lib/pendingPosts';
import { getPostDestination } from '@/lib/types';
import { AdminBroadcastBanner } from '@/modules/admin-broadcast';

const savedFeedScrollPositions = new Map<string, number>();
const feedScrollResetVersions = new Map<string, number>();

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

/**
 * تصفير موضع تمرير الرئيسية المحفوظ (للرئيسية وحدها) بعد الضغط المزدوج
 * ليعود المستخدم إلى أعلى الصفحة ولا تستعيده الذاكرة أو استعادة المسار.
 */
export const clearSavedFeedScrollPosition = (userId: string) => {
  savedFeedScrollPositions.delete(userId);
  try {
    window.sessionStorage.removeItem(`aani:feed-scroll:${userId}`);
  } catch {
    // Memory is cleared even when session storage is unavailable.
  }
  feedScrollResetVersions.set(userId, (feedScrollResetVersions.get(userId) ?? 0) + 1);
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
  // التحديث اليدوي الصريح (زر التحديث أو السحب للتحديث أو الضغط المزدوج) يمرّ
  // عبر requestContentRefresh، فيُطلق aani:content-refresh الصريح ويطبّق الدفعة
  // الجديدة مباشرةً في الرئيسية. أحداث Realtime من جدول reposts لم تعد تستدعي
  // refresh أصلاً (انظر lib/interactions/realtime.ts).
  const [pendingPosts, setPendingPosts] = useState<PendingPost[]>(getPendingPosts);
  const initialScrollTopRef = useRef(getSavedFeedScrollPosition(userId));
  const scrollResetVersionRef = useRef(feedScrollResetVersions.get(userId) ?? 0);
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
    const resetVersion = feedScrollResetVersions.get(userId) ?? 0;
    if (resetVersion !== scrollResetVersionRef.current) {
      scrollResetVersionRef.current = resetVersion;
      initialScrollTopRef.current = 0;
    }
    const pendingScrollTop = Math.max(getSavedFeedScrollPosition(userId), initialScrollTopRef.current);
    if (pendingScrollTop <= 0) return;
    const frame = window.requestAnimationFrame(() => {
      if (hasOpenFeedDialog()) return;
      const savedScrollTop = Math.max(getSavedFeedScrollPosition(userId), initialScrollTopRef.current);
      if (savedScrollTop <= 0) return;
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

  const refreshFeed = useCallback(() => {
    if (loadingRef.current) return;
    // تحديث يدوي صريح (زر التحديث أو السحب للتحديث أو الضغط المزدوج): طلب
    // التحديث الموحّد يجلب غير صامت (applyMode = 'initial') فيُطبَّق الترتيب
    // الجديد على الرئيسية مباشرةً. أحداث Realtime لم تعد تستدعي refresh أصلاً
    // (انظر lib/interactions/realtime.ts)، ومؤشر Ani في Shell يظهر مع التحديث
    // الفعلي وحده ويختفي بانتهاء كل الجلب — لا مؤقّت شكلي ولا دائرة هنا.
    void requestContentRefresh();
  }, []);

  useEffect(() => {
    const onFeedRefresh = () => refreshFeed();
    window.addEventListener('aani:feed-refresh', onFeedRefresh);
    return () => window.removeEventListener('aani:feed-refresh', onFeedRefresh);
  }, [refreshFeed]);

  // السحب للتحديث من كامل مساحة محتوى الرئيسية (لا من منطقة محددة): خطاف السحب
  // المشترك نفسه (العتبة والمحور والسير وشرط بداية الصفحة) على قسم الصفحة،
  // فلا يمنع التمرير الطبيعي ولا التفاعل مع المنشورات، ولا يعمل في غير الرئيسية.
  const pullRefreshHandlers = usePullRefresh({ onRefresh: refreshFeed });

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
      onTouchStart={pullRefreshHandlers.onTouchStart}
      onTouchMove={pullRefreshHandlers.onTouchMove}
      onTouchEnd={pullRefreshHandlers.onTouchEnd}
      onTouchCancel={pullRefreshHandlers.onTouchCancel}
    >
      {/* مؤشر السحب الدائري القديم أُزيل: السحب للتحديث يبدأ التحديث الفعلي،
          ومؤشر Ani المتحرك الموحّد في Shell يظهر أثناءه وحده. */}

      <AdminBroadcastBanner userId={userId} />

      {loading && <FeedSkeleton count={3} />}

      {!loading && error && (
        <div role="alert" data-video-test-visible="true" className="empty-state card border border-rose-500/30 rounded-2xl bg-zinc-900/70 p-6 text-center">
          <h2 className="text-white font-bold text-base mb-2">تعذر تحميل المنشورات</h2>
          <p className="text-zinc-400 text-xs mb-4">{error}</p>
          <button type="button" onClick={() => refreshFeed()} className="rounded-full bg-pink-600 px-4 py-2 text-xs font-semibold text-white">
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
