import type { AgentEvent } from "@loopwatch/shared";
import {
  type RepositorySessions,
  type SessionSummary,
  summarizeSession,
} from "./session-summary.ts";

/** Summarizes sessions and groups them by repository, the one with the newest session first. */
export function groupByRepository(
  sessions: Iterable<{ id: string; events: AgentEvent[] }>,
): RepositorySessions[] {
  const byRepository = new Map<string, SessionSummary[]>();
  for (const { id, events } of sessions) {
    const path = events[0]?.repository.path;
    if (path === undefined) continue;
    const summaries = byRepository.get(path) ?? [];
    summaries.push(summarizeSession(id, events));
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
