import { useLayoutEffect, useRef, useState } from 'react';

import { POST_TEXT_CLASS, postTextMaxHeight, postTextNeedsMore } from '@/lib/textLayout';
import { useTranslation } from '@/i18n';

type ExpandablePostTextProps = {
  text: string;
  className?: string;
  maxLines?: number;
};

export default function ExpandablePostText({ text, className = '', maxLines = 6 }: ExpandablePostTextProps) {
  const { t } = useTranslation();
  const measurementRef = useRef<HTMLParagraphElement>(null);
  const [canExpand, setCanExpand] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [lineMetrics, setLineMetrics] = useState({ lineHeight: 0, contentHeight: 0 });

  useLayoutEffect(() => {
    const measurement = measurementRef.current;
    if (!measurement) return;

    const updateOverflow = () => {
      const style = window.getComputedStyle(measurement);
      const lineHeight = Number.parseFloat(style.lineHeight);
      const fontSize = Number.parseFloat(style.fontSize);
      const effectiveLineHeight = Number.isFinite(lineHeight) ? lineHeight : fontSize * 1.5;
      const contentHeight = measurement.scrollHeight;
      const nextCanExpand = postTextNeedsMore(contentHeight, effectiveLineHeight, maxLines);
      setCanExpand(current => current === nextCanExpand ? current : nextCanExpand);
      setLineMetrics(current => (
        current.lineHeight === effectiveLineHeight && current.contentHeight === contentHeight
          ? current
          : { lineHeight: effectiveLineHeight, contentHeight }
      ));
    };

    updateOverflow();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateOverflow);
      return () => window.removeEventListener('resize', updateOverflow);
    }

    const observer = new ResizeObserver(updateOverflow);
    observer.observe(measurement.parentElement || measurement);
    return () => observer.disconnect();
  }, [text, className, maxLines]);

  // «عرض المزيد» يعرض النص كاملاً بلا سقف ارتفاع (null)، فلا اقتطاع نهائي بعد
  // التوسيع. الطي وحده يستعمل سقف الأسطر المحسوب من ارتفاع السطر الفعلي، فيتضاعف
  // مع تكبير الخط ولا يقصّ النص.
  const maxHeight = postTextMaxHeight({
    collapsed: canExpand && !expanded,
    contentHeight: lineMetrics.contentHeight,
    lineHeight: lineMetrics.lineHeight,
    maxLines,
  });

  return (
    <div className="relative min-w-0">
      <p
        className={`${className} ${POST_TEXT_CLASS} ${maxHeight === null ? '' : 'overflow-hidden'}`}
        style={maxHeight === null ? undefined : { maxHeight: `${maxHeight}px` }}
      >
        {text}
      </p>
      <p
        ref={measurementRef}
        aria-hidden="true"
        className={`${className} ${POST_TEXT_CLASS} pointer-events-none absolute inset-x-0 top-0 -z-10 w-full opacity-0`}
      >
        {text}
      </p>
      {canExpand && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(current => !current)}
          className="mt-1 text-xs font-semibold text-violet-300 transition hover:text-violet-200"
        >
          {expanded ? t('ui.showLess') : t('reels.showMore')}
        </button>
      )}
    </div>
  );
}
