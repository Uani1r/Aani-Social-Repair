/**
 * مؤشر التحديث الموحّد: شعار Ani الكامل المتحرك في مساحة صغيرة شفافة.
 *
 *   - يظهر فقط أثناء تحديث فعلي جارٍ (active = isContentRefreshing في Shell)
 *     ويختفي فور انتهاء كل الجلب — نجاحاً أو فشلاً — فلا مؤقّت شكلي.
 *   - يعيد رسم شعار الترحيب نفسه بالتسلسل: قبعة A ثم A معكوساً ثم n ثم i (الساق
 *     قبل النقطة)، ثم سكون هادئ وتكرار — بالهندسة نفسها وAaniWordmark وحده.
 *   - لا خلفية سوداء ولا دائرة ولا إطار: طبقة بصرية ثابتة (pointer-events: none)
 *     لا تدفع المحتوى ولا تعترض اللمس ولا تفتح شريطاً مخفياً.
 *   - في الرئيسية (anchor="logo") يُقاس موضعه من شعار Ani نفسه في الهيدر
 *     (.unified-wordmark-logo) بقياس getBoundingClientRect().bottom، فيظهر
 *     مباشرة أسفله بمسافة بصرية صغيرة وفي محوره الأفقي — لا أسفل شريط القصص
 *     ولا في منطقة Skeleton/المنشورات.
 *   - في البحث والريلز (anchor="header") يبقى الموضع كما كان: أسفل صف الهيدر
 *     (.unified-top-header).
 *   - بلا هيدر (الملف الشخصي، أو الهيدر المخفي): قرب أعلى الشاشة مع احترام
 *     safe-area-inset-top — ولا يُظهر الهيدر المخفي.
 *   - مع prefers-reduced-motion: الشعار كاملاً فوراً بلا تكرار (قاعدة الحركة
 *     الواحدة في index.css تغطي .aani-welcome-* نفسها).
 */
import { useEffect, useState, type CSSProperties } from 'react';

import AaniWordmark from '@/components/AaniWordmark';
import { AANI_WELCOME_TIMELINE } from '@/components/branding/aaniWelcomeTimeline';
import { useTranslation } from '@/i18n';

/** نهاية رسم i (النقطة) من تسلسل الترحيب نفسه — مصدر واحد للأزمنة. */
const DRAW_MS = AANI_WELCOME_TIMELINE.iDot.start + AANI_WELCOME_TIMELINE.iDot.duration;
/** سكون هادئ بين دورتين حتى يتكرر الرسم بهدوء أثناء التحديث الطويل. */
export const AANI_REFRESH_REST_MS = 800;
/** مدة الدورة الكاملة: الرسم الكامل ثم السكون. */
export const AANI_REFRESH_CYCLE_MS = DRAW_MS + AANI_REFRESH_REST_MS;
/** المسافة البصرية بين نهاية الشعار/صف الهيدر والشعار المتحرك. */
export const AANI_REFRESH_ANCHOR_GAP_PX = 6;

/** شعار Ani في الهيدر (الرئيسية: يُقاس منه موضع المؤشر). */
const HEADER_LOGO_SELECTOR = '.unified-top-header .unified-wordmark-logo';
const ANY_LOGO_SELECTOR = '.unified-wordmark-logo';
const HEADER_ROW_SELECTOR = '.unified-top-header';

/** مصدر القياس عند ظهور الهيدر: شعار Ani (الرئيسية) أو صف الهيدر (البحث والريلز). */
export type AaniRefreshAnchor = 'logo' | 'header';

type AaniRefreshIndicatorProps = {
  /** تحديث فعلي جارٍ الآن (يبدأ مع الجلب الفعلي وينتهي بانتهائه). */
  active: boolean;
  /** هل الهيدر ظاهر في هذه الصفحة؟ (تحته يُعرض، وبدونه قرب أعلى الشاشة). */
  belowHeader: boolean;
  /** ما يُقاس عند ظهور الهيدر: الشعار نفسه في الرئيسية، وصف الهيدر في غيره. */
  anchor?: AaniRefreshAnchor;
};

/** موضع مقيس تحت المحتوى الظاهر: نهايته في إحداثيات الشاشة ومصدره. */
type IndicatorPlacement = { top: number; anchor: 'logo' | 'header' };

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
  const element = document.querySelector<Element>(selector);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0) return null;
  return rect.bottom;
}

/**
 * الموضع الحقيقي أسفل المحتوى الظاهر:
 *   - الرئيسية (anchor="logo"): أسفل نهاية شعار Ani في الهيدر نفسه
 *     (.unified-wordmark-logo) بقياس getBoundingClientRect().bottom.
 *   - البحث/الريلز (anchor="header"): أسفل صف الهيدر (.unified-top-header).
 *   - وإلا null: يُترك الموضع لقاعدة CSS قرب أعلى الشاشة (مع safe-area-inset-top).
 */
function measureBelowContent(anchor: AaniRefreshAnchor): IndicatorPlacement | null {
  if (anchor === 'logo') {
    const logoBottom = visibleBottomOf(HEADER_LOGO_SELECTOR) ?? visibleBottomOf(ANY_LOGO_SELECTOR);
    if (logoBottom !== null) {
      return { top: logoBottom + AANI_REFRESH_ANCHOR_GAP_PX, anchor: 'logo' };
    }
  }
  const headerBottom = visibleBottomOf(HEADER_ROW_SELECTOR);
  if (headerBottom !== null) {
    return { top: headerBottom + AANI_REFRESH_ANCHOR_GAP_PX, anchor: 'header' };
  }
  return null;
}

export default function AaniRefreshIndicator({
  active,
  belowHeader,
  anchor: anchorMode = 'header',
}: AaniRefreshIndicatorProps) {
  const { t } = useTranslation();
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

  // الموضع يُقاس فعلياً من العنصر الظاهر (شعار Ani/صف الهيدر)، ويُعاد قياسه مع
  // تغيّر حجم الشاشة أو موضع الهيدر بلا حلقة قياس مستمرة وبلا تغيير التخطيط.
  useEffect(() => {
    if (!active || !belowHeader) {
      setPlacement(null);
      return undefined;
    }
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next = measureBelowContent(anchorMode);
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
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, { passive: true });
    return () => {
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [active, belowHeader, anchorMode]);

  if (!active) return null;

  // الموضع المقيس يتقدّم على قاعدة CSS؛ وبلا قياس يبقى الموضع الافتراضي (فوق).
  const anchor = placement?.anchor ?? (belowHeader ? anchorMode : 'top');
  const style: CSSProperties | undefined = placement ? { top: `${placement.top}px` } : undefined;

  return (
    <div
      className={`aani-refresh-indicator${belowHeader ? ' is-below-header' : ''}`}
      style={style}
      data-aani-refresh-anchor={anchor}
      role="status"
      aria-live="polite"
      aria-label={t('ui.contentRefreshing')}
    >
      <AaniWordmark key={cycle} className="aani-refresh-wordmark" animation="welcome" decorative />
    </div>
  );
}
