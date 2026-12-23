import { useEffect } from 'react';

import {
  markRouteVisited,
  mayHaveVisitedRoute,
  readRouteScrollPosition,
  saveRouteScrollPosition,
} from '@/lib/routeScrollMemory';

/** مدة أقصى محاولة استعادة الموضع (ms) قبل اعتماد أقرب موضع ممكن. */
const RESTORE_TIMEOUT_MS = 5000;
/** هامش القبول: الموضع الحالي يطابق الهدف ضمن هذا الفارق (px). */
const RESTORE_TOLERANCE_PX = 2;
/** أحداث تفاعل المستخدم التي تُلغي الاستعادة. */
const USER_INTERACTION_EVENTS = ['touchstart', 'pointerdown', 'wheel', 'keydown'] as const;

/** أقصى موضع تمرير ممكن للصفحة الآن (ارتفاع المستند ناقص ارتفاع النافذة). */
const maxScrollTop = () => Math.max(
  0,
  Math.max(
    document.documentElement.scrollHeight,
    document.body.scrollHeight,
  ) - window.innerHeight,
);

/**
 * ذاكرة موضع التمرير عبر التنقل بين مسارات التطبيق:
 * - أول زيارة لمسار: يبدأ من الأعلى (السلوك الطبيعي).
 * - العودة لمسار سبق زيارته: يستعيد موضع التمرير المحفوظ لحظة مغادرته.
 *   في WebKit قد لا يكتمل بناء المحتوى وارتفاع الصفحة بعد أول إطار، فتُعاد
 *   محاولة الاستعادة مع تغيّر الارتفاع (ResizeObserver) حتى يصل window.scrollY
 *   إلى الموضع المحفوظ، ولخمس ثوانٍ كحد أقصى، وأي تفاعل مستخدم يُنهيها.
 */
export function useRouteScrollMemory(path: string) {
  useEffect(() => {
    const returning = mayHaveVisitedRoute(path);
    markRouteVisited(path);

    // الحفظ مستمر مع كل تمرير (حتى لا يُحفظ صفر بعد إعادة الضبط أثناء التنقل)
    const saveCurrent = () => saveRouteScrollPosition(path, window.scrollY);
    window.addEventListener('scroll', saveCurrent, { passive: true });

    const stopSaving = () => {
      window.removeEventListener('scroll', saveCurrent);
      saveRouteScrollPosition(path, window.scrollY);
    };

    if (!returning) {
      window.scrollTo({ left: 0, top: 0, behavior: 'auto' });
      return stopSaving;
    }

    const saved = readRouteScrollPosition(path);
    if (saved <= 0) return stopSaving;

    // حالة الاستعادة كلها محصورة في هذا النطاق: المراقب والمؤقّت والإطارات
    // المعلقة تُلغى في finish() وحدها، وأي محاولة قديمة بعد المغادرة لا تؤثر.
    const startedAt = performance.now();
    let generation = 0;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    let timeout = 0;

    const finish = () => {
      if (cancelled) return;
      cancelled = true;
      generation += 1;
      if (timeout) {
        window.clearTimeout(timeout);
        timeout = 0;
      }
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      for (const event of USER_INTERACTION_EVENTS) {
        window.removeEventListener(event, onUserInteraction, true);
      }
    };

    const onUserInteraction = () => {
      // مستخدم بدأ تفاعلاً حقيقياً: تُلغى الاستعادة ولا تُفرض على تمريره.
      finish();
    };

    const restore = () => {
      if (cancelled) return;
      const max = maxScrollTop();
      const { scrollY } = window;
      if (max < saved && performance.now() - startedAt < RESTORE_TIMEOUT_MS) {
        return; // الارتفاع لم يكتمل بعد: مراقب الحجم يجدول الإطار التالي.
      }
      // اكتمل الارتفاع (أو انتهت المهلة: أقرب موضع ممكن ضمن الارتفاع الحالي).
      const target = Math.min(saved, max);
      if (Math.abs(scrollY - target) > RESTORE_TOLERANCE_PX) {
        window.scrollTo({ left: 0, top: target, behavior: 'auto' });
      }
      // تحقق في إطار لاحق: النجاح (ضمن الهامش) يُنهي الاستعادة، وإلا فالمراقب
      // يعيد المحاولة عند تغيّر الارتفاع حتى انتهاء المهلة.
      const token = generation;
      window.requestAnimationFrame(() => {
        if (cancelled || token !== generation) return;
        const currentMax = maxScrollTop();
        const reached = Math.abs(window.scrollY - Math.min(saved, currentMax)) <= RESTORE_TOLERANCE_PX;
        if (reached) {
          finish();
        } else if (performance.now() - startedAt >= RESTORE_TIMEOUT_MS) {
          finish();
        }
      });
    };

    for (const event of USER_INTERACTION_EVENTS) {
      window.addEventListener(event, onUserInteraction, { passive: true, capture: true });
    }
    if (typeof ResizeObserver === 'function') {
      // مراقبة تغيّر ارتفاع المستند (بناء المحتوى المتأخر/الوسائط في WebKit):
      // أي تغيّر في documentElement أو body يعيد المحاولة.
      observer = new ResizeObserver(restore);
      observer.observe(document.documentElement);
      observer.observe(document.body);
    }
    // أول محاولة في الإطار التالي، وحد زمني مستقل عن إطارات rAF: عند انتهاء
    // 5 ثوانٍ يُعتمد أقرب موضع ممكن حتى لو كان الإطار معلقاً، ثم يُنظَّف كل شيء.
    let startFrame = 0;
    startFrame = window.requestAnimationFrame(() => {
      startFrame = 0;
      restore();
    });
    timeout = window.setTimeout(() => {
      timeout = 0;
      if (cancelled) return;
      window.scrollTo({ left: 0, top: Math.min(saved, maxScrollTop()), behavior: 'auto' });
      finish();
    }, RESTORE_TIMEOUT_MS);

    return () => {
      if (startFrame) window.cancelAnimationFrame(startFrame);
      finish();
      stopSaving();
    };
  }, [path]);
}
