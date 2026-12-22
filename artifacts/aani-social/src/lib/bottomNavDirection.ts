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
 *   منهما فلا يُضاعف القرار عند وصول المصدرين معاً.
 * - touchcancel أثناء تمرير طبيعي لا يُلغي الإيماءة الجارية: ينتقل تتبع
 *   الاتجاه إلى أحداث scroll من المصدر نفسه حتى اللمسة/العجلة الجديدة، وأي
 *   touchmove تصل بعده تواصل من آخر إحداثي Y معروف فلا يُفقد الاتجاه.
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
  /** هل تحوّل الشريط من مخفي إلى ظاهر داخل هذه الإيماءة؟ يبقى ظاهراً حتى نهايتها. */
  private shownInGesture = false;
  /** هل اتُّخذ قرار اتجاه داخل هذه الإيماءة؟ عند الرفع تنتقل إلى MOMENTUM. */
  private gestureDecided = false;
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
    return this.stateValue;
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

  /** هل ثُبّت الظهور بعد تحوّل مخفي ← ظاهر داخل الإيماءة الحالية؟ */
  get isShownInGesture(): boolean {
    return this.shownInGesture;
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
      this.scrollUpTravel = 0;
    }
    this.knownPositions.set(source, position);
  }

  handleTouchStart(y: number, source: BottomNavSource, position: number): void {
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
    if (this.stateValue !== 'TOUCHING') return;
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
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);
    // إلغاء اللمسة (غالباً لأن WebView بدأ تمريراً أصلياً) لا يُلغي الإيماءة:
    // ينتقل تتبع الاتجاه إلى أحداث scroll من المصدر نفسه، ويبقى قرار الظهور
    // المثبّت حتى نهاية اللمسة الجديدة أو العجلة. لا نُصفّر آخر إحداثي Y
    // المعلوم، فإذا وصل touchmove بعد الإلغاء تابع الاتجاه من آخر موضع فعلي.
    this.lastScrollPosition = position;
    this.touchUpTravel = 0;
    this.scrollUpTravel = 0;
    this.momentumDirectionValue = null;
    this.settleUntil = 0;
    if (this.stateValue !== 'TOUCHING') {
      this.stateValue = this.idleState();
    }
  }

  handleScroll(source: BottomNavSource, position: number): void {
    if (this.sourceValue !== source) {
      // تبدّل المصدر أثناء الإيماءة يهيّئ خط الأساس فقط ولا يلغي القرار.
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);

    if (this.stateValue === 'TOUCHING') {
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
      // حركة للأسفل: تُصفَّر مسافة الصعود المتصلة وتُظهر الشريط فوراً.
      if (source === 'touch') this.touchUpTravel = 0;
      else this.scrollUpTravel = 0;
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
      if (this.hiddenValue) {
        this.setHidden(false);
        this.shownInGesture = true;
      }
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

  private clearGesture(): void {
    this.lastTouchY = null;
    this.touchUpTravel = 0;
    this.scrollUpTravel = 0;
    this.shownInGesture = false;
    this.gestureDecided = false;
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
