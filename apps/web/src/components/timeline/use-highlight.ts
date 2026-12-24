import { useSyncExternalStore } from "react";

/** The row that the pointer or focus is on, in the timeline or in the overview. */
let highlighted: string | null = null;
/** By row, so that a change only reaches the two rows it is about, however long the session is. */
const listeners = new Map<string, Set<() => void>>();

function highlight(rowId: string | null) {
  const previous = highlighted;
  if (rowId === previous) return;
  highlighted = rowId;
  for (const id of [previous, rowId]) {
    if (id !== null) for (const listener of listeners.get(id) ?? []) listener();
  }
}

/** Whether to highlight what belongs to this row, and the handlers for the element that stands for it. */
export function useHighlight(rowId: string) {
  const isHighlighted = useSyncExternalStore(
    (listener) => {
      const own = listeners.get(rowId) ?? new Set();
      listeners.set(rowId, own.add(listener));
      return () => {
        own.delete(listener);
        if (own.size === 0 && listeners.get(rowId) === own) listeners.delete(rowId);
      };
    },
    () => highlighted === rowId,
  );
  const start = () => highlight(rowId);
  const stop = () => {
    if (highlighted === rowId) highlight(null);
  };
  return {
    isHighlighted,
    handlers: { onMouseEnter: start, onMouseLeave: stop, onFocus: start, onBlur: stop },
  };
}
