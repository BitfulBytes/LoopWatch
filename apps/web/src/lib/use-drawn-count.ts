import { useEffect, useState } from "react";

/** More than fits on a screen, and few enough to draw in a moment. */
const PART = 500;

/**
 * How much of a long list to draw now. A new list starts with one part, and each next part waits until
 * the browser has shown the one before, so that the page can be used while a very long list is drawn.
 * `atLeast` is drawn at once.
 */
export function useDrawnCount(list: unknown, length: number, atLeast = 0): number {
  const [state, setState] = useState({ list, count: PART });
  const isNew = state.list !== list;
  if (isNew) setState({ list, count: PART });
  const count = Math.max(isNew ? PART : state.count, atLeast);
  const isDone = count >= length;

  useEffect(() => {
    if (isDone) return;
    // Not `requestAnimationFrame`, which waits while the tab is hidden.
    const timer = setTimeout(() => setState({ list, count: count + PART }));
    return () => clearTimeout(timer);
  }, [list, count, isDone]);

  return count;
}
