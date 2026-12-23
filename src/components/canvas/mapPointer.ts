import { useEffect, useRef, type PointerEvent, type PointerEventHandler } from 'react';
import type { Point2D } from '../../types';

type Box = Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>;
type Surface = HTMLDivElement | SVGSVGElement;
type PointAt = (x: number, y: number) => Point2D | null;

export function surfacePoint(box: Box, clientX: number, clientY: number, space: number): Point2D | null {
  if (!(box.width > 0 && box.height > 0 && space > 0) ||
      ![box.left, box.top, box.width, box.height, clientX, clientY, space].every(Number.isFinite)) return null;
  const x = (clientX - box.left) / box.width;
  const y = (clientY - box.top) / box.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x: Math.round(x * space), y: Math.round(y * space) };
}

export function tacticalDpr(native: number, handheld: boolean) {
  return Math.min(handheld ? 2 : Infinity, Number.isFinite(native) && native > 0 ? native : 1);
}

export function tacticalCanvasSize(width:number,height:number,native:number,_handheld:boolean) {
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)return;
  const w=Math.round(width),h=Math.round(height);
  // Match the panel's native density, bounded by the existing safe WebView
  // texture dimensions and total pixel budget (including large desktops).
  const dpr=Math.min(tacticalDpr(native,false),2048/Math.max(w,h),Math.sqrt(2_400_000/(w*h)));
  return {width:w,height:h,dpr};
}

export function isHandheldTactics() {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse), (max-width: 47.99rem)').matches;
}

// Keep only the latest sample until paint. Ignore movements smaller than
// two CSS pixels, not two device pixels; DPR 3 must not triple the work.
export function mapPreview(
  publish: (x: number, y: number) => void,
  request = requestAnimationFrame,
  cancel = cancelAnimationFrame,
) {
  let raf: number | null = null;
  let x = 0, y = 0, prevX = NaN, prevY = NaN;
  return {
    queue(nextX: number, nextY: number) {
      if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) return;
      x = nextX; y = nextY;
      if (raf !== null) return;
      raf = request(() => {
        raf = null;
        if (Math.hypot(x - prevX, y - prevY) < 2) return;
        prevX = x; prevY = y;
        publish(x, y);
      });
    },
    stop() {
      if (raf !== null) cancel(raf);
      raf = null;
    },
  };
}

interface Options {
  scope: string;
  project: (rect: Box) => PointAt;
  preview?: (point: Point2D | null) => void;
  commit: (end: Point2D, start: Point2D, moved: boolean, startTarget: EventTarget | null) => void;
}
interface Drag<T> {
  id: number;
  owner: T;
  start: Point2D;
  target: EventTarget | null;
  x: number;
  y: number;
  moved: boolean;
  point: PointAt;
  retire: () => void;
  motion?: ReturnType<typeof mapPreview>;
}

export function useMapPointer<T extends Surface>({ scope, project, preview, commit }: Options): {
  onPointerDown: PointerEventHandler<T>; onPointerMove: PointerEventHandler<T>; onPointerUp: PointerEventHandler<T>;
  onPointerCancel: PointerEventHandler<T>; onLostPointerCapture: PointerEventHandler<T>;
} {
  const active = useRef<Drag<T> | null>(null);
  function release() {
    const drag = active.current;
    active.current = null;
    drag?.retire();
  }
  // Switching seats/tools/map, or closing mid-drag, must cancel (never commit).
  useEffect(() => () => release(), [scope]);
  function owns(event: PointerEvent<T>) {
    return active.current?.id === event.pointerId ? active.current : null;
  }
  const cancelPointer = (event: PointerEvent<T>) => {
    if (owns(event)) release();
  };
  return {
    onPointerDown(event) {
      if (active.current || !event.isPrimary || event.button !== 0) return;
      const owner = event.currentTarget, id = event.pointerId;
      const point = project(owner.getBoundingClientRect());
      const start = point(event.clientX, event.clientY);
      if (!start) return;
      try { owner.setPointerCapture(id); } catch { return; }
      // Route/stand edits use PointerEvents only. Suppress synthetic mouse
      // events after a handled touch without disabling ordinary page scroll.
      if (event.pointerType === 'touch') event.preventDefault();
      const motion = preview && mapPreview((x, y) => preview(point(x, y)));
      active.current = {
        id, owner, start, target: event.target, x: event.clientX, y: event.clientY, moved: false, point, motion,
        retire() {
          motion?.stop();
          preview?.(null);
          if (owner.hasPointerCapture(id)) owner.releasePointerCapture(id);
        },
      };
    },
    onPointerMove(event) {
      const drag = owns(event);
      if (!drag) return;
      drag.moved ||= Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 4;
      if (drag.moved) drag.motion?.queue(event.clientX, event.clientY);
    },
    onPointerUp(event) {
      const drag = owns(event);
      if (!drag) return;
      const end = drag.point(event.clientX, event.clientY);
      const moved = drag.moved || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 4;
      release();
      if (end) commit(end, drag.start, moved, drag.target);
    },
    onPointerCancel: cancelPointer,
    onLostPointerCapture: cancelPointer,
  };
}
