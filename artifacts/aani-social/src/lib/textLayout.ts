/**
 * تنسيق عرض الأسماء ونصوص المنشورات: الاسم يظهر كاملاً والملتف، والشعارات
 * لا تُضغط، والنص يحفظ ما كتبه المستخدم ولا يُقتطع بعد «عرض المزيد».
 *
 * الحساب هنا نقي (بلا DOM) فيُختبر مباشرةً، وتستعمله المكوّنات المشتركة
 * (UserIdentity وExpandablePostText) بدل تكرار القواعد في كل موضع.
 */

/** الاسم الأساسي: يلتف كاملاً، لا truncate/ellipsis، ولا يخرج عن البطاقة. */
export const IDENTITY_NAME_CLASS = 'min-w-0 whitespace-normal break-words';

/** اسم المستخدم @: سطر مستقل باتجاه لاتيني، ويُختصر بالحذف عند ضيق المساحة. */
export const IDENTITY_USERNAME_CLASS = 'min-w-0 truncate';

/** نص المنشور: فواصل أسطر المستخدم محفوظة، والكلمات والروابط الطويلة تلتف. */
export const POST_TEXT_CLASS = 'whitespace-pre-wrap break-words';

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
