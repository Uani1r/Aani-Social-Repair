/**
 * آلة حالات اتجاه الشريط السفلي في الرئيسية والريلز.
 *
 * القرار يتبع حركة الإصبع والمحتوى الفعلية باستمرار طوال الإيماءة:
 * - لا يُثبَّت أول اتجاه طوال الإيماءة: كل خطوة تُقاس من آخر موضع فعلي للإصبع
 *   (handleTouchMove) أو من آخر موضع فعلي لتمرير المصدر نفسه (handleScroll).
 * - أي حركة رأسية للأسفل (الإصبع للأسفل أو المحتوى يعود للأسفل = نقص
 *   scrollTop) تُظهر الشريط فوراً ولو كانت أقل من بكسل واحد، من أي موضع.
 * - بمجرد أن يظهر الشريط يبقى ظاهراً حتى تنتهي الإيماءة نفسها: خلال اللمس
 *   حتى رفعه (أو خمول touchcancel)، وخلال الزخم حتى ينتهي (خمول 180ms بلا
 *   scroll) أو تبدأ إيماءة جديدة. بعد ذلك تستطيع إيماءة أو تمريرة صاعدة جديدة
 *   إخفاءه بعد عتبة 6px المتصلة من المصدر نفسه.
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
 * - handleTouchMove لا يستهلك أول حركة صحيحة بعد تجديد الإيماءة: عند تجديد
 *   الإيماءة (بعد MOMENTUM أو خمول touchcancel) تُقارن الحركة التالية بإحداثي
 *   أول touchmove بعد التجديد (لا بإحداثي إيماءة انتهت).
 * - مستمعو Touch ومستمعو Pointer (pointerType='touch') يتشاركان نفس بداية/
 *   نهاية الإيماءة الواحدة قرب نافذة الحركة: البداية/النهاية تُنفَّذ مرة
 *   واحدة من المصدر الذي بدأ/أنهى أولاً، ويبقى مصدر الآخر مساراً احتياطياً.
 * - تبدّل مصدر التمرير أو تحديث DOM أو تبديل الشرائح لا يُلغي إيماءة جارية،
 *   ويُحدَّث خط الأساس من الموضع الحقيقي للمصدر فلا تُفقد أول حركة فعلية.
 * - عند رفع الإصبع تدخل الآلة MOMENTUM: أي حركة للأسفل في الزخم تُظهر
 *   الشريط فوراً (لا يمنعها الزخم)، والاستمرار للأعلى في الزخم لا يقلب القرار،
 *   وأي لمسة/عجلة جديدة تعمل فوراً بلا مؤقّت.
 */

export type BottomNavState = 'VISIBLE' | 'HIDDEN' | 'TOUCHING' | 'MOMENTUM';
export type BottomNavDirection = 'up' | 'down';
export type BottomNavSource = 'window' | HTMLElement;

/** أقل مسافة صاعدة متصلة لاعتبار إيماءة الإخفاء واضحة (بكسل) — كما كان. */
export const BOTTOM_NAV_GESTURE_THRESHOLD_PX = 6;
/** أدنى حركة للأسفل تُظهر الشريط: 0 تعني أي حركة موجبة حقيقية ولو كسرية. */
export const BOTTOM_NAV_SHOW_THRESHOLD_PX = 0;
/** مهلة قصيرة لامتصاص تمرير استعادة الموضع البرمجي بعد تبدّل المصدر (ms). */
export const BOTTOM_NAV_SOURCE_SETTLE_MS = 350;
/** خمول تمرير WebView بعد touchcancel قبل اعتبار الإيماءة قد انتهت فعلاً (ms). */
export const BOTTOM_NAV_CANCEL_IDLE_MS = 180;
/** مهلة امتصاص ارتداد الالتصاق بعد عجلة الفأرة (ms). */
export const BOTTOM_NAV_WHEEL_SETTLE_MS = 600;
/** نافذة اعتبار بداية الإيماءة الواحدة قادمة من مصدر اللمس أو من مصدر المؤشر (ms). */
export const BOTTOM_NAV_GESTURE_SOURCE_WINDOW_MS = 400;
/** نافذة اعتبار نهاية الإيماءة الواحدة قادمة من مصدر اللمس أو من مصدر المؤشر (ms). */
export const BOTTOM_NAV_GESTURE_END_WINDOW_MS = 1000;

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
  /** إحداثي أول touchmove بعد تجديد الإيماءة: يُقارن به أول حركة تالية (لا بإحداثي إيماءة منتهية). */
  private lastRenewY: number | null = null;
  /** وقت وآخر مصدر لبداية إيماءة اللمس (touch أو pointer)، لمنع تنفيذها مرتين. */
  private touchStartAt = 0;
  private touchSourceKind: 'touch' | 'pointer' | null = null;
  /** وقت وآخر مصدر لنهاية/إلغاء إيماءة اللمس، لمنع تنفيذها مرتين. */
  private touchEndAt = 0;
  private touchEndKind: 'touch' | 'pointer' | null = null;
  /** وقت انتهاء تثبيت الظهور بعد الظهور خارج اللمس (في الزخم/التمرير). */
  private showHoldUntil = 0;
  /** آخر وقت وصلت فيه أحداث scroll أثناء تثبيت الظهور في الزخم. */
  private lastScrollAt = 0;
  /** آخر X للإصبع: للفحص فقط — لا يُستخدم في قرار الظهور. */
  private lastTouchX: number | null = null;
  /** هل تحرك الإصبع أفقياً (مائل)؟ لا يمنع الظهور، للتشخيص فقط. */
  private touchMovedHorizontally = false;
  /** مسافة الصعود المتصلة من اللمس وحدها (تُصفَّر مع أول حركة للأسفل). */
  private touchUpTravel = 0;
  /** مسافة الصعود المتصلة من المحتوى وحده (تُصفَّر مع أول حركة للأسفل). */
  private scrollUpTravel = 0;
  /** هل ظهر الشريط ويُمسك ظاهراً في هذه الإيماءة/حركة الزخم؟ */
  private shownInGesture = false;
  /** هل اتُّخذ قرار اتجاه (إظهار أو إخفاء) لم يُرفع بعد؟ عند الرفع تنتقل إلى MOMENTUM. */
  private gestureDecided = false;
  /** هل ألغى WebView اللمسة لبدء تمرير أصلي مستمر؟ */
  private touchCancelled = false;
  /** وقت آخر حركة تمرير أصلية بعد touchcancel لمعرفة متى انتهت الإيماءة. */
  private cancelScrollAt = 0;
  private touchMoved = false;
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

  /** هل يُمسك الشريط ظاهراً في الإيماءة/حركة الزخم الحالية؟ */
  get isShownInGesture(): boolean {
    if (this.cancelledScrollExpired()) return false;
    return this.shownInGesture;
  }

  /**
   * إنهاء تثبيت الظهور بعد انتهاء حركة التمرير (خمول 180ms بلا scroll):
   * - إن كانت الإيماءة جارية (لمس أو touchcancel لم يخمد): لا يُرفع الإمساك
   *   قبل رفع الإصبع/خمول touchcancel، فلا تهتز الحركة.
   * - في الزخم: توقيت showHoldUntil يُحرَّر إن مضى 180ms بلا scroll (حيث
   *   تُمدَّد المدة مع كل scroll أثناء الزخم).
   */
  private settleShowHold(now: number): void {
    if (!this.shownInGesture) return;
    if (this.stateValue === 'MOMENTUM') {
      if (this.showHoldUntil === 0 || now < this.showHoldUntil) return;
    } else if (this.stateValue === 'TOUCHING') {
      return;
    } else {
      if (this.showHoldUntil === 0 || now < this.showHoldUntil) return;
    }
    this.showHoldUntil = 0;
    this.shownInGesture = false;
    this.gestureDecided = false;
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
    this.clearGesture();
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
    this.lastScrollAt = 0;
    this.touchStartAt = 0;
    this.touchSourceKind = null;
    this.touchEndAt = 0;
    this.touchEndKind = null;
    this.lastRenewY = null;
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
      this.lastRenewY = null;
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
    // ولأن مستمعي Touch ومستمعي Pointer يصلان لنفس اللمسة، تُسجَّل بداية
    // الإيماءة مرة واحدة (beginTouchGesture)، ويبقى مصدر الآخر احتياطاً.
    this.settleUntil = 0;
    this.showHoldUntil = 0;
    this.momentumDirectionValue = null;
    this.stateValue = 'TOUCHING';
    this.clearGesture();
    this.lastTouchY = y;
    this.lastTouchX = null;
    this.lastRenewY = null;
    this.baselineFor(source, position);
  }

  /**
   * بداية إيماءة لمس واحدة من مستمع Touch أو مستمع Pointer: يُنفَّذ
   * handleTouchStart مرة واحدة لأول مصدر (touch أو pointer)، ولا يُعاد تنفيذها
   * من المصدر الآخر خلال نافذة الالتقاط نفسها. إن وصل المصدر الآخر فقط (لم
   * يصل الأول) فتبدأ الإيماءة منه: فالتنفيذ المزدوج يُمنع، والمسار الاحتياطي
   * يبقى صالحاً. لا يُستهلك الحدث ولا يُمنع وصول إشارة أي من المصدرين.
   */
  beginTouchGesture(y: number, source: BottomNavSource, position: number, kind: 'touch' | 'pointer'): void {
    const now = this.now();
    if (this.touchSourceKind !== null
      && this.touchSourceKind !== kind
      && now - this.touchStartAt < BOTTOM_NAV_GESTURE_SOURCE_WINDOW_MS
      && this.stateValue === 'TOUCHING') {
      return;
    }
    this.touchStartAt = now;
    this.touchSourceKind = kind;
    this.handleTouchStart(y, source, position);
  }

  /**
   * نهاية/إلغاء إيماءة اللمس من مستمع Touch أو مستمع Pointer: يُنفَّذ مرة
   * واحدة لأول مصدر (touch أو pointer)، ولا يُعاد من المصدر الآخر خلال نافذة
   * الالتقاط نفسها، فلا يُنفَّذ handleTouchEnd/handleTouchCancel مرتين
   * لنفس اللمسة. إن لم يصل مصدر البداية أصلاً (مسار احتياطي) فالآلة تنهي
   * الإيماءة كما هي.
   */
  endTouchGesture(source: BottomNavSource, position: number, kind: 'touch' | 'pointer', cancelled: boolean): void {
    const now = this.now();
    if (this.touchEndKind !== null
      && this.touchEndKind !== kind
      && now - this.touchEndAt < BOTTOM_NAV_GESTURE_END_WINDOW_MS) {
      return;
    }
    this.touchEndAt = now;
    this.touchEndKind = kind;
    if (cancelled) this.handleTouchCancel(source, position);
    else this.handleTouchEnd(source, position);
  }

  handleTouchMove(y: number, x?: number): void {
    if (this.cancelledScrollExpired()) {
      // وصول touchmove بعد خمول الإيماءة الملغاة يعني أن الإصبع ما زال ملامساً:
      // الإيماءة مستمرة، فنجدّد وقت آخر نشاط ولا نُنهيها قبل معالجة الحركة.
      this.cancelScrollAt = this.now();
    } else {
      this.settleExpiredCancel();
    }
    if (this.stateValue === 'MOMENTUM') {
      // رفع الإصبع ثم touchmove جديدة (بعض WebView): الإصبع يعمل من جديد.
      // لا تُحسب الحركة من آخر إحداثي قديم، بل تبدأ إيماءة جديدة من هنا.
      this.renewTouchGesture(y, x);
      return;
    }
    if (this.stateValue !== 'TOUCHING') {
      // خمول ألغى الإيماءة (بعد touchcancel) ثم وصلها touchmove: الإصبع ما
      // زال ملامساً، فتُستأنف إيماءة جديدة من هنا لا حركة من إحداثي قديم.
      this.renewTouchGesture(y, x);
      return;
    }
    if (this.touchCancelled) this.cancelScrollAt = this.now();
    // الحركة المائلة/البطيئة/السريعة: Y وحده يقرر الإظهار (زيادة 1px تكفي)،
    // وX للتشخيص فقط (لا يُستخدم في Math.abs ولا يمنع الظهور).
    if (x !== undefined) {
      if (this.lastTouchX !== null && x !== this.lastTouchX) this.touchMovedHorizontally = true;
      this.lastTouchX = x;
    }
    // نقطة مقارنة الإيماءة الجديدة بعد التجديد: أول touchmove تالٍ يُقارن
    // بهذا الإحداثي (لا بإحداثي إيماءة منتهية)، فلا تُستهلك أول حركة للأسفل.
    if (this.lastRenewY !== null) {
      const renewalMovement = y - this.lastRenewY;
      this.lastRenewY = null;
      if (renewalMovement !== 0) {
        this.lastTouchY = y;
        this.touchMoved = true;
        this.settleUntil = 0;
        this.showHoldUntil = 0;
        this.noteMovement(renewalMovement, 'touch');
        return;
      }
    }
    if (this.lastTouchY === null) {
      this.lastTouchY = y;
      return;
    }
    const movement = y - this.lastTouchY;
    if (movement === 0) return;
    this.lastTouchY = y;
    this.touchMoved = true;
    this.settleUntil = 0;
    this.showHoldUntil = 0;
    this.noteMovement(movement, 'touch');
  }

  /**
   * إيماءة لمس جديدة بعد أن انتهت السابقة (رفع الإصبع في MOMENTUM، أو خمول
   * touchcancel): تُصفَّر قيود الإيماءة السابقة لكن يُحفظ قرار الإظهار كما
   * هو (لا يُعاد تثبيت إخفاء من إيماءة انتهت)، وتُحذف حالة الزخم فوراً.
   * أول touchmove بعد التجديد يُحفظ إحداثيه في lastRenewY ثم يُقارن به أول
   * حركة تالية، فلا تُستهلك أول حركة للأسفل.
   */
  private renewTouchGesture(y: number, x?: number): void {
    this.momentumDirectionValue = null;
    this.settleUntil = 0;
    this.clearGestureKeepShownInTouch();
    this.stateValue = 'TOUCHING';
    this.lastTouchY = y;
    this.lastRenewY = y;
    this.lastTouchX = x ?? null;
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
    this.clearGesture();
    this.baselineFor(source, position);
    if (direction !== null) {
      // رفع الإصبع ينقل إلى حالة الزخم: أي حركة للأسفل في الزخم تُظهر الشريط
      // فوراً (لا يمنعها الزخم)، والاستمرار للأعلى لا يقلب القرار (كما كان).
      // إن كان الشريط قد ظهر في هذه الإيماءة يبقى الظهور ممسكاً إلى أن تنتهي
      // حركة الزخم (خمول 180ms بلا scroll): لا يُخفيه رجوع الزخم للأعلى.
      if (shown) {
        this.shownInGesture = true;
        this.showHoldUntil = this.now() + BOTTOM_NAV_CANCEL_IDLE_MS;
        this.lastScrollAt = this.now();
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
      this.cancelScrollAt = this.now();
      if (this.shownInGesture) {
        // الظهور بعد touchcancel يُمسك إلى أن تنتهي حركة التمرير نفسها:
        // خمول 180ms بلا scroll يُحرر الإمساك (لا يُخفيه صعودها).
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
      if (this.shownInGesture) {
        this.showHoldUntil = this.now() + BOTTOM_NAV_CANCEL_IDLE_MS;
      }
    }
  }

  handleScroll(source: BottomNavSource, position: number): void {
    // سبق settleExpiredCancel: خمول بعد touchcancel يُنهي الإيماءة، لكن
    // عودة التمرير الفعلية بعده مستمرة (WebView) فتُجدَّد ولا تُصفَّر.
    this.settleExpiredCancel();
    // scroll في الزخم: إن انتهى الظهور من خمول 180ms بلا scroll يُحرر القرار
    // أولاً؛ وما دام تثبيت الظهور في الزخم ممتداً يُحدَّث آخر وقت scroll.
    if (this.stateValue === 'MOMENTUM') {
      this.settleShowHold(this.now());
      if (this.shownInGesture) {
        this.showHoldUntil = this.now() + BOTTOM_NAV_CANCEL_IDLE_MS;
        this.lastScrollAt = this.now();
      }
    }
    if (this.sourceValue !== source) {
      // تبدّل المصدر أثناء الإيماءة يهيّئ خط الأساس فقط ولا يلغي القرار.
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);
    // خط الأساس لكل مصدر على حدة: قراءة scroll التي تخص مصدراً آخر لا تُفسَّر
    // حركةً لهذا المصدر، وأول حدث من المصدر يبدأ من موضعه هو لا من موضع غيره.
    const movement = this.consumeScrollMovement(source, position);
    // حدث scroll من المصدر نفسه بعد touchcancel يعني أن التمرير الأصلي ما
    // زال مستمراً: يُجدَّد وقت النشاط ولا يُغلق الإلغاء الإيماءة (iOS WebKit
    // وAndroid WebView).
    this.noteTouchContinue();

    if (this.stateValue === 'TOUCHING') {
      if (movement === 0) return;
      this.touchMoved = true;
      this.noteMovement(movement, 'scroll');
      return;
    }

    if (this.stateValue === 'MOMENTUM') {
      // الزخم لا يمنع الإظهار: أي عودة للأسفل في الزخم تُظهر فوراً،
      // والاستمرار للأعلى في الزخم لا يقلب القرار (كما كان).
      if (movement > 0) this.noteMovement(movement, 'scroll');
      return;
    }

    if (this.now() < this.settleUntil) {
      // تمرير استعادة الموضع عند تبدّل المصدر/فتح الصفحة: لا يخفي، لكن أي
      // عودة حقيقية للأسفل (من موضع تمرير عادي) تُظهر فوراً ولا يمنعها.
      if (movement > 0) {
        this.settleUntil = 0;
        this.noteMovement(movement, 'scroll');
      }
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
    if (movement > 0) {
      // حركة للأسفل: تُصفَّر مسافتا الصعود المتصلتين (المصدران معاً) لأن
      // الاتجاه انعكس فعلاً، ثم تُظهر الشريط فوراً — حتى داخل الزخم أو بعد
      // touchcancel أو داخل مهلة الاستقرار: الإظهار لا ينتظر أي منها.
      this.touchUpTravel = 0;
      this.scrollUpTravel = 0;
      if (movement > this.showThresholdPx) this.showForDown();
      return;
    }
    // حركة للأعلى: تُجمع المسافة المتصلة من المصدر نفسه، ثم تُخفى بعد العتبة.
    if (source === 'touch') this.touchUpTravel += -movement;
    else this.scrollUpTravel += -movement;
    if (Math.max(this.touchUpTravel, this.scrollUpTravel) >= this.gestureThresholdPx) {
      this.hideForUp();
    }
  }

  private showForDown(): void {
    if (this.stateValue === 'TOUCHING') {
      this.gestureDecided = true;
      // داخل اللمس يمسك الظهور بعد أول هبوط حقيقي حتى نهاية الإيماءة (رفع
      // الإصبع، أو خمول WebView بعد touchcancel)، فلا يهتز الشريط.
      this.shownInGesture = true;
      this.momentumDirectionValue = 'down';
      if (this.hiddenValue) this.setHidden(false);
      return;
    }
    // الإظهار أثناء MOMENTUM أو بعد انتهاء الإيماءة (عجلة/تمرير): يُمسك الظهور
    // حتى تنتهي حركة التمرير نفسها: خمول 180ms بلا أي حدث scroll (lastScrollAt
    // يُحدَّث مع كل scroll في الزخم). حركة الزخم نفسها (رجوعه للأعلى) لا تخفيه.
    this.shownInGesture = true;
    this.showHoldUntil = this.now() + BOTTOM_NAV_CANCEL_IDLE_MS;
    this.lastScrollAt = this.now();
    if (this.hiddenValue) this.setHidden(false);
    this.stateValue = 'VISIBLE';
  }

  private hideForUp(): void {
    // بعد ظهور الشريط في الإيماءة نفسها يبقى ظاهراً حتى نهايتها.
    if (this.shownInGesture) return;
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
