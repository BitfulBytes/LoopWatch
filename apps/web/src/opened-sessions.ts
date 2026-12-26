import type { OpenedSessions } from "@loopwatch/shared/opened-sessions";
import { useSyncExternalStore } from "react";

const NONE: OpenedSessions = { repositories: [], events: new Map() };

/** Only in memory, so a refresh clears it. Replaced on every change, never modified. */
let opened = NONE;
const listeners = new Set<() => void>();

/** The sessions that are open now. */
export function useOpenedSessions(): OpenedSessions {
  return useSyncExternalStore(subscribe, () => opened);
}

/**
 * Replaces the sessions that are open. To add some, give the ones that are open as well: a new file can
 * change an earlier session, so `openTranscripts` maps all files again.
 */
export function openSessions(sessions: OpenedSessions) {
  opened = sessions;
  for (const listener of listeners) listener();
}

export function clearSessions() {
  openSessions(NONE);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
