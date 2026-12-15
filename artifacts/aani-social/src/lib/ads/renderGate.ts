/**
 * بوابة عرض الإعلان الأصلي — نقي بلا SDK وبلا React.
 *
 * `nativeAdLoaded` يعني أن الإعلان حُمّل، ولا يعني أنه رُسم بصرياً للمستخدم؛
 * و`nativeAdImpression` (NativeAdPluginEvents.AdImpression) هو حدث الظهور
 * الموثّق. لذلك:
 * - لا بطاقة ولا عبارة «إعلان/ممول» قبل `nativeAdImpression`.
 * - إن حُمّل الإعلان ولم يصل الظهور ضمن نافذة رسم محدودة فهو
 *   `loaded_but_not_rendered`: تُسحب البطاقة أو الشريحة بالكامل وتُسجَّل الحالة
 *   وحدها بلا سرّ ولا معرّف وحدة ولا رمز جلسة.
 */

/** نافذة الرسم بعد `nativeAdLoaded` (بكسل زمن): أقصر من مهلة التحميل الآمنة. */
export const AD_RENDER_TIMEOUT_MS = 3_000;

export type AdRenderGate = 'waiting' | 'shown' | 'loaded_but_not_rendered';

/**
 * قرار العرض: الظهور البصري الموثّق ⇒ `shown`؛ وقبل التحميل ⇒ `waiting`؛
 * وبعد التحميل بلا ظهور حتى انقضاء نافذة الرسم ⇒ `loaded_but_not_rendered`.
 */
export function adRenderGate({
  loaded,
  impressed,
  sinceLoadMs,
  timeoutMs = AD_RENDER_TIMEOUT_MS,
}: {
  loaded: boolean;
  impressed: boolean;
  sinceLoadMs: number;
  timeoutMs?: number;
}): AdRenderGate {
  if (impressed) return 'shown';
  if (!loaded) return 'waiting';
  const limit = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : AD_RENDER_TIMEOUT_MS;
  if (!Number.isFinite(sinceLoadMs) || sinceLoadMs < 0) return 'waiting';
  return sinceLoadMs >= limit ? 'loaded_but_not_rendered' : 'waiting';
}

/** هل تظهر البطاقة كاملةً (بعنوان «إعلان/ممول» وخلفية حدود بطاقة المنشور)؟ */
export function adCardVisible(state: 'idle' | 'loading' | 'ad' | 'none'): boolean {
  return state === 'ad';
}

/** هل تُعرض الحاوية (بمقاسها الحقيقي) أثناء التحميل قبل الظهور البصري؟ */
export function adContainerVisible(state: 'idle' | 'loading' | 'ad' | 'none'): boolean {
  return state === 'loading' || state === 'ad';
}

/** هل تُعرض عبارة «إعلان» أو «ممول»؟ بعد الظهور البصري الموثّق وحده. */
export function adLabelVisible(state: 'idle' | 'loading' | 'ad' | 'none'): boolean {
  return state === 'ad';
}
