/**
 * شاشة التشغيل والترحيب المتحركة — تُعرض فوق التطبيق عند التشغيل البارد، بعد
 * انتقال النظام من Native Splash إلى WebView.
 *
 *   - حركة بصرية فقط (CSS keyframes + SVG stroke) بالشعار الكامل Ani: تظهر
 *     قبعة A ثم يُرسم A معكوساً من (256,272) ثم n ثم i (الساق قبل النقطة).
 *   - لا تحدد الوجهة ولا تتجاوز أي بوابة: التطبيق يُرسم تحتها بحالته الصحيحة
 *     (تسجيل الدخول/الإكمال/الخطأ/التطبيق)، ولا تُرفع الشاشة إلا بعد اكتمال
 *     الحركة الدنيا وجاهزية البوابة معاً.
 *   - لا تُستبدل BrandLoadingScreen في الانتظار والأخطاء: هذه طبقة فوقها فقط.
 *   - آلة حالة صريحة (aaniWelcomeTimeline.nextAaniWelcomePhase):
 *       animating → holding | leaving، holding → leaving،
 *       leaving → holding (سحب الجاهزية يلغي المؤقت فوراً)، leaving → finished،
 *       finished نهائية (onFinished مرة واحدة فقط).
 *   - أزمنة الرسم مختصرة عند تقليل الحركة (250ms)، ومدة التلاشي المستقلة
 *     (80ms) تُمرَّر إلى CSS عبر --aani-welcome-fade وتُستعمل في المؤقّت
 *     بالقيمة نفسها.
 *   - دور دلالي status مع aria-live="polite" وaria-atomic="true"، والشعار
 *     زخرفي (aria-hidden) فلا يُعلن مرتين.
 *   - انظر aaniWelcomeTimeline.ts للأزمنة، وindex.css لحركات الرسم.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';

import AaniWordmark from '@/components/AaniWordmark';
import {
  AANI_WELCOME_GREETING,
  AANI_WELCOME_TIMELINE,
  aaniWelcomeFadeMs,
  aaniWelcomeSequenceMs,
  nextAaniWelcomePhase,
  type AaniWelcomePhase,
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
  // قيمة ثابتة لجلد المكوّن: تُقرأ مرة واحدة عند التركيب.
  const reducedMotionRef = useRef(prefersReducedMotion());
  const sequenceMs = aaniWelcomeSequenceMs(reducedMotionRef.current);
  // مدة التلاشي نفسها للـCSS (--aani-welcome-fade) وللمؤقّت — مصدر واحد.
  const fadeMs = aaniWelcomeFadeMs(reducedMotionRef.current);

  const [phase, setPhase] = useState<AaniWelcomePhase>('animating');
  const phaseRef = useRef<AaniWelcomePhase>('animating');
  const sequenceDoneRef = useRef(false);
  const readyRef = useRef(ready);
  // يُحدَّث في كل تصيير حتى لا يعتمد مؤقّت قديم على قيمة ready قديمة.
  readyRef.current = ready;
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const mountedRef = useRef(false);
  const sequenceTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);

  const clearFadeTimer = () => {
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  };

  const finishOnce = () => {
    if (phaseRef.current === 'finished') return;
    phaseRef.current = 'finished';
    setPhase('finished');
    onFinishedRef.current();
  };

  /**
   * تطبيق انتقال واحد من آلة الحالة: ينظر فقط إلى (phaseRef, sequenceDoneRef,
   * readyRef) ويبدأ/يلغي مؤقّت التلاشي حسب الانتقال — بلا مؤقّتات متراكمة.
   */
  const reconcileRef = useRef<() => void>(() => undefined);
  const reconcile = () => {
    if (!mountedRef.current) return;
    const current = phaseRef.current;
    const next = nextAaniWelcomePhase(current, sequenceDoneRef.current, readyRef.current);
    if (next === current) return;

    if (next === 'leaving') {
      phaseRef.current = 'leaving';
      setPhase('leaving');
      // تلاشٍ جديد كامل من البداية: يُلغى أي مؤقّت سابق قبل بدء المؤقّت الجديد.
      clearFadeTimer();
      fadeTimerRef.current = window.setTimeout(() => {
        fadeTimerRef.current = null;
        if (!mountedRef.current) return;
        // سُحبت الجاهزية في نفس اللحظة التي استوى فيها المؤقّت: لا onFinished،
        // وتعود الحالة إلى holding بانتظار عودة ready.
        if (!readyRef.current) {
          reconcileRef.current();
          return;
        }
        if (phaseRef.current !== 'leaving') return;
        finishOnce();
      }, fadeMs);
      return;
    }

    if (current === 'leaving') {
      // سُحبت الجاهزية أثناء التلاشي: يُلغى المؤقّت فوراً وتعود الشاشة كاملة
      // (is-leaving يُزال وopacity يعود 1) وتبقى في DOM.
      clearFadeTimer();
    }
    phaseRef.current = next;
    setPhase(next);
  };
  reconcileRef.current = reconcile;

  // مؤقّت تسلسل الرسم + تنظيف كل المؤقّتات عند unmount (لا تحديث State بعده).
  useEffect(() => {
    mountedRef.current = true;
    sequenceTimerRef.current = window.setTimeout(() => {
      sequenceTimerRef.current = null;
      if (!mountedRef.current) return;
      sequenceDoneRef.current = true;
      reconcileRef.current();
    }, sequenceMs);

    return () => {
      mountedRef.current = false;
      if (sequenceTimerRef.current !== null) {
        window.clearTimeout(sequenceTimerRef.current);
        sequenceTimerRef.current = null;
      }
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
    };
  }, [sequenceMs]);

  // أي تغيّر في ready (سحبها أو إعادتها) يعيد حساب الحالة فوراً.
  useEffect(() => {
    reconcileRef.current();
  }, [ready]);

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
    '--aani-welcome-fade': `${fadeMs}ms`,
  } as CSSProperties;

  const leaving = phase === 'leaving' || phase === 'finished';

  return (
    <div
      className={`aani-welcome${leaving ? ' is-leaving' : ''}`}
      style={style}
      data-aani-welcome={phase}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <AaniWordmark className="aani-welcome-mark" animation="welcome" decorative />
      <p className="aani-welcome-greeting">{AANI_WELCOME_GREETING}</p>
    </div>
  );
}
