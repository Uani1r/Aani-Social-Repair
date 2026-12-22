/**
 * مؤشر التحديث الموحّد: شعار Ani الكامل المتحرك في مساحة صغيرة شفافة.
 *
 *   - يظهر فقط أثناء تحديث فعلي جارٍ (active = isContentRefreshing في Shell)
 *     ويختفي فور انتهاء كل الجلب — نجاحاً أو فشلاً — فلا مؤقّت شكلي.
 *   - يعيد رسم شعار الترحيب نفسه بالتسلسل: قبعة A ثم A معكوساً ثم n ثم i (الساق
 *     قبل النقطة)، ثم سكون هادئ وتكرار — بالهندسة نفسها وAaniWordmark وحده.
 *   - لا خلفية سوداء ولا دائرة ولا إطار: طبقة بصرية ثابتة (pointer-events: none)
 *     لا تدفع المحتوى ولا تعترض اللمس ولا تفتح شريطاً مخفياً.
 *   - موضعه عند ظهور الهيدر يُقاس فعلياً من المحتوى الظاهر: أسفل نهاية شريط
 *     القصص (.unified-story-strip) في الرئيسية بقياس getBoundingClientRect().bottom
 *     ومسافة بصرية صغيرة أسفله، وإلا فأسفل صف الهيدر (.unified-top-header) في
 *     البحث والريلز. فلا يتداخل الشعار مع صور القصص ولا أسماء أصحابها.
 *   - بلا هيدر (الملف الشخصي، أو الهيدر المخفي): قرب أعلى الشاشة مع احترام
 *     safe-area-inset-top — ولا يُظهر الهيدر المخفي.
 *   - مع prefers-reduced-motion: الشعار كاملاً فوراً بلا تكرار (قاعدة الحركة
 *     الواحدة في index.css تغطي .aani-welcome-* نفسها).
 */
import { useEffect, useState, type CSSProperties } from 'react';

import AaniWordmark from '@/components/AaniWordmark';
import { AANI_WELCOME_TIMELINE } from '@/components/branding/aaniWelcomeTimeline';

/** نهاية رسم i (النقطة) من تسلسل الترحيب نفسه — مصدر واحد للأزمنة. */
const DRAW_MS = AANI_WELCOME_TIMELINE.iDot.start + AANI_WELCOME_TIMELINE.iDot.duration;
/** سكون هادئ بين دورتين حتى يتكرر الرسم بهدوء أثناء التحديث الطويل. */
export const AANI_REFRESH_REST_MS = 800;
/** مدة الدورة الكاملة: الرسم الكامل ثم السكون. */
export const AANI_REFRESH_CYCLE_MS = DRAW_MS + AANI_REFRESH_REST_MS;
/** المسافة البصرية بين نهاية المحتوى الظاهر (شريط القصص/صف الهيدر) والشعار. */
export const AANI_REFRESH_ANCHOR_GAP_PX = 8;

type AaniRefreshIndicatorProps = {
  /** تحديث فعلي جارٍ الآن (يبدأ مع الجلب الفعلي وينتهي بانتهائه). */
  active: boolean;
  /** هل الهيدر ظاهر في هذه الصفحة؟ (تحته يُعرض، وبدونه قرب أعلى الشاشة). */
  belowHeader: boolean;
};

/** موضع مقيس تحت المحتوى الظاهر: نهايته في إحداثيات الشاشة ومصدره. */
type IndicatorPlacement = { top: number; anchor: 'stories' | 'header' };

/** هل يفضّل المستخدم تقليل الحركة؟ (الشعار كاملاً ثابتاً بلا تكرار). */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** نهاية العنصر الظاهر فعلاً على الشاشة (px)، أو null إن لم يُرسم أو خرج أعلىها. */
function visibleBottomOf(selector: string): number | null {
  if (typeof document === 'undefined') return null;
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.height <= 0 || rect.bottom <= 0) return null;
  return rect.bottom;
}

/**
 * الموضع الحقيقي أسفل المحتوى الظاهر:
 *   - الرئيسية: أسفل نهاية شريط القصص (.unified-story-strip) — لا صف الهيدر وحده.
 *   - البحث/الريلز (بلا شريط قصص): أسفل صف الهيدر (.unified-top-header).
 *   - وإلا null: يُترك الموضع لقاعدة CSS قرب أعلى الشاشة (مع safe-area-inset-top).
 */
function measureBelowContent(): IndicatorPlacement | null {
  const storiesBottom = visibleBottomOf('.unified-story-strip');
  if (storiesBottom !== null) {
    return { top: storiesBottom + AANI_REFRESH_ANCHOR_GAP_PX, anchor: 'stories' };
  }
  const headerBottom = visibleBottomOf('.unified-top-header');
  if (headerBottom !== null) {
    return { top: headerBottom + AANI_REFRESH_ANCHOR_GAP_PX, anchor: 'header' };
  }
  return null;
}

export default function AaniRefreshIndicator({ active, belowHeader }: AaniRefreshIndicatorProps) {
  // إعادة تركيب AaniWordmark (key) تعيد تشغيل رسم الشعار تلقائياً بالتسلسل نفسه.
  const [cycle, setCycle] = useState(0);
  const [placement, setPlacement] = useState<IndicatorPlacement | null>(null);

  useEffect(() => {
    if (!active) {
      setCycle(0);
      return undefined;
    }
    if (prefersReducedMotion()) return undefined;
    const timer = window.setInterval(() => setCycle(value => value + 1), AANI_REFRESH_CYCLE_MS);
    return () => window.clearInterval(timer);
  }, [active]);

  // الموضع أسفل المحتوى الظاهر يُقاس فعلياً، ويُعاد قياسه مع التمرير وتغيير
  // المقاس (شريط القصص يتحرك مع التدفق الطبيعي في الرئيسية) بلا تغيير التخطيط.
  useEffect(() => {
    if (!active || !belowHeader) {
      setPlacement(null);
      return undefined;
    }
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next = measureBelowContent();
      setPlacement(previous => {
        if (previous === next) return previous;
        if (
          previous && next
          && previous.anchor === next.anchor
          && Math.abs(previous.top - next.top) < 0.5
        ) return previous;
        return next;
      });
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [active, belowHeader]);

  if (!active) return null;

  // الموضع المقيس يتقدّم على قاعدة CSS؛ وبلا قياس يبقى الموضع الافتراضي (فوق).
  const anchor = placement?.anchor ?? (belowHeader ? 'header' : 'top');
  const style: CSSProperties | undefined = placement ? { top: `${placement.top}px` } : undefined;

  return (
    <div
      className={`aani-refresh-indicator${belowHeader ? ' is-below-header' : ''}`}
      style={style}
      data-aani-refresh-anchor={anchor}
      role="status"
      aria-live="polite"
      aria-label="جارٍ تحديث المحتوى"
    >
      <AaniWordmark key={cycle} className="aani-refresh-wordmark" animation="welcome" decorative />
    </div>
  );
}
