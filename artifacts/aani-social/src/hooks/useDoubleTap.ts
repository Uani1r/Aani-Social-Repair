import { useCallback, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

type ActiveTap = {
  pointerId: number;
  x: number;
  y: number;
  moved: boolean;
};

type PreviousTap = {
  x: number;
  y: number;
  time: number;
};

const DOUBLE_TAP_MS = 330;
const MOVE_THRESHOLD_PX = 22;
const DOUBLE_TAP_DISTANCE_PX = 48;

export function useDoubleTap(
  onDoubleTap: () => void,
  enabled = true,
) {
  const activeRef = useRef<ActiveTap | null>(null);
  const previousRef = useRef<PreviousTap | null>(null);
  const callbackRef = useRef(onDoubleTap);
  callbackRef.current = onDoubleTap;

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!enabled) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest('[data-aani-like-surface]')) return;
      if (
        target.closest(
          'button, a, input, textarea, select, [role="slider"]',
        )
      )
        return;
      activeRef.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        moved: false,
      };
    },
    [enabled],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const active = activeRef.current;
      if (!active || active.pointerId !== event.pointerId) return;
      if (
        Math.hypot(
          event.clientX - active.x,
          event.clientY - active.y,
        ) > MOVE_THRESHOLD_PX
      ) {
        active.moved = true;
      }
    },
    [],
  );

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const active = activeRef.current;
      activeRef.current = null;
      if (
        !active ||
        active.pointerId !== event.pointerId ||
        active.moved
      )
        return;
      const now = Date.now();
      const previous = previousRef.current;
      if (
        previous &&
        now - previous.time <= DOUBLE_TAP_MS &&
        Math.hypot(
          active.x - previous.x,
          active.y - previous.y,
        ) <= DOUBLE_TAP_DISTANCE_PX
      ) {
        previousRef.current = null;
        callbackRef.current();
        return;
      }
      previousRef.current = {
        x: active.x,
        y: active.y,
        time: now,
      };
    },
    [],
  );

  const onPointerCancel = useCallback((_event?: ReactPointerEvent<HTMLElement>) => {
    activeRef.current = null;
    previousRef.current = null;
  }, []);

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  };
}
