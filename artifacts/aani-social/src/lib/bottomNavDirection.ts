/**
 * آلة حالات اتجاه الشريط السفلي في الرئيسية والريلز.
 *
 * القرار يتبع حركة الإصبع والمحتوى الفعلية باستمرار طوال الإيماءة:
 * - لا يُثبَّت أول اتجاه طوال الإيماءة: كل خطوة تُقاس من آخر موضع فعلي للإصبع
 *   (handleTouchMove) أو من آخر موضع فعلي لتمرير المصدر نفسه (handleScroll).
 * - أي حركة رأسية غير صفرية تُطبَّق فوراً أثناء اللمس: الصاعدة تُخفي الشريط
 *   والهابطة تُظهره، ولو كانت 1px أو أقل، ولا يوجد قفل يمنع انعكاس القرار
 *   داخل الإيماءة الواحدة (يمكن تكرار الانعكاس بلا حد حتى رفع الإصبع).
 * - الحركة الصفرية لا تُفسّر صاعدة ولا هابطة.
 * - أي حركة رأسية للأسفل (الإصبع للأسفل أو المحتوى يعود للأسفل = نقص
 *   scrollTop) تُظهر الشريط فوراً ولو كانت أقل من بكسل واحد، من أي موضع.
 * - لا تُستخدم عتبة الوصول إلى أعلى الصفحة: الاتجاه يعمل من أي موضع.
 * - اللمس والتمرير الاحتياطي يدخلان الدالة نفسها: اتجاه المشتقة الزمنية لكل
 *   منهما يُحوَّل إلى اتجاه الإصبع (أسفل = موجب)، ويُؤخذ أقصى مسافة صاعدة
 *   منهما فلا يُضاعف القرار عند وصول المصدرين معاً، وأي حركة للأسفل تُصفّر
 *   المسافتين معاً فلا يبقى صعود قديم من مصدر آخر يحكم الاتجاه.
 * - قواعد الموبايل (iOS WebKit وAndroid WebView): أي حركة للأسفل تُظهر فوراً
 *   من أي حالة: أثناء اللمس، وبعد touchcancel (ولو بعد خمول 180ms)، وأثناء
 *   MOMENTUM، وداخل مهلة استقرار المصدر. خط الأساس مستقل لكل مصدر تمرير
 *   (window و.feed-reel-viewer و.reels-container)، والارتداد المطاطي عند
 *   نهاية الحاوية لا يمنع الإظهار، وأحداث scroll لا تُستهلك ولا تُكمَّم.
 * - touchcancel أثناء تمرير طبيعي لا يُلغي الإيماءة الجارية: ينتقل تتبع
 *   الاتجاه إلى أحداث scroll من المصدر نفسه حتى انتهاء التمرير الأصلي، وأي
 *   touchmove تصل بعده تواصل من آخر إحداثي Y معروف فلا يُفقد الاتجاه.
 *   إذا خمد التمرير الأصلي (بلا أحداث scroll أطول من مهلة الخمول) انتهت
 *   الإيماءة فعلاً وخرج الحارس من TOUCHING بلا مؤقّت، فلا يبقى TOUCHING أبداً.
 * - تجديد الإيماءة (بعد MOMENTUM أو خمول touchcancel) يستخدم آخر إحداثي Y
 *   معروف للإصبع إن وُجد، فيُحسب أول delta فعلي بدلاً من اعتباره نقطة بداية.
 * - مستمعو Touch ومستمعو Pointer (pointerType='touch') يربطون البداية بهوية
 *   اللمسة/المؤشر أثناء الإيماءة النشطة ومن المصدر نفسه؛ النهايات تُطابق الهوية
 *   والطابع الزمني، فلا يكرر المصدر الثاني النهاية ولا ينهي إيماءة أحدث.
 * - تبدّل مصدر التمرير أو تحديث DOM أو تبديل الشرائح لا يُلغي إيماءة جارية،
 *   ويُحدَّث خط الأساس من الموضع الحقيقي للمصدر فلا تُفقد أول حركة فعلية.
 * - عند رفع الإصبع تدخل الآلة MOMENTUM: أي حركة للأسفل في الزخم
 *   (movement > 0) تُظهر الشريط فوراً عبر noteMovement/showForDown ولو بعد
 *   انتهاء تسلسل اللمس، والاستمرار للأعلى في الزخم لا يخفي الشريط، وأي
 *   لمسة/عجلة جديدة تعمل فوراً بلا مؤقّت.
 */

export type BottomNavState = 'VISIBLE' | 'HIDDEN' | 'TOUCHING' | 'MOMENTUM';
export type BottomNavDirection = 'up' | 'down';
export type BottomNavSource = 'window' | HTMLElement;

/** أقل مسافة صاعدة لاعتبار الإخفاء — 0: أي حركة صاعدة غير صفرية تكفي. */
export const BOTTOM_NAV_GESTURE_THRESHOLD_PX = 0;
/** أدنى حركة للأسفل تُظهر الشريط: 0 تعني أي حركة موجبة حقيقية ولو كسرية. */
export const BOTTOM_NAV_SHOW_THRESHOLD_PX = 0;
/** مهلة قصيرة لامتصاص تمرير استعادة الموضع البرمجي بعد تبدّل المصدر (ms). */
export const BOTTOM_NAV_SOURCE_SETTLE_MS = 350;
/** خمول تمرير WebView بعد touchcancel قبل اعتبار الإيماءة قد انتهت فعلاً (ms). */
export const BOTTOM_NAV_CANCEL_IDLE_MS = 180;
/** مهلة امتصاص ارتداد الالتصاق بعد عجلة الفأرة (ms). */
export const BOTTOM_NAV_WHEEL_SETTLE_MS = 600;
/** أقصى فرق زمني لربط بدايتي Touch وPointer المتطابقتين بالمصدر أثناء إيماءة نشطة (ms). */
export const BOTTOM_NAV_GESTURE_SOURCE_WINDOW_MS = 400;

type TouchGestureKind = 'touch' | 'pointer';
type TouchGestureIdentity = number | string;
type TouchGestureRecord = {
  startedAt: number;
  source: BottomNavSource;
  primaryKind: TouchGestureKind;
  seenKinds: Set<TouchGestureKind>;
  endedKinds: Set<TouchGestureKind>;
  identities: Partial<Record<TouchGestureKind, TouchGestureIdentity>>;
};

export type BottomNavMachineOptions = {
  gestureThresholdPx?: number;
  showThresholdPx?: number;
  sourceSettleMs?: number;
  now?: () => number;
};

export class BottomNavDirectionMachine {
  private stateValue: BottomNavState = 'VISIBLE';
  private hiddenValue = false;
  private sourceValue: BottomNavSource | null = null;
  private readonly knownPositions = new Map<BottomNavSource, number>();
  /** آخر موضع فعلي لتمرير المحتوى (scrollTop) لكل مصدر، فلا يخلط مصدرٌ خطَّ أساس آخر. */
  private readonly lastScrollPositions = new Map<BottomNavSource, number>();
  /** آخر إحداثي Y للإصبع لقياس اتجاه كل خطوة من اللمسة نفسها. */
  private lastTouchY: number | null = null;
  /** هوية الإيماءة النشطة وهويات Touch/Pointer التي أكّدت بدايتها ونهايتها. */
  private touchGestureRecord: TouchGestureRecord | null = null;
  /** انتهاء قفل الإخفاء بعد آخر تمرير؛ مستقل عن حالة الإيماءة التي أظهرت الشريط. */
  private showHoldUntil = 0;
  /** آخر حركة scroll فعلية ضمن دورة الإظهار الحالية، إن وُجدت. */
  private lastScrollMovementAt: number | null = null;
  /** آخر X للإصبع: للفحص فقط — لا يُستخدم في قرار الظهور. */
  private lastTouchX: number | null = null;
  /** هل تحرك الإصبع أفقياً (مائل)؟ لا يمنع الظهور، للتشخيص فقط. */
  private touchMovedHorizontally = false;
  /** مسافة الصعود المتصلة من اللمس وحدها (تُصفَّر مع أول حركة للأسفل). */
  private touchUpTravel = 0;
  /** مسافة الصعود المتصلة من المحتوى وحده (تُصفَّر مع أول حركة للأسفل). */
  private scrollUpTravel = 0;
  /** هل ظهر الشريط خلال هذه الإيماءة/حركة الزخم؟ (لا يمنع الإخفاء أثناء اللمس) */
  private shownInGesture = false;
  /** هل اتُّخذ قرار اتجاه (إظهار أو إخفاء) لم يُرفع بعد؟ عند الرفع تنتقل إلى MOMENTUM. */
  private gestureDecided = false;
  /** هل ألغى WebView اللمسة لبدء تمرير أصلي مستمر؟ */
  private touchCancelled = false;
  /** وقت آخر حركة تمرير أصلية بعد touchcancel لمعرفة متى انتهت الإيماءة. */
  private cancelScrollAt = 0;
  private touchMoved = false;
  /** هل وصلت حركة إصبع فعلية (touchmove/pointermove) في هذه اللمسة؟ */
  private fingerMoved = false;
  private momentumDirectionValue: BottomNavDirection | null = null;
  private settleUntil = 0;
  private readonly now: () => number;
  private readonly gestureThresholdPx: number;
  private readonly showThresholdPx: number;
  private readonly sourceSettleMs: number;

  constructor(
    private readonly onChange: (hidden: boolean) => void,
    options: BottomNavMachineOptions = {},
  ) {
    this.now = options.now ?? (() => performance.now());
    this.gestureThresholdPx = options.gestureThresholdPx ?? BOTTOM_NAV_GESTURE_THRESHOLD_PX;
    this.showThresholdPx = options.showThresholdPx ?? BOTTOM_NAV_SHOW_THRESHOLD_PX;
    this.sourceSettleMs = options.sourceSettleMs ?? BOTTOM_NAV_SOURCE_SETTLE_MS;
  }

  get state(): BottomNavState {
    // بعد touchcancel وتوقف التمرير الأصلي لا تبقى TOUCHING إلى الأبد.
    return this.cancelledScrollExpired() ? this.idleState() : this.stateValue;
  }

  get hidden(): boolean {
    return this.hiddenValue;
  }

  get source(): BottomNavSource | null {
    return this.sourceValue;
  }

  get momentumDirection(): BottomNavDirection | null {
    return this.momentumDirectionValue;
  }

  get isTouchMoved(): boolean {
    return this.touchMoved;
  }

  /** هل أظهر الشريط في الإيماءة اللمسية التي ما زالت جارية؟ */
  get isShownInGesture(): boolean {
    this.settleExpiredCancel();
    this.settleShowHold(this.now());
    return this.shownInGesture;
  }

  /**
   * تحرير قفل منع الإخفاء بعد 180ms من آخر تمرير فعلي، بلا مؤقّت.
   * يبقى القفل أثناء اللمس/التمرير الذي بدأه touchcancel، والتحرير لا يغيّر
   * ظهور الشريط ولا ينهي حالة الإيماءة.
   */
  private settleShowHold(now: number): void {
    if (this.stateValue === 'TOUCHING'
      || this.showHoldUntil === 0
      || now < this.showHoldUntil) return;
    this.showHoldUntil = 0;
    this.lastScrollMovementAt = null;
    if (this.stateValue === 'MOMENTUM') {
      this.stateValue = this.idleState();
      this.momentumDirectionValue = null;
    }
    this.touchUpTravel = 0;
    this.scrollUpTravel = 0;
  }

  /** هل انتهى تمرير WebView المستمر بعد touchcancel بخمول كافٍ؟ */
  private cancelledScrollExpired(): boolean {
    return this.stateValue === 'TOUCHING'
      && this.touchCancelled
      && this.now() - this.cancelScrollAt > BOTTOM_NAV_CANCEL_IDLE_MS;
  }

  /** إغلاق إيماءة أُلغي لمسها بعد توقف التمرير الأصلي (بلا مؤقّت). */
  private settleExpiredCancel(): void {
    if (!this.cancelledScrollExpired()) return;
    const lastTouchY = this.lastTouchY;
    this.clearGesture();
    this.lastTouchY = lastTouchY;
    this.stateValue = this.idleState();
  }

  /** فتح الصفحة: يبدأ الشريط ظاهراً وتُصفَّر حالات الإيماءة والمصادر. */
  reset(): void {
    const wasHidden = this.hiddenValue;
    this.stateValue = 'VISIBLE';
    this.hiddenValue = false;
    this.sourceValue = null;
    this.knownPositions.clear();
    this.momentumDirectionValue = null;
    this.settleUntil = 0;
    this.showHoldUntil = 0;
    this.lastScrollMovementAt = null;
    this.touchGestureRecord = null;
    this.lastScrollPositions.clear();
    this.clearGesture();
    if (wasHidden) this.onChange(false);
  }

  /**
   * مزامنة مصدر التمرير الفعلي (يُنادى عند مراقبة DOM وقبل أي حدث لمس/عجلة).
   * يعيد true إذا تغيّر المصدر.
   */
  syncSource(source: BottomNavSource, position: number): boolean {
    this.settleExpiredCancel();
    this.settleShowHold(this.now());
    if (this.sourceValue === source) {
      this.knownPositions.set(source, position);
      return false;
    }
    const known = this.knownPositions.get(source);
    const now = this.now();
    this.sourceValue = source;
    this.knownPositions.set(source, position);
    // مصدر عائد: ابدأ من آخر موضع حقيقي له، فلا تُفقد أول حركة بعد العودة.
    // مصدر جديد: ابدأ من موضعه الحالي (بعد تمركز العارض مثلاً) فلا يُفسَّر
    // الموضع الابتدائي كحركة إصبع.
    this.baselineFor(source, known ?? position);
    this.scrollUpTravel = 0;
    if (this.stateValue === 'TOUCHING') {
      // تبدّل المصدر (أو تحديث DOM/تبديل الشرائح) أثناء اللمس لا يُلغي
      // إيماءة جارية: يبقى قرار الظهور/الإخفاء كما هو حتى نهايتها.
      return true;
    }
    this.momentumDirectionValue = null;
    this.clearGesture();
    this.stateValue = this.idleState();
    // مهلة قصيرة لامتصاص تمرير الاستعادة البرمجي (موضع محفوظ/افتتاحي) من
    // دون أن تمنع إيماءة جديدة: touchstart/wheel يصفّرانها فوراً.
    this.settleUntil = known === undefined ? now + this.sourceSettleMs : 0;
    return true;
  }

  /** تحديث الموضع المعروف فقط (حوار/قائمة مفتوحة منعت القرار). */
  noteBlockedPosition(source: BottomNavSource, position: number): void {
    this.baselineFor(source, position);
    if (this.sourceValue === source) {
      this.touchUpTravel = 0;
      this.scrollUpTravel = 0;
      this.lastTouchY = null;
    }
    this.knownPositions.set(source, position);
  }

  handleTouchStart(y: number, source: BottomNavSource, position: number): void {
    this.settleExpiredCancel();
    this.settleShowHold(this.now());
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    } else {
      this.knownPositions.set(source, position);
    }
    // إيماءة جديدة دائماً: ألغِ قرار الظهور المثبّت وابدأ القياس من نقطة اللمس.
    // أي touchstart جديد يُصفّر كل قيود الإيماءة السابقة (لا يُثبَّت إظهار قديم).
    // ولأن مستمعي Touch ومستمعي Pointer يصلان لنفس اللمسة، يربطهما
    // beginTouchGesture بهوية الحدث والطابع الزمني قبل بدء قياسها هنا.
    this.settleUntil = 0;
    this.showHoldUntil = 0;
    this.lastScrollMovementAt = null;
    this.momentumDirectionValue = null;
    this.stateValue = 'TOUCHING';
    this.clearGesture();
    this.lastTouchY = y;
    this.lastTouchX = null;
    this.baselineFor(source, position);
  }

  /**
   * ربط بدايتي Touch وPointer المتقاربتين من المصدر نفسه بإيماءة واحدة:
   * البداية من النوع الآخر (الذي لم يبدأ بعد في هذه الإيماءة) خلال النافذة
   * الزمنية تمثّل اللمسة الفعلية نفسها، فلا تُصفّر الإيماءة ولا تستبدل خط
   * أساسها. أما أي بداية جديدة من النوع نفسه — ولو تطابق المعرّف — فهي إيماءة
   * جديدة دائماً، فلا تُبتلع بسبب سجل إيماءة سابقة.
   */
  beginTouchGesture(
    y: number,
    source: BottomNavSource,
    position: number,
    kind: TouchGestureKind,
    identity?: TouchGestureIdentity,
    eventAt?: number,
  ): void {
    // إيماءة ملغاة لمسها وخمد تمريرها الأصلي انتهت فعلاً؛ لا تُقرن بدايتها
    // الجديدة بسجل الإيماءة القديمة (وإلا ابتُلعت أول بداية ولم تبدأ إيماءة).
    this.settleExpiredCancel();
    const startedAt = eventAt ?? this.now();
    const current = this.touchGestureRecord;
    if (current
      && this.stateValue === 'TOUCHING'
      && current.source === source
      && current.primaryKind !== kind
      && !current.seenKinds.has(kind)
      && !current.endedKinds.has(kind)
      && startedAt >= current.startedAt
      && startedAt - current.startedAt <= BOTTOM_NAV_GESTURE_SOURCE_WINDOW_MS) {
      current.seenKinds.add(kind);
      if (identity !== undefined) current.identities[kind] = identity;
      return;
    }

    const record: TouchGestureRecord = {
      startedAt,
      source,
      primaryKind: kind,
      seenKinds: new Set([kind]),
      endedKinds: new Set(),
      identities: identity === undefined ? {} : { [kind]: identity },
    };
    this.touchGestureRecord = record;
    this.handleTouchStart(y, source, position);
  }

  /**
   * إنهاء الإيماءة فقط لهوية بدأت أو اقترنت بها. تخزين هويات النهايات يجعل
   * touchend/pointerup المزدوجين آمنين، فيما تمنع الطوابع الزمنية حدثاً قديماً
   * من إنهاء إيماءة أحدث. إذا لم يوجد سجل (مسار احتياطي) تُعالج النهاية مباشرة.
   */
  endTouchGesture(
    source: BottomNavSource,
    position: number,
    kind: TouchGestureKind,
    cancelled: boolean,
    identity?: TouchGestureIdentity,
    eventAt?: number,
  ): void {
    const endedAt = eventAt ?? this.now();
    const current = this.touchGestureRecord;
    if (current) {
      if (endedAt < current.startedAt || !current.seenKinds.has(kind)) return;
      const expectedIdentity = current.identities[kind];
      if (expectedIdentity !== undefined && identity !== undefined && expectedIdentity !== identity) return;
      if (current.endedKinds.has(kind)) {
        // نهاية غير ملغاة بعد إلغاء pointercancel (تمرير المتصفح): اللمسة انتهت
        // فعلاً، فلا تبقى الإيماءة في TOUCHING ويُظهرها ارتداد تمرير لاحق.
        if (!cancelled && this.stateValue === 'TOUCHING' && this.touchCancelled) {
          this.handleTouchEnd(source, position);
        }
        return;
      }
      if (current.endedKinds.size > 0) {
        current.endedKinds.add(kind);
        if (!cancelled && this.stateValue === 'TOUCHING' && this.touchCancelled) {
          this.handleTouchEnd(source, position);
        }
        return;
      }
      current.endedKinds.add(kind);
    }
    if (cancelled) this.handleTouchCancel(source, position);
    else this.handleTouchEnd(source, position);
  }

  handleTouchMove(y: number, x?: number): void {
    const previousY = this.lastTouchY;
    if (this.cancelledScrollExpired()) {
      // وصول touchmove بعد خمول الإيماءة الملغاة يعني أن الإصبع ما زال ملامساً:
      // الإيماءة مستمرة، فنجدّد وقت آخر نشاط ولا نُنهيها قبل معالجة الحركة.
      this.cancelScrollAt = this.now();
    } else {
      this.settleExpiredCancel();
    }
    if (this.stateValue === 'MOMENTUM') {
      // رفع الإصبع ثم touchmove جديدة (بعض WebView): الإصبع يعمل من جديد.
      // نُكمل من آخر إحداثي معروف إن وُجد فلا تُستهلك أول حركة فعلية.
      this.renewTouchGesture(y, x, previousY);
      return;
    }
    if (this.stateValue !== 'TOUCHING') {
      // خمول ألغى الإيماءة (بعد touchcancel) ثم وصلها touchmove: الإصبع ما
      // زال ملامساً، فتُستأنف إيماءة جديدة من آخر إحداثي معروف إن وُجد.
      this.renewTouchGesture(y, x, previousY);
      return;
    }
    if (this.touchCancelled) this.cancelScrollAt = this.now();
    // الحركة المائلة/البطيئة/السريعة: Y وحده يقرر الاتجاه، وX للتشخيص فقط.
    if (x !== undefined) {
      if (this.lastTouchX !== null && x !== this.lastTouchX) this.touchMovedHorizontally = true;
      this.lastTouchX = x;
    }
    if (this.lastTouchY === null) {
      this.lastTouchY = y;
      return;
    }
    const movement = y - this.lastTouchY;
    if (movement === 0) return;
    this.lastTouchY = y;
    this.touchMoved = true;
    this.fingerMoved = true;
    this.settleUntil = 0;
    this.showHoldUntil = 0;
    this.noteMovement(movement, 'touch');
  }

  /**
   * تجديد إيماءة اللمس بعد MOMENTUM أو خمول touchcancel: يُصفَّر القرار
   * السابق وتُحذف حالة الزخم فوراً، ويُستخدم آخر إحداثي Y معروف للإصبع إن وُجد
   * لحساب أول حركة فعلية بدلاً من اعتبار الحدث نقطة بداية مفقودة.
   */
  private renewTouchGesture(y: number, x?: number, previousY: number | null = null): void {
    this.momentumDirectionValue = null;
    this.settleUntil = 0;
    this.showHoldUntil = 0;
    this.lastScrollMovementAt = null;
    this.clearGestureKeepShownInTouch();
    this.stateValue = 'TOUCHING';
    this.lastTouchX = x ?? null;
    if (previousY === null) {
      this.lastTouchY = y;
      return;
    }
    const movement = y - previousY;
    this.lastTouchY = y;
    if (movement === 0) return;
    this.touchMoved = true;
    this.fingerMoved = true;
    this.noteMovement(movement, 'touch');
  }

  handleTouchEnd(source: BottomNavSource, position: number): void {
    this.settleExpiredCancel();
    if (this.stateValue !== 'TOUCHING') {
      this.noteBlockedPosition(source, position);
      return;
    }
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);
    // رفع الإصبع أماكنياً (بعض WebView يُطلق touchend ثم يواصل اللمس):
    // الإيماءة انتهت فعلاً، فتنتقل إلى الزخم؛ أي لمسة جديدة تبدأ إيماءة جديدة.
    const shown = this.shownInGesture;
    const direction: BottomNavDirection | null = this.gestureDecided
      ? (this.hiddenValue ? 'up' : 'down')
      : null;
    const lastTouchY = this.lastTouchY;
    this.clearGesture();
    this.lastTouchY = lastTouchY;
    this.baselineFor(source, position);
    if (direction !== null) {
      // رفع الإصبع ينقل إلى حالة الزخم: أي حركة للأسفل في الزخم تُظهر الشريط
      // فوراً (لا يمنعها الزخم)، والاستمرار للأعلى لا يقلب القرار (كما كان).
      // إن كان الشريط قد ظهر في هذه الإيماءة يبقى الظهور ممسكاً إلى أن تنتهي
      // حركة الزخم (خمول 180ms بلا scroll): لا يُخفيه رجوع الزخم للأعلى.
      if (shown) {
        // الإيماءة اللمسية انتهت (shownInGesture صار false في clearGesture)،
        // لكن قفل الإخفاء المستقل يحمي الشريط 180ms من رفع الإصبع (أو من
        // آخر scroll بعده)، فلا يخفيه زخم قصير معاكس.
        this.showHoldUntil = this.now() + BOTTOM_NAV_CANCEL_IDLE_MS;
      }
      this.momentumDirectionValue = direction;
      this.stateValue = 'MOMENTUM';
    } else {
      this.momentumDirectionValue = null;
      this.stateValue = this.idleState();
    }
  }

  handleTouchCancel(source: BottomNavSource, position: number): void {
    this.settleExpiredCancel();
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);
    // إلغاء اللمسة (غالباً لأن WebView بدأ تمريراً أصلياً) لا يُلغي الإيماءة:
    // ينتقل تتبع الاتجاه إلى أحداث scroll من المصدر نفسه، ويبقى قرار الظهور
    // المثبّت حتى انتهاء التمرير الأصلي. لا نُصفّر آخر إحداثي Y المعلوم، فإذا
    // وصل touchmove بعد الإلغاء تابع الاتجاه من آخر موضع فعلي.
    this.baselineFor(source, position);
    this.touchUpTravel = 0;
    this.scrollUpTravel = 0;
    this.momentumDirectionValue = null;
    this.settleUntil = 0;
    if (this.stateValue === 'TOUCHING') {
      // ننتظر استمرار التمرير الأصلي ونخرجه من TOUCHING عند خموله (بلا مؤقّت).
      this.touchCancelled = true;
      this.fingerMoved = false;
      this.cancelScrollAt = this.now();
      if (this.shownInGesture) {
        // الظهور بعد touchcancel يُمسك 180ms من الإلغاء (أو آخر scroll بعده)؛
        // scroll لاحق يمدّد القفل، والخمول يحرّره من دون إخفاء الشريط.
        this.showHoldUntil = this.now() + BOTTOM_NAV_CANCEL_IDLE_MS;
      }
    } else {
      this.stateValue = this.idleState();
    }
  }

  /**
   * إلغاء اللمسة ثم عودة التمرير من المصدر نفسه: الإيماءة ما زالت مستمرة،
   * فيُجدَّد وقت النشاط. خمول أطول من 180ms يعني أن التمرير الأصلي توقف
   * فانتهت الإيماءة فعلاً.
   */
  private noteTouchContinue(): void {
    if (this.cancelledScrollExpired()) {
      this.clearGesture();
      this.stateValue = this.idleState();
      return;
    }
    if (this.stateValue === 'TOUCHING' && this.touchCancelled) {
      this.cancelScrollAt = this.now();
    }
  }

  handleScroll(source: BottomNavSource, position: number, snap = false): void {
    // سبق settleExpiredCancel: خمول بعد touchcancel يُنهي الإيماءة، لكن
    // عودة التمرير الفعلية بعده مستمرة (WebView) فتُجدَّد ولا تُصفَّر.
    this.settleExpiredCancel();
    this.settleShowHold(this.now());
    if (this.sourceValue !== source) {
      // تبدّل المصدر أثناء الإيماءة يهيّئ خط الأساس فقط ولا يلغي القرار.
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);
    // خط الأساس لكل مصدر على حدة: قراءة scroll التي تخص مصدراً آخر لا تُفسَّر
    // حركةً لهذا المصدر، وأول حدث من المصدر يبدأ من موضعه هو لا من موضع غيره.
    const movement = this.consumeScrollMovement(source, position);
    // يمتد منع الإخفاء فقط مع تغير حقيقي في موضع التمرير، في كل حالة آلة؛
    // scroll بلا حركة لا يؤخر انتهاء المهلة.
    if (movement !== 0) {
      this.lastScrollMovementAt = this.now();
      if (this.showHoldUntil !== 0) {
        this.showHoldUntil = this.lastScrollMovementAt + BOTTOM_NAV_CANCEL_IDLE_MS;
      }
    }
    // حدث scroll من المصدر نفسه بعد touchcancel يعني أن التمرير الأصلي ما
    // زال مستمراً: يُجدَّد وقت النشاط ولا يُغلق الإلغاء الإيماءة (iOS WebKit
    // وAndroid WebView).
    this.noteTouchContinue();

    if (this.stateValue === 'TOUCHING') {
      if (movement === 0) return;
      // أثناء وجود حركة إصبع فعلية (touchmove/pointermove) هي التي تقود
      // القرار؛ أحداث scroll الالتصاق/التمرير الأصلي لا تعاكسها. وإذا لم تصل
      // حركة إصبع (WebView بعد touchcancel) فـscroll هو الاحتياط الذي يتابع.
      if (this.fingerMoved) return;
      this.touchMoved = true;
      this.noteMovement(movement, 'scroll');
      return;
    }

    if (this.stateValue === 'MOMENTUM') {
      // عكس اتجاه التمرير إلى الأسفل يعني أن المستخدم عاد نحو المنشور السابق.
      // يجب إظهار الشريط فوراً حتى لو انتهى تسلسل اللمس وانتقلت الآلة إلى MOMENTUM.
      // أما استمرار الحركة للأعلى فلا يغيّر قرار الإيماءة السابقة.
      if (movement > 0) {
        // في حاوية يفعّل فيها المتصفح scroll-snap (عارض الريلز)، الحركة
        // للأسفل بعد إيماءة صاعدة (momentumDirection === 'up') ليست إصبعاً:
        // هي ارتداد الالتصاق الذي يعيد الشريحة إلى موضعها بعد رفع الإصبع
        // (scrollTop 165 ← 0). تُحدَّث خطوط الأساس فقط ولا يُظهر الشريط،
        // فلا تلغي إخفاء الإيماءة الصاعدة. في المصدار без snap يبقى 1px كافياً.
        if (snap && this.momentumDirectionValue === 'up') return;
        this.noteMovement(movement, 'scroll');
      }
      return;
    }

    if (this.now() < this.settleUntil) {
      // تمرير استعادة الموضع/التصاق العجلة أثناء مهلة الاستقرار: خط الأساس
      // فقط فلا يخفي ولا يُظهر خلافاً لقرار اللمس/العجلة الذي بدأ المهلة.
      return;
    }
    this.settleUntil = 0;

    // تمرير بلا لمس متاح (احتياط WebView): الاتجاه من حركة scroll نفسها،
    // والحركة للأسفل تُظهر فوراً ولو كانت أقل من بكسل.
    this.noteMovement(movement, 'scroll');
  }

  handleWheel(deltaY: number, source: BottomNavSource, position: number): void {
    if (!deltaY) return;
    this.settleExpiredCancel();
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);
    this.settleUntil = 0;
    this.showHoldUntil = 0;
    this.lastScrollMovementAt = null;
    this.momentumDirectionValue = null;
    this.baselineFor(source, position);
    this.clearGesture();
    // عجلة الفأرة: للأسفل تُخفي، وللأعلى تُظهر (كما كان).
    this.applyStandaloneDirection(deltaY > 0 ? 'up' : 'down');
    // تمرير الالتصاق/الاستعادة الناتج عن العجلة نفسها يُحدّث خط الأساس فقط
    // ولا يقلب قرار العجلة (Chromium قد يعيد حاوية snap للخلف فيُظهر الشريط).
    this.settleUntil = this.now() + BOTTOM_NAV_WHEEL_SETTLE_MS;
  }

  /** خط أساس مستقل لكل مصدر تمرير: يُسجّل موضع المصدر فقط، ولا يمسّ خطوط غيره. */
  private baselineFor(source: BottomNavSource, position: number): void {
    this.lastScrollPositions.set(source, position);
  }

  private consumeScrollMovement(source: BottomNavSource, position: number): number {
    const previous = this.lastScrollPositions.get(source);
    this.lastScrollPositions.set(source, position);
    if (previous === undefined) return 0;
    // المحتوى يعود للأسفل = scrollTop ينقص؛ نحوّل ذلك إلى اتجاه إصبع موجب.
    return previous - position;
  }

  private noteMovement(movement: number, source: 'touch' | 'scroll'): void {
    if (movement === 0) return;
    if (movement > 0) {
      // حركة للأسفل: تُصفَّر مسافتا الصعود المتصلتين (المصدران معاً) لأن
      // الاتجاه انعكس فعلاً، ثم تُظهر الشريط فوراً — حتى داخل الزخم أو بعد
      // touchcancel أو داخل مهلة الاستقرار: الإظهار لا ينتظر أي منها.
      this.touchUpTravel = 0;
      this.scrollUpTravel = 0;
      if (movement > this.showThresholdPx) this.showForDown();
      return;
    }
    // حركة للأعلى: أي حركة صاعدة غير صفرية تُخفي الشريط فوراً (العتبة 0).
    if (source === 'touch') this.touchUpTravel += -movement;
    else this.scrollUpTravel += -movement;
    if (Math.max(this.touchUpTravel, this.scrollUpTravel) >= this.gestureThresholdPx) {
      this.hideForUp();
    }
  }

  private showForDown(): void {
    if (this.stateValue === 'TOUCHING') {
      this.gestureDecided = true;
      // داخل اللمس يُسجَّل الظهور لكنه لا يقفل الإخفاء: أي انعكاس للأعلى
      // لاحق داخل اللمسة نفسها يُخفيه فوراً.
      this.shownInGesture = true;
      this.momentumDirectionValue = 'down';
      if (this.hiddenValue) this.setHidden(false);
      return;
    }
    // الإظهار في الزخم يمسك منع الإخفاء مستقلّاً عن هوية الإيماءة؛ يمتد القفل
    // مع كل حركة scroll فعلية وينتهي بالخمول، فلا يخفي استمرار الحركة الصاعدة
    // في الزخم الشريط خلافاً لقرار الإيماءة المنتهية. أما في VISIBLE الناتجة
    // عن تمرير عادي خارج إيماءة لمس أو زخم نشط فلا قفل 180ms يمنع انعكاس
    // الاتجاه الصاعد من الإخفاء بعد عتبة 6px.
    if (this.stateValue === 'MOMENTUM') {
      this.showHoldUntil = (this.lastScrollMovementAt ?? this.now()) + BOTTOM_NAV_CANCEL_IDLE_MS;
    } else {
      this.showHoldUntil = 0;
      this.lastScrollMovementAt = null;
    }
    if (this.hiddenValue) this.setHidden(false);
    this.stateValue = 'VISIBLE';
  }

  private hideForUp(): void {
    this.settleShowHold(this.now());
    // أثناء اللمس الجاري (ولو بعد touchcancel) يتبع القرار الإصبع فوراً:
    // لا يمنعه shownInGesture ولا showHoldUntil؛ خارجه يحمي قفل الظهور.
    if (this.stateValue !== 'TOUCHING' && this.showHoldUntil !== 0) return;
    this.gestureDecided = true;
    if (!this.hiddenValue) this.setHidden(true);
    if (this.stateValue !== 'TOUCHING') this.stateValue = 'HIDDEN';
  }

  private applyStandaloneDirection(direction: BottomNavDirection): void {
    if (direction === 'down') this.showForDown();
    else this.hideForUp();
  }

  private clearGesture(): void {
    this.lastTouchY = null;
    this.lastTouchX = null;
    this.touchMovedHorizontally = false;
    this.touchUpTravel = 0;
    this.scrollUpTravel = 0;
    this.shownInGesture = false;
    this.gestureDecided = false;
    this.touchCancelled = false;
    this.cancelScrollAt = 0;
    this.touchMoved = false;
    this.fingerMoved = false;
  }

  /**
   * تُستدعى عند تجديد إيماءة اللمس (بعد MOMENTUM أو خمول touchcancel):
   * تُصفَّر القيود المتصلة بالمسافة (النقطة المرجعية للسحب والنقاط القديمة)
   * لكن تُبقى إمساك الظهور كما هو حتى لا يُعاد تثبيت إخفاء من إيماءة انتهت.
   */
  private clearGestureKeepShownInTouch(): void {
    const keepShown = this.shownInGesture;
    const keepDecided = this.gestureDecided;
    this.clearGesture();
    this.shownInGesture = keepShown;
    this.gestureDecided = keepDecided;
  }

  private idleState(): BottomNavState {
    return this.hiddenValue ? 'HIDDEN' : 'VISIBLE';
  }

  private setHidden(hidden: boolean): void {
    if (hidden === this.hiddenValue) return;
    this.hiddenValue = hidden;
    this.onChange(hidden);
  }
}
