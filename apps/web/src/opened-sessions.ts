import type { OpenedTranscripts } from "@loopwatch/claude-code-adapter/opening";
import type { OpenedSessions } from "@loopwatch/shared/opened-sessions";
import { createStore } from "./lib/create-store.ts";

interface Opened extends OpenedSessions {
  /** By session ID, only for sessions that miss something. Invented sessions leave it out. */
  missing?: OpenedTranscripts["missing"];
}

const NONE: Opened = { repositories: [], events: new Map() };

/** Only in memory, so a refresh clears it. Replaced on every change, never modified. */
const store = createStore(NONE);

/** The sessions that are open now. */
export const useOpenedSessions = store.use;

export const isSessionOpen = (id: string) => store.get().events.has(id);

/**
 * Replaces the sessions that are open. To add some, give the ones that are open as well: a new file can
 * change an earlier session, so `openFiles` maps all files again.
 */
export function openSessions(sessions: Opened) {
  store.set(sessions);
}

export function clearSessions() {
  openSessions(NONE);
}
