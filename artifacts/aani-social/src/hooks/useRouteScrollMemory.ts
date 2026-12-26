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

    // الحفظ مستمر مع كل تمرير (حتى لا يُحفظ صفر بعد إعادة الضبط أثناء التنقل).
    // بعد تغيّر عنوان المتصفح وقبل تنظيف التأثير قد يصل حدث scroll يخصّ المسار
    // الجديد؛ لا نكتبه تحت المسار المغادر فيمحو آخر موضع محفوظ له (WebKit).
    const saveCurrent = () => {
      if (window.location.pathname !== path) return;
      // في WebKit قد يُصفَّر الموضع أثناء تبديل المحتوى قبل تنظيف التأثير؛
      // لا نحفظ 0 فوق موضع محفوظ (0 يعني «من الأعلى» ولا يحتاج حفظاً).
      if (window.scrollY <= 0) return;
      saveRouteScrollPosition(path, window.scrollY);
    };
    window.addEventListener('scroll', saveCurrent, { passive: true });

    const stopSaving = () => {
      // الموضع يُحفظ مع كل تمرير (saveCurrent)؛ لا نكتب window.scrollY عند
      // المغادرة: في WebKit قد يُصفَّر الموضع أثناء تبديل المحتوى قبل تنظيف
      // التأثير، فيمحو صفرٌ عابر آخر موضع محفوظ للمسار المغادر.
      window.removeEventListener('scroll', saveCurrent);
    };

    if (!returning) {
      window.scrollTo({ left: 0, top: 0, behavior: 'auto' });
      return stopSaving;
    }

    const saved = readRouteScrollPosition(path);
    if (saved <= 0) return stopSaving;

    // حالة الاستعادة كلها محصورة في هذا النطاق: المراقب والمؤقّت والإطار
    // المعلق تُلغى في finish() وحدها، وأي محاولة قديمة بعد المغادرة لا تؤثر.
    const startedAt = performance.now();
    let generation = 0;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    let timeout = 0;
    let frame = 0;

    const finish = () => {
      if (cancelled) return;
      cancelled = true;
      generation += 1;
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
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

    // إطار واحد معلّق في كل مرة: كل محاولة (الأولى، تغيّر الارتفاع، أو إعادة
    // بعد تحقق فاشل) تطلب الإطار التالي ولا تفتح حلقة ثانية بجانبها.
    const schedule = () => {
      if (cancelled || frame) return;
      const token = generation;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (cancelled || token !== generation) return;
        restore();
      });
    };

    const restore = () => {
      if (cancelled) return;
      const max = maxScrollTop();
      const { scrollY } = window;
      if (max < saved && performance.now() - startedAt < RESTORE_TIMEOUT_MS) {
        // الارتفاع لم يكتمل بعد (WebKit يبني المحتوى تدريجياً): نُعيد المحاولة
        // في الإطار التالي بلا انتظار ResizeObserver، حتى يكتمل الارتفاع أو
        // تنتهي المهلة (5 ثوانٍ) — بحلقة إطار واحدة فقط.
        schedule();
        return;
      }
      // اكتمل الارتفاع (أو انتهت المهلة: أقرب موضع ممكن ضمن الارتفاع الحالي).
      const target = Math.min(saved, max);
      if (Math.abs(scrollY - target) > RESTORE_TOLERANCE_PX) {
        window.scrollTo({ left: 0, top: target, behavior: 'auto' });
      }
      // تحقق في الإطار التالي: النجاح (ضمن الهامش) يُنهي الاستعادة، وإن لم
      // يصل window.scrollY إلى الهدف (WebKit قد يتجاهل scrollTo قبل اكتمال
      // التخطيط) تُعاد المحاولة في الإطار التالي بلا انتظار تغيّر الارتفاع،
      // حتى الوصول أو انتهاء المهلة (5 ثوانٍ) — بحلقة إطار واحدة فقط.
      const token = generation;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (cancelled || token !== generation) return;
        const currentMax = maxScrollTop();
        const reached = currentMax >= saved
          && Math.abs(window.scrollY - saved) <= RESTORE_TOLERANCE_PX;
        if (reached || performance.now() - startedAt >= RESTORE_TIMEOUT_MS) {
          finish();
          return;
        }
        restore();
      });
    };

    for (const event of USER_INTERACTION_EVENTS) {
      window.addEventListener(event, onUserInteraction, { passive: true, capture: true });
    }
    if (typeof ResizeObserver === 'function') {
      // مراقبة تغيّر ارتفاع المستند (بناء المحتوى المتأخر/الوسائط في WebKit):
      // أي تغيّر في documentElement أو body يجدول محاولة (واحدة إن كان هناك
      // إطار معلّق أصلاً).
      observer = new ResizeObserver(schedule);
      observer.observe(document.documentElement);
      observer.observe(document.body);
    }
    // أول محاولة في الإطار التالي، وحد زمني مستقل عن إطارات rAF: عند انتهاء
    // 5 ثوانٍ يُعتمد أقرب موضع ممكن حتى لو كان الإطار معلقاً، ثم يُنظَّف كل شيء.
    schedule();
    timeout = window.setTimeout(() => {
      timeout = 0;
      if (cancelled) return;
      window.scrollTo({ left: 0, top: Math.min(saved, maxScrollTop()), behavior: 'auto' });
      finish();
    }, RESTORE_TIMEOUT_MS);

    return () => {
      finish();
      stopSaving();
    };
  }, [path]);
}
