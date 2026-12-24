import type { StoredEvent } from "./event-store.ts";
import {
  type RepositorySessions,
  type SessionSummary,
  summarizeSession,
} from "./session-summary.ts";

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

/** Groups summaries by repository, the one with the newest session first. */
export function groupByRepository(sessions: Iterable<ListedSession>): RepositorySessions[] {
  const byRepository = new Map<string, SessionSummary[]>();
  for (const { path, summary } of sessions) {
    const summaries = byRepository.get(path) ?? [];
    summaries.push(summary);
    byRepository.set(path, summaries);
  }
  return [...byRepository]
    .map(([path, summaries]) => ({ path, sessions: summaries.sort(newestFirst) }))
    .sort((a, b) => newestFirst(a.sessions[0], b.sessions[0]));
}

/** Sessions without a known start go last. */
function newestFirst(a: SessionSummary | undefined, b: SessionSummary | undefined) {
  return (b?.startedAt ?? "").localeCompare(a?.startedAt ?? "");
}
