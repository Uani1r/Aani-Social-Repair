import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';

import ReelSlide from '@/components/ReelSlide';
import AdFrame from '@/components/ads/AdFrame';
import ReelAdSlide from '@/components/ads/ReelAdSlide';
import { ReelsSkeleton } from '@/components/Skeletons';
import EmptyState from '@/components/EmptyState';
import { usePosts } from '@/hooks/usePosts';
import { getPendingPosts, removePendingPost, retryPendingPost, subscribePendingPosts, type PendingPost } from '@/lib/pendingPosts';
import { getPostCoverUrl, getPostDestination } from '@/lib/types';
import { adSlotKey, buildReelsSequence, fetchAdsSettings, nextReelIdAfter, planAdSlots, reelActiveIndex, reelsAnchorIndex, reelsNativeAdSupported } from '@/lib/ads';
import { reelsAdNear } from '@/lib/ads/reelsNativeAd';
import type { AdResult, AdsSettings } from '@/lib/ads/types';

import { preloadImage, releaseVideoPreloadCandidate, setVideoPreloadCandidate } from '@/lib/mediaPreload';
import { startReelsViewingSession } from '@/lib/reelsViewingSession';
import { useTranslation } from '@/i18n';

const savedReelsScrollPositions = new Map<string, number>();
// نافذة التركيب حول الريل الحالي: شرائح إضافية جاهزة في الاتجاهين حتى لا
// تُركَّب الشريحة الهدف من الصفر أثناء السحب السريع الذي يتجاوز أكثر من ريل.
const REELS_MOUNT_DISTANCE = 3;
// تحميل كامل محدود: الفيديو الحالي والتالي مباشرة فقط preload="auto"؛
// الأبعد يُجهَّز بطلب Range واحد محدود (أول 200KB) للريل التالي-التالي.
const REELS_PREFETCH_AHEAD = 2;

function saveReelsScrollPosition(userId: string, scrollTop: number) {
  savedReelsScrollPositions.set(userId, scrollTop);
  try {
    window.sessionStorage.setItem(`aani:reels-scroll:${userId}`, String(scrollTop));
  } catch {
    // The in-memory position still covers route changes when storage is unavailable.
  }
}

export default function ReelsPage({ userId, onOpenComments }: { userId: string; onOpenComments: (postId: string) => void }) {
  const { t } = useTranslation();
  const [location] = useLocation();
  const openReelId = new URLSearchParams(location.split('?')[1] || '').get('openReel');
  const { posts, loading, refresh, error, reelsBatchReplaced } = usePosts('reel', undefined, userId);
  // طلب تحديث صريح من المستخدم (زر التحديث في القشرة) يمرّ عبر aani:content-refresh
  // نفسه كالرئيسية؛ ولأن usePosts يقبل الآن applyMode='initial' من هذا الحدث،
  // تُطبَّق الدفعة الجديدة مباشرةً على الريلز هنا بدل تأجيلها حتى إعادة تركيب الشاشة.
  const [pendingPosts, setPendingPosts] = useState<PendingPost[]>(getPendingPosts);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(0);
  // حفظ موضع الريلز مؤجّل: لا كتابة تخزين متزامنة داخل حدث التمرير.
  const scrollTopRef = useRef(0);
  const scrollSaveTimerRef = useRef<number | null>(null);
  // إعادة التمرير إلى أول ريل تحدث مرة واحدة فقط عند استبدال الدفعة، لا مع كل
  // تغيّر في حالة التحميل.
  const handledReelsResetRef = useRef(false);
  // فتح ريل محدد عبر openReel: محاولة تحديث واحدة فقط عند غيابه من التسلسل،
  // ثم حالة واضحة إن لم يظهر بدل فتح أول ريل بصمت.
  const [openReelMissingId, setOpenReelMissingId] = useState<string | null>(null);
  const [openReelRefreshDoneId, setOpenReelRefreshDoneId] = useState<string | null>(null);
  const openReelAttemptedIdRef = useRef<string | null>(null);

  // جلسة عرض الريلز تُبدأ مرة واحدة عند تركيب الشاشة: التركيب نفسه هو بداية
  // جلسة عرض جديدة، وتركيبها داخل أثر React لا في الرسم.
  useEffect(() => {
    startReelsViewingSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => subscribePendingPosts(() => setPendingPosts(getPendingPosts())), []);

  // أي خطأ في جلب الريلز يظهر على الشاشة (error) وفي الكونسول مع تفاصيله
  useEffect(() => {
    if (error) console.error('[reels] تعذر تحميل الريلز:', error);
  }, [error]);

  useEffect(() => {
    if (loading || new URLSearchParams(location.split('?')[1] || '').has('openReel')) return undefined;
    const container = scrollRef.current;
    if (!container) return undefined;
    // بدأت الشاشة بترتيب جديد من الخادم: تُفتح جلسة عرض جديدة من أول ريل،
    // فلا يُستعاد موضع قديم يشير إلى ترتيب مختلف (ويُمسح الموضع المحفوظ).
    if (reelsBatchReplaced && !handledReelsResetRef.current) {
      handledReelsResetRef.current = true;
      savedReelsScrollPositions.delete(userId);
      try {
        window.sessionStorage.removeItem(`aani:reels-scroll:${userId}`);
      } catch {
        // التخزين غير متاح: تكفي إزالة الموضع من الذاكرة.
      }
      container.scrollTop = 0;
      activeIndexRef.current = 0;
      setActiveIndex(0);
      return undefined;
    }
    let savedScrollTop = savedReelsScrollPositions.get(userId) || 0;
    try {
      savedScrollTop = Number(window.sessionStorage.getItem(`aani:reels-scroll:${userId}`)) || savedScrollTop;
    } catch {
      // Use the in-memory position if session storage is unavailable.
    }
    if (savedScrollTop <= 0) return undefined;
    const frame = window.requestAnimationFrame(() => {
      container.scrollTop = savedScrollTop;
      const index = Math.min(container.children.length - 1, Math.max(0, Math.round(savedScrollTop / Math.max(1, container.clientHeight))));
      activeIndexRef.current = index;
      setActiveIndex(index);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loading, userId, reelsBatchReplaced]);

  // عند مغادرة الشاشة (أو تبديل الحساب) يُحفظ موضع التمرير لهذه الشاشة، فيُستعاد
  // عند العودة إليها. الحفظ في أثر التنظيف لا في الرسم.
  useEffect(() => () => {
    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = null;
    }
    const container = scrollRef.current;
    saveReelsScrollPosition(userId, container ? container.scrollTop : scrollTopRef.current);
  }, [userId]);

  // حفظ مؤجّل (بعد توقف التمرير): يُبقي حدث التمرير خفيفاً وسلساً.
  const scheduleScrollSave = () => {
    if (scrollSaveTimerRef.current !== null) window.clearTimeout(scrollSaveTimerRef.current);
    scrollSaveTimerRef.current = window.setTimeout(() => {
      scrollSaveTimerRef.current = null;
      saveReelsScrollPosition(userId, scrollTopRef.current);
    }, 200);
  };

  const userPendingPosts = pendingPosts.filter(item => item.post.user_id === userId && getPostDestination(item.post) === 'reels');
  const pendingById = new Map(userPendingPosts.map(item => [item.id, item] as const));
  const visiblePosts = [
    ...userPendingPosts.map(item => item.post),
    ...posts.filter(post => !userPendingPosts.some(item => item.id === post.id)),
  ];

  // إعلانات Reels: الإعدادات والسقف من الخادم وحده، والتسلسل المختلط
  // (ريل/إعلان) يُبنى هنا. إعلان لا يظهر إذا كان المفتاح أو الموضع مغلقاً أو
  // بلغ المستخدم السقف، ولا يقاطع التمرير إن فشل تحميله.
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
  // مواضع إعلان لم يظهر فيها إعلان (فشل/مهلة/لا مخزون/إلغاء): تُسقط من
  // التسلسل، فلا تبقى شريحة إعلان سوداء فارغة بين الريلز.
  const [droppedAdKeys, setDroppedAdKeys] = useState<ReadonlySet<string>>(() => new Set<string>());
  // عدد الشرائح المسقَطة قبل الشريحة الظاهرة: يُنقص التمرير بمقدارها فقط.
  const pendingShiftRef = useRef(0);
  // آخر ريل ظهر للمستخدم: يُستخدم لتثبيت الموضع بعد إسقاط شريحة قبله.
  const currentReelIdRef = useRef<string | null>(null);
  const adSlots = planAdSlots({
    settings: adsSettings,
    placement: 'reels',
    itemCount: visiblePosts.length,
  });
  // Reels على Android: شريحة إعلان أصلية داخل التسلسل نفسه (NativeAdFeed)، لا
  // Interstitial ملء الشاشة فوق المستخدم. الويب يبقى على بطاقة GAM داخل التسلسل
  // كما هي، وiOS يبقى بلا إعلان ريلز (الموضع غير مدعوم فيُسقط).
  const reelsNativeAd = reelsNativeAdSupported();
  const sequence = buildReelsSequence({
    posts: visiblePosts,
    adSlots,
    adKeyForSlot: (index) => adSlotKey('reels', index, adsSettings?.placements.reels.usedToday ?? 0),
    droppedAdKeys,
  });
  const sequenceRef = useRef(sequence);
  sequenceRef.current = sequence;

  const handleAdResult = useCallback((key: string, result: AdResult) => {
    // ظهور إعلان يبقى في مكانه؛ وما لم يظهر تُسقط شريحته وحدها.
    if (result.kind === 'ad') return;
    const droppedIndex = sequenceRef.current.findIndex(
      (item) => item.kind === 'ad' && item.key === key,
    );
    // فشل الإعلان الذي يشغل الشريحة الظاهرة: الريل التالي يحل مكانه في
    // الموضع نفسه. يُثبَّت المعرّف عليه قبل الإسقاط، فلا يعود التمرير إلى
    // الريل السابق ولا يقفز إلى مقطع آخر. بلا ريل تالٍ يبقى الموضع كما هو.
    if (droppedIndex >= 0 && droppedIndex === activeIndexRef.current) {
      const nextReelId = nextReelIdAfter(sequenceRef.current, droppedIndex);
      if (nextReelId) currentReelIdRef.current = nextReelId;
    }
    // شريحة قبل الشريحة الظاهرة تقصّر التسلسل، فيُنقص التمرير بمقدار شريحة
    // واحدة ليبقى الفيديو نفسه. وإذا كانت هي الشريحة الظاهرة فلا يُحرَّك
    // التمرير: الريل التالي يحل مكانها في الموضع نفسه.
    if (droppedIndex >= 0 && droppedIndex < activeIndexRef.current) {
      pendingShiftRef.current += 1;
    }
    setDroppedAdKeys((previous) => {
      if (previous.has(key)) return previous;
      const next = new Set(previous);
      next.add(key);
      return next;
    });
  }, []);

  const currentItem = sequence[activeIndex];
  const currentPost = currentItem?.kind === 'reel' ? currentItem.post : undefined;
  const nextItem = sequence[activeIndex + 1];
  const nextPost = nextItem?.kind === 'reel' ? nextItem.post : undefined;
  const currentPosterUrl = currentPost ? getPostCoverUrl(currentPost) : null;
  const nextPosterUrl = nextPost ? getPostCoverUrl(nextPost) : null;
  // أول ريل بعد الشريحة الظاهرة (يتجاوز شريحة إعلان إن وُجدت): يُحمَّل preload="auto"
  // مع الريل الحالي، فلا ينتظر إعلان بين الريلز تجهيز الريل التالي.
  let nextReelIndex = -1;
  for (let offset = 1; offset < sequence.length; offset += 1) {
    const item = sequence[activeIndex + offset];
    if (!item) break;
    if (item.kind === 'reel') {
      nextReelIndex = activeIndex + offset;
      break;
    }
  }
  // خطة الجلب المسبق المحدود للشرائح الأبعد: التالية 2 و3 ثم السابقة 1 و2.
  // المجاور المباشر (الحالي والتالي) يتولاه عنصر الفيديو preload="auto" وحده.
  const preloadPlan: Array<{ id: string; url: string; distance: number }> = [];
  const collectPreload = (direction: 1 | -1, maxReels: number, distanceBase: number, skipFirst: boolean) => {
    let found = 0;
    for (let offset = 1; offset < sequence.length && found < maxReels; offset += 1) {
      const item = sequence[activeIndex + direction * offset];
      if (!item) break;
      if (item.kind !== 'reel') continue;
      found += 1;
      if (skipFirst && found === 1) continue;
      const url = item.post.media_url || item.post.media_urls?.[0] || null;
      if (!url) continue;
      preloadPlan.push({ id: `reels-page:${item.post.id}`, url, distance: distanceBase + found });
    }
  };
  collectPreload(1, REELS_PREFETCH_AHEAD, 0, true);
  const preloadPlanRef = useRef(preloadPlan);
  preloadPlanRef.current = preloadPlan;
  const preloadPlanSignature = preloadPlan
    .map(item => `${item.id}|${item.distance}|${item.url}`)
    .join(',');
  const registeredPreloadIdsRef = useRef<string[]>([]);
  const visiblePostsSignature = sequence.map(item => item.kind === 'reel' ? item.post.id : item.key).join(',');
  // تغيّر التسلسل: إسقاط شريحة إعلان (لم تظهر) أو إدراج مواضع إعلان بعد
  // وصول الإعدادات. في الحالتين يُعاد ضبط التمرير على الريل نفسه بمعرّفه
  // (لا برقم الفهرس)، فلا يقفز المستخدم إلى ريل آخر ولا يضيع مكانه.
  const trackedSignatureRef = useRef<string | null>(null);
  useEffect(() => {
    // البصمة تشمل شرائح الإعلان أيضاً: إدراج موضع إعلان أو إسقاطه يغيّرها.
    if (trackedSignatureRef.current === visiblePostsSignature) return;
    const previous = trackedSignatureRef.current;
    trackedSignatureRef.current = visiblePostsSignature;
    pendingShiftRef.current = 0;
    const container = scrollRef.current;
    const anchorId = currentReelIdRef.current;
    // أول رسم: يُسجّل الريل الظاهر بلا تحريك التمرير.
    if (!container || !previous) return;
    // الريل نفسه يُعاد إيجاده بعد إدراج/إسقاط شرائح الإعلان: لا رقم الفهرس.
    const index = reelsAnchorIndex(sequence, anchorId, activeIndexRef.current);
    if (index === activeIndexRef.current) return;
    container.scrollTop = index * container.clientHeight;
    activeIndexRef.current = index;
    setActiveIndex(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visiblePostsSignature]);

  // آخر ريل ظاهر يُحفظ دائماً، حتى عند وصول الإعدادات أو إسقاط إعلان قبله.
  useEffect(() => {
    if (currentItem?.kind === 'reel') currentReelIdRef.current = currentItem.post.id;
  }, [currentItem]);

  useEffect(() => {
    if (loading) return;
    preloadImage(currentPosterUrl);
    preloadImage(nextPosterUrl);
  }, [currentPosterUrl, loading, nextPosterUrl]);

  useEffect(() => {
    const nextIds = new Set(preloadPlanRef.current.map(item => item.id));
    for (const id of registeredPreloadIdsRef.current) {
      if (!nextIds.has(id)) releaseVideoPreloadCandidate(id);
    }
    preloadPlanRef.current.forEach(item => {
      setVideoPreloadCandidate(item.id, item.url, 1, item.distance);
    });
    registeredPreloadIdsRef.current = preloadPlanRef.current.map(item => item.id);
  }, [preloadPlanSignature]);

  useEffect(() => () => {
    for (const id of registeredPreloadIdsRef.current) releaseVideoPreloadCandidate(id);
    registeredPreloadIdsRef.current = [];
  }, []);

  // فتح ريل محدد عند الوصول من إشعار أو مشاركة (‎/reels?openReel=<post_id>‎):
  // يمرر مشغّل الريلز مباشرة إلى الريل المستهدف دون إظهار أول ريل بديلاً عنه.
  useLayoutEffect(() => {
    if (!openReelId || loading) return;
    const index = sequence.findIndex(item => item.kind === 'reel' && item.post.id === openReelId);
    if (index < 0) return;
    const container = scrollRef.current;
    if (!container) return;
    container.scrollTop = index * container.clientHeight;
    activeIndexRef.current = index;
    currentReelIdRef.current = openReelId;
    setActiveIndex(index);
    setOpenReelMissingId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openReelId, loading, visiblePostsSignature]);

  // إن لم يكن الريل المطلوب في التسلسل الحالي: محاولة refresh واحدة فقط،
  // وبعد انتهائها يُعاد البحث فإن غاب مجدداً تظهر حالة «تعذر العثور».
  useEffect(() => {
    if (!openReelId) {
      openReelAttemptedIdRef.current = null;
      return;
    }
    if (loading) return;
    const index = sequenceRef.current.findIndex(item => item.kind === 'reel' && item.post.id === openReelId);
    if (index >= 0) return;
    if (openReelAttemptedIdRef.current === openReelId) {
      if (openReelRefreshDoneId === openReelId) setOpenReelMissingId(openReelId);
      return;
    }
    openReelAttemptedIdRef.current = openReelId;
    setOpenReelMissingId(null);
    setOpenReelRefreshDoneId(null);
    void Promise.resolve(refresh())
      .catch(() => undefined)
      .finally(() => setOpenReelRefreshDoneId(openReelId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openReelId, loading, visiblePostsSignature, openReelRefreshDoneId]);

  const openReelIndex = openReelId
    ? sequence.findIndex(item => item.kind === 'reel' && item.post.id === openReelId)
    : -1;
  const openReelMissing = Boolean(openReelId) && openReelIndex < 0 && openReelMissingId === openReelId;
  const openReelPending = Boolean(openReelId) && openReelIndex < 0 && !openReelMissing;

  // تحديث الريلز بالضغط المزدوج على أيقونتها في الشريط السفلي (Shell) عبر
  // الدورة الموحّدة؛ لا سحب للتحديث من الحاوية ولا معالجات لمس هنا.

  return (
    <div
      ref={scrollRef}
      className="reels-container"
      data-reels-page-scroller="true"
      onScroll={event => {
        const container = event.currentTarget;
        scrollTopRef.current = container.scrollTop;
        scheduleScrollSave();
        // الفهرس من عدد شرائح التسلسل الفعلي (ريل وإعلان)، فلا يتوقف التمرير
        // قبل آخر شريحة بعد إدراج الإعلانات.
        const index = reelActiveIndex({
          scrollTop: container.scrollTop,
          slideHeight: container.clientHeight,
          itemCount: sequence.length,
        });
        if (index !== activeIndexRef.current) {
          activeIndexRef.current = index;
          setActiveIndex(index);
        }
        // آخر ريل ظهر: يُستخدم لتثبيت الموضع إذا أُسقطت شريحة إعلان قبله.
        const item = sequence[index];
        if (item?.kind === 'reel') currentReelIdRef.current = item.post.id;
      }}
    >
      {loading && <ReelsSkeleton />}
      {!loading && error && (
        <div role="alert" data-video-test-visible="true" className="status-box flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-white">
          <p className="text-sm text-zinc-300">{error}</p>
          <button type="button" onClick={() => void refresh(false, 'initial')} className="rounded-full bg-pink-600 px-4 py-2 text-xs font-semibold text-white">
            {t('common.retry')}
          </button>
        </div>
      )}
      {!loading && !error && !visiblePosts.length && !openReelId && (
        <EmptyState className="h-full" />
      )}
      {!loading && !error && openReelPending && (
        <div role="status" className="status-box flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-white">
          <p className="text-sm text-zinc-300">{t('reels.opening')}</p>
        </div>
      )}
      {!loading && !error && openReelMissing && (
        <div role="alert" data-video-test-visible="true" className="status-box flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-white">
          <p className="text-sm text-zinc-300">{t('reels.notFound')}</p>
        </div>
      )}
      {!openReelPending && !openReelMissing && sequence.map((item, index) => {
        if (item.kind === 'ad') {
          // شريحة الإعلان تبقى مركّبة حتى مع الابتعاد، فلا يُعاد طلب الموضع
          // عند التنقل ذهاباً وإياباً؛ والطلب يبدأ مرة واحدة عند اقترابها.
          // Android: إعلان Reel أصلي كامل الارتفاع داخل التسلسل نفسه.
          if (reelsNativeAd) {
            return (
              <ReelAdSlide
                key={item.key}
                slotKey={item.key}
                settings={adsSettings}
                active={index === activeIndex}
                near={reelsAdNear(activeIndex, index)}
                onResult={(result) => handleAdResult(item.key, result)}
              />
            );
          }
          // الويب (وباقي المنصات): بطاقة GAM داخل التسلسل كما كانت.
          return (
            <div key={item.key} className="reel-slide flex items-center justify-center bg-black">
              <AdFrame
                placement="reels"
                settings={adsSettings}
                onResult={(result) => handleAdResult(item.key, result)}
              />
            </div>
          );
        }
        if (Math.abs(index - activeIndex) > REELS_MOUNT_DISTANCE) {
          return <div key={`${item.post.id}:${item.post.reposter_id || 'original'}`} className="reel-slide" aria-hidden="true" />;
        }
        const post = item.post;
        const pending = pendingById.get(post.id);
        // الحالي والتالي مباشرة (أو أول ريل بعد إعلان) بإطار أول جاهز؛
        // الباقي preload="none" وتُجهّزه خطة Range المحدودة أو تركيبه عند الاقتراب.
        const eagerPreload = index === activeIndex || index === nextReelIndex;
        return (
          <ReelSlide
            key={`${post.id}:${post.reposter_id || 'original'}`}
            post={post}
            currentUserId={userId}
            onOpenComments={onOpenComments}
            onRefresh={() => void refresh()}
            pendingState={pending}
            onRetryPending={() => retryPendingPost(post.id)}
            onDismissPending={() => removePendingPost(post.id)}
            videoPreload={eagerPreload ? 'auto' : 'none'}
            playbackActive={index === activeIndex}
            showCreatedAt
            captionSheet
          />
        );
      })}
    </div>
  );
}
