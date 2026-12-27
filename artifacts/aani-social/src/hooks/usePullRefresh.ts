import { useCallback, useRef, type TouchEvent as ReactTouchEvent } from 'react';

import {
  isPullRefreshAtStart,
  isPullRefreshExcludedTarget,
  isPullRefreshRelease,
  readPageScrollTop,
} from '@/lib/pullRefreshGesture';

type PullGesture = { x: number; y: number; lastX: number; lastY: number; pathLength: number };

export type PullRefreshHandlers = {
  onTouchStart: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchMove: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchEnd: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchCancel: () => void;
};

type PullRefreshOptions = {
  /** يُستدعى عند اكتمال السحب للتحديث (يبدأ التحديث الفعلي ومعه مؤشر Ani). */
  onRefresh: () => void;
  /** هل السحب مفعّل الآن؟ (مثلاً: انتهى التحميل الأول ولم تُفتح نافذة). */
  enabled?: boolean;
  /** موضع تمرير مصدر التمرير الفعلي لهذه الشاشة (الافتراضي: صفحة النافذة). */
  readScrollTop?: () => number;
  /**
   * شرط بدء بديل عن شرط بداية التمرير (مثلاً ظهور الشريط العلوي في الرئيسية).
   * عند تمريره يُفحص وحده عند بداية اللمسة ولا يُشترط scrollTop <= 2.
   */
  canStart?: () => boolean;
};

/**
 * خطاف السحب للتحديث للصفحات (الرئيسية والريلز والبحث والملف الشخصي):
 *   - يبدأ فقط من بداية مصدر التمرير الفعلي للشاشة (تمرير النافذة في الرئيسية
 *     والملف الشخصي، وscrollTop حاوية .reels-container في الريلز) بإصبع واحد
 *     ولمسة ليست على زر/رابط/حقل/قصص.
 *   - عند رفع الإصبع بعد العتبة المشتركة يستدعي onRefresh (طلب تحديث فعلي).
 *   - لا يرسم شيئاً بذاته: مؤشر Ani في Shell يظهر مع التحديث الفعلي وحده.
 */
export function usePullRefresh({
  onRefresh,
  enabled = true,
  readScrollTop,
  canStart,
}: PullRefreshOptions): PullRefreshHandlers {
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const readScrollTopRef = useRef(readScrollTop ?? readPageScrollTop);
  readScrollTopRef.current = readScrollTop ?? readPageScrollTop;
  const canStartRef = useRef(canStart);
  canStartRef.current = canStart;
  const gestureRef = useRef<PullGesture | null>(null);

  const onTouchStart = useCallback((event: ReactTouchEvent<HTMLElement>) => {
    const touch = event.touches[0];
    const startAllowed = canStartRef.current
      ? canStartRef.current()
      : isPullRefreshAtStart(readScrollTopRef.current());
    if (
      !enabledRef.current
      || !touch
      || event.touches.length !== 1
      || isPullRefreshExcludedTarget(event.target)
      || !startAllowed
    ) {
      gestureRef.current = null;
      return;
    }
    gestureRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      lastX: touch.clientX,
      lastY: touch.clientY,
      pathLength: 0,
    };
  }, []);

  const onTouchMove = useCallback((event: ReactTouchEvent<HTMLElement>) => {
    const start = gestureRef.current;
    const touch = event.touches[0];
    if (!start || !touch || event.touches.length !== 1) {
      gestureRef.current = null;
      return;
    }
    const segmentX = touch.clientX - start.lastX;
    const segmentY = touch.clientY - start.lastY;
    gestureRef.current = {
      ...start,
      lastX: touch.clientX,
      lastY: touch.clientY,
      pathLength: start.pathLength + Math.hypot(segmentX, segmentY),
    };
  }, []);

  const onTouchEnd = useCallback((event: ReactTouchEvent<HTMLElement>) => {
    const start = gestureRef.current;
    gestureRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    const finalSegment = Math.hypot(touch.clientX - start.lastX, touch.clientY - start.lastY);
    if (!isPullRefreshRelease(deltaX, deltaY, start.pathLength + finalSegment)) return;
    onRefreshRef.current();
  }, []);

  const onTouchCancel = useCallback(() => {
    gestureRef.current = null;
  }, []);

  return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel };
}
