import { useSyncExternalStore } from "react";
import { navigate } from "wouter/use-browser-location";
import { eventIdFromHash } from "./routes.ts";

const selectedEventId = () => eventIdFromHash(window.location.hash);

/** What wouter reports a new address with. */
const ADDRESS_EVENTS = ["popstate", "pushState", "replaceState", "hashchange"];
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

/**
 * For `useSyncExternalStore`. Not wouter's own hook, which goes through all listeners to remove one. Every
 * row has a listener, so leaving a long session would take seconds.
 */
function subscribe(listener: () => void) {
  if (listeners.size === 0)
    for (const name of ADDRESS_EVENTS) window.addEventListener(name, notify);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    for (const name of ADDRESS_EVENTS) window.removeEventListener(name, notify);
  };
}

/** The event that the address names, or null. */
export function useSelectedEventId(): string | null {
  return useSyncExternalStore(subscribe, selectedEventId);
}

/** Whether one of these events is selected. Only renders again when the answer changes. */
export function useIsSelected(events: readonly { id: string }[]): boolean {
  return useSyncExternalStore(subscribe, () => {
    const selected = selectedEventId();
    return selected !== null && events.some(({ id }) => id === selected);
  });
}

export function clearSelectedEvent() {
  navigate(window.location.pathname + window.location.search);
}
