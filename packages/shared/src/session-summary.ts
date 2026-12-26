import { collectCalls } from "./calls.ts";
import type { AgentEvent } from "./event.ts";
import { buildRunStrip, type RunSegment } from "./run-strip.ts";
import { findOutcome, type SessionOutcome } from "./session-outcome.ts";
import { sessionTitle } from "./session-title.ts";
import { ownWork, toTimeline } from "./timeline.ts";

export interface SessionSummary {
  id: string;
  /** Null when no event says when it happened. */
  startedAt: string | null;
  /** From the first event to the last, including the time between turns. */
  durationMs: number | null;
  outcome: SessionOutcome["outcome"];
  outcomeReason: SessionOutcome["outcomeReason"];
  outcomeDetail: SessionOutcome["outcomeDetail"];
  /** One short line, from `sessionTitle`. Null when nothing names it. */
  title: string | null;
  /** Refused and interrupted calls do not count. */
  failedSteps: number;
  /** Time spent waiting for the user. Null when no wait was recorded, which is not the same as 0. */
  waitingMs: number | null;
  /** The run strip, in time order. */
  segments: RunSegment[];
}

export interface RepositorySessions {
  /** Root of the repository. */
  path: string;
  /** Newest first. */
  sessions: SessionSummary[];
}

/**
 * Works out a session's summary from its events alone, in any order, so it can always be rebuilt.
 *
 * What a fork repeats from its parent is left out, or the parent's time and failures would count
 * twice. A fork that has nothing of its own yet is summarized from what it repeats.
 */
export function summarizeSession(id: string, events: readonly AgentEvent[]): SessionSummary {
  const timeline = toTimeline(ownWork(events));
  const calls = collectCalls(timeline);

  const startedAt = timeline.find(({ at }) => at !== null)?.at ?? null;
  const endedAt = timeline.at(-1)?.at ?? null;

  const waits = calls.flatMap((call) => call.approvalWaitMs ?? []);

  return {
    id,
    startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
    durationMs: startedAt === null || endedAt === null ? null : endedAt - startedAt,
    ...findOutcome(timeline, calls),
    title: sessionTitle(events),
    failedSteps: calls.filter((call) => call.result === "error").length,
    waitingMs: waits.length === 0 ? null : waits.reduce((sum, wait) => sum + wait, 0),
    segments:
      startedAt === null || endedAt === null ? [] : buildRunStrip(calls, { startedAt, endedAt }),
  };
}
