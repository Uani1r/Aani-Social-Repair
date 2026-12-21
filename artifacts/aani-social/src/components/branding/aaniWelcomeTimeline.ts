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
 *   6) مع prefers-reduced-motion: الشعار كاملاً فوراً، والحركة الدنيا 250،
 *      والتلاشي 80 (مدة مستقلة صريحة — والأنماط تأخذها من المتغيّر نفسه).
 *
 * آلة الحالة صريحة (انظر nextAaniWelcomePhase):
 *   animating → holding | leaving
 *   holding   → leaving   (عند اكتمال الجاهزية)
 *   leaving   → holding   (إذا سُحبت الجاهزية أثناء التلاشي)
 *   leaving   → finished  (عند اكتمال التلاشي والجاهزية قائمة)
 *   finished  ← نهائية (لا نداء ثانٍ لـonFinished)
 */

export const AANI_WELCOME_TIMELINE = {
  cap: { start: 0, duration: 120 },
  a: { start: 100, duration: 720 },
  n: { start: 760, duration: 400 },
  iStem: { start: 1100, duration: 190 },
  iDot: { start: 1300, duration: 100 },
  greeting: { start: 1400, duration: 200 },
  hold: { start: 1400, duration: 350 },
  /** مدة التلاشي العادية — مصدر واحد للـCSS وللمؤقّت. */
  fadeOut: 180,
  /** مدة التلاشي عند prefers-reduced-motion (مستقلة وصريحة). */
  fadeOutReduced: 80,
} as const;

/** نهاية تسلسل الرسم والتثبيت (بدون التلاشي). */
export const AANI_WELCOME_TOTAL_MS = 1750;
/** المدة الدنيا عند prefers-reduced-motion: الشعار كاملاً فوراً وانتقال قصير. */
export const AANI_WELCOME_REDUCED_MS = 250;
/** منحنى easeInOutCubic لرسم الخطوط. */
export const AANI_WELCOME_EASING = 'cubic-bezier(0.645, 0.045, 0.355, 1)';
/** عبارة الترحيب العربية أسفل الشعار. */
export const AANI_WELCOME_GREETING = 'أهلاً بك في آني';

/** مراحل شاشة الترحيب: آلة الحالة الصريحة. */
export type AaniWelcomePhase = 'animating' | 'holding' | 'leaving' | 'finished';

/**
 * الحالة التالية من آلة الحالة:
 *   - animating تبقى حتى يكتمل تسلسل الرسم.
 *   - بعد اكتماله: ready=true → leaving، وready=false → holding.
 *   - في leaving: ready=true تبقى leaving، وready=false تعيدها holding (يلغي
 *     المكوّن مؤقّت التلاشي ويعيد الشفافية كاملة).
 *   - في holding: ready=true → leaving.
 *   - finished نهائية: لا تخرج منها أبداً (نداء onFinished واحد فقط).
 */
export function nextAaniWelcomePhase(
  phase: AaniWelcomePhase,
  sequenceDone: boolean,
  ready: boolean,
): AaniWelcomePhase {
  if (phase === 'finished') return 'finished';
  if (!sequenceDone) return 'animating';
  if (ready) return 'leaving';
  return phase === 'leaving' || phase === 'animating' ? 'holding' : phase;
}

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
 * مدة التلاشي الفعلية: العادية أو المستقلة المخفّضة عند تقليل الحركة — تُمرَّر
 * إلى CSS عبر --aani-welcome-fade وتُستعمل في مؤقّت onFinished بالقيمة نفسها.
 */
export function aaniWelcomeFadeMs(reducedMotion: boolean): number {
  return reducedMotion ? AANI_WELCOME_TIMELINE.fadeOutReduced : AANI_WELCOME_TIMELINE.fadeOut;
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
