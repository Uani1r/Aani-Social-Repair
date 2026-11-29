/**
 * الهوية البصرية للوحة الإدارة: أبيض وأسود فقط.
 *
 * لا لون دلالي في اللوحة (لا أحمر للخطأ ولا أخضر للنجاح): تدرّجات الأبيض
 * والرمادي والأسود وحدها. القيم هنا مصدر واحد تُستخدم في الأنماط، ويُختبرها
 * اختبار الوحدة للتأكد من عدم إدخال أي لون آخر.
 */

export const CONSOLE_COLORS = Object.freeze({
  /** خلفية اللوحة. */
  background: '#000000',
  /** البطاقات والصفوف. */
  surface: '#0A0A0A',
  /** العناصر النشطة (صف مختار، حقل، قائمة منسدلة). */
  raised: '#151515',
  /** الحدود. */
  border: '#222222',
  /** حدود أوضح عند التركيز. */
  borderStrong: '#262626',
  /** النص الأساسي. */
  text: '#FFFFFF',
  /** النص الثانوي. */
  muted: '#888888',
  /** النص الخافت. */
  faint: '#555555',
  /** الزر الأساسي: خلفية بيضاء ونص أسود. */
  primaryBackground: '#FFFFFF',
  primaryText: '#000000',
});

/** نصف قطر الحاوية والبطاقات والأزرار (px). */
export const CONSOLE_RADII = Object.freeze({
  container: 28,
  card: 18,
  button: 16,
});

/** مدة الحركة ومسافة الظهور (s / px). */
export const CONSOLE_MOTION = Object.freeze({
  sectionFadeSeconds: 0.25,
  sectionOffsetPx: 6,
  sheetSeconds: 0.3,
  sheetEasing: 'cubic-bezier(0.2, 0.8, 0.3, 1)',
});

/** الخط المعتمد في اللوحة. */
export const CONSOLE_FONT = "'Tajawal', 'Alexandria', system-ui, sans-serif";

/** هل قيمة لون مسموحة (أبيض/أسود/رمادي فقط)؟ يُستخدم في الاختبار والمراجعة. */
export function isConsoleColor(value: string): boolean {
  const normalized = value.trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(normalized)) {
    const [r, g, b] = [1, 3, 5].map((index) => parseInt(normalized.slice(index, index + 2), 16));
    return r === g && g === b;
  }
  return false;
}
