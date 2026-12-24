import type { StoredEvent } from "./event-store.ts";
import { type SessionSummary, summarizeSession } from "./session-summary.ts";

export interface ListedSession {
  /** Root of the session's repository. */
  path: string;
  summary: SessionSummary;
}

/** Summarizes one session. Null when it has no events. */
export function toListed(id: string, stored: StoredEvent[]): ListedSession | null {
  const events = stored.map(({ event }) => event);
  const path = events[0]?.repository.path;
  return path === undefined ? null : { path, summary: summarizeSession(id, events) };
}
