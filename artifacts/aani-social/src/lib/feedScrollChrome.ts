/**
 * منطق إخفاء الشريط العلوي الموحّد وشريط القصص في الصفحة الرئيسية.
 *
 * القاعدة:
 *  - الشريط (ومعه شريط القصص) يختفي عند أي تمرير للأسفل يبتعد عن أعلى القائمة
 *    فوق عتبة صغيرة، ويبقى مخفياً أثناء التمرير للأعلى حتى تعود القائمة إلى
 *    بدايتها (scrollTop <= العتبة).
 *  - التمرير يُقرأ من عنصر التمرير الفعلي: حاوية تمرير مستقلة إن وُجدت، وإلا
 *    مستند الصفحة (`scrollingElement` و`documentElement` و`body`) ثم
 *    `window.scrollY` كاحتياط — لا `window.scrollY` وحده.
 */

export const FEED_TOP_BAR_HIDE_THRESHOLD_PX = 10;

/** مسارات الصفحة الرئيسية التي يظهر فيها الشريط الموحّد وشريط القصص. */
export function isHomeFeedPath(pathname: string): boolean {
  return pathname === '/' || pathname === '/feed';
}

export type ScrollMetricsLike = {
  scrollTop?: number | null;
};

export type ScrollDocumentLike = {
  scrollingElement?: ScrollMetricsLike | null;
  documentElement?: ScrollMetricsLike | null;
  body?: ScrollMetricsLike | null;
};

export type ScrollWindowLike = {
  scrollY?: number | null;
};

const finiteTop = (value: unknown): number => (
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0
);

/**
 * أعلى موضع تمرير فعلي. إن كان مصدر الحدث حاوية تمرير مستقلة تُقرأ وحدها؛
 * وإلا يُقرأ مستند الصفحة (`scrollingElement` أيضاً) ثم `window.scrollY`.
 */
export function readFeedScrollTop(
  source?: EventTarget | Element | null,
  options: { win?: ScrollWindowLike | null; doc?: ScrollDocumentLike | null } = {},
): number {
  const doc: ScrollDocumentLike | null = options.doc ?? (
    typeof document !== 'undefined' ? (document as unknown as ScrollDocumentLike) : null
  );
  const win: ScrollWindowLike | null = options.win ?? (
    typeof window !== 'undefined' ? (window as unknown as ScrollWindowLike) : null
  );

  if (source && typeof (source as ScrollMetricsLike).scrollTop === 'number') {
    const element = source as Element & ScrollMetricsLike;
    const isPageScroller = Boolean(doc && (
      element === doc.scrollingElement
      || element === doc.documentElement
      || element === doc.body
    ));
    if (!isPageScroller) return finiteTop(element.scrollTop);
  }

  return Math.max(
    finiteTop(win?.scrollY),
    finiteTop(doc?.scrollingElement?.scrollTop),
    finiteTop(doc?.documentElement?.scrollTop),
    finiteTop(doc?.body?.scrollTop),
  );
}

/** هل يختفي الشريط العلوي (مع شريط القصص) عند موضع التمرير هذا؟ */
export function shouldHideFeedTopBar(pathname: string, scrollTop: number): boolean {
  return isHomeFeedPath(pathname) && finiteTop(scrollTop) > FEED_TOP_BAR_HIDE_THRESHOLD_PX;
}

/**
 * هل العنصر حاوية تمرير عمودي مستقلة فعلاً؟
 * (محتوى أطول من الإطار، وoverflow-y يسمح بالتمرير)
 */
export function isVerticalScrollContainer(
  element: Element | null,
  getOverflowY?: (element: Element) => string,
): element is HTMLElement {
  if (!element) return false;
  const node = element as HTMLElement;
  if (typeof node.scrollHeight !== 'number' || typeof node.clientHeight !== 'number') return false;
  if (node.scrollHeight <= node.clientHeight + 1) return false;
  const overflowY = getOverflowY
    ? getOverflowY(node)
    : (typeof window !== 'undefined' ? window.getComputedStyle(node).overflowY : '');
  return /^(auto|scroll|overlay)$/.test(overflowY);
}

/**
 * حاوية التمرير المستقلة المحيطة بالمحتوى (إن وُجدت). تعود null عندما يكون
 * تمرير المستند/النافذة هو الفعّال، فيُستمع إلى window/document.
 */
export function findFeedScrollContainer(
  start: Element | null,
  options: {
    doc?: Pick<Document, 'body' | 'documentElement' | 'scrollingElement'> | null;
    getOverflowY?: (element: Element) => string;
  } = {},
): HTMLElement | null {
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : null);
  let node: Element | null = start;
  while (node && node !== doc?.body && node !== doc?.documentElement) {
    if (isVerticalScrollContainer(node, options.getOverflowY)) return node;
    node = node.parentElement;
  }
  return null;
}
