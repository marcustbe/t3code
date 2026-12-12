import { type PointerEvent, useState } from "react";

import { shieldEmbeddedContent } from "../browser/guestPointerShield";
import { snapWidth } from "../lib/resizeSnap";

export interface ResizeBounds {
  readonly min: number;
  readonly max: number;
}

interface ResizeSession {
  width: number;
  edge: "left" | "right";
  /** The first `resize` argument is clamped; the second retains pointer intent. */
  bounds: ResizeBounds;
  /** Widths the edge clicks onto when dragged near them (where it is usually left). */
  snapPoints?: readonly number[];
  resize: (width: number, rawWidth: number) => number;
  cancelOnInterrupt?: boolean;
  finish: (width: number, moved: boolean) => void;
  cleanup?: (committed: boolean) => void;
}

function clampToBounds(width: number, bounds: ResizeBounds): number {
  return Math.max(bounds.min, Math.min(bounds.max, width));
}

interface ActiveDrag<T extends HTMLElement> {
  session: ResizeSession;
  target: T;
  pointerId: number;
  startX: number;
  pendingX: number;
  width: number;
  moved: boolean;
  frame: number | null;
  onBlur: () => void;
  onWindowPointer: (event: globalThis.PointerEvent) => void;
  releaseShield: () => void;
}

function createResizeDrag<T extends HTMLElement>() {
  let drag: ActiveDrag<T> | null = null;

  const flush = () => {
    const active = drag;
    if (!active) return;
    const delta = (active.pendingX - active.startX) * (active.session.edge === "left" ? -1 : 1);
    if (Math.abs(delta) > 2) active.moved = true;
    const { bounds, snapPoints = [] } = active.session;
    const inBounds = snapPoints.filter((point) => point >= bounds.min && point <= bounds.max);
    const rawWidth = active.session.width + delta;
    active.width = active.session.resize(
      snapWidth(clampToBounds(rawWidth, bounds), inBounds),
      rawWidth,
    );
  };

  const finish = (commit: boolean) => {
    const active = drag;
    if (!active) return;
    if (active.frame !== null) cancelAnimationFrame(active.frame);
    // The handle's own window: a thread pop-out is another one.
    const doc = active.target.ownerDocument;
    const view = doc.defaultView;
    view?.removeEventListener("blur", active.onBlur);
    view?.removeEventListener("pointermove", active.onWindowPointer, true);
    view?.removeEventListener("pointerup", active.onWindowPointer, true);
    view?.removeEventListener("pointercancel", active.onWindowPointer, true);
    active.releaseShield();
    if (commit) flush();
    // Release can synchronously dispatch lostpointercapture.
    drag = null;
    try {
      if (active.target.hasPointerCapture(active.pointerId)) {
        active.target.releasePointerCapture(active.pointerId);
      }
    } catch {}
    doc.body.style.removeProperty("cursor");
    doc.body.style.removeProperty("user-select");
    active.session.cleanup?.(commit);
    if (commit) active.session.finish(active.width, active.moved);
  };

  const end = (event: PointerEvent<T>, usePosition: boolean) => {
    const active = drag;
    if (!active || active.pointerId !== event.pointerId) return;
    event.preventDefault();
    if (usePosition) active.pendingX = event.clientX;
    finish(usePosition || !active.session.cancelOnInterrupt);
  };

  return {
    ref: (node: T | null) => (node === null ? undefined : () => finish(false)),
    cancel: () => finish(false),
    refresh(bounds?: ResizeBounds) {
      if (!drag) return;
      if (bounds) drag.session.bounds = bounds;
      flush();
    },
    begin(event: PointerEvent<T>, start: (event: PointerEvent<T>) => ResizeSession | null) {
      if (event.button !== 0) return;
      // A drag that never saw its release must not block the next one.
      if (drag) finish(true);
      const session = start(event);
      if (!session) return;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        session.cleanup?.(false);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      // Leaving the window mid-drag commits where the pointer was, unless the session cancels.
      const onBlur = () => finish(!session.cancelOnInterrupt);
      const pointerId = event.pointerId;
      // Backstop when capture is lost silently: any release, or a move with no button held, ends it.
      const onWindowPointer = (windowEvent: globalThis.PointerEvent) => {
        if (windowEvent.pointerId !== pointerId) return;
        if (windowEvent.type === "pointermove" && (windowEvent.buttons & 1) !== 0) return;
        if (windowEvent.type !== "pointercancel" && drag) drag.pendingX = windowEvent.clientX;
        finish(windowEvent.type !== "pointercancel");
      };
      // The handle's own window: a thread pop-out is another one.
      const doc = event.currentTarget.ownerDocument;
      const view = doc.defaultView;
      view?.addEventListener("blur", onBlur);
      view?.addEventListener("pointermove", onWindowPointer, true);
      view?.addEventListener("pointerup", onWindowPointer, true);
      view?.addEventListener("pointercancel", onWindowPointer, true);
      drag = {
        session,
        target: event.currentTarget,
        pointerId: event.pointerId,
        startX: event.clientX,
        pendingX: event.clientX,
        width: session.width,
        moved: false,
        frame: null,
        onBlur,
        onWindowPointer,
        releaseShield: shieldEmbeddedContent(),
      };
      doc.body.style.cursor = "col-resize";
      doc.body.style.userSelect = "none";
    },
    onPointerMove(event: PointerEvent<T>) {
      const active = drag;
      if (!active || active.pointerId !== event.pointerId) return;
      event.preventDefault();
      active.pendingX = event.clientX;
      if (Math.abs(event.clientX - active.startX) > 2) active.moved = true;
      if (active.frame !== null) return;
      active.frame = requestAnimationFrame(() => {
        active.frame = null;
        flush();
      });
    },
    onPointerUp: (event: PointerEvent<T>) => end(event, true),
    onPointerCancel: (event: PointerEvent<T>) => end(event, false),
    onLostPointerCapture: (event: PointerEvent<T>) => end(event, false),
  };
}

/**
 * A pointer drag that resizes along one edge. The session `start` returns owns
 * everything the drag needs, so options read at pointer-down hold for the whole
 * drag. Attach `ref` to the handle so unmounting it abandons the drag.
 */
export function useResizeDrag<T extends HTMLElement>(
  start: (event: PointerEvent<T>) => ResizeSession | null,
) {
  // Created once: `ref` must keep its identity, or a re-render mid-drag would run its cleanup.
  const [drag] = useState(createResizeDrag<T>);
  const { begin, ...rest } = drag;
  return { ...rest, onPointerDown: (event: PointerEvent<T>) => begin(event, start) };
}
