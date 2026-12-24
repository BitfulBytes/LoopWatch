import type { AgentEvent } from "@loopwatch/shared";

export interface SessionSummary {
  id: string;
  /** Sessions can always be resumed, so there is no "ended". */
  status: "active" | "idle";
  /** Null when no event says when it happened. */
  startedAt: string | null;
  durationMs: number | null;
  /** `unknown` unless there is a reliable signal. */
  outcome: "failed" | "interrupted" | "unknown";
  /** Such as the command that failed or, for an unknown outcome, what is known. */
  outcomeReason: string | null;
  /** Null when no prompt was captured. */
  firstPrompt: string | null;
  /** Refused and interrupted calls do not count. */
  failedSteps: number;
  /** Time spent waiting for the user. Null when no wait was recorded, which is not the same as 0. */
  waitingMs: number | null;
  /** The run strip, in time order. */
  segments: RunSegment[];
}

export interface RunSegment {
  /** Counted from the start of the session. */
  startMs: number;
  durationMs: number;
  kind: "step" | "failed" | "waited";
}

export interface RepositorySessions {
  /** Root of the repository. */
  path: string;
  /** Newest first. */
  sessions: SessionSummary[];
}

/**
 * Placeholder until LW-14 works these fields out from events. Only `id` and `startedAt` are real, the
 * rest are fixed values that say nothing about the session.
 */
export function summarizeSession(id: string, events: AgentEvent[]): SessionSummary {
  const times = events.flatMap((event) => event.occurredAt ?? []).sort();
  return {
    id,
    status: "idle",
    startedAt: times[0] ?? null,
    durationMs: null,
    outcome: "unknown",
    outcomeReason: null,
    firstPrompt: null,
    failedSteps: 0,
    waitingMs: null,
    segments: [],
  };
}
