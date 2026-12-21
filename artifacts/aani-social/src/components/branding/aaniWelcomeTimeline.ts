/**
 * تسلسل شاشة التشغيل والترحيب (AaniWelcomeAnimation) — مصدر واحد للأزمنة،
 * تستعمله الأنماط (CSS variables) والاختبارات معاً.
 *
 * التسلسل (ms):
 *   1) قبعة الجزء العلوي الأوسط من A : 0–120
 *   2) رسم A معكوساً من (256,272): 100–820
 *   3) رسم n : 760–1160 (تداخل مع نهاية A لا يتجاوز 15%)
 *   4) رسم i : الساق 1100–1290 ثم النقطة 1300–1400 (بعد الساق)
 *   5) التثبيت والترحيب : 1400–1750 ثم التلاشي 180 (المجموع 1930)
 */

export const AANI_WELCOME_TIMELINE = {
  cap: { start: 0, duration: 120 },
  a: { start: 100, duration: 720 },
  n: { start: 760, duration: 400 },
  iStem: { start: 1100, duration: 190 },
  iDot: { start: 1300, duration: 100 },
  greeting: { start: 1400, duration: 200 },
  hold: { start: 1400, duration: 350 },
  fadeOut: 180,
} as const;

/** نهاية تسلسل الرسم والتثبيت (بدون التلاشي). */
export const AANI_WELCOME_TOTAL_MS = 1750;
/** المدة المختصرة عند prefers-reduced-motion: الشعار كاملاً فوراً وانتقال قصير. */
export const AANI_WELCOME_REDUCED_MS = 250;
/** منحنى easeInOutCubic لرسم الخطوط. */
export const AANI_WELCOME_EASING = 'cubic-bezier(0.645, 0.045, 0.355, 1)';
/** عبارة الترحيب العربية أسفل الشعار. */
export const AANI_WELCOME_GREETING = 'أهلاً بك في آني';

/**
 * هل حان وقت إخفاء شاشة الترحيب؟ لا قبل اكتمال الحركة الدنيا (sequenceDone)
 * ولا قبل حسم جاهزية البوابة (ready) معاً.
 */
export function shouldDismissAaniWelcome(sequenceDone: boolean, ready: boolean): boolean {
  return sequenceDone && ready;
}

/** مدة انتظار انتهاء التسلسل: الحد الأدنى، ومختصرة مع prefers-reduced-motion. */
export function aaniWelcomeSequenceMs(reducedMotion: boolean): number {
  return reducedMotion ? AANI_WELCOME_REDUCED_MS : AANI_WELCOME_TOTAL_MS;
}

/**
 * علَم الصفحة: شاشة الترحيب مرة واحدة لكل تشغيل بارد (تحميل الصفحة). إعادة تصيير
 * React أو تحديث حالة الجلسة لا يعيدانها؛ والعودة من الخلفية لا تعيد تحميل الصفحة.
 */
let welcomeShown = false;

export function aaniWelcomeAlreadyShown(): boolean {
  return welcomeShown;
}

export function markAaniWelcomeShown(): void {
  welcomeShown = true;
}

/** للاختبارات فقط: يعيد الحالة الأولى. */
export function resetAaniWelcomeShownForTests(): void {
  welcomeShown = false;
}
