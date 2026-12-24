import { useEffect, useMemo, useState, type RefObject } from 'react';

import type { Post } from '@/lib/types';

import {
  POST_VIEW_MIN_RATIO,
  canRecordPostView,
  createPostViewTracker,
  isEligibleProfilePost,
  supabasePostViewsService,
  type PostViewsService,
} from '../services/postViews';

export type UsePostViewsOptions = {
  /** تُفعَّل في شبكة العرض العادية فقط (لا شاشة الترتيب ولا المعاينة). */
  enabled: boolean;
  viewerId: string | null | undefined;
  profileUserId: string | undefined;
  posts: Post[];
  containerRef: RefObject<HTMLElement | null>;
  service?: PostViewsService;
};

/**
 * يربط مكوّن الشبكة بخدمة مشاهدات المنشورات: يجلب الأعداد الحالية، يراقب كل
 * مربع منشور أصلي بـIntersectionObserver، ويسجّل المشاهدة بعد ظهور 50% لمدة
 * ثانية. العدد لا يتغيّر محلياً إلا بعد نجاح التسجيل في قاعدة البيانات.
 */
export function usePostViews({
  enabled,
  viewerId,
  profileUserId,
  posts,
  containerRef,
  service = supabasePostViewsService,
}: UsePostViewsOptions): { counts: Record<string, number> } {
  const [counts, setCounts] = useState<Record<string, number>>({});

  const eligibleIds = useMemo(
    () => posts.filter(post => isEligibleProfilePost(post, profileUserId)).map(post => post.id),
    [posts, profileUserId],
  );
  const eligibleKey = eligibleIds.join(',');
  const postsById = useMemo(
    () => new Map(posts.map(post => [post.id, post] as const)),
    [posts],
  );

  // جلب الأعداد الحالية لكل منشور أصلي معروض.
  useEffect(() => {
    if (!enabled || !eligibleKey) return;
    let active = true;
    void service.fetchCounts(eligibleKey.split(',')).then(result => {
      if (!active || !result) return;
      setCounts(previous => ({ ...previous, ...result }));
    });
    return () => {
      active = false;
    };
  }, [enabled, eligibleKey, viewerId, service]);

  // مراقبة الظهور وتسجيل المشاهدة وفق القواعد.
  useEffect(() => {
    if (!enabled || !eligibleKey) return;
    const container = containerRef.current;
    if (!container || typeof IntersectionObserver === 'undefined') return;

    const eligibleSet = new Set(eligibleKey.split(',').filter(Boolean));
    const tracker = createPostViewTracker({
      canRecord: postId => {
        const post = postsById.get(postId);
        return Boolean(
          post
          && isEligibleProfilePost(post, profileUserId)
          && canRecordPostView(post, viewerId, profileUserId),
        );
      },
      requestRecord: postId => service.recordView(postId),
      onRecorded: (postId, viewCount) => {
        if (typeof viewCount === 'number' && Number.isFinite(viewCount)) {
          setCounts(previous => ({ ...previous, [postId]: Math.max(0, Math.floor(viewCount)) }));
          return;
        }
        // نجح التسجيل بلا عدد مُعاد: اجلب العدد الحقيقي من الخدمة.
        void service.fetchCounts([postId]).then(result => {
          const fetched = result?.[postId];
          if (typeof fetched !== 'number' || !Number.isFinite(fetched)) return;
          setCounts(previous => ({ ...previous, [postId]: Math.max(0, Math.floor(fetched)) }));
        });
      },
    });

    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const postId = (entry.target as HTMLElement).dataset.postViewId;
        if (!postId) continue;
        tracker.updateVisibility(postId, entry);
      }
    }, { threshold: [POST_VIEW_MIN_RATIO] });

    const targets = Array.from(
      container.querySelectorAll<HTMLElement>('[data-post-view-id]'),
    );
    for (const element of targets) {
      const postId = element.dataset.postViewId;
      if (postId && eligibleSet.has(postId)) observer.observe(element);
    }

    return () => {
      observer.disconnect();
      tracker.dispose();
    };
  }, [enabled, eligibleKey, containerRef, postsById, profileUserId, viewerId, service]);

  return { counts };
}
