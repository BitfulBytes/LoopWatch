import type { AgentEvent } from "@loopwatch/shared";
import type { StoredEvent } from "./event-store.ts";
import type { RepositorySessions } from "./session-summary.ts";

/** What the routes need from storage. */
export interface SessionStore {
  /** Ignores events whose ID is already stored. */
  append(events: AgentEvent[]): { stored: number; duplicates: number };
  /** Repository with the newest session first. */
  listSessions(): RepositorySessions[];
  hasSession(sessionId: string): boolean;
  /** Events with a position above `after`, in position order. */
  readEvents(sessionId: string, after: number, limit: number): StoredEvent[];
  /** Calls `onChange` after events are added to the session, until the returned function is called. */
  subscribe(sessionId: string, onChange: () => void): () => void;
}
