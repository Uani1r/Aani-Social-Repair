/**
 * دورة حياة إعلان Native Banner داخل نافذة وسم الشعبية — نقي بلا SDK ولا React.
 *
 * - الدورة واحدة لكل فتح: أول `start` يحمّل، والنداء المتزامن أو التالي أثناء
 *   التحميل أو بعده ينتظر النتيجة نفسها ولا يبدأ تحميلاً ثانياً.
 * - فشل التحميل = لا إعلان في هذه الفتحة، ولا إعادة محاولة تلقائية (منع
 *   التحميل المكرر والطلب المتلاحق على الوحدة نفسها).
 * - الإغلاق يُبطل المحاولة الجارية ويُفرّغ الموارد **فوراً**: نتيجتها المتأخرة
 *   لا تعرض شيئاً بعد الإغلاق، والتنظيف يقع مرة واحدة.
 * - الخلفية تُخفي الإعلان (فلا ظهور محسوب وهو غير مرئي)، والعودة تُظهره مرة
 *   واحدة فقط إن كان معروضاً ولم تُغلق النافذة؛ ولا استئناف بعد إغلاق.
 */

/** نتيجة المحاولة الواحدة: معروض، أو فشل تحميل مخفي، أو أُغلقت النافذة. */
export type PopularitySlotOutcome = 'shown' | 'failed' | 'dismissed';

/**
 * خطوات الـSDK التي ينفّذها المكوّن (قابلة للحقن في الاختبار).
 *
 * كلها بلا رمي ملزم: الفشل يُحوَّل إلى قيمة، فلا استثناء يقطع الإغلاق.
 */
export interface PopularitySlotSteps {
  /** يجهّز المدير ويرفق العنصر ويبدأ التحميل عبر الطابور المشترك. */
  load: () => Promise<boolean>;
  /** يخفي الإعلان (خلفية أو نافذة تغطيه)؛ false = لم يُخفَ. */
  pause: () => Promise<boolean>;
  /** يُظهر الإعلان من جديد بعد العودة (بلا طلب إعلان جديد). */
  resume: () => boolean;
  /** يفصل العنصر ويحرّر المدير ويُسقط طلب الطابور — مرة واحدة. */
  dispose: () => Promise<void>;
}

export interface PopularitySlotLifecycle {
  /** يبدأ العرض مرة واحدة لكل فتح (لا تحميل مكرر). */
  start: () => Promise<PopularitySlotOutcome>;
  /** إغلاق النافذة: إبطال المحاولة ثم تفريغ الموارد مرة واحدة. */
  close: () => Promise<void>;
  /** انتقال التطبيق إلى الخلفية: إخفاء بلا ظهور محسوب. */
  background: () => void;
  /** العودة إلى الأمام: استئناف واحد إن كان معروضاً ولم تُغلق النافذة. */
  foreground: () => void;
  /** هل الإعلان معروض الآن ومرئٍ (لا في الخلفية ولا بعد الإغلاق)؟ */
  shown: () => boolean;
  /** هل أُغلقت النافذة فانتهت الدورة؟ */
  closed: () => boolean;
}

/** حالة الدورة: خاملة، تحميل جارٍ، معروض، مخفي بعد فشل، أو مغلقة. */
type SlotState = 'idle' | 'starting' | 'shown' | 'hidden' | 'closed';

export function createPopularitySlotLifecycle(
  steps: PopularitySlotSteps,
): PopularitySlotLifecycle {
  let state: SlotState = 'idle';
  /** كل إغلاق يزيد الرقم فيُبطل محاولة جارية (لا عرض بعد الإغلاق). */
  let generation = 0;
  let pending: Promise<PopularitySlotOutcome> | null = null;
  /** التنظيف مرة واحدة: إغلاق ثانٍ لا يفصل مديراً جديداً. */
  let disposed = false;
  /** أُدخلت الخلفية: يُستأنف عند العودة فقط. */
  let backgrounded = false;
  /** الإخفاء الحالي: لا إخفاءان متوازيان ولا استئناف قبل اكتماله. */
  let hidden = false;
  let hiding: Promise<boolean> | null = null;

  const disposeOnce = async (): Promise<void> => {
    if (disposed) return;
    disposed = true;
    try {
      await steps.dispose();
    } catch {
      // التنظيف لا يرمي: إغلاق النافذة لا يُفشل التطبيق.
    }
  };

  /** إخفاء واحد مشترك: كل نداء أثناءه ينتظر النتيجة نفسها. */
  const hide = (): Promise<boolean> => {
    if (hiding) return hiding;
    const attempt: Promise<boolean> = (async (): Promise<boolean> => {
      try {
        return await steps.pause();
      } catch {
        return false;
      }
    })();
    hiding = attempt;
    const done = (): void => {
      if (hiding === attempt) hiding = null;
    };
    void attempt.then(done, done);
    return attempt;
  };

  return {
    start(): Promise<PopularitySlotOutcome> {
      // تحميل جارٍ أو نتيجة محسومة: لا محاولة ثانية على الوحدة نفسها.
      if (pending) return pending;
      if (state === 'closed') return Promise.resolve('dismissed');
      if (state === 'shown') return Promise.resolve('shown');
      if (state === 'hidden') return Promise.resolve('failed');

      state = 'starting';
      const attempt = generation;
      const started = (async (): Promise<PopularitySlotOutcome> => {
        let loaded = false;
        try {
          loaded = await steps.load();
        } catch {
          loaded = false;
        }
        // أُغلقت النافذة أثناء التحميل (كل إغلاق يزيد الرقم): الإغلاق تولّى
        // التنظيف، ولا عرض بعده.
        if (attempt !== generation) return 'dismissed';
        if (!loaded) {
          state = 'hidden';
          return 'failed';
        }
        state = 'shown';
        // كانت الخلفية مفتوحة عند اكتمال التحميل: لا عرض ظاهر، يُخفى الآن.
        if (backgrounded && !hidden) {
          hidden = true;
          void hide();
        }
        return 'shown';
      })();
      pending = started;
      const done = (): void => {
        if (pending === started) pending = null;
      };
      void started.then(done, done);
      return started;
    },

    async close(): Promise<void> {
      if (state !== 'closed') {
        state = 'closed';
        // يُبطل أي محاولة جارية: نتيجتها المتأخرة لا تعرض شيئاً.
        generation += 1;
      }
      // التنظيف فوراً لا بعد انتهاء التحميل: إغلاق النافذة يُخفي الإعلان
      // مباشرة، ومحاولة تُنشئ مديرها لاحقاً تُحرّره هي (بفحص الإغلاق).
      await disposeOnce();
    },

    background(): void {
      // تُسجَّل الخلفية حتى أثناء التحميل: اكتماله لا يعرض إعلاناً غير مرئي.
      backgrounded = true;
      if (state !== 'shown' || hidden) return;
      hidden = true;
      void hide();
    },

    foreground(): void {
      backgrounded = false;
      // لا استئناف بعد إغلاق أو فشل، ولا استئناف مكرر بلا انتقال.
      if (state !== 'shown' || !hidden || disposed) return;
      hidden = false;
      try {
        steps.resume();
      } catch {
        // فشل الاستئناف لا يُغيّر الحالة: الإعلان يبقى كما هو.
      }
    },

    shown(): boolean {
      return state === 'shown' && !hidden && !disposed;
    },

    closed(): boolean {
      return state === 'closed' || disposed;
    },
  };
}
