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

    // تجاهل التفاعل (عجلة/لمس) الذي ينشأ داخل حاوية تمرير مستقلة (قائمة
    // داخلية، لوحة، إلخ) حتى لا يُعد نية لتمرير الصفحة. حاوية "مستقلة" هي
    // عنصر (غير html/body) قابل للتمرير (overflow auto/scroll) ويملك محتوى
    // زائداً. لمس/عجلة على محتوى الصفحة العادي (غير قابل للتمرير) يُعد
    // تفاعلاً للصفحة، لأن المتصفح يمرّر المستند نفسه.
    const isNestedScrollContainer = (target: EventTarget | null): boolean => {
      let node = target instanceof Element ? target : null;
      while (node && node !== document.documentElement && node !== document.body) {
        try {
          const style = window.getComputedStyle(node);
          const overflow = (style.overflowY || style.overflow || '').toLowerCase();
          if ((overflow === 'auto' || overflow === 'scroll')
              && node.scrollHeight > node.clientHeight + 1) {
            return true;
          }
        } catch {
          // ignore
        }
        node = node.parentElement;
      }
      return false;
    };
    const onWheelIntent = (event: WheelEvent) => {
      // عجلة داخل قائمة/عنصر مستقل لا تُعد نية لتمرير الصفحة: الحدث يُبَلْبَل
      // إلى window، لكن window.scrollY قد لا يChange. نسجّل النية فقط إذا
      // كان الهدف هو المستند/الصفحة نفسها.
      if (event.deltaY < 0 && !isNestedScrollContainer(event.target)) {
        markUserScrollIntent();
      }
    };
    let touchStartedOnPage = false;
    const onTouchStartIntent = (event: TouchEvent) => {
 