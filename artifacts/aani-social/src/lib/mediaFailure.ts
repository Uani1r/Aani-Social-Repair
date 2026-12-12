/**
 * بديل الوسائط التي فشل توقيعها أو تحميلها: النصوص والأصناف المشتركة، تُحسب
 * هنا بلا DOM فتُختبر وحدها في CI.
 *
 * القاعدة: الفشل **يُعلن نفسه** بمساحة مرئية محايدة — لا زر بلا مساحة ولا نص
 * مخفي وحده — مع بقاء حجم العنصر الأصلي حين تُمرَّر أصنافه. ولا يُستعمل رابط
 * عام أبداً: إعادة المحاولة تعيد طلب الرابط الموقّع نفسه.
 */

/** نص الفشل العام: واضح، بلا عنوان ولا رمز ولا بيانات شخصية. */
export const MEDIA_FAILED_LABEL = 'تعذّر تحميل الوسائط';

/** نص إجراء إعادة المحاولة: داخل title وaria-label وحدهما. */
export const MEDIA_RETRY_HINT = 'اضغط لإعادة المحاولة.';

/**
 * أصناف بديل الفيديو الفاشل: مساحة مرئية تحفظ حجم العنصر الأصلي.
 * - `flex min-h-16 w-full` تضمن مساحة ظاهرة حتى حين لا تُمرَّر أصناف حجم
 *   (مثل `SignedVideo` بلا className في صفحة الرسائل).
 * - أصناف العنصر الأصلي تُضاف كما هي (`h-full`, `inset-0`, `object-cover`)
 *   فلا يتغيّر تخطيط الصفحة عند الفشل.
 */
export function videoFailureClassName(className?: string | null): string {
  const base = 'flex min-h-16 w-full items-center justify-center gap-2 overflow-hidden bg-zinc-900 px-3 py-4 text-center text-xs leading-relaxed text-zinc-400';
  const extra = typeof className === 'string' ? className.trim() : '';
  return extra ? `${base} ${extra}` : base;
}

/** نص بديل الفشل: يحترم alt/aria-label الممرَّر، وإلا النص العام. */
export function mediaFailureText(candidate?: string | null): string {
  const text = typeof candidate === 'string' ? candidate.trim() : '';
  return text || MEDIA_FAILED_LABEL;
}
