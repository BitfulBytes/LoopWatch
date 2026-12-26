import type { AgentEvent } from "./event.ts";
import { type SessionSummary, summarizeSession } from "./session-summary.ts";

export interface ListedSession {
  /** Root of the session's repository. */
  path: string;
  summary: SessionSummary;
}

/** Summarizes one session. Null when it has no events. */
export function toListed(id: string, events: readonly AgentEvent[]): ListedSession | null {
  const path = events[0]?.repository.path;
  return path === undefined ? null : { path, summary: summarizeSession(id, events) };
}
