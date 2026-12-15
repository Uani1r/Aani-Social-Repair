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
 * لحجم خط الاسم (11px). الاسم **سطر واحد دائماً**: لا التفاف ولا سطران ولا قصّ
 * ولا نقاط حذف. إن لم يتسع بجانب العناصر المجاورة أخذ عرض السطر كاملاً، وإن
 * لم يتسع حتى بعرض السطر كاملاً صغّر الخط تدريجياً إلى أن يتسع كاملاً في سطر
 * واحد؛ ولا ينزل عن الحد الأدنى المقروء إلا لهذا السبب، وقد يبلغ الحد التقني
 * الأخير (`NAME_HARD_MIN_FONT_SIZE_PX`) للأسماء البالغة الطول فقط.
 */
export const NAME_BASE_FONT_SIZE_PX = 14;
export const NAME_MIN_FONT_SIZE_PX = 11;

/** حدّ تقني أخير لحجم الخط: لا يُبلَغ إلا باسم أطول من أن يتسع حتى بعرض السطر. */
export const NAME_HARD_MIN_FONT_SIZE_PX = 2;

/** حالتا تخطيط الاسم: سطر واحد في مكانه، أو سطر كامل — ولا التفاف أبداً. */
export type NameFitMode = 'single-line' | 'full-width';

export const NAME_FIT_MODE_ATTR = 'data-name-fit';
export const NAME_ROW_ATTR = 'data-name-row';

/**
 * خطة عرض الاسم من القياسات الفعلية — سطر واحد دائماً، بلا حالة التفاف:
 * - `single-line`: يتسع في مساحته الحالية بالحجم الأساسي بجانب العناصر
 *   المجاورة (الشارة/التاريخ/الأزرار/الصورة)، فلا يتغير شيء.
 * - `full-width`: لا يتسع بجانبه، فيأخذ عرض السطر كاملاً وتنزل العناصر
 *   المجاورة إلى سطر آخر. إن اتسع بعرض السطر كاملاً فبالحجم الأساسي، وإلا
 *   صغّر الخط بنسبة العرض إلى المساحة إلى أن يتسع كاملاً في سطر واحد (بلا
 *   حدّ أدنى مقروء ثابت يمنع الاتساع، وبلا التفاف ولا قصّ).
 */
export function planNameFit({
  baseFontSize,
  minFontSize = NAME_HARD_MIN_FONT_SIZE_PX,
  fullWidth,
  singleLineWidth,
  fullRowWidth,
}: {
  baseFontSize: number;
  minFontSize?: number;
  fullWidth: number;
  singleLineWidth: number;
  fullRowWidth: number;
}): { mode: NameFitMode; fontSize: number } {
  const base = Number.isFinite(baseFontSize) && baseFontSize > 0
    ? baseFontSize
    : NAME_BASE_FONT_SIZE_PX;
  const floor = Number.isFinite(minFontSize) && minFontSize > 0
    ? Math.min(minFontSize, base)
    : Math.min(NAME_HARD_MIN_FONT_SIZE_PX, base);
  const single = Number.isFinite(singleLineWidth) ? Math.max(0, singleLineWidth) : 0;
  if (single <= 0) return { mode: 'single-line', fontSize: base };
  if (!Number.isFinite(fullWidth) || fullWidth <= 0) {
    return { mode: 'single-line', fontSize: base };
  }
  // يتسع في مساحته الحالية بجانب العناصر المجاورة: يبقى سطراً واحداً بلا تغيير.
  if (fullWidth <= single + 0.5) return { mode: 'single-line', fontSize: base };
  // لا يتسع بجانبه: يأخذ عرض السطر كاملاً وتنزل العناصر المجاورة.
  const full = Number.isFinite(fullRowWidth) ? Math.max(single, fullRowWidth) : single;
  if (fullWidth <= full + 0.5) return { mode: 'full-width', fontSize: base };
  // لا يتسع حتى بعرض السطر كاملاً: يصغر الخط إلى أن يتسع كاملاً في سطر واحد.
  return {
    mode: 'full-width',
    fontSize: fitNameFontSize({
      baseFontSize: base,
      contentWidth: fullWidth,
      availableWidth: full,
      minFontSize: floor,
    }),
  };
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
 * ولا ينزل عن الحد الأدنى المعطى؛ فلا يُقصّ الاسم ولا يُخفي شيء منه ولا يلتف
 * إلى سطر ثانٍ. يُقرَّب التنصيف إلى 0.5px فلا يتغير الحجم مع كل قياس بلا داعٍ.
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
