/**
 * آلة حالات اتجاه الشريط السفلي في الرئيسية والريلز.
 *
 * القرار هنا على مستوى الإيماءة الكاملة لا على كل تغير لحظي صغير:
 * - كل touchstart يبدأ إيماءة جديدة ويصفّر اتجاهها.
 * - لا يُتخذ الاتجاه إلا بعد تجاوز عتبة واضحة من نقطة بداية الإيماءة، ثم
 *   يُثبَّت الاتجاه حتى touchend/touchcancel: الاهتزاز أو انعكاس بسيط داخل
 *   نفس الإيماءة لا يغيّر القرار.
 * - إيماءة للأسفل (الإصبع من الأعلى إلى الأسفل) تُظهر الشريط بأول حركة رأسية
 *   صغيرة ولو 1px، وتُقبل المائلة لأن القرار من clientY وحده؛ وإيماءة للأعلى
 *   تُخفيه كما كان (عتبة 6px)، بلا شرط الوصول إلى أعلى الصفحة وبلا مؤقّت أو
 *   مهلة زخم.
 * - أثناء اللمس، أحداث scroll الناتجة عن اللمسة نفسها لا تلغي قرار الإيماءة.
 * - تبدّل مصدر التمرير أو تحديث DOM أو تبديل الشرائح لا يُلغي إيماءة جارية.
 * - بعد رفع الإصبع تدخل الآلة MOMENTUM: زخم التمرير يُحدّث baseline فقط ولا
 *   يقلب الحالة، وأي لمسة/عجلة/إلغاء لمسة جديدة يخرج منها فوراً.
 * - عند غياب أحداث اللمس يعمل scroll كاحتياط لالتقاط اتجاه التمرير.
 * - عند تبدّل مصدر التمرير تُحدَّث baseline من الموضع الحقيقي للمصدر الجديد،
 *   ويُستعمل آخر موضع معروف للمصدر العائد كي لا تُفقد أول حركة فعلية.
 */

export type BottomNavState = 'VISIBLE' | 'HIDDEN' | 'TOUCHING' | 'MOMENTUM';
export type BottomNavDirection = 'up' | 'down';
export type BottomNavSource = 'window' | HTMLElement;

/** عتبة ضجيج scroll في وضع الاحتياط (بكسل). */
export const BOTTOM_NAV_MOVE_NOISE_PX = 0.5;
/** أقل انتقال صافٍ للأعلى لاعتبار إيماءة الإخفاء واضحة (بكسل) — كما كان. */
export const BOTTOM_NAV_GESTURE_THRESHOLD_PX = 6;
/** أقل حركة رأسية للأسفل تُظهر الشريط فوراً (بكسل): حركة صغيرة جداً تكفي. */
export const BOTTOM_NAV_SHOW_THRESHOLD_PX = 1;
/** مهلة قصيرة لامتصاص تمرير استعادة الموضع البرمجي بعد تبدّل المصدر (ms). */
export const BOTTOM_NAV_SOURCE_SETTLE_MS = 350;

export type BottomNavMachineOptions = {
  moveNoisePx?: number;
  gestureThresholdPx?: number;
  showThresholdPx?: number;
  sourceSettleMs?: number;
  now?: () => number;
};

export class BottomNavDirectionMachine {
  private stateValue: BottomNavState = 'VISIBLE';
  private hiddenValue = false;
  private sourceValue: BottomNavSource | null = null;
  private baseline = 0;
  private readonly knownPositions = new Map<BottomNavSource, number>();
  private touchStartY: number | null = null;
  private gestureDirection: BottomNavDirection | null = null;
  private gestureLocked = false;
  private touchMoved = false;
  private momentumDirectionValue: BottomNavDirection | null = null;
  private settleUntil = 0;
  private readonly now: () => number;
  private readonly moveNoisePx: number;
  private readonly gestureThresholdPx: number;
  private readonly showThresholdPx: number;
  private readonly sourceSettleMs: number;

  constructor(
    private readonly onChange: (hidden: boolean) => void,
    options: BottomNavMachineOptions = {},
  ) {
    this.now = options.now ?? (() => performance.now());
    this.moveNoisePx = options.moveNoisePx ?? BOTTOM_NAV_MOVE_NOISE_PX;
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

  get isGestureLocked(): boolean {
    return this.gestureLocked;
  }

  /** فتح الصفحة: يبدأ الشريط ظاهراً وتُصفَّر حالات الإيماءة والمصادر. */
  reset(): void {
    const wasHidden = this.hiddenValue;
    this.stateValue = 'VISIBLE';
    this.hiddenValue = false;
    this.sourceValue = null;
    this.baseline = 0;
    this.knownPositions.clear();
    this.clearGesture();
    this.momentumDirectionValue = null;
    this.settleUntil = 0;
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
    // مصدر عائد: ابدأ من آخر موضع حقيقي له، فلا تُفقد أول حركة بعد العودة.
    // مصدر جديد: ابدأ من موضعه الحالي (بعد تمركز العارض مثلاً) فلا يُفسَّر
    // الموضع الابتدائي كحركة إصبع.
    this.baseline = known ?? position;
    this.knownPositions.set(source, position);
    if (this.stateValue === 'TOUCHING') {
      // تبدّل مصدر التمرير (أو تحديث DOM/تبديل الشرائح) أثناء اللمس لا يُلغي
      // إيماءة جارية: يبقى اتجاهها المثبّت وقرارها كما هما حتى نهاية اللمسة.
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
      this.baseline = position;
    }
    this.knownPositions.set(source, position);
  }

  handleTouchStart(y: number, source: BottomNavSource, position: number): void {
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    } else {
      this.knownPositions.set(source, position);
    }
    // إيماءة جديدة دائماً: ألغِ أي اتجاه سابق وابدأ التصنيف من نقطة اللمس.
    this.settleUntil = 0;
    this.momentumDirectionValue = null;
    this.stateValue = 'TOUCHING';
    this.clearGesture();
    this.touchStartY = y;
    this.baseline = position;
  }

  handleTouchMove(y: number): void {
    if (this.stateValue !== 'TOUCHING') return;
    if (this.touchStartY === null) {
      this.touchStartY = y;
      return;
    }
    // ثبّت الاتجاه بعد التعرف عليه حتى نهاية الإيماءة: أي انعكاس أو اهتزاز
    // لاحق داخل نفس اللمسة لا يغيّر القرار.
    if (this.gestureLocked) return;
    const displacement = y - this.touchStartY;
    const direction: BottomNavDirection | null = displacement > 0
      ? (displacement >= this.showThresholdPx ? 'down' : null)
      : displacement < 0
        ? (-displacement >= this.gestureThresholdPx ? 'up' : null)
        : null;
    if (direction === null) return;
    this.gestureDirection = direction;
    this.gestureLocked = true;
    this.touchMoved = true;
    this.settleUntil = 0;
    this.setHidden(direction === 'up');
  }

  handleTouchEnd(source: BottomNavSource, position: number): void {
    if (this.stateValue !== 'TOUCHING') {
      this.noteBlockedPosition(source, position);
      return;
    }
    const direction = this.gestureLocked ? this.gestureDirection : null;
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);
    this.baseline = position;
    this.clearGesture();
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
    // إلغاء اللمسة (غالباً لأن WebView بدأ تمريراً أصلياً): ألغِ الإيماءة
    // السابقة بأمان، ولا زخم يحجب التمرير التالي.
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);
    this.baseline = position;
    this.clearGesture();
    this.momentumDirectionValue = null;
    this.settleUntil = 0;
    this.stateValue = this.idleState();
  }

  handleScroll(source: BottomNavSource, position: number): void {
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);

    if (this.stateValue === 'TOUCHING') {
      if (this.gestureLocked) {
        // أحداث scroll للّمسة نفسها لا تغيّر اتجاه الإيماءة المثبّت.
        this.baseline = position;
        return;
      }
      // احتياط حين لا تصل touchmove (بعض WebView): scroll يبدأ تصنيف الإيماءة
      // من نقطة اللمس وبالعتبة نفسها ثم يثبّت الاتجاه حتى نهاية اللمسة.
      const delta = position - this.baseline;
      this.baseline = position;
      const direction: BottomNavDirection | null = delta > 0
        ? (delta >= this.gestureThresholdPx ? 'up' : null)
        : delta < 0
          ? (-delta >= this.showThresholdPx ? 'down' : null)
          : null;
      if (direction === null) return;
      this.gestureDirection = direction;
      this.gestureLocked = true;
      this.touchMoved = true;
      this.setHidden(direction === 'up');
      return;
    }

    if (this.stateValue === 'MOMENTUM') {
      // زخم ما بعد رفع الإصبع: يُحدَّث خط الأساس فقط، فلا يقلب قرار الإيماءة.
      this.baseline = position;
      return;
    }

    if (this.now() < this.settleUntil) {
      // تمرير استعادة الموضع عند تبدّل المصدر/فتح الصفحة: baseline فقط.
      this.baseline = position;
      return;
    }

    // تمرير بلا لمس متاح (احتياط): الاتجاه من حركة scroll نفسها.
    const delta = position - this.baseline;
    this.baseline = position;
    if (Math.abs(delta) < this.moveNoisePx) return;
    this.applyDirection(delta > 0 ? 'up' : 'down');
  }

  handleWheel(deltaY: number, source: BottomNavSource, position: number): void {
    if (!deltaY) return;
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);
    this.settleUntil = 0;
    this.momentumDirectionValue = null;
    this.clearGesture();
    this.baseline = position;
    this.applyDirection(deltaY > 0 ? 'up' : 'down');
  }

  private clearGesture(): void {
    this.touchStartY = null;
    this.gestureDirection = null;
    this.gestureLocked = false;
    this.touchMoved = false;
  }

  private idleState(): BottomNavState {
    return this.hiddenValue ? 'HIDDEN' : 'VISIBLE';
  }

  private applyDirection(direction: BottomNavDirection): void {
    const hidden = direction === 'up';
    this.setHidden(hidden);
    this.stateValue = hidden ? 'HIDDEN' : 'VISIBLE';
  }

  private setHidden(hidden: boolean): void {
    if (hidden === this.hiddenValue) return;
    this.hiddenValue = hidden;
    this.onChange(hidden);
  }
}
