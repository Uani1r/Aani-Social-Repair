/**
 * تحجيم نصوص واجهة المستخدم — آلية مركزية قابلة للصيانة:
 *
 * كل حجم خط ثابت (px أو rem) يُكتب في:
 * - CSS المباشر (index.css وProfilePage.css وconsole.css وSuspensionScreen.css)،
 * - أصناف Tailwind العشوائية مثل text-[13px] (Tailwind يولّد منها font-size: 13px)،
 * - أنماط inline في React/JSX مثل fontSize: 13 أو fontSize: '18px'،
 * - وسوم <style> المكتوبة داخل المكوّنات مثل CallManager،
 * - إسنادات DOM مثل element.style.fontSize = '18px'.
 *
 * يُحوَّل وقت البناء إلى:
 *   calc(<الحجم> * var(--app-font-scale, 1))
 * فلا يبقى حجم خط ثابت خارج المقياس. لا تُلمس الأبعاد غير النصية (width/height/
 * padding/margin/border/gap) ولا أوزان الخطوط ولا اتجاه RTL.
 *
 * حماية الأيقونات والرموز غير النصية (آلية صريحة لا استثناءات عشوائية):
 * 1. صنف/سمة على القاعدة: selector يحمل `[data-font-scale="off"]` أو `.font-scale-off`
 *    أو `/* font-scale: off *\/` داخل القاعدة → لا يُحجَّم أي font-size فيها.
 * 2. رموز pseudo-element: قاعدة تحمل `::before/::after` و`content` بنص غير فارغ
 *    مثل "‹" تُعامل كرمز أيقوني ولا يُحجَّم font-size فيها.
 * 3. خطوط الأيقونات: قاعدة تحمل font-family مثل Material Icons/Font Awesome
 *    تُعامل كأيقونة ولا يُحجَّم font-size فيها.
 * 4. قائمة مسماة صريحة للرموز غير النصية المعروفة (UNSCALED_NON_TEXT_SELECTORS):
 *    صور الإيموجي، أحرف avatars داخل دوائر ثابتة، avatars المكالمات.
 * 5. السمة `data-font-scale="off"` على عنصر DOM تُبقي CSS الخاص به مطابقاً.
 *    (سمات SVG مثل fontSize="11" لا يغيّرها المحوّل؛ الاختبار يقصرها على أيقونات
 *    SVG معلَّمة.)
 * 6. في المصدر inline: تعليق `font-scale: off` على السطر أو السطر السابق يبقي
 *    القيمة كما هي (بيانات طبقة قصة، أيقونة، معاينة حجم مطلقة).
 * 7. القيم الديناميكية في style تُحجَّم وقت التشغيل عبر `scaledFontSize(px)`
 *    (لا تُستعمل لطبقات القصص المحفوظة: حجمها يختاره المنشئ ويبقى ثابتاً).
 * 8. الرموز ذات القيمة الثابتة التي قد يلتهم المحوّل تعليقها (تحويل JSX يحذف
 *    التعليقات) تُكتب عبر `unscaledFontSize(px)` — تعبير ديناميكي لا يحوّله
 *    المحوّل ويبقى ثابتاً وقت التشغيل (plus/★ وغيرها).
 *
 * التحويل idempotent: القيمة المحجَّمة أصلاً (مضروبة في --app-font-scale) لا
 * يُعاد ضربها. القيمة 0 تبقى 0، والقيم التي تستعمل var( أخرى تُحفظ أسماؤها
 * وتُحجَّم fallback الخاصة بها فقط.
 */

export const APP_FONT_SCALE_VAR = '--app-font-scale';
export const APP_FONT_SCALE_ATTR = 'data-font-scale';
export const APP_FONT_SCALE_OFF_CLASS = 'font-scale-off';
export const FONT_SCALE_EXEMPT_MARKER = /font-scale\s*:\s*off\b/;
const SCALE_VAR_REFERENCE = `var(${APP_FONT_SCALE_VAR}, 1)`;

/** أنماط selectors لرموز غير نصية معروفة لا تتبع حجم نص التطبيق (list صريحة). */
export const UNSCALED_NON_TEXT_SELECTORS: readonly RegExp[] = [
  /\.twemoji-image\b/, // صور الإيموجي: أبعادها بالبكسل في TwemojiText
  /\.comment-avatar-fallback\b/, // حرف داخل دائرة avatar ثابتة 36px
  /\.unified-story-avatar-fallback\b/, // حرف داخل دائرة avatar القصة الثابتة
  /\.aani-call-avatar(?:-[a-z-]+)?\b/, // أحرف avatar مكالمة بأحجام 44/36/22px
  /\.aani-susp__avatar-fallback\b/, // حرف avatar شاشة الإيقاف
];

/** خطوط الأيقونات التي تُبقي font-size خاصاً بها (رمز يُحجَّم بأبعاده لا بالنص). */
const ICON_FONT_FAMILY = /(?:font\s*awesome|material\s*(?:icons|symbols)|ionicons|bootstrap\s*icons|phosphor|icomoon|iconfont)/i;

// تصريح font-size في CSS (يتجاهل --font-size-* وfont-size-adjust).
const FONT_SIZE_DECLARATION = /(?<![\w-])font-size(\s*:\s*)([^;}{]+)/g;
// fontSize الرقمي في style object (fontSize: 13) — لا يطابق font-size.
const INLINE_NUMERIC_FONT_SIZE = /(\bfontSize\s*:\s*)(\d+(?:\.\d+)?)(?=\s*(?:[,}]|as\b))/g;
// fontSize النصي (أي قيمة CSS بين علامتي تنصيص: '18px' أو 'var(--x, 13px)').
const INLINE_STRING_FONT_SIZE = /(\bfontSize\s*:\s*)(['"])([^'"\n]+)\2/g;
// fontSize داخل template literal ثابت القيمة: `18px` (بلا ${}).
const INLINE_TEMPLATE_FONT_SIZE = /(\bfontSize\s*:\s*)(`)(\d+(?:\.\d+)?)(px|rem)\2/g;
// إسناد DOM مباشر: element.style.fontSize = '18px' | 18 | `18px`.
const DOM_STYLE_STRING_FONT_SIZE = /(\.style\.fontSize\s*=\s*)(['"])([^'"\n]+)\2/g;
const DOM_STYLE_NUMERIC_FONT_SIZE = /(\.style\.fontSize\s*=\s*)(\d+(?:\.\d+)?)(?=\s*(?:;|,|\n|$))/g;
const DOM_STYLE_TEMPLATE_FONT_SIZE = /(\.style\.fontSize\s*=\s*)(`)(\d+(?:\.\d+)?)(px|rem)\2/g;
const FIXED_LENGTH = /(\d+(?:\.\d+)?)(px|rem)\b/gi;

// حدّ ضرب محجَّم مسبقاً: القيمة × var(--app-font-scale) أو العكس.
const SCALED_TERM = /(?:\d+(?:\.\d+)?)(?:px|rem)\s*\*\s*var\(\s*--app-font-scale\s*(?:,\s*[^()]*)?\)|var\(\s*--app-font-scale\s*(?:,\s*[^()]*)?\)\s*\*\s*\d+(?:\.\d+)?(?:px|rem)/gi;
const SENTINEL_START = '\uE000';
const SENTINEL_END = '\uE001';

/** هل القيمة محجَّمة مسبقاً بمتغيّر المقياس؟ */
export function isScaledFontSizeValue(value: string): boolean {
  return value.includes(APP_FONT_SCALE_VAR);
}

/** قيمة font-size نصّية محجَّمة من رقم بكسل وقت التشغيل (للقيم الديناميكية). */
export function scaledFontSize(pixels: number | null | undefined): string | undefined {
  if (pixels === null || pixels === undefined) return undefined;
  if (!Number.isFinite(pixels)) return undefined;
  if (pixels === 0) return '0px';
  return `calc(${pixels}px * ${SCALE_VAR_REFERENCE})`;
}

/** قيمة font-size نصّية ثابتة بلا تحجيم وقت التشغيل (رمز/أيقونة تبقى بحجمها). */
export function unscaledFontSize(pixels: number): string {
  return `${pixels}px`;
}

function isIdentChar(char: string): boolean {
  return /[A-Za-z0-9_-]/.test(char);
}

/**
 * يحوّل كل طول px/rem ثابت في قيمة CSS إلى calc(... * var(--app-font-scale, 1)).
 * - يحافظ على أسماء المتغيرات (`var(--font-size-2px)` لا يُلمس).
 * - يحجّم fallback داخل `var(--x, 13px)` فقط.
 * - يحجّم داخل calc()/clamp()/min()/max() مع بقاء `vw` وغيرها كما هي.
 * - لا يضاعف القيمة المحجَّمة مسبقاً (محمية بحاجز داخلي).
 */
export function scaleLengths(value: string): string {
  if (!value) return value;

  const protectedTerms: string[] = [];
  let protectedValue = value.replace(SCALED_TERM, match => {
    protectedTerms.push(match);
    return `${SENTINEL_START}${protectedTerms.length - 1}${SENTINEL_END}`;
  });

  protectedValue = scaleValueTokens(protectedValue);
  return protectedValue.replace(
    new RegExp(`${SENTINEL_START}(\\d+)${SENTINEL_END}`, 'g'),
    (_match, index: string) => protectedTerms[Number(index)] ?? '',
  );
}

/** ماسح قيمة CSS: يحجّم literals خارج أسماء var() ويحجّم fallback var() بداخلها. */
function scaleValueTokens(value: string): string {
  let out = '';
  let index = 0;
  while (index < value.length) {
    const char = value[index];

    if (char === '"' || char === "'") {
      const end = readStringEnd(value, index);
      out += value.slice(index, end);
      index = end;
      continue;
    }

    if (isIdentChar(char) && !/\d/.test(char)) {
      let end = index + 1;
      while (end < value.length && isIdentChar(value[end])) end += 1;
      const token = value.slice(index, end);
      if (value[end] === '(' && token.toLowerCase() === 'var') {
        const close = findMatchingParen(value, end);
        if (close !== -1) {
          const inner = value.slice(end + 1, close);
          const comma = findTopLevelComma(inner);
          if (comma === -1) {
            out += `${token}(${inner})`;
          } else {
            const name = inner.slice(0, comma);
            const fallback = inner.slice(comma + 1);
            out += `${token}(${name},${scaleValueTokens(fallback)})`;
          }
          index = close + 1;
          continue;
        }
      }
      out += token;
      index = end;
      continue;
    }

    const previous = index > 0 ? value[index - 1] : '';
    const lengthMatch = (char === '.' || /\d/.test(char))
      && !isIdentChar(previous) && previous !== '.'
      ? /^(\d+(?:\.\d+)?)(px|rem)\b/i.exec(value.slice(index))
      : null;
    if (lengthMatch) {
      const amount = lengthMatch[1];
      const unit = lengthMatch[2];
      if (Number(amount) === 0) {
        out += lengthMatch[0];
      } else {
        out += `calc(${amount}${unit} * ${SCALE_VAR_REFERENCE})`;
      }
      index += lengthMatch[0].length;
      continue;
    }

    out += char;
    index += 1;
  }
  return out;
}

function readStringEnd(value: string, start: number): number {
  const quote = value[start];
  let index = start + 1;
  while (index < value.length) {
    if (value[index] === '\\') {
      index += 2;
      continue;
    }
    if (value[index] === quote) return index + 1;
    index += 1;
  }
  return value.length;
}

function findMatchingParen(value: string, openIndex: number): number {
  let depth = 0;
  let index = openIndex;
  while (index < value.length) {
    const char = value[index];
    if (char === '"' || char === "'") {
      index = readStringEnd(value, index);
      continue;
    }
    if (char === '(') depth += 1;
    if (char === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
    index += 1;
  }
  return -1;
}

function findTopLevelComma(value: string): number {
  let depth = 0;
  let index = 0;
  while (index < value.length) {
    const char = value[index];
    if (char === '"' || char === "'") {
      index = readStringEnd(value, index);
      continue;
    }
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    else if (char === ',' && depth === 0) return index;
    index += 1;
  }
  return -1;
}

/** يحوّل قيمة تصريح font-size واحدة (px/rem/var fallback/clamp...) إلى مقياس النص. */
export function scaleFontSizeValue(value: string): string {
  return scaleLengths(value);
}

type CssRuleContext = {
  selector: string;
  body: string;
};

function findRuleContext(css: string, declarationIndex: number): CssRuleContext | null {
  let depth = 0;
  let open = -1;
  for (let index = declarationIndex - 1; index >= 0; index -= 1) {
    const char = css[index];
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
  while (selectorEnd > 0 && /\s/.test(css[selectorEnd - 1])) selectorEnd -= 1;
  let selectorStart = selectorEnd;
  while (selectorStart > 0 && !/[{};]/.test(css[selectorStart - 1])) selectorStart -= 1;
  const selector = css.slice(selectorStart, selectorEnd).trim();

  let bodyDepth = 0;
  let close = -1;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') bodyDepth += 1;
    else if (css[index] === '}') {
      bodyDepth -= 1;
      if (bodyDepth === 0) {
        close = index;
        break;
      }
    }
  }
  const body = css.slice(open + 1, close === -1 ? css.length : close);
  return { selector, body };
}

function isPseudoElementSelector(selector: string): boolean {
  return /::?(?:before|after)\b/.test(selector);
}

function ruleHasGlyphContent(body: string): boolean {
  const match = /(?:^|[;{\s])content\s*:\s*(['"])([\s\S]*?)\1/.exec(body);
  return Boolean(match && match[2].trim().length > 0);
}

function ruleUsesIconFont(body: string): boolean {
  const match = /(?:^|[;{\s])font-family\s*:\s*([^;}{]+)/.exec(body);
  return Boolean(match && ICON_FONT_FAMILY.test(match[1]));
}

/** هل القاعدة (selector/body) محمية من تحجيم النص؟ */
function isRuleExempt(rule: CssRuleContext): boolean {
  const { selector, body } = rule;
  if (!selector) return false;
  if (
    selector.includes(`${APP_FONT_SCALE_ATTR}`) && /\[\s*data-font-scale\s*=\s*["']off["']\s*\]/.test(selector)
  ) {
    return true;
  }
  if (selector.includes(`.${APP_FONT_SCALE_OFF_CLASS}`)) return true;
  if (FONT_SCALE_EXEMPT_MARKER.test(body)) return true;
  if (UNSCALED_NON_TEXT_SELECTORS.some(pattern => pattern.test(selector))) return true;
  if (isPseudoElementSelector(selector) && ruleHasGlyphContent(body)) return true;
  if (ruleUsesIconFont(body)) return true;
  return false;
}

function hasSourceExemption(source: string, index: number): boolean {
  const lineStart = source.lastIndexOf('\n', index - 1) + 1;
  const lineEndIndex = source.indexOf('\n', index);
  const lineEnd = lineEndIndex === -1 ? source.length : lineEndIndex;
  if (FONT_SCALE_EXEMPT_MARKER.test(source.slice(lineStart, lineEnd))) return true;
  if (lineStart > 0) {
    const previousStart = source.lastIndexOf('\n', lineStart - 2) + 1;
    if (FONT_SCALE_EXEMPT_MARKER.test(source.slice(previousStart, lineStart - 1))) return true;
    if (previousStart > 0) {
      const earlierStart = source.lastIndexOf('\n', previousStart - 2) + 1;
      if (FONT_SCALE_EXEMPT_MARKER.test(source.slice(earlierStart, previousStart - 1))) return true;
    }
  }
  return false;
}

/** يحوّل كل تصريحات font-size في CSS أو في نص CSS داخل TSX/JS. */
export function scaleCssFontSizes(css: string): string {
  if (!css) return css;
  return css.replace(
    FONT_SIZE_DECLARATION,
    (match, separator: string, value: string, offset: number) => {
      if (hasSourceExemption(css, offset)) return match;
      const rule = findRuleContext(css, offset);
      if (rule && isRuleExempt(rule)) return match;
      const next = scaleFontSizeValue(value);
      return next === value ? match : `font-size${separator}${next}`;
    },
  );
}

/** يحوّل أنماط fontSize المضمّنة وإسنادات DOM في مصدر React/TypeScript/JavaScript. */
export function scaleInlineFontSizeSource(source: string): string {
  if (!source) return source;

  let output = source;
  output = output.replace(
    INLINE_NUMERIC_FONT_SIZE,
    (match, prefix: string, amount: string, offset: number) => {
      if (Number(amount) === 0 || hasSourceExemption(output, offset)) return match;
      return `${prefix}'calc(${amount}px * ${SCALE_VAR_REFERENCE})'`;
    },
  );

  output = output.replace(
    INLINE_TEMPLATE_FONT_SIZE,
    (match, prefix: string, quote: string, amount: string, unit: string, offset: number) => {
      if (Number(amount) === 0 || hasSourceExemption(output, offset)) return match;
      return `${prefix}${quote}calc(${amount}${unit} * ${SCALE_VAR_REFERENCE})${quote}`;
    },
  );

  output = output.replace(
    INLINE_STRING_FONT_SIZE,
    (match, prefix: string, quote: string, inner: string, offset: number) => {
      if (hasSourceExemption(output, offset)) return match;
      const next = scaleFontSizeValue(inner);
      if (next === inner) return match;
      return `${prefix}${quote}${next}${quote}`;
    },
  );

  output = output.replace(
    DOM_STYLE_STRING_FONT_SIZE,
    (match, prefix: string, quote: string, inner: string, offset: number) => {
      if (hasSourceExemption(output, offset)) return match;
      const next = scaleFontSizeValue(inner);
      if (next === inner) return match;
      return `${prefix}${quote}${next}${quote}`;
    },
  );

  output = output.replace(
    DOM_STYLE_TEMPLATE_FONT_SIZE,
    (match, prefix: string, quote: string, amount: string, unit: string, offset: number) => {
      if (Number(amount) === 0 || hasSourceExemption(output, offset)) return match;
      return `${prefix}${quote}calc(${amount}${unit} * ${SCALE_VAR_REFERENCE})${quote}`;
    },
  );

  output = output.replace(
    DOM_STYLE_NUMERIC_FONT_SIZE,
    (match, prefix: string, amount: string, offset: number) => {
      if (Number(amount) === 0 || hasSourceExemption(output, offset)) return match;
      return `${prefix}'calc(${amount}px * ${SCALE_VAR_REFERENCE})'`;
    },
  );

  return output;
}

/** يحوّل CSS وأساليب React معاً (نص واحد يُمرَّر للبرنامج المساعد في Vite). */
export function scaleSourceText(source: string): string {
  if (!source) return source;
  return scaleCssFontSizes(scaleInlineFontSizeSource(source));
}

/** نص مبكر لعنصر <head>: يستعيد حجم النص المحفوظ قبل الرسم الأول (بلا وميض). */
export const FONT_SCALE_BOOT_SCRIPT = [
  '<script data-aani-font-scale-boot>',
  '  (function () {',
  '    var size = 16;',
  '    try {',
  "      var raw = window.localStorage.getItem('app_font_size');",
  '      var value = raw === null || raw === "" ? NaN : Number(raw);',
  '      if (Number.isFinite(value) && value >= 12 && value <= 24) size = Math.round(value);',
  '    } catch (error) {}',
  '    try {',
  "      document.documentElement.style.setProperty('--app-font-scale', String(size / 16));",
  "      document.documentElement.style.setProperty('--app-font-size', size + 'px');",
  '    } catch (error) {}',
  '  })();',
  '</script>',
].join('\n');

/** يضيف نص المقياس المبكر إلى <head> مرة واحدة (كل صفحات HTML ونماذج الاختبار). */
export function injectFontScaleBootScript(html: string): string {
  if (!html || html.includes('data-aani-font-scale-boot')) return html;
  if (!/<\/head>/i.test(html)) return html;
  return html.replace(/<\/head>/i, `    ${FONT_SCALE_BOOT_SCRIPT}\n  </head>`);
}
