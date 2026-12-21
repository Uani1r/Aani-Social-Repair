/**
 * صفحة اختبار مستقلة لتحجيم النصوص (Playwright — Chromium وWebKit):
 *
 * نموذج معزول يحوي كل أشكال حجم النص التي يحوّلها البرنامج المساعد:
 * inline fontSize (React)، إسناد DOM `style.fontSize`، CSS مباشر داخل <style>،
 * `var()` مع fallback، `calc()` بمتغير+ثابت، `clamp()`، وقيمة محجَّمة مسبقاً.
 * وبجانبها رموز غير نصية يجب ألا تتحرك: خط أيقونات، pseudo-element برمز "‹"،
 * أيقونة معلَّمة `data-font-scale="off"`، أيقونة SVG، وأبعاد صندوق ثابتة.
 *
 * لا يعتمد على صفحات التطبيق الطويلة، فلا يتأثر بتبديل المسارات ولا بحالة
 * الشبكة؛ الاختبار يقيس الأنماط المحسوبة فعلاً في المتصفح.
 */
import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

import '@/index.css';
import { unscaledFontSize } from '@/lib/textScale';

const HARNESS_CSS = `
.fixture-css-text { font-size: 13px; }
.fixture-var-text { font-size: var(--fixture-missing-size, 14px); }
.fixture-calc-text { font-size: calc(var(--fixture-missing-base, 10px) + 2px); }
.fixture-clamp-text { font-size: clamp(20px, 100vw, 30px); }
.fixture-style-tag-text { font-size: 13px; }
.fixture-icon-font { font-family: 'Material Icons' !important; font-size: 24px; line-height: 1; }
.fixture-crumb::before { content: "‹"; font-size: 16px; }
`;

// font-scale: off — رمز غير نصي معلَّم يبقى ثابتاً (unscaledFontSize لا يحوّله المحوّل)
const MARKED_ICON_STYLE = { fontSize: unscaledFontSize(18) } as const;

const FIXED_BOX_STYLE = {
  display: 'inline-flex',
  width: 32,
  height: 32,
  boxSizing: 'border-box',
  borderWidth: 1,
  borderStyle: 'solid',
  padding: 4,
  fontSize: 14,
} as const;

function FontScaleHarness() {
  const assignedRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    // إسناد DOM مباشر: يُحوَّل وقت البناء إلى calc وليس إلى value ثابت.
    if (assignedRef.current) assignedRef.current.style.fontSize = '11px';
  }, []);

  return (
    <div data-testid="font-scale-harness" dir="rtl" style={{ width: 390, margin: '0 auto', padding: 12 }}>
      <style>{HARNESS_CSS}</style>
      <p data-testid="inline-text" style={{ fontSize: 12 }}>نص inline 12</p>
      <p data-testid="dom-assigned" ref={assignedRef}>نص DOM 11</p>
      <p data-testid="css-text" className="fixture-css-text">نص CSS 13</p>
      <p data-testid="var-text" className="fixture-var-text">نص var fallback 14</p>
      <p data-testid="calc-text" className="fixture-calc-text">نص calc 12</p>
      <p data-testid="clamp-text" className="fixture-clamp-text">نص clamp 30</p>
      <p data-testid="style-tag-text" className="fixture-style-tag-text">نص style tag 13</p>
      <p data-testid="already-scaled" style={{ fontSize: 'calc(10px * var(--app-font-scale, 1))' }}>نص محجَّم 10</p>
      <p data-testid="icon-font" className="fixture-icon-font">star</p>
      <span data-testid="crumb" className="fixture-crumb">مسار</span>
      <span data-testid="marked-icon" data-font-scale="off" style={MARKED_ICON_STYLE}>★</span>
      <svg data-testid="svg-icon" width={20} height={20} viewBox="0 0 20 20" data-font-scale="off" aria-hidden="true">
        <path d="M10 2 L18 18 H2 Z" fill="currentColor" />
      </svg>
      <span data-testid="fixed-box" style={FIXED_BOX_STYLE}>
        ت
      </span>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<FontScaleHarness />);
