/**
 * آلة حالات اتجاه الشريط السفلي في الرئيسية والريلز.
 *
 * مصدر قرار واحد:
 * - أثناء اللمس، حركة الإصبع (touchmove) هي المرجع الأول، وأحداث scroll
 *   الناتجة عن اللمسة نفسها لا تلغي قرارها.
 * - عند غياب touchmove يعمل scroll كاحتياط، من دون عتبة أعلى الصفحة.
 * - بعد رفع الإصبع تدخل الآلة حالة MOMENTUM: تُحدَّث خطوط الأساس فقط ولا
 *   يقلب الزخم المتبقي قرار الحركة الجديدة، وأي لمسة أو عجلة جديدة تخرج منها فوراً.
 * - عند تبدّل مصدر التمرير تُحدَّث baseline من الموضع الحقيقي للمصدر الجديد،
 *   ويُستعمل آخر موضع معروف للمصدر العائد كي لا تُفقد أول حركة فعلية.
 */

export type BottomNavState = 'VISIBLE' | 'HIDDEN' | 'TOUCHING' | 'MOMENTUM';
export type BottomNavDirection = 'up' | 'down';
export type BottomNavSource = 'window' | HTMLElement;

export const BOTTOM_NAV_MOVE_NOISE_PX = 0.5;
export const BOTTOM_NAV_MOMENTUM_MS = 160;
export const BOTTOM_NAV_SOURCE_SETTLE_MS = 350;

export type BottomNavMachineOptions = {
  moveNoisePx?: number;
  momentumMs?: number;
  sourceSettleMs?: number;
  now?: () => number;
};

export class BottomNavDirectionMachine {
  private stateValue: BottomNavState = 'VISIBLE';
  private hiddenValue = false;
  private sourceValue: BottomNavSource | null = null;
  private baseline = 0;
  private readonly knownPositions = new Map<BottomNavSource, number>();
  private touchY: number | null = null;
  private touchMoved = false;
  private touchDirection: BottomNavDirection | null = null;
  private momentumDirectionValue: BottomNavDirection | null = null;
  private momentumUntil = 0;
  private settleUntil = 0;
  private readonly now: () => number;
  private readonly moveNoisePx: number;
  private readonly momentumMs: number;
  private readonly sourceSettleMs: number;

  constructor(
    private readonly onChange: (hidden: boolean) => void,
    options: BottomNavMachineOptions = {},
  ) {
    this.now = options.now ?? (() => performance.now());
    this.moveNoisePx = options.moveNoisePx ?? BOTTOM_NAV_MOVE_NOISE_PX;
    this.momentumMs = options.momentumMs ?? BOTTOM_NAV_MOMENTUM_MS;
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

  /** فتح الصفحة: يبدأ الشريط ظاهراً وتُصفَّر حالات الإيماءة والمصادر. */
  reset(): void {
    const wasHidden = this.hiddenValue;
    this.stateValue = 'VISIBLE';
    this.hiddenValue = false;
    this.sourceValue = null;
    this.baseline = 0;
    this.knownPositions.clear();
    this.touchY = null;
    this.touchMoved = false;
    this.touchDirection = null;
    this.momentumDirectionValue = null;
    this.momentumUntil = 0;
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
    this.momentumDirectionValue = null;
    this.momentumUntil = 0;
    if (this.stateValue === 'TOUCHING') {
      this.touchY = null;
      this.touchMoved = false;
      this.touchDirection = null;
      this.settleUntil = 0;
    } else {
      this.stateValue = this.idleState();
      // مهلة قصيرة لامتصاص تمرير الاستعادة البرمجي (موضع محفوظ/افتتاحي)
      // من دون أن تمنع حركة إصبع جديدة: touchstart/wheel يصفّرانها فوراً.
      this.settleUntil = known === undefined ? now + this.sourceSettleMs : 0;
    }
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
    this.settleUntil = 0;
    this.momentumDirectionValue = null;
    this.momentumUntil = 0;
    this.stateValue = 'TOUCHING';
    this.touchY = y;
    this.touchMoved = false;
    this.touchDirection = null;
    this.baseline = position;
  }

  handleTouchMove(y: number): void {
    if (this.stateValue !== 'TOUCHING') return;
    if (this.touchY === null) {
      this.touchY = y;
      return;
    }
    const step = y - this.touchY;
    if (Math.abs(step) < this.moveNoisePx) return;
    this.touchY = y;
    this.touchMoved = true;
    this.settleUntil = 0;
    const direction: BottomNavDirection = step > 0 ? 'down' : 'up';
    this.touchDirection = direction;
    this.setHidden(direction === 'up');
  }

  handleTouchEnd(source: BottomNavSource, position: number): void {
    if (this.stateValue !== 'TOUCHING') {
      this.noteBlockedPosition(source, position);
      return;
    }
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    const direction = this.touchDirection;
    this.knownPositions.set(source, position);
    this.baseline = position;
    this.touchY = null;
    this.touchMoved = false;
    this.touchDirection = null;
    if (direction !== null) {
      this.momentumDirectionValue = direction;
      this.momentumUntil = this.now() + this.momentumMs;
      this.stateValue = 'MOMENTUM';
    } else {
      this.momentumDirectionValue = null;
      this.momentumUntil = 0;
      this.stateValue = this.idleState();
    }
  }

  handleTouchCancel(source: BottomNavSource, position: number): void {
    // إلغاء اللمسة (غالباً لأن WebView بدأ تمريراً أصلياً): لا زخم يحجب
    // التمرير التالي، وأي حركة جديدة تعمل فوراً من الموضع الحقيقي.
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);
    this.baseline = position;
    this.touchY = null;
    this.touchMoved = false;
    this.touchDirection = null;
    this.momentumDirectionValue = null;
    this.momentumUntil = 0;
    this.settleUntil = 0;
    this.stateValue = this.idleState();
  }

  handleScroll(source: BottomNavSource, position: number): void {
    const now = this.now();
    if (this.sourceValue !== source) {
      this.syncSource(source, position);
    }
    this.knownPositions.set(source, position);

    if (this.stateValue === 'TOUCHING') {
      // أثناء اللمس بعد أول touchmove: الإصبع وحده يقرر.
      if (this.touchMoved) {
        this.baseline = position;
        return;
      }
      // احتياط حين لا تصل touchmove (بعض WebView): scroll يقرر من أول حركة.
      const delta = position - this.baseline;
      this.baseline = position;
      if (Math.abs(delta) < this.moveNoisePx) return;
      const direction: BottomNavDirection = delta > 0 ? 'up' : 'down';
      this.touchDirection = direction;
      this.setHidden(direction === 'up');
      return;
    }

    if (this.stateValue === 'MOMENTUM') {
      if (now < this.momentumUntil) {
        // زخم ما بعد الرفع: يُحدَّث خط الأساس فقط، فلا يقلب قرار الحركة الجديدة.
        this.baseline = position;
        return;
      }
      this.momentumDirectionValue = null;
      this.momentumUntil = 0;
      this.stateValue = this.idleState();
    }

    if (now < this.settleUntil) {
      // تمرير استعادة الموضع عند تبدّل المصدر/فتح الصفحة: baseline فقط.
      this.baseline = position;
      return;
    }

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
    this.momentumUntil = 0;
    this.touchY = null;
    this.touchMoved = false;
    this.touchDirection = null;
    this.baseline = position;
    this.applyDirection(deltaY > 0 ? 'up' : 'down');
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
