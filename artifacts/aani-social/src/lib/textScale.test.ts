import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  APP_FONT_SCALE_VAR,
  FONT_SCALE_BOOT_SCRIPT,
  injectFontScaleBootScript,
  isScaledFontSizeValue,
  scaleCssFontSizes,
  scaleFontSizeValue,
  scaleInlineFontSizeSource,
  scaleSourceText,
  scaledFontSize,
  unscaledFontSize,
} from './textScale';
import {
  DEFAULT_FONT_SIZE,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  normalizeFontSize,
} from './fontPreferences';

const srcDir = path.resolve(import.meta.dirname, '..');
const appDir = path.resolve(srcDir, '..');
const SCALE_REF = 'var(--app-font-scale, 1)';
const SCALED = (length: string) => `calc(${length} * ${SCALE_REF})`;

function read(relativePath: string): string {
  return readFileSync(path.join(srcDir, relativePath), 'utf8');
}

function readApp(relativePath: string): string {
  return readFileSync(path.join(appDir, relativePath), 'utf8');
}

function listUiSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listUiSourceFiles(fullPath, out);
      continue;
    }
    if (!/\.(css|ts|tsx|js|jsx)$/.test(entry.name)) continue;
    if (/\.test\.tsx?$/.test(entry.name)) continue;
    const relative = path.relative(srcDir, fullPath).replace(/\\/g, '/');
    if (relative === 'lib/textScale.ts' || relative === 'lib/textScaleVitePlugin.ts') continue;
    out.push(relative);
  }
  return out;
}

// ============================================================================
// ماسح مستقل عن المحوّل: يجد التصريحات والخصائص بنفسه (بلا regex المحوّل ولا
// دواله) ليُثبت أن لا حجم نص ثابتاً غير محجَّم ولا استثناء أيقونة يمكن أن يمرّ
// بسبب قيود المحوّل. القوائم أدناه مستقلة بنفسها (نسخة الاختبار من العقد).
// ============================================================================

type CommentRange = [number, number];

type CssHit = {
  kind: 'css';
  index: number;
  value: string;
  exempt: boolean;
  hasFixed: boolean;
  scaled: boolean;
};

type InlineHit = {
  kind: 'fontSizeProp' | 'fontSizeAssign' | 'jsxFontSizeAttr';
  index: number;
  value: string;
  exempt: boolean;
  hasFixed: boolean;
  covered: boolean;
  literal: boolean;
};

type ScanHit = CssHit | InlineHit;

const ICON_SELECTORS = [
  /\.twemoji-image\b/,
  /\.comment-avatar-fallback\b/,
  /\.unified-story-avatar-fallback\b/,
  /\.aani-call-avatar(?:-[a-z-]+)?\b/,
  /\.aani-susp__avatar-fallback\b/,
];
const ICON_FONT = /(?:font\s*awesome|material\s*(?:icons|symbols)|ionicons|bootstrap\s*icons|phosphor|icomoon|iconfont)/i;
const EXEMPT_MARKER = /font-scale\s*:\s*off\b/;

/** نوافذ التعليقات (block في كل مكان حتى داخل template CSS، وline خارج النصوص). */
function commentRanges(text: string): CommentRange[] {
  const ranges: CommentRange[] = [];
  let index = 0;
  let quote: string | null = null;
  while (index < text.length) {
    const char = text[index];
    if (quote) {
      if (char === '\\') {
        index += 2;
        continue;
      }
      if (char === quote) quote = null;
      index += 1;
      continue;
    }
    if (char === '/' && text[index + 1] === '*') {
      const end = text.indexOf('*/', index + 2);
      const rangeEnd = end === -1 ? text.length : end + 2;
      ranges.push([index, rangeEnd]);
      index = rangeEnd;
      continue;
    }
    if (char === '/' && text[index + 1] === '/' && text[index - 1] !== ':') {
      const end = text.indexOf('\n', index + 2);
      const rangeEnd = end === -1 ? text.length : end;
      ranges.push([index, rangeEnd]);
      index = rangeEnd;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      index += 1;
      continue;
    }
    index += 1;
  }
  return ranges;
}

function inRanges(ranges: CommentRange[], index: number): boolean {
  return ranges.some(([start, end]) => index >= start && index < end);
}

function isWordChar(char: string | undefined): boolean {
  return Boolean(char && /[A-Za-z0-9_$-]/.test(char));
}

function isInlineWordChar(char: string | undefined): boolean {
  return Boolean(char && /[A-Za-z0-9_$]/.test(char));
}

/** يقرأ قيمة CSS/JS متوازنة حتى `;` أو `,` أو `}` أو سطر جديد في العمق 0. */
function readValueEnd(text: string, start: number): number {
  let index = start;
  let depth = 0;
  let quote: string | null = null;
  while (index < text.length) {
    const char = text[index];
    if (quote) {
      if (char === '\\') {
        index += 2;
        continue;
      }
      if (char === quote) quote = null;
      index += 1;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      index += 1;
      continue;
    }
    if (char === '(' || char === '[' || char === '{') {
      depth += 1;
      index += 1;
      continue;
    }
    if (char === ')' || char === ']') {
      if (depth === 0) break;
      depth -= 1;
      index += 1;
      continue;
    }
    if (char === '}') {
      if (depth === 0) break;
      depth -= 1;
      index += 1;
      continue;
    }
    if (depth === 0 && (char === ';' || char === ',' || char === '\n')) break;
    if (depth === 0 && char === '/' && (text[index + 1] === '/' || text[index + 1] === '*')) break;
    index += 1;
  }
  return index;
}

/** كشف يدوي لطول px/rem غير صفري داخل قيمة (بلا regex المحوّل). */
function containsNonZeroFixedLength(value: string): boolean {
  let index = 0;
  while (index < value.length) {
    const char = value[index];
    if (/\d/.test(char) && !isWordChar(value[index - 1]) && value[index - 1] !== '.') {
      let cursor = index;
      while (cursor < value.length && /[\d.]/.test(value[cursor])) cursor += 1;
      const amount = Number(value.slice(index, cursor));
      const unit = value.slice(cursor, cursor + 2).toLowerCase() === 'px'
        ? value.slice(cursor, cursor + 2)
        : value.slice(cursor, cursor + 3).toLowerCase() === 'rem'
          ? value.slice(cursor, cursor + 3)
          : '';
      if (unit) {
        const after = value[cursor + unit.length];
        if (!isWordChar(after) && Number.isFinite(amount) && amount !== 0) return true;
        index = cursor + unit.length;
        continue;
      }
    }
    index += 1;
  }
  return false;
}

function ruleContext(text: string, declarationIndex: number): { selector: string; body: string } | null {
  let depth = 0;
  let open = -1;
  for (let index = declarationIndex - 1; index >= 0; index -= 1) {
    const char = text[index];
    if (char === '}') depth += 1;
    else if (char === '{') {
      if (depth === 0) {
        open = index;
        break;
      }
      depth -= 1;
    }
  }
  if (open === -1) return null;
  let selectorEnd = open;
  while (selectorEnd > 0 && /\s/.test(text[selectorEnd - 1])) selectorEnd -= 1;
  let selectorStart = selectorEnd;
  while (selectorStart > 0 && !/[{};]/.test(text[selectorStart - 1])) selectorStart -= 1;
  const selector = text.slice(selectorStart, selectorEnd).replace(/\/\*[\s\S]*?\*\//g, ' ').trim();
  let bodyDepth = 0;
  let close = text.length;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === '{') bodyDepth += 1;
    else if (text[index] === '}') {
      bodyDepth -= 1;
      if (bodyDepth === 0) {
        close = index;
        break;
      }
    }
  }
  return { selector, body: text.slice(open + 1, close) };
}

function ruleExempt(text: string, declarationIndex: number): boolean {
  const context = ruleContext(text, declarationIndex);
  if (!context) return false;
  const { selector, body } = context;
  if (!selector) return false;
  if (/\[\s*data-font-scale\s*=\s*["']off["']\s*\]/.test(selector)) return true;
  if (/\.font-scale-off\b/.test(selector)) return true;
  if (EXEMPT_MARKER.test(body)) return true;
  if (ICON_SELECTORS.some(pattern => pattern.test(selector))) return true;
  const pseudo = /::?(?:before|after)\b/.test(selector);
  const content = /(?:^|[;{\s])content\s*:\s*(['"])([\s\S]*?)\1/.exec(body);
  if (pseudo && content && content[2].trim().length > 0) return true;
  const family = /(?:^|[;{\s])font-family\s*:\s*([^;}{]+)/.exec(body);
  if (family && ICON_FONT.test(family[1])) return true;
  return false;
}

function lineExempt(text: string, index: number): boolean {
  const lineStart = text.lastIndexOf('\n', index - 1) + 1;
  const lineEndIndex = text.indexOf('\n', index);
  const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex;
  const previousStart = lineStart > 0 ? text.lastIndexOf('\n', lineStart - 2) + 1 : 0;
  const earlierStart = previousStart > 0 ? text.lastIndexOf('\n', previousStart - 2) + 1 : 0;
  return EXEMPT_MARKER.test(text.slice(earlierStart, lineEnd));
}

function jsxAttrExempt(text: string, index: number): boolean {
  const lastOpen = text.lastIndexOf('<', index);
  const lastClose = text.lastIndexOf('>', index);
  if (lastOpen !== -1 && lastOpen > lastClose) {
    const end = text.indexOf('>', lastOpen);
    const tag = text.slice(lastOpen, end === -1 ? text.length : end + 1);
    if (/data-font-scale\s*=\s*["']off["']/.test(tag)) return true;
  }
  // سلف <svg data-font-scale="off"> غير مغلق بعد (GoldCoin: أيقونة SVG).
  const svgOpen = text.lastIndexOf('<svg', index);
  if (svgOpen !== -1 && svgOpen > text.lastIndexOf('</svg>', index)) {
    const end = text.indexOf('>', svgOpen);
    const tag = text.slice(svgOpen, end === -1 ? text.length : end + 1);
    if (/data-font-scale\s*=\s*["']off["']/.test(tag)) return true;
  }
  return false;
}

function isStaticStyleLiteral(value: string): boolean {
  const trimmed = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return true;
  if (/^(['"])([^'"\n]*)\1$/.test(trimmed)) return true;
  if (/^`[^`$]*`$/.test(trimmed)) return true;
  if (/^(?:calc|clamp|min|max)\(/.test(trimmed)) return true;
  return false;
}

function scanSource(relative: string, text: string): ScanHit[] {
  const ranges = commentRanges(text);
  const hits: ScanHit[] = [];
  void relative;

  // CSS: تصريح font-size يدوياً.
  let index = 0;
  while (index < text.length) {
    const found = text.indexOf('font-size', index);
    if (found === -1) break;
    index = found + 'font-size'.length;
    if (inRanges(ranges, found)) continue;
    if (isWordChar(text[found - 1]) || isWordChar(text[found + 'font-size'.length])) continue;
    let cursor = index;
    while (/\s/.test(text[cursor] ?? '')) cursor += 1;
    if (text[cursor] !== ':') continue;
    cursor += 1;
    while (/\s/.test(text[cursor] ?? '')) cursor += 1;
    const end = readValueEnd(text, cursor);
    const value = text.slice(cursor, end).trim();
    if (!value) continue;
    const exempt = lineExempt(text, found) || ruleExempt(text, found);
    const hasFixed = containsNonZeroFixedLength(value);
    hits.push({
      kind: 'css',
      index: found,
      value,
      exempt,
      hasFixed,
      scaled: value.includes(APP_FONT_SCALE_VAR),
    });
    index = end;
  }

  // Inline: fontSize كخاصية/style/DOM أو سمة JSX.
  index = 0;
  while (index < text.length) {
    const found = text.indexOf('fontSize', index);
    if (found === -1) break;
    index = found + 'fontSize'.length;
    if (inRanges(ranges, found)) continue;
    if (isInlineWordChar(text[found - 1]) || isInlineWordChar(text[found + 'fontSize'.length])) continue;

    let cursor = index;
    while (text[cursor] === ' ' || text[cursor] === '\t') cursor += 1;
    const char = text[cursor];

    if (char === ':') {
      cursor += 1;
      while (/\s/.test(text[cursor] ?? '')) cursor += 1;
      const end = readValueEnd(text, cursor);
      const value = text.slice(cursor, end).trim();
      if (!value) continue;
      if (/^(?:number|string|CSSProperties|React\.CSSProperties|FontSize)$/.test(value)) continue;
      const exempt = lineExempt(text, found);
      const literal = isStaticStyleLiteral(value);
      const covered = value.includes('--app-font-scale') || value.includes('scaledFontSize(')
        || value.includes('scaleFontSizeValue(') || value.includes('unscaledFontSize(');
      hits.push({
        kind: 'fontSizeProp',
        index: found,
        value,
        exempt,
        hasFixed: containsNonZeroFixedLength(value),
        covered,
        literal,
      });
      index = Math.max(index, end);
      continue;
    }

    if (char === '=') {
      const before = text.slice(Math.max(0, found - 12), found);
      const isStyleAssignment = /\.style\.\s*$/.test(before) || /\.style\?\.\s*$/.test(before);
      cursor += 1;
      while (/\s/.test(text[cursor] ?? '')) cursor += 1;
      const end = readValueEnd(text, cursor);
      const value = text.slice(cursor, end).trim();
      if (!value) continue;
      if (isStyleAssignment) {
        const exempt = lineExempt(text, found);
        const literal = isStaticStyleLiteral(value);
        const covered = value.includes('--app-font-scale') || value.includes('scaledFontSize(')
          || value.includes('unscaledFontSize(');
        hits.push({
          kind: 'fontSizeAssign',
          index: found,
          value,
          exempt,
          hasFixed: containsNonZeroFixedLength(value),
          covered,
          literal,
        });
        index = Math.max(index, end);
        continue;
      }
      // إسناد متغير محلي (const fontSize = ...) ليس نمطاً.
      const lineStart = text.lastIndexOf('\n', found - 1) + 1;
      if (/\b(?:const|let|var)\s+$/.test(text.slice(lineStart, found))) continue;
      // سمة JSX fontSize="..." أو fontSize={...}: يجب أن تكون أيقونة معلَّمة.
      const exempt = lineExempt(text, found) || jsxAttrExempt(text, found);
      hits.push({
        kind: 'jsxFontSizeAttr',
        index: found,
        value,
        exempt,
        hasFixed: containsNonZeroFixedLength(value),
        covered: value.includes('--app-font-scale'),
        literal: true,
      });
      index = Math.max(index, end);
      continue;
    }
  }

  return hits;
}

// ============================================================================
// اختبارات الوحدة
// ============================================================================

test('أحجام Tailwind القياسية text-xs…text-9xl مربوطة كلها بـ --app-font-scale', () => {
  const css = read('index.css');
  assert.ok(css.includes(`--${APP_FONT_SCALE_VAR.slice(2)}: 1;`), 'قيمة المقياس الافتراضية 1 في :root');
  assert.ok(css.includes('--app-font-size: 16px;'), 'الحجم الأساسي 16px في :root');
  const tokens = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl'];
  for (const token of tokens) {
    const line = css.match(new RegExp(`--text-${token}: ([^;]+);`));
    assert.ok(line, `الحجم القياسي text-${token} موجود`);
    assert.match(line[1], /var\(--app-font-scale\)/, `text-${token} يتبع مقياس النص`);
  }
  // font-size على html لا يُلمس (لا تتغير قياسات rem الخاصة بالتخطيط).
  assert.equal(/(?:^|\n)\s*html\s*\{[^}]*font-size\s*:/m.test(css), false, 'html بلا font-size مباشر');
  // `--app-font-size` ليس تصريح font-size.
  assert.equal(/(?:^|\n)\s*:root\s*\{[^}]*(?<![\w-])font-size\s*:/m.test(css), false, ':root بلا font-size');
});

test('الأحجام المخصصة (px/rem) تتحول إلى calc مع الحفاظ على 0 والقيم المحجمة مسبقاً', () => {
  assert.equal(scaleFontSizeValue('13px'), SCALED('13px'));
  assert.equal(scaleFontSizeValue('13.5px'), SCALED('13.5px'));
  assert.equal(scaleFontSizeValue('1.25rem'), SCALED('1.25rem'));
  assert.equal(scaleFontSizeValue('0'), '0');
  assert.equal(scaleFontSizeValue('0px'), '0px');
  assert.equal(scaleFontSizeValue('1em'), '1em');
  assert.equal(scaleFontSizeValue('100%'), '100%');
  assert.equal(scaleFontSizeValue(SCALED('13px')), SCALED('13px'));
  assert.equal(scaleFontSizeValue('var(--text-sm)'), 'var(--text-sm)');
  assert.equal(isScaledFontSizeValue(SCALED('13px')), true);
  assert.equal(isScaledFontSizeValue('13px'), false);
});

test('var() وfallback وcalc/clamp/min/max: تُحجَّم القيم الثابتة بلا مسّ أسماء المتغيرات ولا المضاعفة', () => {
  // fallback داخل var() يُحجَّم، والاسم يبقى كما هو (حتى مع أرقام/شرطات).
  assert.equal(scaleFontSizeValue('var(--x, 13px)'), `var(--x, ${SCALED('13px')})`);
  assert.equal(scaleFontSizeValue('var(--x, 1.2rem)'), `var(--x, ${SCALED('1.2rem')})`);
  assert.equal(scaleFontSizeValue('var(--spacing-2px)'), 'var(--spacing-2px)');
  assert.equal(scaleFontSizeValue('var(--x, var(--y, 14px))'), `var(--x, var(--y, ${SCALED('14px')}))`);
  // متغير مفقود مع fallback: يُحجَّم fallback فقط.
  assert.equal(
    scaleFontSizeValue('var(--missing-font-size, 14px)'),
    `var(--missing-font-size, ${SCALED('14px')})`,
  );
  // calc فيه متغير + قيمة ثابتة: يُحجَّم الثابت ويبقى اسم المتغير.
  assert.equal(
    scaleFontSizeValue('calc(var(--gap, 4px) + 2px)'),
    `calc(var(--gap, ${SCALED('4px')}) + ${SCALED('2px')})`,
  );
  // وحدات متعددة في قيمة واحدة.
  assert.equal(
    scaleFontSizeValue('min(1rem, 16px)'),
    `min(${SCALED('1rem')}, ${SCALED('16px')})`,
  );
  // clamp/min/max تُحجَّم القيم الثابتة وتبقى 4vw.
  assert.equal(
    scaleFontSizeValue('clamp(30px, 4vw, 42px)'),
    `clamp(${SCALED('30px')}, 4vw, ${SCALED('42px')})`,
  );
  assert.equal(
    scaleFontSizeValue('max(12px, 2vw)'),
    `max(${SCALED('12px')}, 2vw)`,
  );
  // القيمة المحجَّمة مسبقاً لا تُضرب ثانية، ومعها ثابت آخر يُحجَّم مرة واحدة فقط.
  assert.equal(
    scaleFontSizeValue(`calc(13px * ${SCALE_REF} + 2px)`),
    `calc(13px * ${SCALE_REF} + ${SCALED('2px')})`,
  );
  assert.equal(
    scaleFontSizeValue(`calc(13px * ${SCALE_REF})`),
    `calc(13px * ${SCALE_REF})`,
  );
  // idempotent على كل الحالات.
  for (const input of [
    'var(--x, 13px)',
    'calc(var(--gap, 4px) + 2px)',
    'clamp(30px, 4vw, 42px)',
    'min(1rem, 16px)',
    'max(12px, 2vw)',
  ]) {
    const once = scaleFontSizeValue(input);
    assert.equal(scaleFontSizeValue(once), once, `idempotent: ${input}`);
  }
});

test('CSS المباشر: font-size وحدها تُحجَّم، والأبعاد غير النصية وRTL لا تُلمس', () => {
  const css = [
    '.card {',
    '  font-size: 13px;',
    '  width: 24px;',
    '  height: 48px;',
    '  padding: 12px 16px;',
    '  margin: 8px;',
    '  border-width: 1px;',
    '  border-radius: 12px;',
    '  gap: 10px;',
    '  direction: rtl;',
    '  text-align: right;',
    '  font-weight: 700;',
    '  line-height: 20px;',
    '}',
  ].join('\n');
  const out = scaleCssFontSizes(css);
  assert.match(out, new RegExp(`font-size: calc\\(13px \\* ${SCALE_REF.replace(/[()]/g, '\\$&')}\\);`));
  for (const line of [
    'width: 24px;',
    'height: 48px;',
    'padding: 12px 16px;',
    'margin: 8px;',
    'border-width: 1px;',
    'border-radius: 12px;',
    'gap: 10px;',
    'direction: rtl;',
    'text-align: right;',
    'font-weight: 700;',
    'line-height: 20px;',
  ]) {
    assert.ok(out.includes(line), `لم يُلمس: ${line}`);
  }
  // إعادة التطبيق idempotent: لا ضرب مزدوج.
  assert.equal(scaleCssFontSizes(out), out);
});

test('أصناف Tailwind العشوائية (font-size المولَّد) وclamp و!important تُحجَّم', () => {
  const arbitrary = '.text-\\[13px\\] { font-size: 13px; }';
  const out = scaleCssFontSizes(arbitrary);
  assert.match(out, new RegExp(`font-size: calc\\(13px \\* ${SCALE_REF.replace(/[()]/g, '\\$&')}\\);`));
  assert.ok(out.includes('.text-\\[13px\\]'), 'المحدد لم يُلمس');

  const clamp = '.title { font-size: clamp(30px, 4vw, 42px); }';
  const clampOut = scaleCssFontSizes(clamp);
  assert.match(
    clampOut,
    /clamp\(calc\(30px \* var\(--app-font-scale, 1\)\), 4vw, calc\(42px \* var\(--app-font-scale, 1\)\)\)/,
  );

  const important = '.bold { font-size: 15px !important; }';
  assert.match(scaleCssFontSizes(important), /font-size: calc\(15px \* var\(--app-font-scale, 1\)\) !important;/);

  // utility قياسي محجَّم أصلاً من @theme inline لا يُضرب مرة ثانية.
  const standard = `.text-sm { font-size: calc(0.875rem * ${SCALE_REF}); }`;
  assert.equal(scaleCssFontSizes(standard), standard);

  const customProperty = ':root { --font-size-panel: 13px; font-size: 14px; }';
  const propOut = scaleCssFontSizes(customProperty);
  assert.ok(propOut.includes('--font-size-panel: 13px;'), 'متغيرات الحجم المخصصة ليست تصريح font-size');
  assert.match(propOut, new RegExp(`font-size: calc\\(14px \\* ${SCALE_REF.replace(/[()]/g, '\\$&')}\\);`));
});

test('حماية الأيقونات والرموز غير النصية: SVG وخطوط الأيقونات وpseudo-glyph والسمات لا تُحجَّم', () => {
  // رموز pseudo-element (content نص غير فارغ) — أيقونة لا نص.
  const crumb = '.nearby-sheet__crumb + .nearby-sheet__crumb::before { content: "‹"; font-size: 10px; }';
  assert.equal(scaleCssFontSizes(crumb), crumb);
  // pseudo-element بنص حقيقي (content: '') يُحجَّم.
  const realPseudo = '.real::after { content: ""; font-size: 13px; }';
  assert.ok(scaleCssFontSizes(realPseudo).includes(SCALED('13px')), 'نص pseudo حقيقي يُحجَّم');

  // خط أيقونات موسوم بـ font-family الأيقونات.
  const iconFont = ".icon-font { font-family: 'Material Icons'; font-size: 24px; }";
  assert.equal(scaleCssFontSizes(iconFont), iconFont);

  // قائمة الرموز غير النصية المعروفة (avatars/إيموجي).
  for (const rule of [
    '.comment-avatar-fallback { font-size: 14px; }',
    '.unified-story-avatar-fallback { font-size: 24px; }',
    '.aani-call-avatar-active { width: 110px; height: 110px; font-size: 36px; }',
    '.aani-call-avatar-outgoing{font-size:36px}',
    '.twemoji-image { font-size: 16px; }',
  ]) {
    assert.equal(scaleCssFontSizes(rule), rule, `رمز غير نصي ثابت: ${rule}`);
  }

  // آلية السمة/الصنف الصريحة.
  const attrRule = '.icon-box[data-font-scale="off"] { font-size: 22px; }';
  assert.equal(scaleCssFontSizes(attrRule), attrRule);
  const classRule = '.font-scale-off { font-size: 22px; }';
  assert.equal(scaleCssFontSizes(classRule), classRule);
  // تعليق الإيقاف داخل القاعدة.
  const commentRule = '.badge { /* font-scale: off — شارة */ font-size: 18px; }';
  assert.equal(scaleCssFontSizes(commentRule), commentRule);

  // نص حقيقي بجوار الرموز يُحجَّم.
  const textRule = '.caption { font-size: 13px; }';
  assert.ok(scaleCssFontSizes(textRule).includes(SCALED('13px')));

  // SVG icon: عرض/ارتفاع وسمات لا تُلمس (لا تصريح font-size أصلاً).
  const svgIcon = 'const coin = <svg width={16} height={16} data-font-scale="off"><text fontSize="11">$</text></svg>;';
  assert.equal(scaleInlineFontSizeSource(svgIcon), svgIcon);
});

test('أنماط React المضمّنة وstyle.fontSize و<style> وvar/clamp: تُحجَّم والخصائص الأخرى لا تُلمس', () => {
  const source = [
    "import React from 'react';",
    "const style = { fontSize: 13, lineHeight: 1.6, width: 24 };",
    "const title = { fontSize: '18px', fontWeight: 700 };",
    "const tiny = { fontSize: 0, height: 20 };",
    "const rem = { fontSize: '1.1rem' };",
    "const fallback = { fontSize: 'var(--missing, 14px)' };",
    'const icon = <Icon size={24} strokeWidth={1.5} />;',
    "const css = `.x { font-size: 21px; width: 12px; direction: rtl; }`;",
  ].join('\n');
  const out = scaleInlineFontSizeSource(source);
  assert.ok(out.includes(`fontSize: 'calc(13px * ${SCALE_REF})'`));
  assert.ok(out.includes(`fontSize: 'calc(18px * ${SCALE_REF})'`));
  assert.ok(out.includes(`fontSize: 'calc(1.1rem * ${SCALE_REF})'`));
  assert.ok(out.includes(`fontSize: 'var(--missing, calc(14px * ${SCALE_REF}))'`));
  assert.ok(out.includes('fontSize: 0'), 'الصفر يبقى صفراً');
  assert.ok(out.includes('size={24}'), 'أحجام الأيقونات لا تُلمس');
  assert.ok(out.includes('strokeWidth={1.5}'));
  assert.ok(out.includes('width: 24'));
  assert.ok(out.includes('height: 20'));
  assert.ok(out.includes('lineHeight: 1.6'));
  assert.ok(out.includes('fontWeight: 700'));

  // CSS داخل <style> يُحجَّم، وبقية القيم تبقى.
  const withCss = scaleSourceText(source);
  assert.match(withCss, /\.x \{ font-size: calc\(21px \* var\(--app-font-scale, 1\)\); width: 12px; direction: rtl; \}/);
  // idempotent.
  assert.equal(scaleSourceText(withCss), withCss);

  // إسنادات DOM: نص ونص template ورقم.
  const dom = [
    "content.style.fontSize = '18px';",
    'content.style.fontSize = 18;',
    'content.style.fontSize = `18px`;',
    'content.style.fontSize = `${base}px`;',
  ].join('\n');
  const domOut = scaleInlineFontSizeSource(dom);
  assert.ok(domOut.includes(`content.style.fontSize = 'calc(18px * ${SCALE_REF})';`));
  assert.equal(domOut.includes('content.style.fontSize = 18;'), false, 'الرقم يُحوَّل إلى نص calc');
  assert.ok(domOut.includes(`content.style.fontSize = \`calc(18px * ${SCALE_REF})\`;`));
  assert.ok(domOut.includes('content.style.fontSize = `${base}px`;'), 'ديناميكي template لا يُلمس هنا');
});

test('تعليق font-scale: off في المصدر يُبقي القيمة (أيقونات/بيانات/معاينة) والتشغيل scaledFontSize يحجّم الديناميكي', () => {
  const source = [
    '// font-scale: off — رمز زر',
    "const addIcon = { fontSize: '30px', lineHeight: 1 };",
    '// font-scale: off — بيانات طبقة',
    'const layer = { fontSize: storyTextFontSize };',
    'const preview = {',
    '  // font-scale: off — معاينة مطلقة',
    '  fontSize: `${fontSize}px`,',
    '};',
    'const live = { fontSize: scaledFontSize(layer.fontSize ?? 30) };',
  ].join('\n');
  const out = scaleInlineFontSizeSource(source);
  assert.ok(out.includes("fontSize: '30px'"), 'الأيقونة الموسومة لا تُحجَّم');
  assert.ok(out.includes('fontSize: storyTextFontSize'), 'بيانات الطبقة الموسومة لا تُحجَّم');
  assert.ok(out.includes('fontSize: `${fontSize}px`'), 'المعاينة المطلقة الموسومة لا تُحجَّم');
  assert.ok(out.includes('scaledFontSize(layer.fontSize ?? 30)'), 'القيمة الديناميكية تبقى مغلّفة');
  assert.equal(scaledFontSize(18), SCALED('18px'));
  assert.equal(scaledFontSize(0), '0px');
  assert.equal(scaledFontSize(undefined), undefined);
  assert.equal(scaledFontSize(null), undefined);
  // البديل الصريح للأيقونات الثابتة: لا يُحوَّل ولا يعتمد على تعليق يزيله تحويل JSX.
  assert.equal(unscaledFontSize(18), '18px');
  assert.equal(scaleInlineFontSizeSource('const icon = { fontSize: unscaledFontSize(30) };'),
    'const icon = { fontSize: unscaledFontSize(30) };');
});

test('قصص: حجم طبقات النص المحفوظ مستقل عن مقياس التطبيق وبلا scaledFontSize', () => {
  const storyFiles = [
    'components/story/StoryMediaStage.tsx',
    'components/StoryCreationEditor.tsx',
    'components/story/TextOnlyStoryCanvas.tsx',
    'components/StoryEditorTools.tsx',
    'components/StoryComposerSheet.tsx',
  ];
  for (const file of storyFiles) {
    const source = read(file);
    assert.equal(source.includes('scaledFontSize'), false, `${file}: لا scaledFontSize`);
    assert.match(source, /font-scale:\s*off/, `${file}: تعليق عزل محتوى القصة`);
  }

  // الحجم الأصلي المحفوظ يبقى كما هو في كل مواضع العرض والتحرير.
  assert.ok(
    read('components/story/StoryMediaStage.tsx')
      .includes("fontSize: textLayer.fontSize ?? (currentStory.media_type === 'text' ? 30 : undefined)"),
    'عارض القصة يحفظ حجم الطبقة',
  );
  assert.ok(read('components/StoryCreationEditor.tsx').includes('fontSize: layer.fontSize ?? 30'));
  assert.ok(read('components/story/TextOnlyStoryCanvas.tsx').includes('fontSize: layer.fontSize ?? 30'));
  assert.ok(read('components/StoryEditorTools.tsx').includes('fontSize: activeFontSize'));
  assert.ok(
    read('components/StoryComposerSheet.tsx')
      .includes('fontSize: layer.fontSize ? `${layer.fontSize * 0.22}px` : undefined'),
    'معاينة الأرشيف تحتفظ بنسبة 0.22 الأصلية',
  );

  // تحويلات الطبقة (scale/rotation) ومواضعها لم تتغير.
  const stage = read('components/story/StoryMediaStage.tsx');
  assert.ok(
    stage.includes('transform: `translate(-50%, -50%) scale(${textLayer.scale ?? 1}) rotate(${textLayer.rotation ?? 0}deg)`'),
    'scale/rotation محفوظان',
  );
  assert.ok(stage.includes('top: `${textLayer.y}%`') && stage.includes('left: `${textLayer.x}%`'), 'موضع الطبقة محفوظ');
  assert.ok(
    read('components/StoryComposerSheet.tsx')
      .includes('transform: `translate(-50%, -50%) scale(${layer.scale ?? 1}) rotate(${layer.rotation ?? 0}deg)`'),
    'تحويل معاينة الأرشيف محفوظ',
  );

  // نصوص واجهة المحرر نفسها تبقى بأصناف Tailwind المحجَّمة (تتبع المقياس).
  const editor = read('components/StoryEditorTools.tsx');
  assert.ok(editor.includes('text-[12px] text-white/60'), 'عنوان واجهة محرر النص يتبع المقياس');
  assert.ok(editor.includes('aria-label="حجم خط الستوري"'), 'أداة حجم خط الستوري موجودة');
});

test('ماسح مستقل: لا حجم نص ثابت غير محجَّم ولا قيمة ديناميكية/سمة غير مغطاة في مصادر الواجهة', () => {
  const files = listUiSourceFiles(srcDir);
  assert.ok(files.length > 100, 'مسح مصادر واجهة المستخدم يجد الملفات فعلاً');
  const uncovered: string[] = [];

  for (const relative of files) {
    const source = read(relative);
    const transformed = scaleSourceText(source);
    const originalHits = scanSource(relative, source);
    const transformedHits = scanSource(relative, transformed);

    const keyed = new Map<string, ScanHit[]>();
    for (const hit of transformedHits) {
      const list = keyed.get(hit.kind) ?? [];
      list.push(hit);
      keyed.set(hit.kind, list);
    }
    const counters = new Map<string, number>();
    const nextTransformedHit = (kind: ScanHit['kind']): ScanHit | undefined => {
      const ordinal = counters.get(kind) ?? 0;
      counters.set(kind, ordinal + 1);
      return keyed.get(kind)?.[ordinal];
    };

    for (const hit of originalHits) {
      const after = nextTransformedHit(hit.kind);
      const line = source.slice(0, hit.index).split('\n').length;
      const where = `${relative}:${line}`;

      if (hit.kind === 'css') {
        if (hit.exempt || !hit.hasFixed) continue;
        const transformedValue = after?.value ?? '';
        const covered = transformedValue.includes(APP_FONT_SCALE_VAR)
          || !containsNonZeroFixedLength(transformedValue);
        if (!covered) uncovered.push(`${where} css font-size: ${hit.value}`);
        continue;
      }

      if (hit.kind === 'jsxFontSizeAttr') {
        if (!hit.exempt) {
          uncovered.push(`${where} JSX fontSize attribute needs data-font-scale="off" or marker: ${hit.value}`);
        }
        continue;
      }

      // fontSizeProp / fontSizeAssign
      if (hit.exempt) continue;
      if (!hit.literal) {
        if (!hit.covered) {
          uncovered.push(`${where} dynamic ${hit.kind} must use scaledFontSize() or marker: ${hit.value}`);
        }
        continue;
      }
      if (!hit.hasFixed) continue;
      const transformedValue = after?.value ?? '';
      const covered = transformedValue.includes(APP_FONT_SCALE_VAR)
        || transformedValue.includes('scaledFontSize(')
        || !containsNonZeroFixedLength(transformedValue);
      if (!covered) {
        uncovered.push(`${where} ${hit.kind} not scaled: ${hit.value}`);
      }
    }
  }

  assert.deepEqual(uncovered, [], `حجم ثابت/ديناميكي غير مغطى:\n${uncovered.join('\n')}`);
});

test('برنامج Vite المساعد مربوط بكل إعدادات Vite (التطبيق والاختبار وأداء الريلز)', () => {
  for (const configName of ['vite.config.ts', 'vite.test.config.ts', 'vite.reels-perf.config.ts']) {
    const config = readApp(configName);
    assert.match(config, /textScalePlugin/, `${configName} يستورد البرنامج المساعد`);
    assert.match(config, /plugins:\s*\[[\s\S]*textScalePlugin\(\)/, `${configName} يفعّل تحجيم النصوص`);
  }
});

test('نص المقياس المبكر في <head> يُضاف مرة واحدة وبقيم النطاق 12–24', () => {
  const html = '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>';
  const out = injectFontScaleBootScript(html);
  assert.equal(out.includes('data-aani-font-scale-boot'), true);
  assert.ok(out.includes(`'--app-font-scale'`));
  assert.ok(out.includes('String(size / 16)'));
  assert.ok(out.includes('value >= 12 && value <= 24'));
  assert.equal(injectFontScaleBootScript(out), out, 'لا يُضاف مرتين');
  assert.ok(FONT_SCALE_BOOT_SCRIPT.startsWith('<script'));
  assert.ok(FONT_SCALE_BOOT_SCRIPT.endsWith('</script>'));
});

test('النطاق 12–24 والحجم الافتراضي 16 يبقيان كما هما', () => {
  assert.equal(MIN_FONT_SIZE, 12);
  assert.equal(MAX_FONT_SIZE, 24);
  assert.equal(DEFAULT_FONT_SIZE, 16);
  assert.equal(normalizeFontSize(12), 12);
  assert.equal(normalizeFontSize(16), 16);
  assert.equal(normalizeFontSize(24), 24);
  assert.equal(normalizeFontSize(11), 12);
  assert.equal(normalizeFontSize(25), 24);
});
