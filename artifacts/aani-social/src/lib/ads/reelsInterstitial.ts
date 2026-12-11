/**
 * إعلان Reels بين المقاطع: Interstitial — لا شريحة إعلان داخل الـpager.
 *
 * - `NativeAdFeed` لا يدعم عارض Reels (pager بملء الشاشة، لا تدفق تمرير)، فلا
 *   يُستخدم له. البديل Interstitial يظهر **بين** المقاطع: عند انتقال الشريحة
 *   الحالية إلى الريل الذي يلي موضعاً مخططاً من إعدادات الخادم.
 * - لا يُعرض الإعلان قبل أول ريل ولا على شريحة بلا معرّف ريل (شريحة تحميل).
 * - المفتاح يعتمد على معرّف الريل لا رقم الفهرس: إعادة الرسم أو إعادة الترتيب
 *   لا تكرران الإعلان نفسه.
 * - هوية الريل تُثبَّت عند بدء الطلب، فلا يُعاد ربط الطلب المعلّق بمقطع جديد
 *   عند تغيير `activeIndex`، ويُلغى الطلب ويُصفَّر الموضع إن تبدّل المقطع.
 * - هذا الملف نقي: لا SDK ولا شبكة ولا React، فالاختبار يغطيه كاملاً.
 */

/** سبب تعليق وسائط التدفق أثناء الإعلان (يُقرأ في `activeVideo`). */
export const REELS_INTERSTITIAL_SUSPENSION = 'reels-interstitial';

export interface ReelsInterstitialSlotInput {
  /** فهارس الريلز التي يُدرج إعلان بعدها (من `planAdSlots`). */
  slotIndices: readonly number[];
  /** فهرس الشريحة الظاهرة الآن (بلا شرائح إعلان: الفهرس = فهرس الريل). */
  activeIndex: number;
  /** معرّف الريل الظاهر، أو null لشريحة بلا محتوى. */
  reelId: string | null | undefined;
}

/**
 * الموضع الذي يستحق إعلاناً عند الوصول إلى هذه الشريحة، أو null.
 *
 * الإعلان يقع بعد الريل السابق: فإذا كان الفهرس الحالي هو `slot + 1` فإن
 * الموضع `slot` قد انتهى. أول ريل (الفهرس 0) لا يسبقه شيء، فلا إعلان قبله.
 */
export function reelsInterstitialSlot(input: ReelsInterstitialSlotInput): number | null {
  const reelId = typeof input.reelId === 'string' ? input.reelId.trim() : '';
  if (!reelId) return null;
  const index = Math.trunc(input.activeIndex);
  if (!Number.isFinite(index) || index <= 0) return null;
  const boundary = index - 1;
  return input.slotIndices.includes(boundary) ? boundary : null;
}

/** مفتاح ثابت للإعلان: الموضع + الريل الذي وصل إليه المستخدم. */
export function reelsInterstitialKey(slot: number, reelId: string): string {
  return `reels:interstitial:${slot}:${reelId}`;
}

/** محاولة إعلان واحدة: الموضع والريل المثبَّت عند بدء الطلب. */
export interface ReelsInterstitialAttempt {
  slot: number;
  reelId: string;
}

/**
 * بدء محاولة إعلان: هوية الريل تُثبَّت هنا عند بدء الطلب، فلا يُعاد ربط
 * الطلب المعلّق بمقطع جديد عند تغيير `activeIndex`، ولا يبدأ طلب ثانٍ قبل
 * انتهاء الأول. بلا موضع أو بلا معرّف ريل لا محاولة (شريحة تحميل).
 */
export function beginReelsInterstitialAttempt(input: {
  slot: number | null;
  reelId: string | null | undefined;
  /** المحاولة الجارية الآن، أو null. */
  active: ReelsInterstitialAttempt | null;
}): ReelsInterstitialAttempt | null {
  if (input.active) return null;
  if (input.slot === null) return null;
  const reelId = typeof input.reelId === 'string' ? input.reelId.trim() : '';
  if (!reelId) return null;
  return { slot: input.slot, reelId };
}

/**
 * هل تبدّل المقطع الظاهر عن مقطع المحاولة الجارية؟ يقرّر **الإلغاء** وحده،
 * فلا يُعرض الإعلان لمقطع لم يبدأ الطلب من أجله.
 *
 * بلا محاولة جارية، أو بشريحة بلا معرّف ريل (تحميل) لا تبديل مؤكَّد — فلا
 * إلغاء عبثي أثناء إعادة الرسم.
 */
export function reelsInterstitialMoved(
  attempt: ReelsInterstitialAttempt | null,
  reelId: string | null | undefined,
): boolean {
  if (!attempt) return false;
  const next = typeof reelId === 'string' ? reelId.trim() : '';
  if (!next) return false;
  return next !== attempt.reelId;
}

/**
 * بوّابة إعلان Reels: إعلان واحد لكل موضع في كل جلسة عرض.
 *
 * إعادة الرسم والتمرير ذهاباً وإياباً تُنتج نفس المفتاح، فترفض البوّابة الطلب
 * الثاني. وتُصفَّر عند تركيب شاشة Reels جديدة (جلسة جديدة).
 */
export function createReelsInterstitialGate(): {
  claim: (key: string) => boolean;
  claimed: (key: string) => boolean;
  reset: () => void;
} {
  const claimed = new Set<string>();
  return {
    claim(key: string): boolean {
      if (!key || claimed.has(key)) return false;
      claimed.add(key);
      return true;
    },
    claimed(key: string): boolean {
      return claimed.has(key);
    },
    reset(): void {
      claimed.clear();
    },
  };
}
