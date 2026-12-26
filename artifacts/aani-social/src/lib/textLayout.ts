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
 * لحجم خط الاسم (11px) وهو **الحد الأدنى الفعلي** أيضاً: لا يُصغَّر الاسم دون
 * 11px أبداً (ولا 2px ولا أي حجم غير مقروء).
 *
 * الاسم **سطر واحد دائماً** بلا التفاف ولا قصّ ولا ellipsis:
 * - `single-line`: يتسع في مكانه الحالي بالحجم الأساسي بجانب العناصر المجاورة.
 * - `full-width`: يأخذ عرض السطر كاملاً وتنزل العناصر المجاورة، ثم يصغر الخط
 *   (بلا نزول عن 11px) إلى أن يتسع.
 * - `scroll`: اسم أطول من أن يتسع بعرض السطر كاملاً حتى عند 11px؛ يبقى الاسم
 *   كاملاً في سطر واحد داخل صندوق بعرض السطر `overflow-x: auto` قابل للتمرير
 *   أفقياً باللمس، بلا حذف ولا ellipsis ولا قصّ صامت، ومتاح لقارئ الشاشة.
 */
export const NAME_BASE_FONT_SIZE_PX = 14;
export const NAME_MIN_FONT_SIZE_PX = 11;

/** حالة التخطيط: سطر واحد في مكانه، سطر كامل، أو سطر كامل قابل للتمرير الأفقي. */
export type NameFitMode = 'single-line' | 'full-width' | 'scroll';

export const NAME_FIT_MODE_ATTR = 'data-name-fit';
export const NAME_ROW_ATTR = 'data-name-row';

/**
 * خطة عرض الاسم من القياسات الفعلية — سطر واحد دائماً، بلا حالة التفاف:
 * - `single-line`: يتسع في مساحته الحالية بالحجم الأساسي بجانب العناصر
 *   المجاورة (الشارة/التاريخ/الأزرار/الصورة)، فلا يتغير شيء.
 * - `full-width`: لا يتسع بجانبه، فيأخذ عرض السطر كاملاً وتنزل العناصر
 *   المجاورة إلى سطر آخر. إن اتسع بعرض السطر كاملاً فبالحجم الأساسي، وإلا
 *   صغّر الخط بنسبة العرض إلى المساحة إلى أن يتسع كاملاً في سطر واحد، ولا
 *   ينزل أبداً عن الحد المقروء (11px).
 * - `scroll`: إن لم يتسع حتى بعرض السطر كاملاً عند 11px (الحد المقروء الأدنى)
 *   يبقى الاسم كاملاً في سطر واحد بخط 11px داخل صندوق بعرض السطر قابل
 *   للتمرير أفقياً، فلا يُحذف منه شيء ولا يُقصّ ولا يصغر دون المقروء.
 */
export function planNameFit({
  baseFontSize,
  minFontSize = NAME_MIN_FONT_SIZE_PX,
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
    ? Math.min(Math.max(minFontSize, NAME_MIN_FONT_SIZE_PX), base)
    : Math.min(NAME_MIN_FONT_SIZE_PX, base);
  const single = Number.isFinite(singleLineWidth) ? Math.max(0, singleLineWidth) : 0;
  // font-scale: off — بيانات نتيجة التخطيط (تُطبَّق عبر style في FitSingleLineName)
  if (single <= 0) return { mode: 'single-line', fontSize: base };
  if (!Number.isFinite(fullWidth) || fullWidth <= 0) {
    // font-scale: off — بيانات نتيجة التخطيط
    return { mode: 'single-line', fontSize: base };
  }
  // يتسع في مساحته الحالية بجانب العناصر المجاورة: يبقى سطراً واحداً بلا تغيير.
  // font-scale: off — بيانات نتيجة التخطيط
  if (fullWidth <= single + 0.5) return { mode: 'single-line', fontSize: base };
  // لا يتسع بجانبه: يأخذ عرض السطر كاملاً وتنزل العناصر المجاورة.
  const full = Number.isFinite(fullRowWidth) ? Math.max(single, fullRowWidth) : single;
  // font-scale: off — بيانات نتيجة التخطيط
  if (fullWidth <= full + 0.5) return { mode: 'full-width', fontSize: base };
  // لا يتسع حتى بعرض السطر كاملاً: يصغر الخط إلى أن يتسع (بلا نزول عن 11px).
  const fitted = fitNameFontSize({
    baseFontSize: base,
    contentWidth: fullWidth,
    availableWidth: full,
    minFontSize: floor,
  });
  const widthAtFitted = base > 0 ? fullWidth * (fitted / base) : fullWidth;
  // هامش 1px (لا 0.5px): `scrollWidth`/`clientWidth` أعداد صحيحة في WebKit،
  // ففيض أقل من بكسل واحد قد يوحي بالتمرير دون مدى تمرير فعلي. يُترك الاسم
  // كاملاً في سطر واحد بحجمه الأدنى (بلا قصّ) بدل وضع تمرير فارغ.
  if (widthAtFitted <= full + 1) {
    // font-scale: off — بيانات نتيجة التخطيط
    return { mode: 'full-width', fontSize: fitted };
  }
  // أطول من أن يتسع بعرض السطر عند الحد المقروء: تمرير أفقي كامل بلا قصّ.
  // font-scale: off — بيانات نتيجة التخطيط
  return { mode: 'scroll', fontSize: NAME_MIN_FONT_SIZE_PX };
}

/** نص إرشاد قارئ الشاشة لوضع التمرير الأفقي (الاسم كاملاً في السطر). */
export function nameScrollAccessibleLabel(text: string): string {
  return `${text} — الاسم كاملاً؛ اسحب أفقياً لعرضه كله`;
}

/** الفاصل بين الاسم والعنصر المجاور له (التاريخ) في السطر نفسه (بكسل). */
export const NAME_ROW_GAP_PX = 8;
/** الفاصل الموحّد بين الاسم وشارة التوثيق في كل موضع يظهر فيه اسم موثّق (بكسل). */
export const IDENTITY_BADGE_GAP_PX = 4;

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
  // الحد الأدنى الفعلي 11px مهما مُرّر من حد أدنى أصغر (لا 2px ولا غير مقروء).
  const floor = Number.isFinite(minFontSize) && minFontSize > 0
    ? Math.min(Math.max(minFontSize, NAME_MIN_FONT_SIZE_PX), baseFontSize)
    : Math.min(NAME_MIN_FONT_SIZE_PX, baseFontSize);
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
