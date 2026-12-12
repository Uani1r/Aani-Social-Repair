/**
 * إعلان Reels الأصلي — شريحة كاملة الارتفاع داخل تسلسل الريلز (نقي، بلا SDK).
 *
 * - الإعلان عنصر في التسلسل نفسه: ينتقل إليه المستخدم بالتمرير العمودي كما
 *   ينتقل إلى أي ريل، ولا يظهر ملء الشاشة فوقه، ولا يقاطع فيديو الريل السابق
 *   (يُوقَف ويُستأنف عبر `activeVideo`).
 * - مفتاح الشريحة ثابت للموضع المنطقي، لا لفهرس القائمة: إعادة الرسم أو
 *   إعادة الترتيب لا تكرران الإعلان ولا تخلطان شرائحه.
 * - الشريحة تُجهَّز عند اقترابها (هي أو الشريحة السابقة لها) فلا يُطلب إعلان
 *   لشريحة بعيدة، ولا يُطلب ثانياً بعد أن بدأ الطلب.
 * - منطقة العرض تُقصّ على نافذة العرض الفعلية: لا إعلان يُرسم خارج الشاشة ولا
 *   خلف شريط التنقّل.
 */

import type { NativeFeedVisibleArea } from './nativeFeed';

/** معرّف تدفق الريلز في الإضافة (مستقل عن تدفق Feed). */
export const REELS_AD_FEED_ID = 'aani-reels';

/**
 * سبب تعليق وسائط التدفق أثناء ظهور شريحة إعلان الريلز (يُقرأ في
 * `activeVideo`): إيقاف فيديو الريل السابق واستئنافه بعد مغادرة الإعلان.
 */
export const REELS_AD_SUSPENSION = 'reels-ad';

/** مفتاح شريحة الإعلان في الإضافة: ثابت للموضع المنطقي، لا للفهرس. */
export function reelsAdSlotKey(slotKey: string): string {
  const key = typeof slotKey === 'string' ? slotKey.trim() : '';
  return key ? `aani-reels-${key}` : '';
}

/**
 * هل الشريحة قريبة بما يكفي ليبدأ تجهيز إعلانها؟
 *
 * الشريحة الظاهرة والشريحة السابقة لها (التي يُنتقل منها إليها) فقط: الشريحة
 * التالية لا تُجهَّز قبل أن تصير ظاهرة أو تالية، فلا طلب إعلان لشريحة بعيدة.
 */
export function reelsAdNear(activeIndex: number, slotIndex: number): boolean {
  const active = Math.trunc(activeIndex);
  const slot = Math.trunc(slotIndex);
  if (!Number.isFinite(active) || !Number.isFinite(slot)) return false;
  if (active < 0 || slot < 0) return false;
  return slot === active || slot === active + 1;
}

/** مستطيل مقصوص على نافذة العرض (بكسل CSS): لا إعلان خارج الشاشة. */
export function clipToViewport(
  rect: { left: number; top: number; width: number; height: number },
  viewport: { width: number; height: number },
): NativeFeedVisibleArea {
  const width = Math.max(0, Math.trunc(viewport.width));
  const height = Math.max(0, Math.trunc(viewport.height));
  const left = Math.max(0, Math.trunc(rect.left));
  const top = Math.max(0, Math.trunc(rect.top));
  const right = Math.min(width, left + Math.max(0, Math.trunc(rect.width)));
  const bottom = Math.min(height, top + Math.max(0, Math.trunc(rect.height)));
  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

/**
 * الريلز على Android وحده تُجهَّز بلقطة تمرير (`androidScrollSnapshot`): السحب
 * الذي يبدأ فوق الإعلان يُسلَّم إلى WebView، فلا يتوقف التمرير العمودي عند
 * الشريحة، ولا يُعاد ترتيب الشرائح. باقي المنصات لا تُمرَّر لها اللقطة.
 */
export function usesScrollSnapshot(platform: 'android' | 'ios' | null): boolean {
  return platform === 'android';
}
