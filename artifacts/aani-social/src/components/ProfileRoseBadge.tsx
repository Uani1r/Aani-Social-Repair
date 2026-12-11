/**
 * وسام الوردة في رأس الملف الشخصي.
 *
 * العرض: صورة الوردة وحدها بلا إطار ولا خلفية ولا بطاقة (ملف متجه، فتبقى حادة
 * عند أي تكبير أو دوران). الافتراضي داخل سطر الاسم بعد شارة التوثيق، وبعد حفظ
 * صاحب الحساب طبقة مطلقة بإحداثيات وحجم ودوران نسبيين إلى مساحة الرأس.
 *
 * التعديل لصاحب الحساب وحده، بنمط ملصقات المحرر:
 *  - ضغط مطوّل (500 ملم) يدخل وضع التعديل، ونقرة تُظهر إطار التحديد ومقبض
 *    الزاوية وأزرار «حذف الموضع» و«إعادة الضبط».
 *  - اللمس معزول عن تمرير الصفحة (`touch-action: none`) والحركة على GPU
 *    (`translate3d` + `rotate` + `scale`) فلا تتقطّع الإيماءة.
 *  - إصبعان: تكبير بالمسافة، وتدوير بالزاوية، والسحب بإصبع واحد.
 *  - مقبض الزاوية: تكبير وتدوير بإصبع واحد بدقة.
 *  - محاذاة ذكية مع اهتزاز خفيف عند الالتصاق بمرساة الاسم أو بخطوة 15°.
 *  - الحفظ نسبياً (النسب لا البكسل)، ولا يُعلن قبل تأكيد الخادم: عند الفشل
 *    تعود القيم السابقة مع رسالة من الصفحة.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import {
  DEFAULT_ROSE_BADGE_ROTATION,
  DEFAULT_ROSE_BADGE_SCALE,
  ROSE_BADGE_POSITION_SNAP_PERCENT,
  ROSE_BADGE_SRC,
  angleBetweenPoints,
  clampRoseBadgePlacement,
  computeDraggedRosePercent,
  computePinchedRoseScale,
  computeRotatedRoseDegrees,
  isSameRoseBadgePlacement,
  pointerDistance,
  rebaseRoseGestureAfterPointerLift,
  rosePercentFromRects,
  snapRoseBadgeDegrees,
  snapRoseBadgePercent,
  type RoseBadgePlacement,
  type RosePointer,
} from '@/lib/roseBadge';

/** مدة الضغط المطوّل قبل دخول وضع التعديل. */
export const ROSE_BADGE_LONG_PRESS_MS = 500;

/** حركة الإصبع التي تُلغي الضغط المطوّل (فيُترك التمرير الطبيعي كما هو). */
export const ROSE_BADGE_LONG_PRESS_TOLERANCE_PX = 10;

/** ما دون هذه الحركة نقرة اختيار للملصق لا سحب. */
export const ROSE_BADGE_TAP_TOLERANCE_PX = 6;

/** اهتزاز الالتقاط الخفيف (ملم). لا يعمل حيث لا يدعمه المتصفح. */
export const ROSE_BADGE_SNAP_VIBRATION_MS = 8;

export interface RoseBadgeEditorApi {
  /** هل يملك صاحب الجلسة حق التعديل (صاحب الحساب نفسه فقط)؟ */
  canEdit: boolean;
  editing: boolean;
  saving: boolean;
  /** الموضع المحفوظ من الخادم (null = الافتراضي بجانب الاسم). */
  placement: RoseBadgePlacement | null;
  /** الموضع الجاري تعديله. */
  draft: RoseBadgePlacement | null;
  begin: (seed: RoseBadgePlacement) => void;
  update: (next: RoseBadgePlacement) => void;
  finish: () => void;
}

/**
 * حالة التعديل والمسودة: الحفظ لا يُعلن نجاحاً بنفسه، فقيمة الخادم هي المرجع
 * وعند فشل الحفظ تعود المسودة إلى الموضع السابق.
 */
export function useRoseBadgeEditor(params: {
  canEdit: boolean;
  placement: RoseBadgePlacement | null;
  onSave: (next: RoseBadgePlacement) => Promise<boolean>;
}): RoseBadgeEditorApi {
  const { canEdit, placement, onSave } = params;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<RoseBadgePlacement | null>(placement);
  const savedRef = useRef<RoseBadgePlacement | null>(placement);
  const draftRef = useRef<RoseBadgePlacement | null>(placement);
  const savingRef = useRef(false);

  useEffect(() => {
    savedRef.current = placement;
    if (editing) return;
    draftRef.current = placement;
    setDraft(placement);
  }, [placement, editing]);

  const begin = useCallback(
    (seed: RoseBadgePlacement) => {
      if (!canEdit) return;
      const next = clampRoseBadgePlacement(seed) ?? seed;
      savedRef.current = placement;
      draftRef.current = next;
      setDraft(next);
      setEditing(true);
    },
    [canEdit, placement],
  );

  const update = useCallback((next: RoseBadgePlacement) => {
    const clamped = clampRoseBadgePlacement(next);
    if (!clamped) return;
    draftRef.current = clamped;
    setDraft(clamped);
  }, []);

  const finish = useCallback(() => {
    if (!editing || savingRef.current) return;
    const next = draftRef.current;
    const previous = savedRef.current;
    if (!next || isSameRoseBadgePlacement(next, previous)) {
      draftRef.current = previous;
      setDraft(previous);
      setEditing(false);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    void (async () => {
      const ok = await onSave(next);
      savingRef.current = false;
      setSaving(false);
      if (!ok) {
        draftRef.current = previous;
        setDraft(previous);
      }
      setEditing(false);
    })();
  }, [editing, onSave]);

  return { canEdit, editing, saving, placement, draft, begin, update, finish };
}

/** اهتزاز خفيف عند الالتقاط؛ يُتجاهل حيث لا يدعمه المتصفح. */
function vibrate(duration = ROSE_BADGE_SNAP_VIBRATION_MS): void {
  if (typeof navigator === 'undefined') return;
  const api = (navigator as unknown as { vibrate?: (ms: number) => boolean }).vibrate;
  if (typeof api !== 'function') return;
  try {
    api.call(navigator, duration);
  } catch {
    /* الاهتزاز تحسين: فشله لا يوقف التعديل */
  }
}

function RoseBadgeArtwork() {
  return (
    <img
      src={ROSE_BADGE_SRC}
      alt=""
      className="aani-profile-rose__image"
      draggable={false}
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
    />
  );
}

type EditorProps = {
  editor: RoseBadgeEditorApi;
  /** مساحة رأس الملف التي تُقاس بها الإحداثيات النسبية. */
  stageRef: RefObject<HTMLElement | null>;
};

/**
 * الوردة الافتراضية داخل سطر الاسم (الاسم ← شارة التوثيق ← الوردة).
 * تُعرض لكل زائر، والضغط المطوّل فيها يبدأ التعديل لصاحب الحساب وحده.
 */
export function ProfileRoseBadgeInline({ editor, stageRef }: EditorProps) {
  const roseRef = useRef<HTMLSpanElement | null>(null);
  const pressRef = useRef<{ timer: number; x: number; y: number } | null>(null);

  const clearPress = useCallback(() => {
    if (pressRef.current) window.clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  }, []);

  useEffect(() => clearPress, [clearPress]);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLSpanElement>) => {
      if (!editor.canEdit || editor.editing) return;
      const isPrimary = event.button === undefined || event.button === 0;
      if (!isPrimary) return;
      clearPress();
      const startX = event.clientX;
      const startY = event.clientY;
      const timer = window.setTimeout(() => {
        pressRef.current = null;
        // الموضع الأولي من مكان الوردة الحالي نفسه، فلا تقفز عند بدء التعديل.
        const roseRect = roseRef.current?.getBoundingClientRect() ?? null;
        const stageRect = stageRef.current?.getBoundingClientRect() ?? null;
        const seed = rosePercentFromRects(roseRect, stageRect);
        if (!seed) return;
        editor.begin(seed);
      }, ROSE_BADGE_LONG_PRESS_MS);
      pressRef.current = { timer, x: startX, y: startY };
    },
    [clearPress, editor, stageRef],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLSpanElement>) => {
      const press = pressRef.current;
      if (!press) return;
      const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
      // تحرّك الإصبع يعني تمريراً أو سحباً آخر: يُلغى الضغط المطوّل.
      if (moved > ROSE_BADGE_LONG_PRESS_TOLERANCE_PX) clearPress();
    },
    [clearPress],
  );

  const handlePointerEnd = useCallback(() => clearPress(), [clearPress]);

  if (!editor.canEdit) {
    return (
      <span
        className="aani-profile-rose aani-profile-rose--inline"
        data-testid="profile-rose-badge"
        role="img"
        aria-label="وسام الوردة"
      >
        <RoseBadgeArtwork />
      </span>
    );
  }

  return (
    <span
      ref={roseRef}
      className="aani-profile-rose aani-profile-rose--inline aani-profile-rose--owned"
      data-testid="profile-rose-badge"
      role="img"
      aria-label="وسام الوردة"
      title="اضغط مطوّلاً لتعديل موضع الوردة"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onPointerLeave={handlePointerEnd}
    >
      <RoseBadgeArtwork />
    </span>
  );
}

/** مرساة إيماءة الوردة كما تُقاس من الشاشة. */
interface RoseGesture {
  center: RosePointer;
  scale: number;
  rotation: number;
  point: RosePointer;
  startDistance: number;
  startAngle: number;
  stage: { width: number; height: number };
  rose: { width: number; height: number };
  /** مرساة الاسم كنسبة (الالتقاط الذكي)، أو null إن لم تُوجد. */
  anchor: RosePointer | null;
  pressTimer: number | null;
}

/** مرساة مقبض الزاوية: تكبير وتدوير بإصبع واحد من مركز الوردة. */
interface RoseHandleGesture {
  placement: RoseBadgePlacement;
  centerScreen: RosePointer;
  startDistance: number;
  startAngle: number;
}

/**
 * الوردة في مساحة رأس الملف بإحداثيات نسبية محفوظة (أو أثناء التعديل).
 * تُعرض لكل زائر؛ التعديل يبدأ من الوردة الافتراضية أو بضغط مطوّل هنا.
 */
export function ProfileRoseBadgeLayer({ editor, stageRef }: EditorProps) {
  const roseRef = useRef<HTMLSpanElement | null>(null);
  const pointersRef = useRef(new Map<number, RosePointer>());
  const gestureRef = useRef<RoseGesture | null>(null);
  const handleRef = useRef<RoseHandleGesture | null>(null);
  const tapRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  /** هل الموضع/الدوران ملتصق الآن؟ يمنع تكرار الاهتزاز في كل تحرّك. */
  const snapRef = useRef(false);
  const rotationSnapRef = useRef(false);
  const [selected, setSelected] = useState(false);

  const placement = editor.editing ? editor.draft : editor.placement;
  const editing = editor.editing;

  // الخروج من التعديل يُخفي إطار التحديد معه.
  useEffect(() => {
    if (editing) return;
    setSelected(false);
    snapRef.current = false;
    rotationSnapRef.current = false;
  }, [editing]);

  // الحفظ بالضغط خارج الوردة (أو Escape).
  useEffect(() => {
    if (!editing) return;
    const handleOutsidePointer = (event: PointerEvent) => {
      const rose = roseRef.current;
      if (rose && event.target instanceof Node && rose.contains(event.target)) return;
      editor.finish();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      editor.finish();
    };
    document.addEventListener('pointerdown', handleOutsidePointer, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [editing, editor]);

  useEffect(() => () => {
    const gesture = gestureRef.current;
    if (gesture?.pressTimer) window.clearTimeout(gesture.pressTimer);
    gestureRef.current = null;
    pointersRef.current.clear();
  }, []);

  /** مرساة الاسم داخل مساحة الرأس كنسبة (الالتقاط الذكي). */
  const measureAnchor = useCallback((): RosePointer | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    const anchor = stage.querySelector('[data-rose-anchor="name"]');
    if (!(anchor instanceof HTMLElement)) return null;
    const stageRect = stage.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    if (!(stageRect.width > 0) || !(stageRect.height > 0)) return null;
    return {
      x: ((rect.left - stageRect.left) / stageRect.width) * 100,
      y: ((rect.top + rect.height / 2 - stageRect.top) / stageRect.height) * 100,
    };
  }, [stageRef]);

  const snapshot = useCallback((): void => {
    const rose = roseRef.current;
    const stage = stageRef.current;
    const center = editor.draft ?? editor.placement ?? {
      x: 50,
      y: 50,
      scale: DEFAULT_ROSE_BADGE_SCALE,
      rotation: DEFAULT_ROSE_BADGE_ROTATION,
    };
    if (!rose || !stage) {
      gestureRef.current = null;
      return;
    }
    const roseRect = rose.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    gestureRef.current = {
      center: { x: center.x, y: center.y },
      scale: center.scale,
      rotation: center.rotation ?? DEFAULT_ROSE_BADGE_ROTATION,
      point: { x: 0, y: 0 },
      startDistance: 0,
      startAngle: 0,
      stage: { width: stageRect.width, height: stageRect.height },
      rose: { width: roseRect.width, height: roseRect.height },
      anchor: measureAnchor(),
      pressTimer: null,
    };
  }, [editor, measureAnchor, stageRef]);

  /**
   * تطبيق السحب مع الالتقاط الذكي: يلتصق الموضع بمرساة الاسم أو بمركز المساحة
   * حين يقترب منهما، ويهتزّ مرة واحدة عند الالتصاق.
   */
  const applyDragged = useCallback((next: RoseBadgePlacement, anchor: RosePointer | null) => {
    const horizontal = snapRoseBadgePercent(
      next.x,
      anchor ? [anchor.x, 50] : [50],
      ROSE_BADGE_POSITION_SNAP_PERCENT,
    );
    const vertical = snapRoseBadgePercent(
      next.y,
      anchor ? [anchor.y, 50] : [50],
      ROSE_BADGE_POSITION_SNAP_PERCENT,
    );
    const snapped = horizontal.snapped || vertical.snapped;
    if (snapped && !snapRef.current) vibrate();
    snapRef.current = snapped;
    editor.update({ ...next, x: horizontal.value, y: vertical.value });
  }, [editor]);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLSpanElement>) => {
      if (!editing) {
        // زائر أو صاحب حساب لا يعدّل الآن: الضغط المطوّل وحده يبدأ التعديل.
        if (!editor.canEdit) return;
        const isPrimary = event.button === undefined || event.button === 0;
        if (!isPrimary) return;
        const startX = event.clientX;
        const startY = event.clientY;
        const saved = editor.placement;
        const timer = window.setTimeout(() => {
          if (gestureRef.current) gestureRef.current.pressTimer = null;
          const roseRect = roseRef.current?.getBoundingClientRect() ?? null;
          const stageRect = stageRef.current?.getBoundingClientRect() ?? null;
          const seed = saved ?? rosePercentFromRects(roseRect, stageRect);
          if (!seed) return;
          editor.begin(seed);
          setSelected(true);
        }, ROSE_BADGE_LONG_PRESS_MS);
        gestureRef.current = {
          center: saved ? { x: saved.x, y: saved.y } : { x: 50, y: 50 },
          scale: saved?.scale ?? DEFAULT_ROSE_BADGE_SCALE,
          rotation: saved?.rotation ?? DEFAULT_ROSE_BADGE_ROTATION,
          point: { x: startX, y: startY },
          startDistance: 0,
          startAngle: 0,
          stage: { width: 0, height: 0 },
          rose: { width: 0, height: 0 },
          anchor: null,
          pressTimer: timer,
        };
        return;
      }

      // وضع التعديل: تُلتقط الإيماءة على الوردة وحدها، بلا تمرير للصفحة.
      event.preventDefault();
      event.stopPropagation();
      // قد يرفض المتصفح التقاط مؤشر غير فعّال (حدث مُرسل برمجياً أو مؤشر
      // انتهى للتوّ): يُتجاهل الرفض، فالسحب يعمل بحركة المؤشر نفسها.
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } catch {
        /* بلا التقاط: تبقى أحداث المؤشر على العنصر نفسه */
      }
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      tapRef.current = { x: event.clientX, y: event.clientY, moved: false };
      snapRef.current = false;

      const points = [...pointersRef.current.values()];
      snapshot();
      const gesture = gestureRef.current;
      if (!gesture) return;
      const draft = editor.draft;
      if (draft) {
        gesture.center = { x: draft.x, y: draft.y };
        gesture.scale = draft.scale;
        gesture.rotation = draft.rotation ?? DEFAULT_ROSE_BADGE_ROTATION;
      }
      if (points.length >= 2) {
        // تبدأ إيماءة الإصبعين من الحالة الحالية، وبزاوية صحيحة من البداية.
        gesture.point = points[0];
        gesture.startDistance = pointerDistance(points[0], points[1]);
        gesture.startAngle = angleBetweenPoints(points[0], points[1]);
      } else {
        gesture.point = points[0];
        gesture.startDistance = 0;
      }
    },
    [editing, editor, snapshot, stageRef],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLSpanElement>) => {
      const gesture = gestureRef.current;
      if (!gesture) return;

      if (!editing) {
        // إلغاء الضغط المطوّل إن تحرّك الإصبع (التمرير الطبيعي يبقى كما هو).
        const moved = Math.hypot(event.clientX - gesture.point.x, event.clientY - gesture.point.y);
        if (moved > ROSE_BADGE_LONG_PRESS_TOLERANCE_PX && gesture.pressTimer) {
          window.clearTimeout(gesture.pressTimer);
          gesture.pressTimer = null;
          gestureRef.current = null;
        }
        return;
      }

      if (!pointersRef.current.has(event.pointerId)) return;
      event.preventDefault();
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

      const tap = tapRef.current;
      if (tap) {
        const moved = Math.hypot(event.clientX - tap.x, event.clientY - tap.y);
        if (moved > ROSE_BADGE_TAP_TOLERANCE_PX) tap.moved = true;
      }

      const points = [...pointersRef.current.values()];

      if (points.length >= 2 && gesture.startDistance > 0) {
        // إصبعان: تكبير بالمسافة وتدوير بالزاوية، والمركز يبقى كما هو.
        const distance = pointerDistance(points[0], points[1]);
        const scale = computePinchedRoseScale({
          startScale: gesture.scale,
          startDistance: gesture.startDistance,
          nextDistance: distance,
        });
        const rotation = computeRotatedRoseDegrees({
          startRotation: gesture.rotation,
          startAngle: gesture.startAngle,
          nextAngle: angleBetweenPoints(points[0], points[1]),
        });
        const snappedRotation = snapRoseBadgeDegrees(rotation);
        const onStep = snappedRotation !== rotation;
        if (onStep && !rotationSnapRef.current) vibrate();
        rotationSnapRef.current = onStep;
        editor.update({ x: gesture.center.x, y: gesture.center.y, scale, rotation: snappedRotation });
        return;
      }

      if (points.length === 1) {
        const next = computeDraggedRosePercent({
          start: gesture.center,
          deltaX: points[0].x - gesture.point.x,
          deltaY: points[0].y - gesture.point.y,
          stageWidth: gesture.stage.width,
          stageHeight: gesture.stage.height,
          roseWidth: gesture.rose.width,
          roseHeight: gesture.rose.height,
        });
        applyDragged(
          { x: next.x, y: next.y, scale: gesture.scale, rotation: gesture.rotation },
          gesture.anchor,
        );
      }
    },
    [editing, editor, applyDragged],
  );

  /**
   * نهاية إصبع (رفع أو pointercancel): تُعاد المرساة كاملةً من الحالة الحالية
   * والإصبع المتبقي فلا تقفز الوردة، والنقرة بلا تحرّك تُبدّل إطار التحديد.
   */
  const handlePointerEnd = useCallback((event: ReactPointerEvent<HTMLSpanElement>) => {
    const gesture = gestureRef.current;
    if (gesture?.pressTimer) {
      window.clearTimeout(gesture.pressTimer);
      gesture.pressTimer = null;
    }
    const wasTracked = pointersRef.current.delete(event.pointerId);

    const tap = tapRef.current;
    if (editing && wasTracked && pointersRef.current.size === 0 && tap && !tap.moved) {
      setSelected((value) => !value);
      snapRef.current = false;
      rotationSnapRef.current = false;
    }
    if (pointersRef.current.size === 0) tapRef.current = null;

    if (!gesture) return;
    const remaining = [...pointersRef.current.values()];

    if (remaining.length > 0) {
      const current = editor.draft ?? {
        x: gesture.center.x,
        y: gesture.center.y,
        scale: gesture.scale,
        rotation: gesture.rotation,
      };
      const anchor = rebaseRoseGestureAfterPointerLift({ placement: current, remaining });
      if (anchor) {
        gesture.center = anchor.center;
        gesture.scale = anchor.scale;
        gesture.rotation = anchor.rotation;
        gesture.point = anchor.startPoint;
        gesture.startDistance = anchor.startDistance;
        gesture.startAngle =
          remaining.length >= 2 ? angleBetweenPoints(remaining[0], remaining[1]) : 0;
      }
      return;
    }

    // بقيت اليد فارغة: تُصفَّر مسافة التكبير استعداداً لإيماءة جديدة.
    gesture.startDistance = 0;
  }, [editor.draft]);

  /** مقبض الزاوية: تكبير وتدوير بإصبع واحد من مركز الوردة. */
  const handleGripStart = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const current = editor.draft ?? editor.placement;
      const rose = roseRef.current;
      if (!current || !rose) return;
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } catch {
        /* بلا التقاط: تبقى أحداث المؤشر على المقبض نفسه */
      }
      const rect = rose.getBoundingClientRect();
      const centerScreen = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      handleRef.current = {
        placement: current,
        centerScreen,
        startDistance: Math.max(
          1,
          pointerDistance(centerScreen, { x: event.clientX, y: event.clientY }),
        ),
        startAngle: angleBetweenPoints(centerScreen, { x: event.clientX, y: event.clientY }),
      };
      rotationSnapRef.current = false;
    },
    [editor.draft, editor.placement],
  );

  const handleGripMove = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const grip = handleRef.current;
      if (!grip) return;
      event.preventDefault();
      event.stopPropagation();
      const point = { x: event.clientX, y: event.clientY };
      const scale = computePinchedRoseScale({
        startScale: grip.placement.scale,
        startDistance: grip.startDistance,
        nextDistance: Math.max(1, pointerDistance(grip.centerScreen, point)),
      });
      const rotation = computeRotatedRoseDegrees({
        startRotation: grip.placement.rotation ?? DEFAULT_ROSE_BADGE_ROTATION,
        startAngle: grip.startAngle,
        nextAngle: angleBetweenPoints(grip.centerScreen, point),
      });
      const snappedRotation = snapRoseBadgeDegrees(rotation);
      const onStep = snappedRotation !== rotation;
      if (onStep && !rotationSnapRef.current) vibrate();
      rotationSnapRef.current = onStep;
      editor.update({
        x: grip.placement.x,
        y: grip.placement.y,
        scale,
        rotation: snappedRotation,
      });
    },
    [editor],
  );

  const handleGripEnd = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    handleRef.current = null;
    rotationSnapRef.current = false;
  }, []);

  /** إعادة الضبط: حجم 1 ودوران 0 مع الموضع الحالي، ثم حفظ خادمي. */
  const resetPlacement = useCallback(() => {
    const current = editor.draft ?? editor.placement;
    if (!current) return;
    editor.update({
      x: current.x,
      y: current.y,
      scale: DEFAULT_ROSE_BADGE_SCALE,
      rotation: DEFAULT_ROSE_BADGE_ROTATION,
    });
    editor.finish();
  }, [editor]);

  /** حذف الموضع: تعود الوردة بجانب الاسم بلا مساس بامتلاك الوسام. */
  const removePlacement = useCallback(() => {
    const current = editor.draft ?? editor.placement;
    const anchor = measureAnchor();
    if (!current || !anchor) return;
    editor.update({
      x: anchor.x,
      y: anchor.y,
      scale: DEFAULT_ROSE_BADGE_SCALE,
      rotation: DEFAULT_ROSE_BADGE_ROTATION,
    });
    editor.finish();
  }, [editor, measureAnchor]);

  if (!placement) return null;

  const rotation = placement.rotation ?? DEFAULT_ROSE_BADGE_ROTATION;
  const style = {
    left: `${placement.x}%`,
    top: `${placement.y}%`,
    '--aani-rose-scale': String(placement.scale),
    '--aani-rose-rotate': `${rotation}deg`,
    // الإطار والمقبض والأدوات لا تدور ولا تتكبّر مع الوردة: تُعاكَس القيمتان
    // فتبقى معتدلة وبحجم ثابت مهما دوّر صاحب الحساب الوردة أو كبّرها.
    '--aani-rose-rotate-inverse': `${-rotation}deg`,
    '--aani-rose-scale-inverse': String(1 / placement.scale),
  } as CSSProperties;

  return (
    <span
      ref={roseRef}
      className={`aani-profile-rose aani-profile-rose--layer${editing ? ' aani-profile-rose--editing' : ''}`}
      data-testid="profile-rose-badge"
      data-editing={editing ? 'true' : 'false'}
      data-selected={selected && editing ? 'true' : 'false'}
      data-rotation={(placement.rotation ?? DEFAULT_ROSE_BADGE_ROTATION).toFixed(1)}
      role={editing ? undefined : 'img'}
      aria-label="وسام الوردة"
      title={
        editor.canEdit
          ? 'اضغط مطوّلاً للتعديل، ثم اسحب أو كبّر بإصبعين أو دوّر من المقبض'
          : undefined
      }
      style={style}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    >
      <RoseBadgeArtwork />
      {editing && selected ? (
        <span className="aani-profile-rose__decor">
          <span className="aani-profile-rose__frame" aria-hidden="true" />
          <button
            type="button"
            className="aani-profile-rose__handle"
            data-testid="rose-badge-handle"
            aria-label="تكبير وتدوير الوردة"
            onPointerDown={handleGripStart}
            onPointerMove={handleGripMove}
            onPointerUp={handleGripEnd}
            onPointerCancel={handleGripEnd}
          />
          <span
            className="aani-profile-rose__tools"
            data-testid="rose-badge-tools"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="aani-profile-rose__tool aani-profile-rose__tool--danger"
              data-testid="rose-badge-remove"
              onClick={removePlacement}
            >
              حذف الموضع
            </button>
            <button
              type="button"
              className="aani-profile-rose__tool"
              data-testid="rose-badge-reset"
              onClick={resetPlacement}
            >
              إعادة ضبط
            </button>
          </span>
        </span>
      ) : null}
      {editing ? (
        <span className="sr-only">
          وضع تعديل الوردة: اسحب لتغيير الموضع، وبإصبعين للتكبير والتدوير، ومن المقبض
          لتكبير وتدوير دقيقين، وانقر الوردة لإظهار الإطار أو إخفائه، واضغط خارجها للحفظ.
        </span>
      ) : null}
    </span>
  );
}
