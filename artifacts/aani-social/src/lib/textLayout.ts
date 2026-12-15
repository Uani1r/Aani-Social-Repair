/**
 * تنسيق عرض الأسماء ونصوص المنشورات: اسم المستخدم كاملاً في سطر واحد دائماً
 * (بلا التفاف ولا truncate/ellipsis ولا قصّ، وحجم الخط يصغر تلقائياً بقدر طول
 * الاسم والمساحة المتاحة)، والشعارات لا تُضغط، والنص يحفظ ما كتبه المستخدم ولا
 * يُقتطع بعد «عرض المزيد».
 *
 * الحساب النقي هنا (بلا DOM) يُختبر مباشرةً، وتستعمله المكوّنات المشتركة
 * (`FitSingleLineName` و`UserIdentity` و`ExpandablePostText`) بدل تكرار القواعد
 * في كل موضع. القياس الفعلي للمحتوى والمساحة يقع في `FitSingleLineName`
 * (‏`scrollWidth` مقابل `clientWidth`)، وهذه الدوال تحسب الحجم والقرار النقيين.
 */

/** الاسم الأساسي: سطر واحد دائماً، بلا truncate/ellipsis ولا التفاف ولا قصّ. */
export const IDENTITY_NAME_CLASS = 'min-w-0 max-w-full whitespace-nowrap';

/** اسم المستخدم @: سطر مستقل باتجاه لاتيني، كاملاً بلا اقتطاع ولا ellipsis. */
export const IDENTITY_USERNAME_CLASS = 'min-w-0 max-w-full';

/** نص المنشور: فواصل أسطر المستخدم محفوظة، والكلمات والروابط الطويلة تلتف. */
export const POST_TEXT_CLASS = 'whitespace-pre-wrap break-words';

/**
 * الحجم الأساسي (احتياطي عند تعذّر قراءة CSS المحسوب)، والحد الأدنى المقروء
 * لحجم خط الاسم. الحد الأدنى 11px لا 8px: لا يُضغط الاسم إلى حجم غير مقروء
 * لإجباره على سطر واحد؛ وإن لم يتسع عنده يأخذ مساحة السطر كاملاً ثم ينتقل
 * إلى سطر ثانٍ عند الضرورة القصوى بدل أن يُقتطع أو يخرج عن الشاشة.
 */
export const NAME_BASE_FONT_SIZE_PX = 14;
export const NAME_MIN_FONT_SIZE_PX = 11;

/** حالات تخطيط الاسم: سطر واحد في مكانه، سطر كامل، أو سطران/أكثر للاسم الطويل جداً. */
export type NameFitMode = 'single-line' | 'full-width' | 'wrapped';

export const NAME_FIT_MODE_ATTR = 'data-name-fit';
export const NAME_ROW_ATTR = 'data-name-row';

/**
 * خطة عرض الاسم من القياسات الفعلية:
 * - `single-line`: يتسع في مساحته الحالية بالحجم الأساسي أو بحجم مصغّر لا يقل
 *   عن الحد الأدنى المقروء.
 * - `full-width`: لا يتسع بجانب العناصر المجاورة، فيأخذ عرض السطر كاملاً وتنزل
 *   العناصر المجاورة إلى سطر آخر (بالحجم الأساسي أو المصغّر).
 * - `wrapped`: لا يتسع حتى بعرض السطر كاملاً عند الحد الأدنى المقروء، فيُعرض
 *   كاملاً على أكثر من سطر بحجم مقروء بدل اقتطاعه أو إخراجه عن الشاشة.
 */
export function planNameFit({
  baseFontSize,
  minFontSize = NAME_MIN_FONT_SIZE_PX,
  fullWidth,
  minWidth,
  singleLineWidth,
  fullRowWidth,
}: {
  baseFontSize: number;
  minFontSize?: number;
  fullWidth: number;
  minWidth: number;
  singleLineWidth: number;
  fullRowWidth: number;
}): { mode: NameFitMode; fontSize: number } {
  const base = Number.isFinite(baseFontSize) && baseFontSize > 0
    ? baseFontSize
    : NAME_BASE_FONT_SIZE_PX;
  const floor = Number.isFinite(minFontSize) && minFontSize > 0
    ? Math.min(minFontSize, base)
    : Math.min(NAME_MIN_FONT_SIZE_PX, base);
  const fitted = (availableWidth: number): number => fitNameFontSize({
    baseFontSize: base,
    contentWidth: fullWidth,
    availableWidth,
    minFontSize: floor,
  });
  const single = Number.isFinite(singleLineWidth) ? Math.max(0, singleLineWidth) : 0;
  if (single <= 0) return { mode: 'single-line', fontSize: base };
  const full = Number.isFinite(fullRowWidth) ? Math.max(single, fullRowWidth) : single;
  if (!Number.isFinite(fullWidth) || fullWidth <= single) {
    return { mode: 'single-line', fontSize: base };
  }
  if (Number.isFinite(minWidth) && minWidth <= single) {
    return { mode: 'single-line', fontSize: fitted(single) };
  }
  if (fullWidth <= full) return { mode: 'full-width', fontSize: base };
  if (Number.isFinite(minWidth) && minWidth <= full) {
    return { mode: 'full-width', fontSize: fitted(full) };
  }
  return { mode: 'wrapped', fontSize: floor };
}

/** الفاصل بين الاسم والعنصر المجاور له (التاريخ) في السطر نفسه (بكسل). */
export const NAME_ROW_GAP_PX = 8;

type TextDirection = 'rtl' | 'ltr' | 'auto';

const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const LATIN_LETTER = /[A-Za-z\u00C0-\u024F]/;

/**
 * اتجاه الاسم: عربي وحده ⇒ rtl، ولاتيني/أرقام وحده ⇒ ltr، ومختلط ⇒ auto
 * (المتصفح يقرأ أول حرف قوي ويُبقي الأجزاء الأخرى صحيحة داخل السطر).
 */
export function textDirectionOf(text: string): TextDirection {
  const hasArabic = ARABIC_LETTER.test(text);
  const hasLatin = LATIN_LETTER.test(text);
  if (hasArabic && hasLatin) return 'auto';
  if (hasArabic) return 'rtl';
  if (hasLatin) return 'ltr';
  return 'auto';
}

/**
 * حجم خط الاسم الذي يتسع به في المساحة المتاحة (سطر واحد دائماً):
 *
 * يُصغَّر بنسبة العرض المقيس إلى المساحة المتاحة، ولا يزيد على الحجم الأساسي
 * ولا ينزل عن الحد الأدنى المقروء؛ فلا يُقصّ الاسم ولا يُخفي شيء منه. وإن لم
 * يتسع عند الحد الأدنى أخذ المساحة الكاملة ثم ينتقل إلى سطر ثانٍ عند الضرورة.
 * يُقرَّب التنصيف إلى 0.5px فلا يتغير الحجم مع كل قياس بلا داعٍ.
 */
export function fitNameFontSize({
  baseFontSize,
  contentWidth,
  availableWidth,
  minFontSize = NAME_MIN_FONT_SIZE_PX,
}: {
  baseFontSize: number;
  contentWidth: number;
  availableWidth: number;
  minFontSize?: number;
}): number {
  if (!Number.isFinite(baseFontSize) || baseFontSize <= 0) return NAME_BASE_FONT_SIZE_PX;
  const floor = Number.isFinite(minFontSize) && minFontSize > 0
    ? Math.min(minFontSize, baseFontSize)
    : baseFontSize;
  if (!Number.isFinite(contentWidth) || contentWidth <= 0) return baseFontSize;
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) return baseFontSize;
  if (contentWidth <= availableWidth) return baseFontSize;
  const fitted = Math.floor((baseFontSize * (availableWidth / contentWidth)) * 2) / 2;
  return Math.max(floor, Math.min(baseFontSize, fitted));
}

/**
 * هل يحتاج العنصر المجاور (التاريخ) إلى سطر أسفل الاسم؟
 *
 * يُقارن عرض الاسم عند الحد الأدنى المقروء (مقيس فعلاً، مستقل عن تخطيط السطر)
 * بالمساحة المتبقية في السطر بعد العنصر المجاور والفاصل: إن لم يتسع الاسم كاملاً
 * في السطر نزل العنصر المجاور أسفله ليأخذ الاسم المساحة الكاملة. والاسم القصير
 * لا ينزل التاريخ معه بلا داعٍ (يبقى ترتيب التصميم الحالي).
 */
export function nameNeedsTrailingBelow({
  nameMinWidth,
  rowWidth,
  trailingWidth,
  gapPx = NAME_ROW_GAP_PX,
}: {
  nameMinWidth: number;
  rowWidth: number;
  trailingWidth: number;
  gapPx?: number;
}): boolean {
  if (!Number.isFinite(rowWidth) || rowWidth <= 0) return false;
  if (!Number.isFinite(nameMinWidth) || nameMinWidth <= 0) return false;
  const trailing = Number.isFinite(trailingWidth) && trailingWidth > 0 ? trailingWidth : 0;
  const gap = trailing > 0 && Number.isFinite(gapPx) && gapPx > 0 ? gapPx : 0;
  return nameMinWidth > rowWidth - trailing - gap;
}

/**
 * هل يحتاج النص «عرض المزيد»؟ يُقارن الارتفاع الفعلي بسقف الأسطر المختارة،
 * فالنص القصير (سطر واحد) لا يُظهر الزر أبداً.
 */
export function postTextNeedsMore(
  contentHeight: number,
  lineHeight: number,
  maxLines: number,
): boolean {
  if (!Number.isFinite(contentHeight) || !Number.isFinite(lineHeight)) return false;
  if (lineHeight <= 0 || maxLines <= 0) return false;
  return contentHeight > lineHeight * maxLines + 2;
}

/**
 * سقف ارتفاع النص بالبكسل: `null` عند التوسيع (لا سقف ولا اقتطاع نهائي)،
 * وعند الطي سقف الأسطر المختارة فقط. يُحسب من ارتفاع السطر الفعلي، فيتضاعف
 * تلقائياً مع تكبير الخط (200%) بدل قصّ النص.
 */
export function postTextMaxHeight({
  collapsed,
  contentHeight,
  lineHeight,
  maxLines,
}: {
  collapsed: boolean;
  contentHeight: number;
  lineHeight: number;
  maxLines: number;
}): number | null {
  if (!collapsed) return null;
  if (!Number.isFinite(lineHeight) || lineHeight <= 0 || maxLines <= 0) return null;
  const cap = lineHeight * maxLines + 2;
  if (!Number.isFinite(contentHeight) || contentHeight <= 0) return cap;
  return Math.min(contentHeight, cap);
}
