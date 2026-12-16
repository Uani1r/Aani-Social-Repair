import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';

import {
  NAME_BASE_FONT_SIZE_PX,
  NAME_FIT_MODE_ATTR,
  NAME_HARD_MIN_FONT_SIZE_PX,
  NAME_ROW_ATTR,
  planNameFit,
  textDirectionOf,
  type NameFitMode,
} from '@/lib/textLayout';

type FitNameDirection = 'rtl' | 'ltr' | 'auto';

interface FitSingleLineNameProps {
  /** الاسم كما يُعرض (قد يشمل رابطاً وشارة توثيق وزر المشار إليهم). */
  children: ReactNode;
  /** نص الاسم الخام: للاتجاه، وللقياس عند اختلاف المحتوى عن النص. */
  text: string;
  dir?: FitNameDirection;
  /** فئات الصندوق (مرونة Flex والمساحة). */
  className?: string;
  /** فئات خط الاسم الأساسي (text-sm...): الحجم الأساسي يُقرأ من CSS المحسوب. */
  contentClassName?: string;
  /** حالة التخطيط المختارة بعد القياس (للاختبار والآباء إن احتاجوا). */
  onFitModeChange?: (mode: NameFitMode) => void;
}

/** أقصى عدد خطوات تصغير الخط عند القياس الفعلي (0.5px في كل خطوة). */
const FIT_STEPS = 24;

/**
 * قد يشترك أكثر من اسم في الحاوية المباشرة نفسها داخل `[data-name-row]`
 * (مثل اسم صاحب الطعن ومعرّفه داخل `.aani-console-row__name`): عرض السطر
 * الكاملاً يبقى على الحاوية ما دام مكوّن واحد على الأقل في `full-width`،
 * فلا يسحبه مكوّن آخر عاد إلى `single-line`.
 */
const fullRowOwners = new WeakMap<HTMLElement, Set<HTMLElement>>();

function setSharedChildFullWidth(
  child: HTMLElement,
  owner: HTMLElement,
  full: boolean,
): void {
  const owners = fullRowOwners.get(child) ?? new Set<HTMLElement>();
  fullRowOwners.set(child, owners);
  if (full) owners.add(owner);
  else owners.delete(owner);
  child.style.minWidth = '0';
  if (owners.size > 0) {
    const parent = child.parentElement;
    const parentDirection = parent && typeof getComputedStyle === 'function'
      ? getComputedStyle(parent).flexDirection
      : 'row';
    // `width: 100%` يعمل في أي حاوٍ (Flex صف/عمود أو Block)، و`flex-basis`
    // يلزم للصف الأفقي حين يكون العنصر بمرونة `flex: 1` (basis 0%).
    child.style.maxWidth = '100%';
    child.style.width = '100%';
    if (parentDirection.startsWith('column')) {
      child.style.removeProperty('flex-basis');
    } else {
      child.style.flexBasis = '100%';
    }
    child.dataset.nameFull = 'true';
  } else {
    child.style.removeProperty('flex-basis');
    child.style.removeProperty('max-width');
    child.style.removeProperty('width');
    delete child.dataset.nameFull;
  }
}

/**
 * عرض الاسم كاملاً في سطر واحد: `Range` حول المحتوى يعطي العرض الحقيقي حتى
 * لو ضيّق `max-width` صندوق `inline-block` (WebKit قد يعيد `scrollWidth`
 * مقصوصاً)، و`scrollWidth` احتياط وللتأكد من عدم إسقاط أي عرض فعلي.
 */
function singleLineContentWidth(content: HTMLElement): number {
  let rangeWidth = 0;
  if (typeof document !== 'undefined' && typeof document.createRange === 'function') {
    const range = document.createRange();
    range.selectNodeContents(content);
    if (typeof range.getBoundingClientRect === 'function') {
      const rect = range.getBoundingClientRect();
      if (Number.isFinite(rect.width) && rect.width > 0) rangeWidth = rect.width;
    }
  }
  return Math.max(rangeWidth, content.scrollWidth);
}

/**
 * اسم المستخدم كاملاً في **سطر واحد دائماً** — بلا التفاف ولا سطرين ولا قصّ
 * ولا نقاط حذف — بقياس فعلي للمحتوى والمساحة:
 *
 * - `single-line`: يتسع في مساحته الحالية بجانب العناصر المجاورة (الشارة
 *   والتاريخ والأزرار والصورة) بالحجم الأساسي، فلا يتغير شيء.
 * - `full-width`: لا يتسع بجانبه، فيأخذ المكوّن فعلياً عرض السطر كاملاً
 *   (`data-name-fit="full-width"` + `flex-basis: 100%` و`width: 100%` على
 *   الصندوق وعلى الحاوية المباشرة داخل `[data-name-row]`)، فتنتقل العناصر
 *   المجاورة إلى سطر آخر (أو تُدار بـ`:has` في صفوف الشبكة مثل صف التعليق).
 * - إن لم يتسع حتى بعرض السطر كاملاً صغّر الخط تدريجياً (تحقق فعلي بعد كل
 *   خطوة) إلى أن يتسع الاسم كاملاً في سطر واحد؛ ولا يُقصّ منه شيء ولا يخرج
 *   عن الشاشة. ولا ينزل الخط عن الحد المقروء (11px) إلا لهذا السبب وحده.
 * - يُعاد القياس عند تغيّر المساحة (`ResizeObserver`)، وعند تغيّر النص، وعند
 *   جهوزية الخطوط، فلا يبقى الاسم مقصوصاً بعد تغيّر الشاشة أو الاتجاه.
 */
export default function FitSingleLineName({
  children,
  text,
  dir,
  className = '',
  contentClassName = '',
  onFitModeChange,
}: FitSingleLineNameProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLSpanElement | null>(null);
  /** الحجم الأساسي المقيس من CSS مرة واحدة (قبل أي حجم مضمّن). */
  const baseRef = useRef<number | null>(null);
  const onFitModeChangeRef = useRef(onFitModeChange);
  onFitModeChangeRef.current = onFitModeChange;
  const modeRef = useRef<NameFitMode>('single-line');
  /** الحاوية المباشرة للاسم داخل `[data-name-row]` التي وُضعت عليها الأنماط. */
  const rowChildRef = useRef<HTMLElement | null>(null);
  /** الصندوق الذي يملك حصة `full-width` على الحاوية المشتركة (للتحرير عند الإزالة). */
  const ownerRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const direction: FitNameDirection = dir ?? textDirectionOf(text);

  /**
   * يطبّق حالة التخطيط `single-line` أو `full-width` على الصندوق وعلى الحاوية
   * المباشرة له داخل صف الاسم: `full-width` يأخذ السطر كاملاً فينزل ما بجواره
   * إلى سطر آخر. المحتوى يبقى سطراً واحداً في الحالتين (‏`nowrap` دائماً).
   */
  const applyLayout = useCallback((mode: NameFitMode, fontSize: number) => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (!box || !content) return;
    const full = mode === 'full-width';
    const directionOf = (element: HTMLElement | null): string =>
      element && typeof getComputedStyle === 'function'
        ? getComputedStyle(element).flexDirection
        : 'row';

    box.dataset.nameFit = mode;
    box.style.minWidth = '0';
    box.style.maxWidth = '100%';
    box.style.overflow = 'visible';
    box.style.whiteSpace = 'nowrap';
    if (full) {
      // `width: 100%` يكفي داخل عمود Flex؛ و`flex-basis: 100%` للصف الأفقي فقط
      // (في عمود Flex يمتدّ الـbasis على الارتفاع لا العرض).
      box.style.width = '100%';
      if (directionOf(box.parentElement).startsWith('column')) {
        box.style.removeProperty('flex-basis');
      } else {
        box.style.flexBasis = '100%';
      }
    } else {
      box.style.removeProperty('flex-basis');
      box.style.removeProperty('width');
    }

    // صفّ العناصر المجاورة: يسمح بالالتفاف، والحاوية المباشرة للاسم تأخذ السطر
    // كاملاً عند الحاجة، فتنزل العناصر المجاورة (التاريخ/الأزرار/الصورة) تحته.
    const row = box.closest(`[${NAME_ROW_ATTR}]`) as HTMLElement | null;
    if (row) {
      row.style.flexWrap = 'wrap';
      row.style.minWidth = '0';
      let child: HTMLElement | null = box;
      while (child && child.parentElement && child.parentElement !== row) {
        child = child.parentElement;
      }
      if (child && child !== row) {
        rowChildRef.current = child;
        ownerRef.current = box;
        setSharedChildFullWidth(child, box, full);
      }
    }

    // المحتوى: سطر واحد دائماً — لا التفاف ولا كسر كلمات (فلا سطر ثانٍ أبداً).
    // `max-width: none`: عرض المحتوى هو عرض النص الطبيعي، فلا يُقيَّد بنسبة مئوية
    // غامضة على صندوق عرضه غير محدَّد (WebKit قد يتجاهلها فيفيض النص عن صندوقه).
    content.style.minWidth = '0';
    content.style.maxWidth = 'none';
    content.style.fontSize = `${fontSize}px`;
    content.style.whiteSpace = 'nowrap';
    content.style.overflowWrap = 'normal';
    content.style.wordBreak = 'normal';
  }, []);

  const measure = useCallback(() => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (!box || !content) return;

    if (baseRef.current === null) {
      // يُقرأ الحجم الأساسي من CSS قبل أي حجم مضمّن.
      content.style.removeProperty('font-size');
      const computed = typeof getComputedStyle === 'function'
        ? Number.parseFloat(getComputedStyle(content).fontSize)
        : Number.NaN;
      baseRef.current = Number.isFinite(computed) && computed > 0
        ? computed
        : NAME_BASE_FONT_SIZE_PX;
    }
    const base = baseRef.current;

    // 1) قياس المحتوى نفسه: عرض الاسم كاملاً في سطر واحد بالحجم الأساسي.
    content.style.maxWidth = 'none';
    content.style.whiteSpace = 'nowrap';
    content.style.overflowWrap = 'normal';
    content.style.wordBreak = 'normal';
    content.style.fontSize = `${base}px`;
    const fullWidth = singleLineContentWidth(content);

    // 2) المساحة المتاحة في السطر الحالي بجانب العناصر المجاورة: عرض الصندوق
    //    في وضعه الطبيعي، أو عرض الصف بعد العناصر المجاورة والفواصل (للصناديق
    //    التي لا تتمدد تلقائياً مثل عنوان h1 في الملف الشخصي).
    applyLayout('single-line', base);
    let singleLineWidth = box.clientWidth;
    const row = box.closest(`[${NAME_ROW_ATTR}]`) as HTMLElement | null;
    if (row) {
      let child: HTMLElement | null = box;
      while (child && child.parentElement && child.parentElement !== row) {
        child = child.parentElement;
      }
      if (child && child !== row) {
        const children = Array.from(row.children) as HTMLElement[];
        let siblingWidths = 0;
        let siblingCount = 0;
        for (const sibling of children) {
          if (sibling === child) continue;
          const style = typeof getComputedStyle === 'function' ? getComputedStyle(sibling) : null;
          if (style && (style.position === 'absolute' || style.display === 'none')) continue;
          siblingWidths += sibling.getBoundingClientRect().width;
          siblingCount += 1;
        }
        const rowStyle = typeof getComputedStyle === 'function' ? getComputedStyle(row) : null;
        const gap = rowStyle ? Number.parseFloat(rowStyle.columnGap) || 0 : 0;
        const beside = row.clientWidth - siblingWidths - gap * siblingCount;
        if (Number.isFinite(beside) && beside > 0 && siblingCount > 0) {
          singleLineWidth = Math.min(singleLineWidth, beside);
        }
      }
    }
    if (singleLineWidth <= 0 || fullWidth <= 0) {
      applyLayout('single-line', base);
      modeRef.current = 'single-line';
      return;
    }

    // 3) المساحة المتاحة بعرض السطر كاملاً (بعد نزول العناصر المجاورة).
    applyLayout('full-width', base);
    const fullRowWidth = box.clientWidth;

    // 4) الخطة: سطر واحد في مكانه، أو عرض السطر كاملاً، ثم تصغير الخط عند الحاجة.
    const plan = planNameFit({
      baseFontSize: base,
      fullWidth,
      singleLineWidth,
      fullRowWidth,
    });
    let size = plan.fontSize;
    applyLayout(plan.mode, size);

    // 5) تحقق فعلي بعد التطبيق: الخط الفعلي قد يختلف قليلاً عن نسبة العرض
    //    المحسوبة، فيُصغَّر تدريجياً (0.5px) إلى أن يتسع الاسم كاملاً في سطر
    //    واحد داخل مساحته — بلا التفاف ولا قصّ ولا خروج عن الشاشة.
    for (let step = 0; step < FIT_STEPS; step += 1) {
      const available = box.clientWidth;
      const needed = singleLineContentWidth(content);
      if (available <= 0 || needed <= available + 0.5) break;
      if (size <= NAME_HARD_MIN_FONT_SIZE_PX) break;
      const next = Math.max(
        NAME_HARD_MIN_FONT_SIZE_PX,
        Math.floor(size * (available / needed) * 2) / 2,
      );
      const smaller = next < size ? next : Math.max(NAME_HARD_MIN_FONT_SIZE_PX, size - 0.5);
      if (!(smaller < size)) break;
      size = smaller;
      applyLayout(plan.mode, size);
    }

    if (modeRef.current !== plan.mode) {
      modeRef.current = plan.mode;
      onFitModeChangeRef.current?.(plan.mode);
    }
  }, [applyLayout]);

  const scheduleMeasure = useCallback(() => {
    if (typeof window === 'undefined') {
      measure();
      return;
    }
    if (frameRef.current !== null) return;
    if (typeof window.requestAnimationFrame === 'function') {
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null;
        measure();
      });
      return;
    }
    if (timerRef.current !== null) return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      measure();
    }, 0);
  }, [measure]);

  // القياس قبل الرسم (useLayoutEffect) فلا تظهر لقطة باسم فيض قبل تصغيره.
  useLayoutEffect(() => {
    measure();
    if (typeof ResizeObserver !== 'undefined' && boxRef.current) {
      const observer = new ResizeObserver(() => scheduleMeasure());
      observer.observe(boxRef.current);
      // تغيّر حجم الشاشة/الاتجاه يغيّر مساحة الصف وإن لم يتغيّر الصندوق نفسه.
      window.addEventListener('resize', scheduleMeasure);
      window.addEventListener('orientationchange', scheduleMeasure);
      const fonts = (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
      void fonts?.ready?.then(() => scheduleMeasure(), () => undefined);
      return () => {
        observer.disconnect();
        window.removeEventListener('resize', scheduleMeasure);
        window.removeEventListener('orientationchange', scheduleMeasure);
        if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        frameRef.current = null;
        timerRef.current = null;
      };
    }
    return undefined;
  }, [measure, scheduleMeasure, text]);

  // تحرير حصة هذا الصندوق من عرض السطر الكامل عند الإزالة (تبقى حصة غيره).
  useEffect(() => () => {
    const child = rowChildRef.current;
    const owner = ownerRef.current;
    if (child && owner) setSharedChildFullWidth(child, owner, false);
    rowChildRef.current = null;
    ownerRef.current = null;
  }, []);

  return (
    <div
      ref={boxRef}
      dir={direction}
      className={`name-fit-box overflow-visible ${className}`}
      data-name-direction={direction}
      {...{ [NAME_FIT_MODE_ATTR]: 'single-line' }}
    >
      <span
        ref={contentRef}
        // `display: inline-block` صريح: `scrollWidth` يقيس عرض النص فعلاً، ولا
        // يعتمد على كلاس Tailwind (`inline-block`) في صفحات لا تحمّل كل الأنماط.
        style={{ display: 'inline-block' }}
        className={`name-fit-content inline-block ${contentClassName}`}
      >
        {children}
      </span>
    </div>
  );
}
