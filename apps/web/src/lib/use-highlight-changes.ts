import { useLayoutEffect, useRef } from "react";
import { animate } from "./animate.ts";

/** When more elements than this change within the window, none of them animate. */
const MOST_CHANGES = 5;
const WINDOW_MS = 500;
const DURATION_MS = 200;

const TINT = "color-mix(in srgb, var(--color-primary) 16%, transparent)";
const CHANGED: Keyframe[] = [
  { backgroundColor: TINT },
  { backgroundColor: TINT, offset: 0.5 },
  // Without a last keyframe it ends in the element's own colour.
];
const ADDED: Keyframe[] = [
  { opacity: 0, backgroundColor: TINT },
  { opacity: 1, backgroundColor: TINT, offset: 0.5 },
];

/**
 * Shortly highlights elements that are new or changed, and fades in the new ones. Takes a version for each
 * element ID. Nothing happens for the first versions, for many changes at once, or for an element that only
 * appears because a filter changed.
 */
export function useHighlightChanges(versions: ReadonlyMap<string, string | number>) {
  const known = useRef(versions);
  const recent = useRef(new Map<string, { at: number; animation: Animation | null }>());

  // Before the first paint, so that a new element is not seen before it fades in.
  useLayoutEffect(() => {
    const before = known.current;
    known.current = versions;
    const now = performance.now();
    for (const [id, { at }] of recent.current) {
      if (now - at > WINDOW_MS) recent.current.delete(id);
    }

    for (const [id, version] of versions) {
      if (before.get(id) === version) continue;
      const running = recent.current.get(id);
      if (running) {
        // One tool call is several events, right after each other.
        running.at = now;
        continue;
      }
      const element = recent.current.size < MOST_CHANGES ? document.getElementById(id) : null;
      const animation = element && animate(element, before.has(id) ? CHANGED : ADDED, DURATION_MS);
      recent.current.set(id, { at: now, animation });
    }
    // Live events arrive one by one, so only now it is clear that there are many.
    if (recent.current.size > MOST_CHANGES) {
      for (const { animation } of recent.current.values()) animation?.cancel();
    }
  }, [versions]);
}
