import { useCallback, useEffect, useRef, type ReactNode } from 'react';

import {
  NAME_BASE_FONT_SIZE_PX,
  NAME_MIN_FONT_SIZE_PX,
  fitNameFontSize,
  textDirectionOf,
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
  minFontSize?: number;
  /** عرض الاسم عند الحد الأدنى المقروء (بكسل) — للأب ليقرر نزول التاريخ أسفله. */
  onMinWidth?: (width: number) => void;
}

const FIT_STEPS = 6;

/**
 * اسم المستخدم كاملاً في سطر واحد دائماً — بلا التفاف ولا truncate/ellipsis ولا
 * قصّ، وبقياس فعلي للمحتوى والمساحة:
 *
 * - `scrollWidth` للمحتوى (سطر واحد) مقابل `clientWidth` للمساحة المتاحة، ثم
 *   يُصغَّر حجم الخط بنسبة العرضين ويُعاد القياس (خطوات محدودة، بلا حلقة).
 * - لا ينزل حجم الخط عن الحد الأدنى المقروء؛ وإن لم يتسع الاسم عنده أخذ المساحة
 *   الكاملة (`onMinWidth` يُبلّغ الأب فينزل التاريخ أسفله عند الحاجة).
 * - يُعاد القياس عند تغيّر المساحة (‏`ResizeObserver`) وعند تغيّر النص، فلا يبقى
 *   الاسم مقصوصاً بعد تبديل حجم الشاشة أو الاتجاه.
 * - لا `overflow: hidden` ولا `text-overflow`: ما لا يتسع يُعرض كاملاً بلا خفاء.
 */
export default function FitSingleLineName({
  children,
  text,
  dir,
  className = '',
  contentClassName = '',
  minFontSize = NAME_MIN_FONT_SIZE_PX,
  onMinWidth,
}: FitSingleLineNameProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLSpanElement | null>(null);
  /** الحجم الأساسي المقيس من CSS مرة واحدة (قبل أي حجم مضمّن). */
  const baseRef = useRef<number | null>(null);
  const onMinWidthRef = useRef(onMinWidth);
  onMinWidthRef.current = onMinWidth;
  const direction: FitNameDirection = dir ?? textDirectionOf(text);

  const measure = useCallback(() => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (!box || !content) return;
    if (baseRef.current === null) {
      const computed = typeof getComputedStyle === 'function'
        ? Number.parseFloat(getComputedStyle(content).fontSize)
        : Number.NaN;
      baseRef.current = Number.isFinite(computed) && computed > 0
        ? computed
        : NAME_BASE_FONT_SIZE_PX;
    }
    const base = baseRef.current;
    const floor = Math.min(minFontSize, base);
    // قياس فعلي: عرض المحتوى كاملاً بالحجم الأساسي (سطر واحد).
    content.style.fontSize = `${base}px`;
    const fullWidth = content.scrollWidth;
    // عرض الاسم عند الحد الأدنى المقروء — مستقل عن المساحة المتاحة (لا تذبذب).
    content.style.fontSize = `${floor}px`;
    const minWidth = content.scrollWidth;
    // المساحة المتاحة للاسم في سطره (بلا العنصر المجاور).
    const available = box.clientWidth;
    let size = base;
    if (available > 0 && fullWidth > available) {
      size = fitNameFontSize({
        baseFontSize: base,
        contentWidth: fullWidth,
        availableWidth: available,
        minFontSize: floor,
      });
      // تحقق فعلي بعد الضبط: أعد القياس وأصغّر بنسبة ما تبقّى.
      content.style.fontSize = `${size}px`;
      let width = content.scrollWidth;
      for (let step = 0; step < FIT_STEPS && width > available && size > floor; step += 1) {
        const next = fitNameFontSize({
          baseFontSize: size,
          contentWidth: width,
          availableWidth: available,
          minFontSize: floor,
        });
        if (!(next < size)) break;
        size = next;
        content.style.fontSize = `${size}px`;
        width = content.scrollWidth;
      }
    }
    box.dataset.nameFit = available > 0 && minWidth > available ? 'full-width' : 'single-line';
    onMinWidthRef.current?.(minWidth);
  }, [minFontSize]);

  useEffect(() => {
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => measure());
    if (boxRef.current) observer.observe(boxRef.current);
    return () => observer.disconnect();
  }, [measure, text]);

  return (
    <div
      ref={boxRef}
      dir={direction}
      className={`overflow-visible whitespace-nowrap ${className}`}
      data-name-direction={direction}
    >
      <span
        ref={contentRef}
        className={`inline-block whitespace-nowrap ${contentClassName}`}
      >
        {children}
      </span>
    </div>
  );
}
