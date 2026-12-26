import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import {
  NAME_BASE_FONT_SIZE_PX,
  NAME_FIT_MODE_ATTR,
  NAME_MIN_FONT_SIZE_PX,
  NAME_ROW_ATTR,
  fitNameFontSize,
  nameScrollAccessibleLabel,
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
  /**
   * الحجم الأساسي المقيس من CSS (قبل أي حجم مضمّن): للشارة أو العنصر المجاور
   * أن يحاذي ارتفاع خط الاسم نفسه بلا أن يتغيّر حجمه مع كل خطوة تصغير.
   */
  onBaseFontSize?: (fontSize: number) => void;
  /**
   * إبقاء الشارة/العنصر المجاور في صف أفقي واحد دائماً (بلا flex-basis: 100%
   * ولا التفاف): الاسم يصغر ثم يُمرَّر أفقياً داخل مساحته، والشارة ثابتة بجانبه.
   */
  keepBadgeInline?: boolean;
}

/** أقصى عدد خطوات تصغير الخط عند القياس الفعلي (0.5px في كل خطوة). */
const FIT_STEPS = 24;

/**
 * قد يشترك أكثر من اسم في الحاوية المباشرة نفسها داخل `[data-name-row]`
 * (مثل اسم صاحب الطعن ومعرّفه داخل `.aani-console-row__name`): عرض السطر
 * الكاملاً يبقى على الحاوية ما دام مكوّن واحد على الأقل في `full-width` أو
 * `scroll`، فلا يسحبه مكوّن آخر عاد إلى `single-line`.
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
 * عرض الاسم كاملاً في سطر واحد: `Range` حول المحتوى يعطي العرض الحقيقي
 * في RTL وLTR والمختلط حتى لو ضيّق `max-width` صندوق `inline-block`،
 * و`scrollWidth` احتياط وللتأكد من عدم إسقاط أي عرض فعلي.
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

/** حشو الصف الأفقي والحدود: المساحة المتاحة داخل الصف هي ClientWidth ناقص الحشو. */
function rowContentWidth(row: HTMLElement): number {
  if (typeof getComputedStyle !== 'function') return row.clientWidth;
  const style = getComputedStyle(row);
  const padding = (Number.parseFloat(style.paddingLeft) || 0)
    + (Number.parseFloat(style.paddingRight) || 0);
  return Math.max(0, row.clientWidth - padding);
}

/** عرض عنصر مجاور مع هامشه الأفقي (الهامش يستهلك من مساحة الصف أيضاً). */
function siblingOuterWidth(element: HTMLElement): number {
  let width = element.getBoundingClientRect().width;
  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(element);
    width += (Number.parseFloat(style.marginLeft) || 0)
      + (Number.parseFloat(style.marginRight) || 0);
  }
  return width;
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
 * - يصغر الخط تدريجياً (تحقق فعلي بعد كل خطوة) إلى أن يتسع الاسم كاملاً،
 *   ولا ينزل أبداً عن الحد المقروء (11px).
 * - `scroll`: إن لم يتسع بعرض السطر كاملاً حتى عند 11px يبقى الاسم كاملاً في
 *   سطر واحد داخل صندوق `overflow-x: auto` بعرض السطر، يُمرَّر أفقياً باللمس
 *   بلا حذف ولا نقاط حذف ولا قصّ صامت، ومتاح لقارئ الشاشة (‏`aria-label`
 *   بالاسم الكامل وإرشاد التمرير).
 * - يُعاد القياس عند تغيّر المساحة (`ResizeObserver`)، وعند تغيّر الشاشة
 *   والاتجاه وجهوزية الخطوط — حتى لو لم يتوفر `ResizeObserver`.
 * - `onFitModeChange` يُبلَّغ عند كل تغيّر فعلي في الحالة (بما فيه مسار القياس
 *   ذي العرض الصفري)، فلا تبقى حالة الأب قديمة.
 */
export default function FitSingleLineName({
  children,
  text,
  dir,
  className = '',
  contentClassName = '',
  onFitModeChange,
  onBaseFontSize,
  keepBadgeInline = false,
}: FitSingleLineNameProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLSpanElement | null>(null);
  /** الحجم الأساسي المقيس من CSS مرة واحدة (قبل أي حجم مضمّن). */
  const baseRef = useRef<number | null>(null);
  const onFitModeChangeRef = useRef(onFitModeChange);
  onFitModeChangeRef.current = onFitModeChange;
  const onBaseFontSizeRef = useRef(onBaseFontSize);
  onBaseFontSizeRef.current = onBaseFontSize;
  const modeRef = useRef<NameFitMode>('single-line');
  const [scrollable, setScrollable] = useState(false);
  /** الحاوية المباشرة للاسم داخل `[data-name-row]` التي وُضعت عليها الأنماط. */
  const rowChildRef = useRef<HTMLElement | null>(null);
  /** الصندوق الذي يملك حصة `full-width` على الحاوية المشتركة (للتحرير عند الإزالة). */
  const ownerRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const direction: FitNameDirection = dir ?? textDirectionOf(text);

  /** يبلّغ الأب عند تغيّر الحالة فعلاً (بلا ترك حالة الأب قديمة). */
  const commitMode = useCallback((mode: NameFitMode) => {
    if (modeRef.current === mode) return;
    modeRef.current = mode;
    setScrollable(mode === 'scroll');
    onFitModeChangeRef.current?.(mode);
  }, []);

  /**
   * يطبّق حالة التخطيط على الصندوق وعلى الحاوية المباشرة له داخل صف الاسم:
   * `full-width` و`scroll` يأخذان السطر كاملاً فينزل ما بجواره إلى سطر آخر،
   * والمحتوى يبقى سطراً واحداً في الحالات كلها (‏`nowrap` دائماً).
   */
  const applyLayout = useCallback((mode: NameFitMode, fontSize: number) => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (!box || !content) return;
    const full = !keepBadgeInline && mode !== 'single-line';
    const scroll = mode === 'scroll';
    const directionOf = (element: HTMLElement | null): string =>
      element && typeof getComputedStyle === 'function'
        ? getComputedStyle(element).flexDirection
        : 'row';

    box.dataset.nameFit = mode;
    box.style.minWidth = '0';
    box.style.maxWidth = '100%';
    box.style.whiteSpace = 'nowrap';
    if (scroll) {
      // الاسم الأطول من السطر كاملاً عند 11px: تمرير أفقي باللمس، بلا قصّ.
      box.style.overflowX = 'auto';
      box.style.overflowY = 'hidden';
      box.style.touchAction = 'pan-x';
      box.style.setProperty('-webkit-overflow-scrolling', 'touch');
      box.style.setProperty('overscroll-behavior-x', 'contain');
    } else {
      box.style.overflowX = 'visible';
      box.style.overflowY = 'visible';
      box.style.removeProperty('touch-action');
      box.style.removeProperty('-webkit-overflow-scrolling');
      box.style.removeProperty('overscroll-behavior-x');
    }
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
    let child: HTMLElement | null = null;
    if (row) {
      row.style.flexWrap = keepBadgeInline ? 'nowrap' : 'wrap';
      row.style.minWidth = '0';
      let candidate: HTMLElement | null = box;
      while (candidate && candidate.parentElement && candidate.parentElement !== row) {
        candidate = candidate.parentElement;
      }
      if (candidate && candidate !== row) child = candidate;
    }
    // انتقال المكوّن إلى صف آخر أو خروجه منه: تُحرَّر حصته القديمة من الحاوية
    // السابقة، فلا تبقى أنماط width/flex-basis على عنصر لم يعد يملكه.
    const previousChild = rowChildRef.current;
    if (previousChild && previousChild !== child) {
      setSharedChildFullWidth(previousChild, box, false);
    }
    if (child) {
      rowChildRef.current = child;
      ownerRef.current = box;
      setSharedChildFullWidth(child, box, full);
    } else {
      rowChildRef.current = null;
    }

    // المحتوى: سطر واحد دائماً — لا التفاف ولا كسر كلمات (فلا سطر ثانٍ أبداً).
    // `max-width: none`: عرض المحتوى هو عرض النص الطبيعي، فلا يُقيَّد بنسبة مئوية
    // غامضة على صندوق عرضه غير محدَّد (WebKit قد يتجاهلها فيفيض النص عن صندوقه).
    content.style.minWidth = '0';
    content.style.maxWidth = 'none';
    // font-scale: off — الحجم مُشتق من القياس المحسوم بالحجم المحجَّم (لا مضاعفة)
    content.style.fontSize = `${fontSize}px`;
    content.style.whiteSpace = 'nowrap';
    content.style.overflowWrap = 'normal';
    content.style.wordBreak = 'normal';
  }, [keepBadgeInline]);

  const measure = useCallback(() => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (!box || !content) return;

    // يُقرأ الحجم الأساسي من CSS في كل قياس (مع إزالة الحجم المضمّن مؤقتاً):
    // إن حُمّل CSS بعد أول تركيب أو تغيّر مقياس الخط فلا تبقى قيمة قديمة
    // (قد يكون 32px الافتراضي لـh1 في WebKit). الشارة تأخذ الحجم الأساسي
    // نفسه، فلا يتغيّر عرضها مع كل خطوة ولا يتذبذب قرار السطر.
    content.style.removeProperty('font-size');
    const computed = typeof getComputedStyle === 'function'
      ? Number.parseFloat(getComputedStyle(content).fontSize)
      : Number.NaN;
    const measured = Number.isFinite(computed) && computed > 0
      ? computed
      : NAME_BASE_FONT_SIZE_PX;
    if (baseRef.current === null || Math.abs(baseRef.current - measured) > 0.01) {
      baseRef.current = measured;
      onBaseFontSizeRef.current?.(measured);
    }
    const base = baseRef.current;

    // 1) قياس المحتوى نفسه: عرض الاسم كاملاً في سطر واحد بالحجم الأساسي.
    content.style.maxWidth = 'none';
    content.style.whiteSpace = 'nowrap';
    content.style.overflowWrap = 'normal';
    content.style.wordBreak = 'normal';
    // font-scale: off — الحجم مُشتق من القياس المحسوم بالحجم المحجَّم (لا مضاعفة)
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
          siblingWidths += siblingOuterWidth(sibling);
          siblingCount += 1;
        }
        const rowStyle = typeof getComputedStyle === 'function' ? getComputedStyle(row) : null;
        const gap = rowStyle ? Number.parseFloat(rowStyle.columnGap) || 0 : 0;
        const beside = rowContentWidth(row) - siblingWidths - gap * siblingCount;
        if (Number.isFinite(beside) && beside > 0 && siblingCount > 0) {
          singleLineWidth = Math.min(singleLineWidth, beside);
        }
      }
    }
    if (singleLineWidth <= 0 || fullWidth <= 0) {
      // عرض صفري/مخفي: لا قياس ممكن؛ تبقى single-line ويُبلَّغ الأب إن تغيّرت
      // الحالة (فلا تبقى حالة full-width/scroll القديمة عند الأب).
      applyLayout('single-line', base);
      commitMode('single-line');
      return;
    }

    if (keepBadgeInline) {
      // الاسم والشارة في صف أفقي واحد دائماً: الاسم يأخذ المساحة المتبقية
      // بجانب الشارة، يصغر تدريجياً إلى الحد المقروء، ثم يُمرَّر أفقياً داخل
      // مساحته وتبقى الشارة خارج صندوق التمرير ثابتة وظاهرة.
      let mode: NameFitMode = 'single-line';
      let size = base;
      applyLayout('single-line', base);
      if (fullWidth > singleLineWidth + 1) {
        size = fitNameFontSize({
          baseFontSize: base,
          contentWidth: fullWidth,
          availableWidth: singleLineWidth,
          minFontSize: NAME_MIN_FONT_SIZE_PX,
        });
        applyLayout('single-line', size);
        for (let step = 0; step < FIT_STEPS; step += 1) {
          const available = singleLineWidth;
          const needed = singleLineContentWidth(content);
          if (available <= 0 || needed <= available + 1) break;
          if (size <= NAME_MIN_FONT_SIZE_PX) break;
          const next = Math.max(
            NAME_MIN_FONT_SIZE_PX,
            Math.floor(size * (available / needed) * 2) / 2,
          );
          const smaller = next < size
            ? next
            : Math.max(NAME_MIN_FONT_SIZE_PX, size - 0.5);
          if (!(smaller < size)) break;
          size = smaller;
          applyLayout('single-line', size);
        }
        const finalNeeded = singleLineContentWidth(content);
        if (singleLineWidth > 0 && finalNeeded > singleLineWidth + 1) {
          mode = 'scroll';
          size = NAME_MIN_FONT_SIZE_PX;
          applyLayout('scroll', size);
        }
      }
      commitMode(mode);
      return;
    }

    // 3) المساحة المتاحة بعرض السطر كاملاً (بعد نزول العناصر المجاورة).
    applyLayout('full-width', base);
    const fullRowWidth = box.clientWidth;

    // 4) الخطة: سطر واحد في مكانه، أو عرض السطر كاملاً، ثم تصغير الخط عند
    //    الحاجة، ثم تمرير أفقي عند الحد المقروء (11px) إن لم يتسع.
    const plan = planNameFit({
      baseFontSize: base,
      minFontSize: NAME_MIN_FONT_SIZE_PX,
      fullWidth,
      singleLineWidth,
      fullRowWidth,
    });
    let mode = plan.mode;
    let size = plan.fontSize;
    applyLayout(mode, size);

    // 5) تحقق فعلي بعد التطبيق: الخط الفعلي قد يختلف قليلاً عن نسبة العرض
    //    المحسوبة، فيُصغَّر تدريجياً (0.5px) إلى أن يتسع الاسم كاملاً في سطر
    //    واحد داخل مساحته — ولا ينزل عن الحد المقروء (11px).
    if (mode !== 'scroll') {
      for (let step = 0; step < FIT_STEPS; step += 1) {
        const available = box.clientWidth;
        const needed = singleLineContentWidth(content);
        if (available <= 0 || needed <= available + 0.5) break;
        if (size <= NAME_MIN_FONT_SIZE_PX) break;
        const next = Math.max(
          NAME_MIN_FONT_SIZE_PX,
          Math.floor(size * (available / needed) * 2) / 2,
        );
        const smaller = next < size
          ? next
          : Math.max(NAME_MIN_FONT_SIZE_PX, size - 0.5);
        if (!(smaller < size)) break;
        size = smaller;
        applyLayout(mode, size);
      }
      // عند الحد المقروء لم يتسع الاسم بعرض السطر كاملاً: تمرير أفقي كامل.
      // الهامش 1px لأن `scrollWidth`/`clientWidth` أعداد صحيحة في WebKit؛
      // فلا يدخل الاسم وضع تمرير بلا مدى تمرير فعلي بسبب فيض دون بكسل واحد.
      const available = box.clientWidth;
      const needed = singleLineContentWidth(content);
      if (available > 0 && needed > available + 1) {
        mode = 'scroll';
        size = NAME_MIN_FONT_SIZE_PX;
        applyLayout('scroll', size);
      }
    }

    commitMode(mode);
  }, [applyLayout, commitMode]);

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
  // مستمعات الحجم والاتجاه وجاهزية الخطوط تعمل دائماً، حتى بلا ResizeObserver.
  useLayoutEffect(() => {
    measure();
    if (typeof window === 'undefined') return undefined;
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('orientationchange', scheduleMeasure);
    const fonts = (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
    void fonts?.ready?.then(() => scheduleMeasure(), () => undefined);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && boxRef.current) {
      observer = new ResizeObserver(() => scheduleMeasure());
      observer.observe(boxRef.current);
    }
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('orientationchange', scheduleMeasure);
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      frameRef.current = null;
      timerRef.current = null;
    };
  }, [measure, scheduleMeasure, text]);

  // تحرير حصة هذا الصندوق من عرض السطر الكامل عند الإزالة (تبقى حصة غيره).
  useEffect(() => () => {
    const child = rowChildRef.current;
    const owner = ownerRef.current;
    if (child && owner) setSharedChildFullWidth(child, owner, false);
    rowChildRef.current = null;
    ownerRef.current = null;
  }, []);

  // إرشاد التمرير لقارئ الشاشة مع إبقاء المحتوى ظاهراً له (الروابط والأزرار
  // داخل الاسم تبقى متاحة؛ لا aria-hidden على المحتوى في وضع scroll).
  const scrollLabel = scrollable
    ? nameScrollAccessibleLabel(text)
    : undefined;

  return (
    <div
      ref={boxRef}
      dir={direction}
      className={`name-fit-box overflow-visible ${className}`}
      data-name-direction={direction}
      tabIndex={scrollable ? 0 : undefined}
      role={scrollable ? 'group' : undefined}
      aria-label={scrollLabel}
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
