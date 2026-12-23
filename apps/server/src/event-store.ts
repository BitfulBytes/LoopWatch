import type { AgentEvent } from "@loopwatch/shared";
import type { RepositorySessions } from "./session-summary.ts";

export interface StoredEvent {
  /** Arrival order, never reused. Clients continue from the last one they saw. */
  position: number;
  event: AgentEvent;
}

/** `rebuilt` means the session's events were replaced, so every position seen before is stale. */
export type SessionChange = "appended" | "rebuilt";

/** What the routes need from storage. */
export interface EventStore {
  /** Ignores events whose ID is already stored. */
  append(events: AgentEvent[]): { stored: number; duplicates: number };
  /** Repository with the newest session first. */
  listSessions(): RepositorySessions[];
  hasSession(sessionId: string): boolean;
  /** Events with a position above `after`, in position order. */
  readEvents(sessionId: string, after: number, limit: number): StoredEvent[];
  /** Calls `onChange` after each change to the session, until the returned function is called. */
  subscribe(sessionId: string, onChange: (change: SessionChange) => void): () => void;
}
