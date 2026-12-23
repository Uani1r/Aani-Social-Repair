/**
 * آلة حالات اتجاه الشريط السفلي في الرئيسية والريلز.
 *
 * القرار يتبع حركة الإصبع والمحتوى الفعلية باستمرار طوال الإيماءة:
 * - لا يُثبَّت أول اتجاه طوال الإيماءة، ولا تمنع حركة ابتدائية معاكسة صغيرة
 *   انعكاس الحركة للأسفل من إظهار الشريط: كل خطوة تُقاس من آخر موضع فعلي.
 * - أي حركة رأسية للأسفل (الإصبع للأسفل أو المحتوى يعود للأسفل = نقص
 *   scrollTop) تُظهر الشريط فوراً ولو كانت أقل من بكسل واحد، من أي موضع.
 * - إذا بدأ الإصبع للأعلى ثم انعكس للأسفل داخل الإيماءة نفسها يظهر الشريط
 *   فور الانعكاس، ولو كان قد أخفاه قبل قليل.
 * - بمجرد أن يظهر الشريط خلال الإيماءة يبقى ظاهراً حتى نهايتها: اهتزاز
 *   الإصبع أو أحداث scroll الناتجة عن الحركة نفسها لا تخفيه. إيماءة صاعدة
 *   جديدة (أو عجلة فأرة صاعدة) تُخفيه بعد عتبة الإخفاء كما كان.
 * - لا تُستخدم عتبة الوصول إلى أعلى الصفحة: الاتجاه يعمل من أي موضع.
 * - اللمس والتمرير الاحتياطي يدخلان الدالة نفسها: اتجاه المشتقة الزمنية لكل
 *   منهما يُحوَّل إلى اتجاه الإصبع (أسفل = موجب)، ويُؤخذ أقصى مسافة صاعدة
 *   منهما فلا يُضاعف القرار عند وصول المصدرين معاً، وأي حركة للأسفل تُصفّر
 *   المسافتين معاً فلا يبقى صعود قديم من مصدر آخر يحكم الاتجاه.
 * - touchcancel أثناء تمرير طبيعي لا يُلغي الإيماءة الجارية: ينتقل تتبع
 *   الاتجاه إلى أحداث scroll من المصدر نفسه حتى انتهاء التمرير الأصلي، وأي
 *   touchmove تصل بعده تواصل من آخر إحداثي Y معروف فلا يُفقد الاتجاه.
 *   إذا خمد التمرير الأصلي (بلا أحداث scroll أطول من مهلة الخمول) انتهت
 *   الإيماءة فعلاً وخرج الحارس من TOUCHING بلا مؤقّت، فلا يبقى TOUCHING أبداً،
 *   ووصول touchmove بعد ذلك يُجدّد الإيماءة نفسها من آخر إحداثي Y معروف.
 * - مصدرا التمرير الفعليان (نافذة Feed و.reels-container و.feed-reel-viewer)
 *   جميعها تُغذّي الآلة بالاتجاه من موضع التمرير الحقيقي.
 * - تثبيت الظهور ينتهي بانتهاء الإيماءة نفسها (رفع الإصبع أو touchcancel ثم
 *   خمول التمرير) لا عند وصول لمسة جديدة فقط، فلمسة/تمريرة تالية تُخفيه.
 * - تبدّل مصدر التمرير أو تحديث DOM أو تبديل الشرائح لا يُلغي إيماءة جارية،
 *   ويُحدَّث خط الأساس من الموضع الحقيقي للمصدر فلا تُفقد أول حركة فعلية.
 * - عند رفع الإصبع تدخل الآلة MOMENTUM: زخم التمرير يُحدّث خط الأساس فقط
 *   ولا يقلب الحالة، وأي لمسة/عجلة جديدة تعمل فوراً بلا مؤقّت.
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
  /** آخر موضع فعلي لتمرير المحتوى (scrollTop) لقياس اتجاه كل خطوة. */
  private lastScrollPosition: number | null = null;
  /** آخر إحداثي Y للإصبع لقياس اتجاه كل خطوة من اللمسة نفسها. */
  private lastTouchY: number | null = null;
  /** مسافة الصعود المتصلة من اللمس وحدها (تُصفَّر مع أول حركة للأسفل). */
  private touchUpTravel = 0;
  /** مسافة الصعود المتصلة من المحتوى وحده (تُصفَّر مع أول حركة للأسفل). */
  private scrollUpTravel = 0;
  /** هل تحوّل الشريط من مخفي إلى ظاهر (أو ثُبّت ظاهراً) داخل هذه الإيماءة؟ */
  private shownInGesture = false;
  /** هل اتُّخذ قرار اتجاه داخل هذه الإيماءة؟ عند الرفع تنتقل إلى MOMENTUM. */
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

  /** هل ثُبّت الظهور بعد أول هبوط حقيقي داخل الإيماءة الحالية؟ */
  get isShownInGesture(): boolean {
    return this.cancelledScrollExpired() ? false : this.shownInGesture;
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
    this.lastScrollPosition = null;
    this.clearGesture();
    if (wasHidden) this.onChange(false);
  }

  /**
   * مزامنة مصدر التمرير الفعلي (يُنادى عند مراقبة DOM وقبل أي حدث لمس/عجلة).
   * يعيد true إذا تغيّر المصدر.
   */
  syncSource(source: BottomNavSource, position: number): boolean {
    this.settleExpiredCancel();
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
    this.lastScrollPosition = known ?? position;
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
    if (this.sourceValue === source) {
      this.lastScrollPosition = position;
      this.touchUpTravel = 0;
      this.scrollUpTravel = 0;
    }
    this.knownPositions.set(source, position);
  }

  handleTouchStart(y: number, source: BottomNavSource, position: number): void {
    this.settleExpiredCancel();
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    } else {
      this.knownPositions.set(source, position);
    }
    // إيماءة جديدة دائماً: ألغِ قرار الظهور المثبّت وابدأ القياس من نقطة اللمس.
    this.settleUntil = 0;
    this.momentumDirectionValue = null;
    this.stateValue = 'TOUCHING';
    this.clearGesture();
    this.lastTouchY = y;
    this.lastScrollPosition = position;
  }

  handleTouchMove(y: number): void {
    if (this.cancelledScrollExpired()) {
      // وصول touchmove بعد خمول الإيماءة الملغاة يعني أن الإصبع ما زال ملامساً:
      // الإيماءة مستمرة، فنجدّد وقت آخر نشاط ولا نُنهيها قبل معالجة الحركة.
      this.cancelScrollAt = this.now();
    } else {
      this.settleExpiredCancel();
    }
    if (this.stateValue !== 'TOUCHING') return;
    if (this.touchCancelled) this.cancelScrollAt = this.now();
    if (this.lastTouchY === null) {
      this.lastTouchY = y;
      return;
    }
    const movement = y - this.lastTouchY;
    if (movement === 0) return;
    this.lastTouchY = y;
    this.touchMoved = true;
    this.settleUntil = 0;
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
    const direction: BottomNavDirection | null = this.gestureDecided
      ? (this.hiddenValue ? 'up' : 'down')
      : null;
    this.clearGesture();
    this.lastScrollPosition = position;
    if (direction !== null) {
      // رفع الإصبع ينقل إلى حالة الزخم: تُتجاهل أحداث scroll التالية حتى
      // إيماءة جديدة، بلا مؤقّت يمنع الإيماءة من العمل فوراً.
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
    this.lastScrollPosition = position;
    this.touchUpTravel = 0;
    this.scrollUpTravel = 0;
    this.momentumDirectionValue = null;
    this.settleUntil = 0;
    if (this.stateValue === 'TOUCHING') {
      // ننتظر استمرار التمرير الأصلي ونخرجه من TOUCHING عند خموله (بلا مؤقّت).
      this.touchCancelled = true;
      this.cancelScrollAt = this.now();
    } else {
      this.stateValue = this.idleState();
    }
  }

  handleScroll(source: BottomNavSource, position: number): void {
    this.settleExpiredCancel();
    if (this.sourceValue !== source) {
      // تبدّل المصدر أثناء الإيماءة يهيّئ خط الأساس فقط ولا يلغي القرار.
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);

    if (this.stateValue === 'TOUCHING') {
      if (this.touchCancelled) this.cancelScrollAt = this.now();
      const movement = this.consumeScrollMovement(position);
      if (movement === 0) return;
      this.touchMoved = true;
      this.noteMovement(movement, 'scroll');
      return;
    }

    if (this.stateValue === 'MOMENTUM') {
      // زخم ما بعد رفع الإصبع: يُحدَّث خط الأساس فقط، فلا يقلب قرار الإيماءة.
      this.lastScrollPosition = position;
      return;
    }

    if (this.now() < this.settleUntil) {
      // تمرير استعادة الموضع عند تبدّل المصدر/فتح الصفحة: baseline فقط.
      this.lastScrollPosition = position;
      return;
    }
    this.settleUntil = 0;

    // تمرير بلا لمس متاح (احتياط WebView): الاتجاه من حركة scroll نفسها،
    // والحركة للأسفل تُظهر فوراً ولو كانت أقل من بكسل.
    const movement = this.consumeScrollMovement(position);
    if (movement === 0) return;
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
    this.lastScrollPosition = position;
    this.clearGesture();
    // عجلة الفأرة: للأسفل تُخفي، وللأعلى تُظهر (كما كان).
    this.applyStandaloneDirection(deltaY > 0 ? 'up' : 'down');
    // تمرير الالتصاق/الاستعادة الناتج عن العجلة نفسها يُحدّث خط الأساس فقط
    // ولا يقلب قرار العجلة (Chromium قد يعيد حاوية snap للخلف فيُظهر الشريط).
    this.settleUntil = this.now() + BOTTOM_NAV_WHEEL_SETTLE_MS;
  }

  private consumeScrollMovement(position: number): number {
    if (this.lastScrollPosition === null) {
      this.lastScrollPosition = position;
      return 0;
    }
    // المحتوى يعود للأسفل = scrollTop ينقص؛ نحوّل ذلك إلى اتجاه إصبع موجب.
    const movement = this.lastScrollPosition - position;
    this.lastScrollPosition = position;
    return movement;
  }

  private noteMovement(movement: number, source: 'touch' | 'scroll'): void {
    if (movement > 0) {
      // حركة للأسفل: تُصفَّر مسافتا الصعود المتصلتين (المصدران معاً) لأن
      // الاتجاه انعكس فعلاً، ثم تُظهر الشريط فوراً.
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
      // داخل اللمس يثبت الظهور بعد أول هبوط حقيقي حتى نهاية الإيماءة (ومنها
      // استمرار تمرير WebView بعد touchcancel حتى يخمد)، فلا يهتز الشريط.
      this.shownInGesture = true;
      if (this.hiddenValue) this.setHidden(false);
      return;
    }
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

  private clearGesture(): void {
    this.lastTouchY = null;
    this.touchUpTravel = 0;
    this.scrollUpTravel = 0;
    this.shownInGesture = false;
    this.gestureDecided = false;
    this.touchCancelled = false;
    this.cancelScrollAt = 0;
    this.touchMoved = false;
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
