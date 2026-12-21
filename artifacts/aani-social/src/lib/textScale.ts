/**
 * تحجيم نصوص واجهة المستخدم — آلية مركزية قابلة للصيانة:
 *
 * كل حجم خط ثابت (px أو rem) يُكتب في:
 * - CSS المباشر (index.css وProfilePage.css وconsole.css وSuspensionScreen.css)،
 * - أصناف Tailwind العشوائية مثل text-[13px] (Tailwind يولّد منها font-size: 13px)،
 * - أنماط inline في React/JSX مثل fontSize: 13 أو fontSize: '18px'،
 * - وسوم <style> المكتوبة داخل المكوّنات مثل CallManager.
 *
 * يُحوَّل وقت البناء إلى:
 *   calc(<الحجم> * var(--app-font-scale, 1))
 * فلا يبقى حجم خط ثابت خارج المقياس. لا تُلمس الأبعاد غير النصية (width/height/
 * padding/margin/border/gap) ولا أوزان الخطوط ولا اتجاه RTL.
 *
 * التحويل idempotent: القيمة المحجَّمة أصلاً (تحتوي --app-font-scale) لا يُعاد
 * ضربها. القيمة 0 تبقى 0، والقيم التي تستعمل var( أخرى تُترك لصاحبها.
 */

export const APP_FONT_SCALE_VAR = '--app-font-scale';
const SCALE_VAR_REFERENCE = `var(${APP_FONT_SCALE_VAR}, 1)`;

// تصريح font-size في CSS (يتجاهل --font-size-* وfont-size-adjust).
const FONT_SIZE_DECLARATION = /(?<![\w-])font-size(\s*:\s*)([^;}{]+)/g;
// fontSize الرقمي في style object (fontSize: 13) — لا يطابق font-size.
const INLINE_NUMERIC_FONT_SIZE = /(\bfontSize\s*:\s*)(\d+(?:\.\d+)?)(?=\s*[,}])/g;
// fontSize النصي بالبكسل/rem (fontSize: '18px' أو fontSize: "1.2rem").
const INLINE_STRING_FONT_SIZE = /(\bfontSize\s*:\s*)(['"])(\d+(?:\.\d+)?)(px|rem)\2/g;
const FIXED_LENGTH = /(\d+(?:\.\d+)?)(px|rem)\b/g;

/** هل القيمة محجَّمة مسبقاً بمتغيّر المقياس؟ */
export function isScaledFontSizeValue(value: string): boolean {
  return value.includes(APP_FONT_SCALE_VAR);
}

/** يحوّل كل px/rem في قيمة CSS إلى calc(... * var(--app-font-scale, 1)). */
function scaleLengths(value: string): string {
  if (!value || isScaledFontSizeValue(value) || value.includes('var(')) return value;
  return value.replace(FIXED_LENGTH, (match, amount: string, unit: string) => {
    if (Number(amount) === 0) return match;
    return `calc(${amount}${unit} * ${SCALE_VAR_REFERENCE})`;
  });
}

/** يحوّل قيمة تصريح font-size واحدة (px/rem/clamp...) إلى مقياس النص. */
export function scaleFontSizeValue(value: string): string {
  return scaleLengths(value);
}

/** يحوّل كل تصريحات font-size في CSS أو في نص CSS داخل TSX/JS. */
export function scaleCssFontSizes(css: string): string {
  if (!css) return css;
  return css.replace(
    FONT_SIZE_DECLARATION,
    (match, separator: string, value: string) => {
      const next = scaleFontSizeValue(value);
      return next === value ? match : `font-size${separator}${next}`;
    },
  );
}

/** يحوّل أنماط fontSize المضمّنة (رقم أو نص px/rem) في مصدر React/TypeScript. */
export function scaleInlineFontSizeSource(source: string): string {
  if (!source) return source;
  const numeric = source.replace(
    INLINE_NUMERIC_FONT_SIZE,
    (match, prefix: string, amount: string) => {
      if (Number(amount) === 0) return match;
      return `${prefix}'calc(${amount}px * ${SCALE_VAR_REFERENCE})'`;
    },
  );
  return numeric.replace(
    INLINE_STRING_FONT_SIZE,
    (match, prefix: string, quote: string, amount: string, unit: string) => {
      if (Number(amount) === 0) return match;
      return `${prefix}${quote}calc(${amount}${unit} * ${SCALE_VAR_REFERENCE})${quote}`;
    },
  );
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
