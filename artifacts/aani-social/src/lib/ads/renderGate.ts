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

export type AdPlacementState = 'idle' | 'loading' | 'ad' | 'none';

/** نتيجة نهاية التحميل (`nativeAdLoaded`): الحالة التالية وهل تُفتح نافذة الرسم. */
export interface AdShownSettlement {
  state: AdPlacementState;
  renderPending: boolean;
}

/**
 * ترتيب حدثَي التحميل والظهور — لا يُعيد الظهور الموثّق إلى `loading`:
 * - `nativeAdImpression` قبل `settle('shown')`: الإعلان ظاهر فعلاً، فتبقى
 *   الحالة `ad` ولا تُفتح نافذة رسم (فلا مؤقّت يُسحب البطاقة/الشريحة بعد
 *   ظهورها الموثّق ولا تبقى مخفية).
 * - `settle('shown')` قبل الظهور: `loading` مع نافذة رسم محدودة حتى يصل
 *   الظهور الموثّق، أو تُسحب البطاقة إن لم يصل.
 */
export function adShownSettlement(impressed: boolean): AdShownSettlement {
  if (impressed) return { state: 'ad', renderPending: false };
  return { state: 'loading', renderPending: true };
}

/** قرار حدث `nativeAdImpression`: هل يُطبَّق الآن أم يُحفظ، وهل يُظهر ويُؤكَّد؟ */
export interface AdImpressionSettlement {
  /** إظهار الإعلان (أول ظهور موثّق فقط). */
  show: boolean;
  /** تأكيد الحجز في الخادم (مرة واحدة بعد نجاح التحميل). */
  confirm: boolean;
  /** حفظ الحدث لوصوله قبل نهاية التحميل (لا يُهمل ولا يُؤكَّد قبل التحميل). */
  pending: boolean;
}

/**
 * ترتيب `nativeAdImpression` و`onLoadSettled('loaded')`:
 * - الظهور قبل نجاح التحميل (سباق ترتيب أحداث SDK): يُحفظ (`pending: true`)
 *   بلا إسقاط ولا تأكيد قبل التحميل، ثم يُطبَّق مرة واحدة عند `loaded`.
 * - الظهور بعد التحميل: يُطبَّق فوراً؛ `show` لأول ظهور و`confirm` للتأكيد
 *   مرة واحدة (الحجز لا يُؤكَّد مرتين ولا يُحرَّر بعد تأكيد).
 */
export function adImpressionSettlement({
  status,
  impressed,
}: {
  status: 'loading' | 'loaded' | 'failed';
  impressed: boolean;
}): AdImpressionSettlement {
  if (status === 'loading') return { show: false, confirm: false, pending: true };
  if (status === 'failed') return { show: false, confirm: false, pending: false };
  return { show: !impressed, confirm: true, pending: false };
}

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
