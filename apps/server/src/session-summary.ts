import type { AgentEvent } from "@loopwatch/shared";
import { collectCalls, runningCalls } from "@loopwatch/shared/calls";
import { promptTitle } from "@loopwatch/shared/prompt";
import { ownWork, toTimeline } from "@loopwatch/shared/timeline";
import { readIdleAfterMs } from "./idle-after.ts";
import { buildRunStrip, type RunSegment } from "./run-strip.ts";
import { findOutcome, type SessionOutcome } from "./session-outcome.ts";

export interface SessionSummary {
  id: string;
  /** Sessions can always be resumed, so there is no "ended". */
  status: "active" | "idle";
  /** Null when no event says when it happened. */
  startedAt: string | null;
  /** From the first event to the last, including the time between turns. */
  durationMs: number | null;
  /** `unknown` unless there is a reliable signal. */
  outcome: SessionOutcome["outcome"];
  /** Such as the command that failed or, for an unknown outcome, what is known. */
  outcomeReason: string | null;
  /**
   * Only its text, also when something was attached. A prompt without text is named by its attachments,
   * such as "1 image". Null when no prompt was captured.
   */
  firstPrompt: string | null;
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

/** Read once, so that an invalid setting stops the server when it starts. */
const IDLE_AFTER_MS = readIdleAfterMs(process.env.LOOPWATCH_IDLE_MINUTES);

export interface SummaryOptions {
  /** How long a session must be quiet before it is idle. */
  idleAfterMs?: number;
  /** The current time, in milliseconds since 1970. */
  now?: number;
}

/**
 * Works out a session's summary from its events alone, in any order, so it can always be rebuilt. The
 * result only changes with the events and, for the status and what depends on it, with the time.
 *
 * What a fork repeats from its parent is left out, or the parent's time and failures would count
 * twice. A fork that has nothing of its own yet is summarized from what it repeats.
 */
export function summarizeSession(
  id: string,
  events: readonly AgentEvent[],
  { idleAfterMs = IDLE_AFTER_MS, now = Date.now() }: SummaryOptions = {},
): SessionSummary {
  const timeline = toTimeline(ownWork(events));
  const calls = collectCalls(timeline);

  const startedAt = timeline.find(({ at }) => at !== null)?.at ?? null;
  const endedAt = timeline.at(-1)?.at ?? null;
  const active = endedAt !== null && now - endedAt < idleAfterMs;

  const firstPrompt = timeline.find(({ event }) => event.type === "prompt.submitted")?.event;
  const waits = calls.flatMap((call) => call.approvalWaitMs ?? []);

  return {
    id,
    status: active ? "active" : "idle",
    startedAt: startedAt === null ? null : new Date(startedAt).toISOString(),
    durationMs: startedAt === null || endedAt === null ? null : endedAt - startedAt,
    ...findOutcome(timeline, calls, active),
    firstPrompt: firstPrompt?.type === "prompt.submitted" ? promptTitle(firstPrompt.payload) : null,
    failedSteps: calls.filter((call) => call.result === "error").length,
    waitingMs: waits.length === 0 ? null : waits.reduce((sum, wait) => sum + wait, 0),
    segments:
      startedAt === null || endedAt === null
        ? []
        : buildRunStrip(calls, {
            startedAt,
            endedAt,
            running: active ? runningCalls(timeline, calls) : [],
          }),
  };
}
