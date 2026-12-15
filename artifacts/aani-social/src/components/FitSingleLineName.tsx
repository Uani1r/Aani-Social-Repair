import { useCallback, useEffect, useRef, type ReactNode } from 'react';

import {
  NAME_BASE_FONT_SIZE_PX,
  NAME_FIT_MODE_ATTR,
  NAME_MIN_FONT_SIZE_PX,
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
  /** الحد الأدنى المقروء لحجم الخط؛ لا يُضغط الاسم دون 11px افتراضياً. */
  minFontSize?: number;
  /** عرض الاسم عند الحد الأدنى المقروء (بكسل) — للأب ليقرر نزول التاريخ أسفله. */
  onMinWidth?: (width: number) => void;
  /** حالة التخطيط المختارة بعد القياس (للاختبار والآباء إن احتاجوا). */
  onFitModeChange?: (mode: NameFitMode) => void;
}

/**
 * اسم المستخدم كاملاً وبحجم مقروء — بقياس فعلي للمحتوى والمساحة:
 *
 * - المرحلة الأولى: سطر واحد داخل مساحته الحالية. يُصغَّر حجم الخط بنسبة العرض
 *   إلى المساحة، ولا ينزل عن الحد الأدنى المقروء (11px افتراضياً).
 * - إن لم يتسع عند الحد الأدنى: ينتقل المكوّن فعلياً إلى عرض السطر كاملاً
 *   (`data-name-fit="full-width"` + `flex-basis: 100%` على الصندوق وعلى الحاوية
 *   المباشرة داخل `[data-name-row]`)، فتنتقل العناصر المجاورة إلى سطر آخر
 *   (أو تُدار بـ`:has` في صفوف الشبكة مثل صف اسم التعليق).
 * - إن لم يتسع حتى بعرض السطر كاملاً عند الحد الأدنى المقروء: يُعرض الاسم
 *   كاملاً على أكثر من سطر داخل الشاشة (`data-name-fit="wrapped"`)، بلا اقتطاع
 *   ولا نقاط حذف ولا خروج عن الحاويات، ويبقى حجم الخط مقروءاً.
 * - يُعاد القياس عند تغيّر المساحة (`ResizeObserver`)، وعند تغيّر النص، وعند
 *   جهوزية الخطوط، فلا يبقى الاسم مقصوصاً بعد تغيّر الشاشة أو الاتجاه.
 */
export default function FitSingleLineName({
  children,
  text,
  dir,
  className = '',
  contentClassName = '',
  minFontSize = NAME_MIN_FONT_SIZE_PX,
  onMinWidth,
  onFitModeChange,
}: FitSingleLineNameProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLSpanElement | null>(null);
  /** الحجم الأساسي المقيس من CSS مرة واحدة (قبل أي حجم مضمّن). */
  const baseRef = useRef<number | null>(null);
  const onMinWidthRef = useRef(onMinWidth);
  onMinWidthRef.current = onMinWidth;
  const onFitModeChangeRef = useRef(onFitModeChange);
  onFitModeChangeRef.current = onFitModeChange;
  const modeRef = useRef<NameFitMode>('single-line');
  /** الحاوية المباشرة للاسم داخل `[data-name-row]` التي وُضعت عليها الأنماط. */
  const rowChildRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const direction: FitNameDirection = dir ?? textDirectionOf(text);

  /**
   * يطبّق حالة التخطيط على الصندوق وعلى الحاوية المباشرة له داخل صف الاسم:
   * `full-width`/`wrapped` يأخذان السطر كاملاً فينزل ما بجوارهما إلى سطر آخر.
   */
  const applyLayout = useCallback((mode: NameFitMode, fontSize: number) => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (!box || !content) return;
    const full = mode !== 'single-line';
    const wrapped = mode === 'wrapped';
    const directionOf = (element: HTMLElement | null): string =>
      element && typeof getComputedStyle === 'function'
        ? getComputedStyle(element).flexDirection
        : 'row';

    box.dataset.nameFit = mode;
    box.style.minWidth = '0';
    box.style.maxWidth = '100%';
    box.style.overflow = 'visible';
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
      const rowIsRow = !directionOf(row).startsWith('column');
      let child: HTMLElement | null = box;
      while (child && child.parentElement && child.parentElement !== row) {
        child = child.parentElement;
      }
      if (child && child !== row) {
        rowChildRef.current = child;
        child.style.minWidth = '0';
        if (full) {
          child.style.maxWidth = '100%';
          if (rowIsRow) child.style.flexBasis = '100%';
          child.dataset.nameFull = 'true';
        } else {
          child.style.removeProperty('flex-basis');
          child.style.removeProperty('max-width');
          delete child.dataset.nameFull;
        }
      }
    }

    content.style.minWidth = '0';
    content.style.maxWidth = '100%';
    content.style.fontSize = `${fontSize}px`;
    content.style.whiteSpace = wrapped ? 'normal' : 'nowrap';
    content.style.overflowWrap = wrapped ? 'anywhere' : 'normal';
    content.style.wordBreak = wrapped ? 'break-word' : 'normal';
    box.style.whiteSpace = wrapped ? 'normal' : 'nowrap';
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
    const floor = Math.min(
      Number.isFinite(minFontSize) && minFontSize > 0 ? minFontSize : NAME_MIN_FONT_SIZE_PX,
      base,
    );

    // 1) قياس المحتوى نفسه: العرض الكامل بالحجم الأساسي والعرض عند الحد الأدنى المقروء.
    content.style.whiteSpace = 'nowrap';
    content.style.overflowWrap = 'normal';
    content.style.wordBreak = 'normal';
    content.style.fontSize = `${base}px`;
    const fullWidth = content.scrollWidth;
    content.style.fontSize = `${floor}px`;
    const minWidth = content.scrollWidth;

    // 2) المساحة المتاحة في السطر الحالي: مؤقتاً بوضع السطر الواحد.
    applyLayout('single-line', floor);
    const singleLineWidth = box.clientWidth;
    if (singleLineWidth <= 0 || fullWidth <= 0) {
      applyLayout('single-line', base);
      modeRef.current = 'single-line';
      return;
    }

    // 3) المساحة المتاحة بعرض السطر كاملاً: مؤقتاً بوضع العرض الكامل، فتطبّق
    //    القاعدة الحاويات المجاورة وتُقاس المساحة الفعلية بعدها.
    applyLayout('full-width', floor);
    const fullRowWidth = box.clientWidth;

    // 4) الخطة النهائية من القياسات الفعلية، ثم تطبيقها مرة واحدة.
    const plan = planNameFit({
      baseFontSize: base,
      minFontSize: floor,
      fullWidth,
      minWidth,
      singleLineWidth,
      fullRowWidth,
    });
    applyLayout(plan.mode, plan.fontSize);
    if (modeRef.current !== plan.mode) {
      modeRef.current = plan.mode;
      onFitModeChangeRef.current?.(plan.mode);
    }
    onMinWidthRef.current?.(minWidth);
  }, [applyLayout, minFontSize]);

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

  useEffect(() => {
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

  // استعادة أنماط inline التي وُضعت على الحاوية المباشرة عند الإزالة.
  useEffect(() => () => {
    const child = rowChildRef.current;
    if (!child) return;
    child.style.removeProperty('flex-basis');
    child.style.removeProperty('max-width');
    delete child.dataset.nameFull;
    rowChildRef.current = null;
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
        className={`name-fit-content inline-block ${contentClassName}`}
      >
        {children}
      </span>
    </div>
  );
}
