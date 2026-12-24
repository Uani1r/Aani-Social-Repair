/**
 * آلة حالات اتجاه الشريط السفلي في الرئيسية والريلز.
 *
 * قاعدة واحدة أثناء اللمس بلا عتبات ولا مهلات ولا أقفال:
 * - أي حركة رأسية غير صفرية للإصبع للأعلى (clientY ينقص) تُخفي الشريط فوراً.
 * - أي حركة رأسية غير صفرية للإصبع للأسفل (clientY يزيد) تُظهر الشريط فوراً.
 * - يمكن عكس الاتجاه داخل اللمسة الواحدة بلا حد، ويُطبَّق القرار في الحالة
 *   المنطقية مباشرة بلا انتظار رفع الإصبع أو الزخم أو أي مؤقّت.
 * - الحركة الصفرية لا تُفسّر صاعدة ولا هابطة (وتُتجاهل أحداث Touch/Pointer
 *   المزدوجة للحركة نفسها فلا ينتج عن التكرار قرار معاكس).
 * - إشارة كل مصدر تُوحَّد قبل القرار: اللمس movement = y - lastY، والتمرير
 *   movement = previousScrollTop - position (نقص scrollTop = المحتوى يعود
 *   للأسفل = إصبع للأسفل = موجب).
 * - أثناء وجود الإصبع على الشاشة (TOUCHING بلا touchcancel) لا تنافس أحداث
 *   scroll قرار الإصبع؛ وبعد touchcancel يبقى scroll من المصدر نفسه احتياطاً
 *   ما لم تصل حركة إصبع فعلية فتتولى القرار.
 * - touchcancel لا يمنع حركة إصبع جديدة: أي touchmove بعد الإلغاء يُطبَّق فوراً
 *   من آخر إحداثي Y معروف. وتجديد الإيماءة بعد MOMENTUM أو خمول touchcancel
 *   يستخدم آخر Y معروف فلا تُستهلك أول حركة فعلية كخط أساس.
 * - ارتداد scroll-snap للأسفل بعد إيماءة صاعدة منتهية (MOMENTUM واتجاهها
 *   'up' في حاوية scroll-snap) يُحدّث خط الأساس فقط ولا يُظهر الشريط؛ أي لمسة
 *   جديدة للأسفل تُظهره فوراً.
 * - عند رفع الإصبع تدخل الآلة MOMENTUM: أي حركة تمرير للأسفل في الزخم تُظهر
 *   الشريط فوراً (إلا ارتداد الالتصاق المحمي أعلاه)، والاستمرار للأعلى في
 *   الزخم لا يقلب قرار الإيماءة المنتهية.
 * - مستمعو Touch ومستمعو Pointer (pointerType='touch') يربطون البداية بهوية
 *   اللمسة/المؤشر أثناء الإيماءة النشطة ومن المصدر نفسه؛ النهايات تُطابق الهوية
 *   والطابع الزمني، فلا يكرر المصدر الثاني النهاية ولا ينهي إيماءة أحدث.
 */

export type BottomNavState = 'VISIBLE' | 'HIDDEN' | 'TOUCHING' | 'MOMENTUM';
export type BottomNavDirection = 'up' | 'down';
export type BottomNavSource = 'window' | HTMLElement;

/** مهلة استقرار مصدر جديد لامتصاص تمرير الاستعادة البرمجي (ms) — لا تمنع اللمس. */
export const BOTTOM_NAV_SOURCE_SETTLE_MS = 350;
/** خمول تمرير WebView بعد touchcancel قبل اعتبار الإيماءة قد انتهت فعلاً (ms). */
export const BOTTOM_NAV_CANCEL_IDLE_MS = 180;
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
  /** آخر X للإصبع: للتشخيص فقط — لا يُستخدم في قرار الظهور. */
  private lastTouchX: number | null = null;
  /** هل تحرك الإصبع أفقياً (مائل)؟ لا يمنع الظهور، للتشخيص فقط. */
  private touchMovedHorizontally = false;
  /** آخر اتجاه قرار داخل اللمسة الحالية/التمرير، يُستخدم لاتجاه الزخم عند الرفع. */
  private momentumDirectionValue: BottomNavDirection | null = null;
  /** هل ألغى WebView اللمسة لبدء تمرير أصلي مستمر؟ */
  private touchCancelled = false;
  /** وقت آخر حركة تمرير أصلية بعد touchcancel لمعرفة متى انتهت الإيماءة. */
  private cancelScrollAt = 0;
  private touchMoved = false;
  /** هل وصلت حركة إصبع فعلية (touchmove/pointermove) في هذه اللمسة؟ */
  private fingerMoved = false;
  /** استقبال تمرير استعادة الموضع لمصدر جديد فقط؛ أي لمسة تصفّره فوراً. */
  private settleUntil = 0;
  private readonly now: () => number;
  private readonly sourceSettleMs: number;

  constructor(
    private readonly onChange: (hidden: boolean) => void,
    options: BottomNavMachineOptions = {},
  ) {
    this.now = options.now ?? (() => performance.now());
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
    if (this.stateValue === 'TOUCHING') {
      // تبدّل المصدر (أو تحديث DOM/تبديل الشرائح) أثناء اللمس لا يُلغي
      // إيماءة جارية: يبقى قرار الظهور/الإخفاء كما هو حتى نهايتها.
      return true;
    }
    this.momentumDirectionValue = null;
    this.clearGesture();
    this.stateValue = this.idleState();
    // مهلة قصيرة لامتصاص تمرير الاستعادة البرمجي (موضع محفوظ/افتتاحي) من
    // دون أن تمنع إيماءة جديدة: touchstart/touchmove يصفّرانها فوراً.
    this.settleUntil = known === undefined ? now + this.sourceSettleMs : 0;
    return true;
  }

  /** تحديث الموضع المعروف فقط (حوار/قائمة مفتوحة منعت القرار). */
  noteBlockedPosition(source: BottomNavSource, position: number): void {
    this.baselineFor(source, position);
    if (this.sourceValue === source) {
      this.lastTouchY = null;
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
    // إيماءة جديدة دائماً: ابدأ القياس من نقطة اللمس الفعلية، فأول حركة
    // (ولو 1px) تُطبَّق فوراً ولا تُستهلك كخط أساس.
    // ولأن مستمعي Touch ومستمعي Pointer يصلان لنفس اللمسة، يربطهما
    // beginTouchGesture بهوية الحدث والطابع الزمني قبل بدء قياسها هنا.
    this.settleUntil = 0;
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
        // فعلاً، فلا تبقى الإيماءة في TOUCHING.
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
      // الإيماءة مستمرة، فنجدّد وقت آخر نشاط ولا ننهيها قبل معالجة الحركة.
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
    this.clearGesture();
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
    // رفع الإصبع: آخر اتجاه قرار داخل اللمسة يصبح اتجاه الزخم. أي حركة للأسفل
    // في الزخم تُظهر الشريط فوراً (إلا ارتداد snap بعد إيماءة صاعدة)، وأي لمسة
    // جديدة تبدأ فوراً بلا انتظار.
    const direction = this.momentumDirectionValue;
    const lastTouchY = this.lastTouchY;
    this.clearGesture();
    this.lastTouchY = lastTouchY;
    this.baselineFor(source, position);
    if (direction !== null) {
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
    // ينتقل تتبع الاتجاه إلى أحداث scroll من المصدر نفسه ما لم تصل حركة إصبع
    // فعلية فتتولى القرار فوراً. لا نُصفّر آخر إحداثي Y المعلوم، فإذا وصل
    // touchmove بعد الإلغاء تابع الاتجاه من آخر موضع فعلي.
    this.baselineFor(source, position);
    this.momentumDirectionValue = null;
    this.settleUntil = 0;
    if (this.stateValue === 'TOUCHING') {
      // ننتظر استمرار التمرير الأصلي ونخرجه من TOUCHING عند خموله (بلا مؤقّت).
      this.touchCancelled = true;
      this.fingerMoved = false;
      this.cancelScrollAt = this.now();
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
      // أثناء وجود الإصبع على الشاشة (بلا touchcancel) الإصبع وحده يقود
      // القرار، وأحداث scroll/الزخم/ارتداد لا تنافسه ولا تلغيه. بعد touchcancel
      // يكون scroll من المصدر نفسه احتياطاً ما لم تصل حركة إصبع فعلية.
      if (!this.touchCancelled || this.fingerMoved) return;
      this.touchMoved = true;
      this.noteMovement(movement, 'scroll');
      return;
    }

    if (this.stateValue === 'MOMENTUM') {
      // عكس اتجاه التمرير إلى الأسفل يعني أن المستخدم عاد نحو المنشور السابق:
      // إظهار فوري. أما الاستمرار للأعلى فلا يغيّر قرار الإيماءة السابقة.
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
      // تمرير استعادة الموضع/بداية المصدر الجديد: خط الأساس فقط فلا يخفي
      // ولا يُظهر خلافاً لقرار اللمس/العجلة؛ أي لمسة تصفّر المهلة فوراً.
      return;
    }
    this.settleUntil = 0;

    // في حاوية scroll-snap، عودة المحتوى للأسفل بعد اتجاه صاعد (ومنها
    // ارتداد الالتصاق بعد العجلة أو التمرير) ليست إصبعاً جديداً: لا تُظهر
    // الشريط. أي لمسة هابطة جديدة تمرّ من TOUCHING وتُظهر فوراً.
    if (snap && movement > 0 && this.momentumDirectionValue === 'up') return;

    // تمرير بلا لمس متاح (احتياط WebView/سطح المكتب): الاتجاه من حركة scroll
    // نفسها، والصاعدة تُخفي والهابطة تُظهر بأي مقدار غير صفري.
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
    if (deltaY > 0) this.hideImmediately();
    else this.showImmediately();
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

  private noteMovement(
    movement: number,
    source: 'touch' | 'scroll',
  ): void {
    void source;
    if (movement === 0) return;
    if (movement < 0) {
      this.hideImmediately();
      return;
    }
    this.showImmediately();
  }

  private showImmediately(): void {
    this.momentumDirectionValue = 'down';
    if (this.hiddenValue) this.setHidden(false);
    if (this.stateValue !== 'TOUCHING') this.stateValue = 'VISIBLE';
  }

  private hideImmediately(): void {
    this.momentumDirectionValue = 'up';
    if (!this.hiddenValue) this.setHidden(true);
    if (this.stateValue !== 'TOUCHING') this.stateValue = 'HIDDEN';
  }

  private clearGesture(): void {
    this.lastTouchY = null;
    this.lastTouchX = null;
    this.touchMovedHorizontally = false;
    this.touchCancelled = false;
    this.cancelScrollAt = 0;
    this.touchMoved = false;
    this.fingerMoved = false;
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
