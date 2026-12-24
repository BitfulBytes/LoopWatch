import { type MouseEvent, type PointerEvent, type RefObject, useRef, useState } from "react";
import { changePeriod, lengthOf, type Period, type PeriodPart, periodBetween } from "./period.ts";

/** A smaller movement is a click. */
const MIN_DRAG_PX = 5;

interface Drag {
  startX: number;
  track: DOMRect;
  /** The time that the track covers. */
  scale: Period;
  /** Null draws a new period. */
  part: PeriodPart | null;
  moved: boolean;
}

export interface PeriodDrag {
  /** The period as it would be if the pointer or key were released now. Null when nothing changes. */
  draft: Period | null;
  /** For keys. Only the overview follows a draft, so that holding a key is fast in a long session. */
  setDraft: (draft: Period) => void;
  /** Selects the draft, if there is one. */
  commit: () => void;
  cancel: () => void;
  /**
   * Handlers for an element that a drag can start in. An element inside it with `data-part` changes that
   * part of the selection, and anywhere else a new period starts.
   */
  handlers: (track: RefObject<HTMLElement | null>, scale: Period) => DragHandlers;
}

interface DragHandlers {
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onClickCapture: (event: MouseEvent) => void;
  onDragStart: (event: MouseEvent) => void;
}

/** Selects a period of the session with the pointer or keys. */
export function usePeriodDrag(
  session: Period,
  selection: Period | null,
  onSelect: (period: Period) => void,
): PeriodDrag {
  const drag = useRef<Drag | null>(null);
  const hasDragged = useRef(false);
  const [draft, showDraft] = useState<Period | null>(null);
  /** The same, because the pointer can be released before its last move is drawn. */
  const latestDraft = useRef<Period | null>(null);

  function setDraft(next: Period | null) {
    latestDraft.current = next;
    showDraft(next);
  }

  function cancel() {
    drag.current = null;
    setDraft(null);
  }

  function commit() {
    const selected = latestDraft.current;
    // Pressing a handle takes the focus from another one, which must not end the drag that starts.
    if (selected === null) return;
    cancel();
    onSelect(selected);
  }

  function periodAt(x: number, { startX, track, scale, part }: Drag): Period {
    const msPerPx = lengthOf(scale) / track.width;
    if (part !== null) {
      return changePeriod(selection ?? session, part, (x - startX) * msPerPx, session);
    }
    const timeAt = (x: number) => scale.from + (x - track.left) * msPerPx;
    // Within the scale, so that a drag past the edge ends at what is on the screen.
    return periodBetween(timeAt(clampX(startX, track)), timeAt(clampX(x, track)), session);
  }

  return {
    draft,
    setDraft,
    commit,
    cancel,
    handlers: (track, scale) => ({
      onPointerDown(event) {
        hasDragged.current = false;
        if (event.button !== 0 || !event.isPrimary || !track.current) return;
        drag.current = {
          startX: event.clientX,
          track: track.current.getBoundingClientRect(),
          scale,
          part: partAt(event.target),
          moved: false,
        };
      },
      onPointerMove(event) {
        const current = drag.current;
        if (current === null) return;
        // It was released elsewhere, before the pointer was captured.
        if (event.buttons === 0) return cancel();
        if (!current.moved) {
          if (Math.abs(event.clientX - current.startX) < MIN_DRAG_PX) return;
          current.moved = true;
          hasDragged.current = true;
          // Not earlier, because a captured click no longer reaches the segment.
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        setDraft(periodAt(event.clientX, current));
      },
      onPointerUp() {
        drag.current = null;
        commit();
      },
      onPointerCancel: cancel,
      onClickCapture(event) {
        // The end of a drag is not a click on what is below it. Enter on a link has no `detail`.
        if (!hasDragged.current || event.detail === 0) return;
        event.preventDefault();
        event.stopPropagation();
      },
      // Otherwise the browser drags the link of a segment.
      onDragStart: (event) => event.preventDefault(),
    }),
  };
}

function partAt(target: EventTarget): PeriodPart | null {
  const element = target instanceof Element ? target.closest<HTMLElement>("[data-part]") : null;
  return (element?.dataset.part as PeriodPart | undefined) ?? null;
}

function clampX(x: number, track: DOMRect): number {
  return Math.min(Math.max(x, track.left), track.right);
}
