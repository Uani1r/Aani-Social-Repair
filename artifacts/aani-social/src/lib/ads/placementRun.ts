/**
 * دورة طلب موضع أصلي واحدة — نقي بلا SDK وبلا React.
 *
 * `NativeAdFrame` و`ReelAdSlide` و`PopularityAdBanner` تستخدم هذه الوحدة نفسها،
 * فلا تُكرَّر دورة الطلب في ثلاثة أماكن ولا تختلف نهايتها بين موضع وآخر.
 *
 * - **نهاية واحدة فقط**: `shown` أو `none`، مرة واحدة مهما تقاطعت المسارات
 *   (نجاح، فشل تحميل، رفض حجز، فشل إرفاق، إلغاء، انتهاء مهلة). بعد النهاية لا
 *   callback ثانٍ، ولا عرض لاستجابة متأخرة.
 * - **حدّ شامل واحد** (يُحقن للاختبار): يغطي الموافقة واستيراد الإضافة وحصول
 *   المدير ومقعد الطابور والحجز والإرفاق والتحميل، ويُلغى (`clear`) عند كل نهاية
 *   طبيعية وعند الإغلاق.
 * - **الإغلاق أو انتهاء الحدّ**:
 *   - مهمة منتظرة في الطابور تُسقط ولا تبدأ أبداً (`queue.drop`).
 *   - لا يبدأ حجز (`reserve`) ولا طلب SDK (`attach`/`reload`) بعد الإغلاق.
 *   - مهمة تنتظر `reserve` تنتهي فوراً بدل احتجاز مقعد الطابور إلى أجل غير
 *     مسمى، والحجز المتأخر يُحرَّر (`cancelReservation`).
 *   - **مقعد تحميل حقيقي لا يُحرَّر قبل نهايته**: بعد بدء الإرفاق ينتظر الطلب
 *     `loaded()` (حدث نهاية أو مهلة SDK) قبل أن ينتهي، فلا يبدأ تحميل ثانٍ فوق
 *     سقف التزامن.
 * - **الإلغاء صريح مرة واحدة**: إغلاق الدورة أو انتهاء حدّها أو قطع انتظار
 *   عملية أصلية يُلغي شريحة الموضع (`lease.cancel`)، وكذلك كل نهاية بلا عرض.
 *   فلا يُبلَّغ ظهور ولا إيراد متأخر بعد نهاية الدورة، ولا يبدأ طلب إعلان
 *   بعدها حتى لو كان التجهيز (`ensureReady`/`pause`) ما زال معلّقاً. ولا يفصل
 *   العنصر ولا يحرّر مقعد الطابور: نهاية العملية الأصلية وحدها تُفرّغ المدير
 *   وتُحرِّر المقعد.
 */

import type { AdFailureStage } from '@/lib/ads/adFailureDiagnostics';
import {
  AD_REQUEST_DEADLINE_MS,
  createAdDeadline,
  type AdDeadline,
  type AdDeadlineTimer,
} from './loadGate';
import type {
  NativeFeedLoadFailure,
  NativeFeedLoadOutcome,
  NativeFeedReservation,
} from './nativeFeed';
import type { AdPreloadQueue, AdPreloadTaskControl } from './preload';

/** تفاصيل فشل الدورة للتشخيص (بلا أثر في نهايتها أو حجزها). */
export interface PlacementFailure {
  stage: AdFailureStage;
  /** الخطأ/الحدث الأصلي من SDK أو الجسر إن وُجد. */
  error?: unknown;
  /** حقول تشخيص آمنة اختيارية من فشل الشريحة الأصلي. */
  operation?: string;
  nativePending?: boolean;
  loadEventReceived?: boolean;
  result?: string;
  startedAt?: number;
  elapsedMs?: number;
}

/** نتيجة الدورة: إعلان معروض، أو لا شيء (فشل/إلغاء/مهلة/لا مخزون). */
export type PlacementRunOutcome = 'shown' | 'none';

/** سبب النهاية: يُعرض في سجل التشخيص وللأب. */
export type PlacementRunReason =
  | 'shown'
  | 'cancelled'
  | 'deadline'
  | 'consent'
  | 'no_provider'
  | 'no_inventory'
  | 'error';

/**
 * عقد المدير لهذا الموضع: إرفاق ← بدء التحميل ← انتظار النهاية، وتفريغ واحد.
 * كل خطوة هنا من مسؤولية المكوّن (SDK جوجل)، والترتيب من مسؤولية هذه الوحدة.
 */
export interface PlacementLease {
  /** يرفق عنصر الشريحة؛ false = لا إعلان. */
  attach(): Promise<boolean>;
  /** يبدأ طلب SDK لهذه الشريحة؛ false = تعذّر بدء التحميل. */
  reload(): Promise<boolean>;
  /** ينتظر نهاية التحميل (Loaded/FailedToLoad أو مهلة SDK). */
  loaded(): Promise<NativeFeedLoadOutcome>;
  /**
   * يُلغي شريحة الموضع: أحداث الظهور/الإيراد المتأخرة بعد نهاية الدورة لا
   * تُبلَّغ. لا يفصل العنصر ولا يحرّر مقعد الطابور (العملية الأصلية قد تكون
   * جارية)، ولا يُستدعى إلا مرة واحدة لكل عقد.
   */
  cancel?(): void;
  /** يفصل العنصر ويُحرّر المدير ويُحرّر الحجز — مرة واحدة. */
  dispose(): Promise<void>;
  /** تفاصيل آخر فشل للشريحة إن وُجدت (تشخيص فقط). */
  failure?(): NativeFeedLoadFailure | null;
}

/** مراحل التشخيص الزمني (Debug وحده) بلا أسرار ولا معرّفات. */
export type PlacementRunStage =
  | 'prepare'
  | 'consent'
  | 'reserve'
  | 'attach'
  | 'load'
  | 'loaded';

export type PlacementRunStageResult = 'start' | 'ok' | 'denied' | 'failed';

export interface PlacementRunInput {
  /** الطابور المشترك: مهمة واحدة لكل مفتاح، وبسقف تزامن. */
  queue: AdPreloadQueue;
  /** مفتاح المهمة (ثابت لهذا الموضع). */
  key: string;
  /** هل الطلب مطلوب الآن (الشريحة قريبة/النافذة مفتوحة)؟ */
  wanted?: () => boolean;
  /** الحدّ الشامل بالمللي ثانية؛ الافتراضي `AD_REQUEST_DEADLINE_MS`. */
  deadlineMs?: number;
  /** مؤقت قابل للحقن (اختبار المهلة). */
  timer?: AdDeadlineTimer;
  /** الموافقة (UMP/ATT)؛ غيابها = تخطٍّ. false = لا إعلان. */
  consent?: () => Promise<boolean>;
  /** استيراد الإضافة وحصول المدير؛ null = لا إعلان لهذا الموضع. */
  acquire: () => Promise<PlacementLease | null>;
  /** حجز الظهور في الخادم (اختياري: نافذة الشعبية بلا حجز). */
  reserve?: () => Promise<NativeFeedReservation>;
  /** يُحرَّر الحجز عند الإلغاء أو الفشل (اختياري، ويُستدعى مرة واحدة). */
  cancelReservation?: () => Promise<void> | void;
  /**
   * يبدأ حجز الظهور مع تهيئة المدير المشترك بالتوازي بعد الموافقة (Feed وحده).
   * الموافقة تبقى أولاً، والحجز يسبق الإرفاق والتحميل، والمدير المتأخر يُفرَّغ.
   */
  parallelAcquireReservation?: boolean;
  /** إبلاغ مراحل التشخيص الزمني (Debug وحده)؛ لا يغيّر دورة الإعلان. */
  onStage?: (stage: PlacementRunStage, result: PlacementRunStageResult) => void;
  /** نهاية واحدة فقط: `shown` أو `none` مع سببها (وتفاصيل الفشل إن وُجدت). */
  settle?: (
    outcome: PlacementRunOutcome,
    reason: PlacementRunReason,
    failure?: PlacementFailure,
  ) => void;
}

export interface PlacementRun {
  /** يبدأ الدورة مرة واحدة وينتهي بنتيجتها الواحدة. */
  start(): Promise<PlacementRunOutcome>;
  /** يُغلق الدورة: لا مهمة تبدأ ولا حجز/طلب جديد بعدها. */
  close: () => void;
  closed(): boolean;
  /** نتيجة النهاية، أو null قبلها. */
  outcome(): PlacementRunOutcome | null;
  reason(): PlacementRunReason | null;
  /** هل انتهت الدورة (نجاح أو لا شيء)؟ */
  settled(): boolean;
  /** الحدّ الشامل للاختبار (هل ما زال يعمل؟). */
  deadlineRunning(): boolean;
}

export function createPlacementRun(input: PlacementRunInput): PlacementRun {
  let state: 'idle' | 'running' | 'shown' | 'none' = 'idle';
  let endReason: PlacementRunReason | null = null;
  let closed = false;
  let closeReason: PlacementRunReason = 'cancelled';
  let started = false;
  let lease: PlacementLease | null = null;
  let taskRunning = false;
  /** كل عقد يُفرَّغ مرة واحدة، ولا يتكرر تفريغه بنهاية ثانية. */
  const disposed = new WeakSet<PlacementLease>();
  /** كل عقد يُلغى مرة واحدة، فلا إلغاء مكرر ولا أثر جانبي ثانٍ. */
  const cancelled = new WeakSet<PlacementLease>();
  let cancelRequested = false;
  /** مرحلة الفشل الحالية للتشخيص، والخطأ الأصلي إن وُجد (لا يمسّ الحجز أو العرض). */
  let failureStage: AdFailureStage = 'consent';
  let failureError: unknown;
  const notifyStage = (stage: PlacementRunStage, result: PlacementRunStageResult): void => {
    if (!input.onStage) return;
    try {
      input.onStage(stage, result);
    } catch {
      // تشخيص المرحلة لا يُفشل دورة الإعلان.
    }
  };
  type NativeReserveResult =
    | { status: 'reserved'; reservation: NativeFeedReservation }
    | { status: 'error'; error: unknown };
  /**
   * حجز بدأ بالتوازي مع تهيئة المدير (بعد الموافقة). لا يُرفض الوعد إلى
   * await: الخطأ يُحفظ ويُعاد رميه عند انتظار الحجز في مهمة الطابور.
   */
  let earlyReservation: Promise<NativeReserveResult> | null = null;
  const startReservation = (): Promise<NativeReserveResult> | null => {
    if (!input.reserve) return null;
    try {
      return Promise.resolve(input.reserve()).then(
        (reservation): NativeReserveResult => ({ status: 'reserved', reservation }),
        (error): NativeReserveResult => ({ status: 'error', error }),
      );
    } catch (error) {
      return Promise.resolve<NativeReserveResult>({ status: 'error', error });
    }
  };
  const enterStage = (next: AdFailureStage): void => {
    failureStage = next;
    failureError = undefined;
    failureDetails = {};
  };
  const failureAt = (stage: AdFailureStage, error?: unknown): PlacementFailure => (
    error !== undefined ? { stage, error } : { stage }
  );
  /**
   * يحفظ تشخيص الفشل الأصلي (العملية/النتيجة/الحدث...) مع إبقاء خطأ SDK
   * الأصلي كما هو، فلا تتغيّر نهاية الدورة ولا حجزها.
   */
  const failureFrom = (
    stage: AdFailureStage,
    failure: NativeFeedLoadFailure | null | undefined,
  ): PlacementFailure => {
    if (!failure) return { stage };
    const details: PlacementFailure = { stage };
    if (failure.error !== undefined) details.error = failure.error;
    if (failure.operation) details.operation = failure.operation;
    if (failure.nativePending !== undefined) details.nativePending = failure.nativePending;
    if (failure.loadEventReceived !== undefined) details.loadEventReceived = failure.loadEventReceived;
    if (failure.result) details.result = failure.result;
    if (failure.startedAt !== undefined) details.startedAt = failure.startedAt;
    if (failure.elapsedMs !== undefined) details.elapsedMs = failure.elapsedMs;
    return details;
  };
  let failureDetails: Omit<PlacementFailure, 'stage'> = {};
  const setFailureDetails = (failure: NativeFeedLoadFailure | null | undefined): void => {
    failureDetails = failureFrom('load', failure);
    delete (failureDetails as { stage?: AdFailureStage }).stage;
  };
  let resolveClosed: () => void = () => undefined;
  const closedSignal = new Promise<'closed'>((resolve) => {
    resolveClosed = () => resolve('closed');
  });
  let resolveOutcome: (value: PlacementRunOutcome) => void = () => undefined;
  const outcome = new Promise<PlacementRunOutcome>((resolve) => {
    resolveOutcome = resolve;
  });

  /** إفراغ واحد: تحرير الحجز ثم فصل العنصر وتحرير المدير. لا يرمي. */
  const disposeLease = async (): Promise<void> => {
    const current = lease;
    lease = null;
    if (!cancelRequested) {
      cancelRequested = true;
      try {
        await input.cancelReservation?.();
      } catch {
        // تحرير فاشل لا يمنع إفراغ المدير.
      }
    }
    if (!current || disposed.has(current)) return;
    disposed.add(current);
    try {
      await current.dispose();
    } catch {
      // إفراغ فاشل لا يرمي من دورة الطلب.
    }
  };

  /**
   * إلغاء الشريحة مرة واحدة: أحداث الظهور/الإيراد المتأخرة بعد نهاية الدورة
   * لا تُبلَّغ عندها. لا يفصل العنصر ولا يحرّر مقعد الطابور — العملية الأصلية
   * قد تكون ما زالت جارية، ونهايتها وحدها تُفرّغ المدير وتُحرِّر المقعد.
   */
  const cancelLease = (current: PlacementLease | null): void => {
    if (!current || cancelled.has(current)) return;
    cancelled.add(current);
    try {
      current.cancel?.();
    } catch {
      // إلغاء فاشل لا يُفشل إنهاء الدورة.
    }
  };

  /**
   * إسقاط المهمة المنتظرة وحدها.
   *
   * مهمة بدأت فعلاً لا يُسوّى وعدها مبكراً: تسويتها قبل `finally` تجعل
   * `start` ينتهي والمقعد ما زال محجوزاً (السقف يُقرأ خطأً). فتلك تنتهي عبر
   * مسارها ثم `finish` في الطابور يحرر المقعد. والمنتظرة التي لم تبدأ تُسقط
   * فوراً فلا تبدأ أبداً.
   */
  const dropWaitingTask = (): void => {
    if (taskRunning) return;
    input.queue.drop(input.key);
  };

  /** النهاية الواحدة: تُقفل ما بعدها، وتُسقط المهمة المنتظرة، وتُفرّغ الحدّ. */
  const settle = (
    next: PlacementRunOutcome,
    reason: PlacementRunReason,
    failure?: PlacementFailure,
  ): void => {
    if (state === 'shown' || state === 'none') return;
    state = next;
    endReason = reason;
    deadline.clear();
    // الدورة انتهت بلا عرض: الشريحة تُلغى فوراً، فلا ظهور ولا إيراد متأخر بعد
    // نهاية الدورة (ومقعد العملية الأصلية يبقى محجوزاً حتى تنتهي فعلاً).
    if (next === 'none') cancelLease(lease);
    // المنتظرة تُسقط فلا تبدأ؛ والجارية تكمل حتى `finish` ثم يتحرر مقعدها.
    dropWaitingTask();
    try {
      if (next === 'shown') {
        input.settle?.(next, reason);
      } else {
        const details: PlacementFailure | undefined = failure ?? {
          stage: failureStage,
          ...(failureError !== undefined ? { error: failureError } : {}),
          ...failureDetails,
        };
        input.settle?.(next, reason, details);
      }
    } catch {
      // واجهة النهاية لا تُفشل الدورة.
    }
    resolveOutcome(next);
  };

  const close = (reason: PlacementRunReason = 'cancelled'): void => {
    // الإغلاق إلغاء: لا ظهور ولا إيراد بعد إغلاق الدورة ولو كانت قد ظهرت،
    // بلا فصل ولا تحرير مقعد — العملية الأصلية قد تكون ما زالت جارية.
    cancelLease(lease);
    if (!closed) {
      closed = true;
      closeReason = reason;
      resolveClosed();
    }
    deadline.clear();
    // المنتظرة تُسقط الآن؛ والجارية ترى الإغلاق في أول فحص ثم تنتهي وتحرر.
    dropWaitingTask();
    settle('none', reason);
    // لا تحميل جارٍ: يُفرَّغ المدير الآن. وتحميل جارٍ: تُفرّغه مهمته بعد نهايته.
    if (!taskRunning) void disposeLease();
  };

  const deadline: AdDeadline = createAdDeadline({
    ms: input.deadlineMs ?? AD_REQUEST_DEADLINE_MS,
    timer: input.timer,
    onExpire: () => close('deadline'),
  });

  const wanted = (): boolean => {
    if (closed) return false;
    if (!input.wanted) return true;
    try {
      return input.wanted();
    } catch {
      return false;
    }
  };

  /** وسم الإغلاق داخل السباقات: يقطع انتظار الموافقة أو المدير فوراً. */
  const CLOSED = 'closed' as const;

  /**
   * مهمة الطابور: لا حجز ولا طلب SDK بعد الإغلاق، وكل انتظار يقطعه الإغلاق أو
   * الحدّ. وعملية SDK لا يُعطي الجسر إلغاءً لها: إن قطع الإغلاق انتظارها، ينتهي
   * الطلب بلا عرض، ويبقى مقعدها ومقبضها محجوزين حتى تنتهي فعلاً (`control.hold`)،
   * ثم تُفصل — فلا يُحرَّر مقعد حقيقي ولا يُفصل المدير قبل نهايتها.
   */
  const runTask = async (control: AdPreloadTaskControl): Promise<boolean> => {
    taskRunning = true;
    enterStage('prepare');
    /** الإفراغ مؤجَّل إلى نهاية عملية أصلية: لا يُفرَّغ الآن. */
    let deferredDispose = false;

    /**
     * قطع الانتظار أثناء عملية أصلية (إرفاق/`ensureReady` أو طلب SDK): النهاية
     * الآن، والمقعد والمدير يُنتظران نهاية العملية. `extra` هو وعد الإرفاق
     * الأصلي إن كان ما زال جارياً — انتهاء `loaded` وحده ليس دليلاً على نهايته.
     * لا يبدأ عرض ولا احتساب ظهور، والعملية المتأخرة تُهمل.
     */
    const stopWhileNative = (
      current: PlacementLease,
      extra?: Promise<unknown>,
      waitsForLoad = false,
    ): false => {
      deferredDispose = true;
      // نهاية الدورة وقعت الآن: الشريحة تُلغى فلا ظهور ولا إيراد متأخر منها،
      // ومقعدها ومديرها يبقيان حتى تنتهي العملية الأصلية فعلاً.
      cancelLease(current);
      // يُنتظر `loaded()` فقط إذا بدأ طلب تحميل فعلاً. وقبل بدء الطلب (تجهيز
      // معلّق مثل `ensureReady`/`pause`) لا يُنتظر وعد لن يُحسم أبداً، فلا يبقى
      // المقعد محجوزاً بلا نهاية ولا تتوقف الإعلانات التالية بعده.
      const waits: Promise<unknown>[] = [];
      if (waitsForLoad) waits.push(current.loaded());
      if (extra) waits.push(extra);
      const all = waits.length > 0 ? Promise.all(waits) : Promise.resolve();
      try {
        control.hold(all);
      } catch {
        // واجهة الحجز لا تُفشل الإنهاء.
      }
      const disposeLate = async (): Promise<void> => {
        lease = current;
        await disposeLease();
      };
      void all.then(disposeLate, disposeLate);
      settle('none', closed ? closeReason : 'deadline');
      return false;
    };

    try {
      if (!wanted()) {
        settle('none', closed ? closeReason : 'cancelled');
        return false;
      }
      if (input.reserve) {
        // الإغلاق/المهلة يُنهي انتظار الحجز: لا مقعد محتجز بلا نهاية، ولا
        // إرفاق لاحق، والحجز المتأخر يُحرَّر في `cancelReservation`.
        // الحجز قد يكون بدأ مبكراً مع تهيئة المدير (Feed وحده) فلا يُطلب ثانياً.
        const reserveAttempt: Promise<NativeFeedReservation | typeof CLOSED> = earlyReservation
          ? Promise.race([
            earlyReservation.then((outcome) => {
              if (outcome.status === 'error') {
                if (!closed) notifyStage('reserve', 'failed');
                throw outcome.error;
              }
              return outcome.reservation;
            }),
            closedSignal,
          ])
          : Promise.race([input.reserve(), closedSignal]);
        const reserved = await reserveAttempt;
        if (reserved === CLOSED) {
          settle('none', closeReason);
          return false;
        }
        const reservation = reserved as NativeFeedReservation;
        if (!reservation.allowed) {
          notifyStage('reserve', 'denied');
          settle('none', 'no_inventory');
          return false;
        }
        notifyStage('reserve', 'ok');
      }
      if (!lease) {
        settle('none', 'error');
        return false;
      }
      enterStage('attach');
      const current = lease;
      // الإرفاق (و`ensureReady` و`previousLoad` و`pauseNow` قبله) قد يتعلق قبل
      // أن تبدأ مهلة تحميل SDK، ومهلة التحميل نفسها قد تنتهي قبل `handle.attach`:
      // انتهاء `loaded` وحده ليس دليلاً على انتهاء الإرفاق، فلا يُعتبر الإرفاق
      // منتهياً ولا يُحرَّر المقعد ولا يُفصل المدير قبل انتهائه فعلاً.
      const attachAttempt = current.attach();
      const attachSettled = attachAttempt.then(
        (ok) => (ok ? 'attached' as const : 'failed' as const),
        () => 'failed' as const,
      );
      const firstSignal = await Promise.race([attachSettled, current.loaded(), closedSignal]);
      if (firstSignal === CLOSED) return stopWhileNative(current, attachSettled);
      if (firstSignal !== 'attached') {
        // فشل الإرفاق نفسه، أو انتهى التحميل (مهلة/حدث) والإرفاق ما زال جارياً:
        // يُنتظر الإرفاق الأصلي، والإغلاق أو الحدّ يقطع الانتظار فقط.
        const attachedOutcome = await Promise.race([attachSettled, closedSignal]);
        if (attachedOutcome === CLOSED) return stopWhileNative(current, attachSettled);
        if (attachedOutcome !== 'attached') {
          const lastFailure = current.failure?.() ?? null;
          if (lastFailure?.state === 'timeout') {
            settle('none', 'deadline', failureFrom('attach', lastFailure));
          } else if (lastFailure?.state === 'sdk') {
            settle('none', 'error', failureFrom('attach', lastFailure));
          } else if (lastFailure?.state === 'cancelled') {
            settle('none', 'cancelled', { stage: 'attach' });
          } else {
            // فشل الإرفاق: لا مخزون لهذه الفتحة (لا خطأ برمجي).
            settle('none', 'no_inventory');
          }
          return false;
        }
      }
      if (closed) return stopWhileNative(current, attachSettled);
      enterStage('load');
      // من هنا طلب SDK جارٍ فعلاً: لا يُنهى الطلب ولا يُحرَّر المقعد قبل نهايته
      // (حدث نهاية أو مهلة SDK)، ولا تحميل ثانٍ فوق سقف التزامن. وإغلاق أثناء
      // `reload` نفسها يقطع الانتظار وتنتظر نهاية الطلب.
      notifyStage('load', 'start');
      const reloaded = await Promise.race([current.reload(), closedSignal]);
      if (reloaded === CLOSED) return stopWhileNative(current, undefined, true);
      if (!reloaded) {
        const failed = current.failure?.() ?? null;
        failureError = failed?.error;
        setFailureDetails(failed);
        settle('none', 'error');
        return false;
      }
      const loaded = await Promise.race([current.loaded(), closedSignal]);
      if (loaded === CLOSED) return stopWhileNative(current, undefined, true);
      if (loaded === 'loaded' && !closed) {
        notifyStage('loaded', 'ok');
        settle('shown', 'shown');
        return true;
      }
      notifyStage('loaded', 'failed');
      if (closed) {
        settle('none', closeReason);
        return false;
      }
      const lastFailure = current.failure?.() ?? null;
      if (lastFailure?.state === 'timeout') {
        settle('none', 'deadline', failureFrom('load', lastFailure));
      } else if (lastFailure?.state === 'sdk') {
        settle('none', 'error', failureFrom('load', lastFailure));
      } else if (lastFailure?.state === 'cancelled') {
        settle('none', 'cancelled', { stage: 'load' });
      } else {
        // فشل تحميل بلا تفاصيل أصلية: خطأ SDK بلا رمز مخترع، لا «لا مخزون».
        settle('none', 'error', { stage: 'load' });
      }
      return false;
    } catch (error) {
      failureError = error;
      settle('none', 'error');
      return false;
    } finally {
      taskRunning = false;
      // إفراغ مؤجَّل: عملية SDK لا تزال تعمل، فلا يُفصل المدير قبل نهايتها.
      if (state !== 'shown' && !deferredDispose) await disposeLease();
    }
  };

  /** نتيجة الموافقة: رفض (false) أو فشل/استثناء (threw مع الخطأ الأصلي). */
  type ConsentResult = { allowed: boolean; threw?: boolean; error?: unknown };

  /** الموافقة بلا رمي: رفضها = لا إعلان، وفشلها يحفظ خطأه الأصلي للتشخيص. */
  const consentOutcome = async (): Promise<ConsentResult> => {
    if (!input.consent) return { allowed: true };
    try {
      return { allowed: await input.consent() };
    } catch (error) {
      return { allowed: false, threw: true, error };
    }
  };

  /**
   * مدير متأخر بعد الإغلاق: يُفرَّغ مرة واحدة عند وصوله، ولا يُرفق عنصر ولا
   * يبدأ طلب SDK بعده. لا يُنتظر هنا فلا تبقى `start` معلّقة.
   */
  const releaseLateAcquire = (pending: Promise<PlacementLease | null>): void => {
    void pending.then(
      async (late) => {
        if (!late || disposed.has(late)) return;
        lease = late;
        await disposeLease();
      },
      () => undefined,
    );
  };

  const start = async (): Promise<PlacementRunOutcome> => {
    if (started) return outcome;
    started = true;
    state = 'running';
    deadline.start();
    notifyStage('prepare', 'start');
    try {
      if (!wanted()) {
        settle('none', closed ? closeReason : 'cancelled');
        return outcome;
      }
      if (input.consent) {
        // الموافقة (UMP/ATT) قد تتعلق: الإغلاق أو انتهاء الحدّ يقطع الانتظار،
        // فلا تبقى `start` معلّقة بعده.
        const consentResult = await Promise.race([consentOutcome(), closedSignal]);
        if (consentResult === CLOSED) {
          settle('none', closeReason);
          return outcome;
        }
        if (closed) {
          settle('none', closeReason);
          return outcome;
        }
        const consented = consentResult.allowed;
        notifyStage(
          'consent',
          consented === true ? 'ok' : (consentResult.threw ? 'failed' : 'denied'),
        );
        if (consented !== true) {
          // رفض الموافقة (false) منفصل عن فشلها (استثناء): المرحلة `consent`
          // والخطأ الأصلي يُمرَّر للتشخيص، لا يُصنَّف فشل تحميل.
          settle(
            'none',
            consentResult.threw ? 'error' : 'consent',
            failureAt('consent', consentResult.error),
          );
          return outcome;
        }
      }
      enterStage('prepare');
      if (!wanted()) {
        settle('none', closed ? closeReason : 'cancelled');
        return outcome;
      }
      // موازاة آمنة (Feed وحده): الحجز يبدأ مع حصول المدير المشترك بعد
      // الموافقة، ويبقى الحجز سابقاً للإرفاق والتحميل، والمدير المتأخر يُفرَّغ.
      earlyReservation = input.parallelAcquireReservation ? startReservation() : null;
      // حصول المدير (استيراد الإضافة ونافذة SDK) قد يتعلق أيضاً: الإغلاق أو
      // انتهاء الحدّ يقطع الانتظار، والمدير المتأخر يُفرَّغ مرة واحدة.
      const acquireAttempt = input.acquire();
      const acquiredResult = await Promise.race([acquireAttempt, closedSignal]);
      if (acquiredResult === CLOSED) {
        settle('none', closeReason);
        releaseLateAcquire(acquireAttempt);
        // حجز بدأ مبكراً (Feed وحده): يُحرَّر الآن ولا يبقى معلّقاً بلا مدير.
        if (earlyReservation) await disposeLease();
        return outcome;
      }
      const acquired = acquiredResult as PlacementLease | null;
      if (!closed && acquired) lease = acquired;
      if (closed) {
        // وصل المدير بعد الإغلاق: يُحرَّر الآن ولا يُرفق عنصر بعده.
        if (acquired && !disposed.has(acquired)) lease = acquired;
        await disposeLease();
        settle('none', closeReason);
        return outcome;
      }
      if (!acquired) {
        settle('none', 'no_provider');
        // حجز بدأ مبكراً (Feed وحده) لا يبقى معلّقاً بلا تحرير إن لم يوجد مدير.
        if (earlyReservation) await disposeLease();
        return outcome;
      }
      if (!wanted()) {
        settle('none', 'cancelled');
        await disposeLease();
        return outcome;
      }
      // المهمة تُدخل الآن فقط، وبعد فحص الإغلاق: لا طلب متأخر في الطابور.
      // وانتظارها هنا يجعل نهاية `start` بعد تحرير مقعدها فعلاً، فلا تبقى
      // مهمة جارية بعد نهاية الطلب.
      await input.queue.prepare(input.key, runTask);
    } catch (error) {
      failureError = error;
      settle('none', 'error');
      await disposeLease();
    }
    return outcome;
  };

  return {
    start,
    close,
    closed: () => closed,
    outcome: () => (state === 'shown' || state === 'none' ? state : null),
    reason: () => endReason,
    settled: () => state === 'shown' || state === 'none',
    deadlineRunning: () => deadline.running(),
  };
}
