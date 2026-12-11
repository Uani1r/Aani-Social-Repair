/**
 * وسام الوردة في رأس الملف الشخصي.
 *
 * العرض:
 *  - صورة الوردة بلا إطار ولا خلفية ولا بطاقة، على خلفية الملف نفسها، وبنسب
 *    أبعادها الأصلية (`object-fit: contain`) فلا تُشوَّه ولا تُقصّ.
 *  - الموضع الافتراضي داخل تدفّق سطر الاسم: الاسم ← شارة التوثيق ← الوردة
 *    (`ProfileRoseBadgeInline`)، فلا تتأثر تخطيطات الرأس ولا شارة التوثيق.
 *  - بعد حفظ موضع من صاحب الحساب تُعرض طبقة مطلقة داخل مساحة الرأس
 *    (`ProfileRoseBadgeLayer`) بإحداثيات نسبية محفوظة، فتظهر لكل زائر بالحالة
 *    والموضع المقروءين من الخادم.
 *
 * التعديل التفاعلي لصاحب الحساب وحده:
 *  - ضغط مطوّل (500 ملم) على الوردة → وضع تعديل بتحديد بصري خفيف حولها فقط،
 *    بلا صفحة ولا نافذة تعديل، ولا يدخل الوضع بنقرة عادية.
 *  - سحب بإحداثيات Pointer (تعمل على اللمس والماوس) داخل حدود مساحة الرأس.
 *  - إيماءة إصبعين للتكبير/التصغير بمعامل واحد يحفظ تناسب الصورة.
 *  - ضغط خارج الوردة (أو Escape) ينهي الوضع ويحفظ؛ ولا يُعلن الحفظ قبل
 *    تأكيد الخادم، وعند الفشل تعود القيم السابقة مع رسالة من الصفحة.
 *  - لا تُلتقط إيماءات التمرير أو أزرار الرأس: `touch-action` يبقى طبيعياً
 *    إلا داخل الوردة أثناء التعديل وحده.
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
  ROSE_BADGE_SRC,
  clampRoseBadgePlacement,
  computeDraggedRosePercent,
  computePinchedRoseScale,
  isSameRoseBadgePlacement,
  pointerDistance,
  rebaseRoseGestureAfterPointerLift,
  rosePercentFromRects,
  type RoseBadgePlacement,
} from '@/lib/roseBadge';

/** مدة الضغط المطوّل قبل دخول وضع التعديل. */
export const ROSE_BADGE_LONG_PRESS_MS = 500;

/** حركة الإصبع التي تُلغي الضغط المطوّل (فيُترك التمرير الطبيعي كما هو). */
export const ROSE_BADGE_LONG_PRESS_TOLERANCE_PX = 10;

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
 * حالة التعديل والمسودة.
 *
 * الحفظ لا يُعلن نجاحاً بنفسه: `onSave` يعيد true فقط بعد تأكيد الخادم، وعند
 * false تعود المسودة إلى الموضع السابق فلا تبقى قيمة لم تُحفظ على الشاشة.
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

  // قيمة الخادم هي المرجع: أي تغيير فيها (بعد الحفظ أو بعد إعادة التحميل)
  // يُطبَّق على المسودة طالما لم يكن هناك تعديل جارٍ.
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

    // بلا تغيير فعلي: يخرج الوضع بلا طلب للخادم.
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

function RoseBadgeArtwork() {
  return (
    <img
      src={ROSE_BADGE_SRC}
      alt=""
      className="aani-profile-rose__image"
      draggable={false}
      onContextMenu={event => event.preventDefault()}
      onDragStart={event => event.preventDefault()}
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

/**
 * الوردة في مساحة رأس الملف بإحداثيات نسبية محفوظة (أو أثناء التعديل).
 * تُعرض لكل زائر؛ التعديل يبدأ من الوردة الافتراضية أو من ضغط مطوّل هنا.
 */
export function ProfileRoseBadgeLayer({ editor, stageRef }: EditorProps) {
  const roseRef = useRef<HTMLSpanElement | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{
    center: { x: number; y: number };
    scale: number;
    point: { x: number; y: number };
    startDistance: number;
    stage: { width: number; height: number };
    rose: { width: number; height: number };
    pressTimer: number | null;
  } | null>(null);

  const placement = editor.editing ? editor.draft : editor.placement;
  const editing = editor.editing;

  // الحفظ بالضغط خارج الوردة (أو Escape) بعد انتهاء التعديل.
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

  const snapshot = useCallback((): void => {
    const rose = roseRef.current;
    const stage = stageRef.current;
    const center = editor.draft ?? editor.placement ?? { x: 50, y: 50, scale: 1 };
    if (!rose || !stage) {
      gestureRef.current = null;
      return;
    }
    const roseRect = rose.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    gestureRef.current = {
      center: { x: center.x, y: center.y },
      scale: center.scale,
      point: { x: 0, y: 0 },
      startDistance: 0,
      stage: { width: stageRect.width, height: stageRect.height },
      rose: { width: roseRect.width, height: roseRect.height },
      pressTimer: null,
    };
  }, [editor, stageRef]);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLSpanElement>) => {
      if (!editing) {
        // زائر أو صاحب حساب لا يعدّل الآن: الضغط المطوّل وحده يبدأ التعديل،
        // والنقرة العادية لا تفعل شيئاً.
        if (!editor.canEdit) return;
        const isPrimary = event.button === undefined || event.button === 0;
        if (!isPrimary) return;
        const startX = event.clientX;
        const startY = event.clientY;
        const timer = window.setTimeout(() => {
          if (gestureRef.current) gestureRef.current.pressTimer = null;
          const saved = editor.placement;
          const roseRect = roseRef.current?.getBoundingClientRect() ?? null;
          const stageRect = stageRef.current?.getBoundingClientRect() ?? null;
          const seed = saved ?? rosePercentFromRects(roseRect, stageRect);
          if (!seed) return;
          editor.begin(seed);
        }, ROSE_BADGE_LONG_PRESS_MS);
        gestureRef.current = {
          center: editor.placement ?? { x: 50, y: 50, scale: 1 },
          scale: editor.placement?.scale ?? 1,
          point: { x: startX, y: startY },
          startDistance: 0,
          stage: { width: 0, height: 0 },
          rose: { width: 0, height: 0 },
          pressTimer: timer,
        };
        return;
      }

      // وضع التعديل: تُلتقط الإيماءة على الوردة وحدها.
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

      const points = [...pointersRef.current.values()];
      snapshot();
      const gesture = gestureRef.current;
      if (!gesture) return;
      if (points.length >= 2) {
        // تبدأ إيماءة الإصبعين من الحالة الحالية، ونقطة إصبع صحيحة من البداية
        // حتى لو رُفع أحد الإصبعين قبل أي تحريك.
        gesture.point = points[0];
        gesture.startDistance = pointerDistance(points[0], points[1]);
        gesture.center = editor.draft ?? gesture.center;
        gesture.scale = editor.draft?.scale ?? gesture.scale;
      } else {
        gesture.point = points[0];
        gesture.center = editor.draft ?? gesture.center;
        gesture.scale = editor.draft?.scale ?? gesture.scale;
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
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const points = [...pointersRef.current.values()];

      if (points.length >= 2 && gesture.startDistance > 0) {
        const distance = pointerDistance(points[0], points[1]);
        const scale = computePinchedRoseScale({
          startScale: gesture.scale,
          startDistance: gesture.startDistance,
          nextDistance: distance,
        });
        editor.update({ x: gesture.center.x, y: gesture.center.y, scale });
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
        editor.update({ x: next.x, y: next.y, scale: gesture.scale });
      }
    },
    [editing, editor],
  );

  /**
   * نهاية إصبع (رفع أو pointercancel).
   *
   * عند رفع إصبع من إيماءة إصبعين تُعاد المرساة كاملةً من الحالة الحالية
   * وموضع الإصبع المتبقي، فيكمل الإصبع المتبقي سحباً من موضعه بلا قفزة.
   * المسار نفسه يخدم pointercancel، فالانتقال لا يعتمد على نوع النهاية.
   */
  const handlePointerEnd = useCallback((event: ReactPointerEvent<HTMLSpanElement>) => {
    const gesture = gestureRef.current;
    if (gesture?.pressTimer) {
      window.clearTimeout(gesture.pressTimer);
      gesture.pressTimer = null;
    }
    pointersRef.current.delete(event.pointerId);

    if (!gesture) return;
    const remaining = [...pointersRef.current.values()];

    if (remaining.length > 0) {
      const placement = editor.draft ?? {
        x: gesture.center.x,
        y: gesture.center.y,
        scale: gesture.scale,
      };
      const anchor = rebaseRoseGestureAfterPointerLift({ placement, remaining });
      if (anchor) {
        gesture.center = anchor.center;
        gesture.scale = anchor.scale;
        gesture.point = anchor.startPoint;
        gesture.startDistance = anchor.startDistance;
      }
      return;
    }

    // بقيت اليد فارغة: تُصفَّر مسافة التكبير استعداداً لإيماءة جديدة.
    gesture.startDistance = 0;
  }, [editor.draft]);

  if (!placement) return null;

  const style = {
    left: `${placement.x}%`,
    top: `${placement.y}%`,
    '--aani-rose-scale': String(placement.scale),
  } as CSSProperties;

  return (
    <span
      ref={roseRef}
      className={`aani-profile-rose aani-profile-rose--layer${editing ? ' aani-profile-rose--editing' : ''}`}
      data-testid="profile-rose-badge"
      data-editing={editing ? 'true' : 'false'}
      role="img"
      aria-label="وسام الوردة"
      title={editor.canEdit ? 'اسحب الوردة لتغيير موضعها، وبإصبعين للتكبير والتصغير' : undefined}
      style={style}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    >
      <RoseBadgeArtwork />
      {editing ? (
        <span className="sr-only">
          وضع تعديل الوردة: اسحب لتغيير الموضع، وبإصبعين للتكبير أو التصغير، واضغط خارج
          الوردة للحفظ.
        </span>
      ) : null}
    </span>
  );
}
