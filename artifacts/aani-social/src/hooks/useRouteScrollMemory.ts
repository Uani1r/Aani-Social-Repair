import { useEffect } from 'react';

import {
  markRouteVisited,
  mayHaveVisitedRoute,
  readRouteScrollPosition,
  saveRouteScrollPosition,
  setRouteScrollMemoryOwner,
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
export function useRouteScrollMemory(path: string, userId?: string) {
  useEffect(() => {
    if (typeof userId === 'string') setRouteScrollMemoryOwner(userId);
    const returning = mayHaveVisitedRoute(path);
    markRouteVisited(path);

    // الحفظ مستمر مع كل تمرير (حتى لا يُحفظ صفر بعد إعادة الضبط أثناء التنقل).
    // بعد تغيّر عنوان المتصفح وقبل تنظيف التأثير قد يصل حدث scroll يخصّ المسار
    // الجديد؛ لا نكتبه تحت المسار المغادر فيمحو آخر موضع محفوظ له (WebKit).
    //
    // تمييز صفر المستخدم (وصول فعلي إلى الأعلى) عن صفر WebKit العابر:
    // نتتبّع تفاعل تمرير حقيقي (عجلة للأعلى، حركة لمس عمودية، مفاتيح تمرير).
    // touchstart/pointerdown وحدهما لا يكفيان. صفر يُحفظ فقط إذا كان
    // scrollY > 0 قبل التمرير، ثم وصل إلى 0 نتيجة تفاعل حقيقي، والمسار ما زال
    // هو المسار الذي يتولى الـ hook حفظه. وإلا (تصفير عابر) نتجاهل الصفر.
    let lastScrollY = window.scrollY;
    let lastUserScrollAt = 0;
    const USER_SCROLL_INTENT_WINDOW_MS = 500;
    let touchStartY = 0;
    let touchActive = false;
    let touchMovedUp = false;

    const markUserScrollIntent = () => {
      if (window.location.pathname !== path) return;
      lastUserScrollAt = Date.now();
    };

    // البحث عن حاوية تمرير مستقلة (قائمة/لوحة) nearest للهدف.
    const findNestedScrollContainer = (target: EventTarget | null): HTMLElement | null => {
      let node = target instanceof Element ? target : null;
      while (node && node !== document.documentElement && node !== document.body) {
        try {
          const style = window.getComputedStyle(node);
          const overflow = (style.overflowY || style.overflow || '').toLowerCase();
          if ((overflow === 'auto' || overflow === 'scroll')
              && node.scrollHeight > node.clientHeight + 1) {
            return node as HTMLElement;
          }
        } catch {
          // ignore
        }
        node = node.parentElement;
      }
      return null;
    };
    const isNestedScrollContainer = (target: EventTarget | null): boolean =>
      findNestedScrollContainer(target) !== null;

    const canNestedContainerConsumeWheel = (container: HTMLElement, deltaY: number): boolean => {
      if (deltaY > 0) {
        return container.scrollTop + container.clientHeight < container.scrollHeight - 1;
      }
      if (deltaY < 0) {
        return container.scrollTop > 1;
      }
      return true;
    };
    const onWheelIntent = (event: WheelEvent) => {
      // عجلة داخل قائمة/عنصر مستقل: إذا استطاعت الحاوية استهلاك الحركة، فلا
      // نُعدّها نية لتمرير الصفحة. إذا كانت على الحدّ (لا تستطيع الاستهلاك)،
      // قد تمرّر المتصفح المستند نفسه، فنحفظ النية (خصوصاً للصعود إلى 0).
      const container = findNestedScrollContainer(event.target);
      if (container) {
        if (!canNestedContainerConsumeWheel(container, event.deltaY)) {
          markUserScrollIntent();
        }
        return;
      }
      if (event.deltaY < 0) {
        markUserScrollIntent();
      }
    };
    let touchStartedOnPage = false;
    const onTouchStartIntent = (event: TouchEvent) => {
      touchActive = true;
      touchMovedUp = false;
      touchStartedOnPage = !isNestedScrollContainer(event.target);
      touchStartY = event.touches[0]?.clientY ?? touchStartY;
    };
    const onTouchMoveIntent = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY;
      // حركة الإصبع إلى أسفل (clientY يزيد) ترفع الصفحة نحو scrollY = 0.
      // لا نعتبر touchmove وحده دليلاً: نسجّل فقط احتمال حركة للأعلى،
      // وربط حفظ الصفر بانتقال فعلي يتم في saveCurrent.
      if (typeof y === 'number' && y > touchStartY && window.scrollY > 0) {
        touchMovedUp = true;
      }
      if (typeof y === 'number') touchStartY = y;
    };
    const onTouchEndIntent = () => {
      touchActive = false;
      touchStartedOnPage = false;
    };
    const onKeyDownIntent = (event: KeyboardEvent) => {
      const scrollUpKeys = event.key === 'ArrowUp'
        || event.key === 'PageUp'
        || event.key === 'Home'
        || (event.key === ' ' && event.shiftKey);
      if (scrollUpKeys && window.scrollY > 0) markUserScrollIntent();
    };

    const saveCurrent = () => {
      if (window.location.pathname !== path) return;
      const current = window.scrollY;
      // ربط حفظ الصفر بانتقال فعلي: فقط إذا كانت لمسة نشطة، وقعت حركة
      // للأعلى، والصفحة فعلياً انتقلت من موضع موجب إلى 0.
      if (touchActive && touchStartedOnPage && touchMovedUp && lastScrollY > 0 && current === 0) {
        markUserScrollIntent();
      }
      if (current > 0) {
        saveRouteScrollPosition(path, current);
        lastScrollY = current;
        return;
      }
      // current === 0: احفظ فقط إذا كان تمريراً حقيقياً إلى الأعلى.
      if (lastScrollY > 0
        && Date.now() - lastUserScrollAt < USER_SCROLL_INTENT_WINDOW_MS) {
        saveRouteScrollPosition(path, 0);
      }
      // تصفير WebKit العابر: لا كتابة. lastScrollY يبقى > 0.
      lastUserScrollAt = 0;
      if (current === 0 && lastScrollY === 0) lastScrollY = 0;
    };
    window.addEventListener('scroll', saveCurrent, { passive: true });
    window.addEventListener('wheel', onWheelIntent, { passive: true });
    window.addEventListener('touchstart', onTouchStartIntent, { passive: true });
    window.addEventListener('touchmove', onTouchMoveIntent, { passive: true });
    window.addEventListener('touchend', onTouchEndIntent, { passive: true });
    window.addEventListener('touchcancel', onTouchEndIntent, { passive: true });
    window.addEventListener('keydown', onKeyDownIntent, true);

    const stopSaving = () => {
      // الموضع يُحفظ مع كل تمرير (saveCurrent)؛ لا نكتب window.scrollY عند
      // المغادرة: في WebKit قد يُصفَّر الموضع أثناء تبديل المحتوى قبل تنظيف
      // التأثير، فيمحو صفرٌ عابر آخر موضع محفوظ للمسار المغادر.
      window.removeEventListener('scroll', saveCurrent);
      window.removeEventListener('wheel', onWheelIntent);
      window.removeEventListener('touchstart', onTouchStartIntent);
      window.removeEventListener('touchmove', onTouchMoveIntent);
      window.removeEventListener('touchend', onTouchEndIntent);
      window.removeEventListener('touchcancel', onTouchEndIntent);
      window.removeEventListener('keydown', onKeyDownIntent, true);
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

    const onUserInteraction = (event?: Event) => {
      // عجلة داخل قائمة مستقلة تستطيع استهلاك الحركة لا تُلغي استعادة الصفحة.
      if (event?.type === 'wheel') {
        const container = findNestedScrollContainer(event.target);
        if (container && canNestedContainerConsumeWheel(container, (event as WheelEvent).deltaY)) {
          return;
        }
      }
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
      if (max < saved) {
        // الارتفاع لم يكتمل بعد (WebKit يبني المحتوى تدريجياً): نُعيد المحاولة
        // في الإطار التالي بلا انتظار ResizeObserver، حتى تنتهي المهلة.
        // بعد المهلة لا نستسلم ولا نصفر: ننتظر تغيّر الارتفاع عبر المراقب،
        // فلا يُفقد الموضع إذا تأخر المحتوى قليلاً.
        if (performance.now() - startedAt < RESTORE_TIMEOUT_MS) schedule();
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
      const max = maxScrollTop();
      // لا ارتفاع كافياً بعد: نبقى مراقبين (ResizeObserver) بلا حلقة إطارات،
      // وأي تفاعل مستخدم أو مغادرة للمسار يُنهي الاستعادة كما هو معتاد.
      if (max < saved) return;
      window.scrollTo({ left: 0, top: Math.min(saved, max), behavior: 'auto' });
      finish();
    }, RESTORE_TIMEOUT_MS);

    return () => {
      finish();
      stopSaving();
    };
  }, [path, userId]);
}
