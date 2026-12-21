/**
 * شاشة التشغيل والترحيب المتحركة — تُعرض فوق التطبيق عند التشغيل البارد، بعد
 * انتقال النظام من Native Splash إلى WebView.
 *
 *   - حركة بصرية فقط (CSS keyframes + SVG stroke) بالشعار الكامل Ani: تظهر
 *     قبعة A ثم يُرسم A معكوساً من (256,272) ثم n ثم i (الساق قبل النقطة).
 *   - لا تحدد الوجهة ولا تتجاوز أي بوابة: التطبيق يُرسم تحتها بحالته الصحيحة
 *     (تسجيل الدخول/الإكمال/الخطأ/التطبيق)، ولا تُرفع الشاشة إلا بعد اكتمال
 *     الحركة الدنيا وجاهزية البوابة معاً (`shouldDismissAaniWelcome`).
 *   - لا تُستبدل BrandLoadingScreen في الانتظار والأخطاء: هذه طبقة فوقها فقط.
 *   - انظر aaniWelcomeTimeline.ts للأزمنة، وindex.css لحركات الرسم.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';

import AaniWordmark from '@/components/AaniWordmark';
import {
  AANI_WELCOME_GREETING,
  AANI_WELCOME_TIMELINE,
  aaniWelcomeSequenceMs,
  shouldDismissAaniWelcome,
} from './aaniWelcomeTimeline';

type AaniWelcomeAnimationProps = {
  /** اكتملت جاهزية البوابة (الجلسة/الملف) — لا إخفاء قبلها. */
  ready: boolean;
  /** يُستدعى مرة واحدة بعد انتهاء التلاشي (لإزالة الشاشة من App). */
  onFinished: () => void;
};

/** هل يفضّل المستخدم تقليل الحركة؟ (الشعار كاملاً فوراً وانتقال قصير). */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export default function AaniWelcomeAnimation({ ready, onFinished }: AaniWelcomeAnimationProps) {
  const reducedMotionRef = useRef(prefersReducedMotion());
  const [sequenceDone, setSequenceDone] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  // مؤقت واحد لانتهاء تسلسل الرسم (الحد الأدنى للحركة) — يُلغى عند unmount.
  useEffect(() => {
    const timer = window.setTimeout(
      () => setSequenceDone(true),
      aaniWelcomeSequenceMs(reducedMotionRef.current),
    );
    return () => window.clearTimeout(timer);
  }, []);

  // الإخفاء ينتظر اكتمال الحركة الدنيا وجاهزية البوابة معاً، ثم تلاشٍ قصير.
  // الحالة `leavingRef` (لا `leaving`) تمنع إعادة تشغيل الأثر عند بدء التلاشي:
  // لو كان `leaving` في التبعيات لألغى تنظيفُ الأثر مؤقتَ التلاشي نفسه فوراً،
  // فتبقى الشاشة في DOM بلا نداء `onFinished` أبداً.
  useEffect(() => {
    if (!shouldDismissAaniWelcome(sequenceDone, ready) || leavingRef.current) return undefined;
    leavingRef.current = true;
    setLeaving(true);
    const timer = window.setTimeout(() => onFinishedRef.current(), AANI_WELCOME_TIMELINE.fadeOut);
    return () => window.clearTimeout(timer);
  }, [sequenceDone, ready]);

  // أزمنة الحركة من مصدر واحد (aaniWelcomeTimeline): تمرّر إلى CSS variables.
  const style = {
    '--aani-welcome-cap-delay': `${AANI_WELCOME_TIMELINE.cap.start}ms`,
    '--aani-welcome-cap-duration': `${AANI_WELCOME_TIMELINE.cap.duration}ms`,
    '--aani-welcome-a-delay': `${AANI_WELCOME_TIMELINE.a.start}ms`,
    '--aani-welcome-a-duration': `${AANI_WELCOME_TIMELINE.a.duration}ms`,
    '--aani-welcome-n-delay': `${AANI_WELCOME_TIMELINE.n.start}ms`,
    '--aani-welcome-n-duration': `${AANI_WELCOME_TIMELINE.n.duration}ms`,
    '--aani-welcome-i-stem-delay': `${AANI_WELCOME_TIMELINE.iStem.start}ms`,
    '--aani-welcome-i-stem-duration': `${AANI_WELCOME_TIMELINE.iStem.duration}ms`,
    '--aani-welcome-i-dot-delay': `${AANI_WELCOME_TIMELINE.iDot.start}ms`,
    '--aani-welcome-i-dot-duration': `${AANI_WELCOME_TIMELINE.iDot.duration}ms`,
    '--aani-welcome-greeting-delay': `${AANI_WELCOME_TIMELINE.greeting.start}ms`,
    '--aani-welcome-greeting-duration': `${AANI_WELCOME_TIMELINE.greeting.duration}ms`,
    '--aani-welcome-fade': `${AANI_WELCOME_TIMELINE.fadeOut}ms`,
  } as CSSProperties;

  return (
    <div
      className={`aani-welcome${leaving ? ' is-leaving' : ''}`}
      style={style}
      data-aani-welcome={leaving ? 'leaving' : sequenceDone ? 'holding' : 'animating'}
      aria-label={AANI_WELCOME_GREETING}
    >
      <AaniWordmark className="aani-welcome-mark" animation="welcome" title="Ani آني" />
      <p className="aani-welcome-greeting">{AANI_WELCOME_GREETING}</p>
    </div>
  );
}
