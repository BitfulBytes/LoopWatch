import { navigate, useLocationProperty } from "wouter/use-browser-location";
import { eventIdFromHash } from "./routes.ts";

const selectedEventId = () => eventIdFromHash(window.location.hash);

/** The event that the address names, or null. */
export function useSelectedEventId(): string | null {
  return useLocationProperty(selectedEventId);
}

/** Whether one of these events is selected. Only renders again when the answer changes. */
export function useIsSelected(events: readonly { id: string }[]): boolean {
  return useLocationProperty(() => {
    const selected = selectedEventId();
    return selected !== null && events.some(({ id }) => id === selected);
  });
}

export function clearSelectedEvent() {
  navigate(window.location.pathname + window.location.search);
}
