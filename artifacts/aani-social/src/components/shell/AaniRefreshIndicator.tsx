/**
 * مؤشر التحديث الموحّد: شعار Ani الكامل المتحرك في مساحة صغيرة شفافة.
 *
 *   - يظهر فقط أثناء تحديث فعلي جارٍ (active = isContentRefreshing في Shell)
 *     ويختفي فور انتهاء كل الجلب — نجاحاً أو فشلاً — فلا مؤقّت شكلي.
 *   - يعيد رسم شعار الترحيب نفسه بالتسلسل: قبعة A ثم A معكوساً ثم n ثم i (الساق
 *     قبل النقطة)، ثم سكون هادئ وتكرار — بالهندسة نفسها وAaniWordmark وحده.
 *   - لا خلفية سوداء ولا دائرة ولا إطار: طبقة بصرية ثابتة (pointer-events: none)
 *     لا تدفع المحتوى ولا تعترض اللمس ولا تفتح شريطاً مخفياً.
 *   - يبقى تحت الهيدر حين يكون ظاهراً (belowHeader) وقرب أعلى مساحة العرض حين
 *     يُخفى الهيدر (الملف الشخصي/الريلز عند إخفائه) مع احترام safe-area-inset-top.
 *   - مع prefers-reduced-motion: الشعار كاملاً فوراً بلا تكرار (قاعدة الحركة
 *     الواحدة في index.css تغطي .aani-welcome-* نفسها).
 */
import { useEffect, useState } from 'react';

import AaniWordmark from '@/components/AaniWordmark';
import { AANI_WELCOME_TIMELINE } from '@/components/branding/aaniWelcomeTimeline';

/** نهاية رسم i (النقطة) من تسلسل الترحيب نفسه — مصدر واحد للأزمنة. */
const DRAW_MS = AANI_WELCOME_TIMELINE.iDot.start + AANI_WELCOME_TIMELINE.iDot.duration;
/** سكون هادئ بين دورتين حتى يتكرر الرسم بهدوء أثناء التحديث الطويل. */
export const AANI_REFRESH_REST_MS = 800;
/** مدة الدورة الكاملة: الرسم الكامل ثم السكون. */
export const AANI_REFRESH_CYCLE_MS = DRAW_MS + AANI_REFRESH_REST_MS;

type AaniRefreshIndicatorProps = {
  /** تحديث فعلي جارٍ الآن (يبدأ مع الجلب الفعلي وينتهي بانتهائه). */
  active: boolean;
  /** هل الهيدر ظاهر في هذه الصفحة؟ (تحته يُعرض، وبدونه قرب أعلى الشاشة). */
  belowHeader: boolean;
};

/** هل يفضّل المستخدم تقليل الحركة؟ (الشعار كاملاً ثابتاً بلا تكرار). */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export default function AaniRefreshIndicator({ active, belowHeader }: AaniRefreshIndicatorProps) {
  // إعادة تركيب AaniWordmark (key) تعيد تشغيل رسم الشعار تلقائياً بالتسلسل نفسه.
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    if (!active) {
      setCycle(0);
      return undefined;
    }
    if (prefersReducedMotion()) return undefined;
    const timer = window.setInterval(() => setCycle(value => value + 1), AANI_REFRESH_CYCLE_MS);
    return () => window.clearInterval(timer);
  }, [active]);

  if (!active) return null;

  return (
    <div
      className={`aani-refresh-indicator${belowHeader ? ' is-below-header' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="جارٍ تحديث المحتوى"
    >
      <AaniWordmark key={cycle} className="aani-refresh-wordmark" animation="welcome" decorative />
    </div>
  );
}
