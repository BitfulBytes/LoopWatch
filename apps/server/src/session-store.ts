import type { ListedSession } from "@loopwatch/shared/listed-session";
import type { RepositorySessions } from "@loopwatch/shared/session-summary";
import type { QuarantinedEvent, StoredEvent } from "./event-store.ts";

export interface AppendSummary {
  stored: number;
  duplicates: number;
  /** The events that were invalid, and why. Sending them again changes nothing. */
  quarantined: QuarantinedEvent[];
}

/** What the routes need from storage. */
export interface SessionStore {
  /** Validates each event. Ignores those whose ID is already stored. */
  append(events: unknown[]): AppendSummary;
  /** Repository with the newest session first. */
  listSessions(): RepositorySessions[];
  /** One session as it is in the list. Null when it has no events. */
  listedSession(sessionId: string): ListedSession | null;
  hasSession(sessionId: string): boolean;
  /** Events with a position above `after`, in position order. */
  readEvents(sessionId: string, after: number, limit: number): StoredEvent[];
  /** Calls `onChange` after events are added to the session, until the returned function is called. */
  subscribe(sessionId: string, onChange: () => void): () => void;
  /** The same for every session, also one that is new. */
  subscribeAll(onChange: (sessionId: string) => void): () => void;
}
