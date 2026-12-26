import type { AgentEventOf } from "./event.ts";
import type { TimelineEntry } from "./timeline.ts";

/** Everything known about one tool call, from all events that share its call ID. */
export interface Call {
  id: string;
  /** Null when the request was not captured. */
  tool: string | null;
  isCommand: boolean;
  /** Null when it is not a command, or its text was not captured. */
  command: string | null;
  isTest: boolean;
  /** False while tests run, and when nothing says how they ended, as in `bun test | tail`. */
  hasTestResult: boolean;
  /** Place of its first event in the timeline. */
  index: number;
  /** When it was requested, which is before any wait for approval. */
  requestedAt: number | null;
  /** Null while there is no result. */
  result: "completed" | AgentEventOf<"tool.call.failed">["payload"]["reason"] | null;
  resultAt: number | null;
  /** Place of the result in the timeline, or -1 while there is none. */
  resultIndex: number;
  durationMs: number | null;
  approvalWaitMs: number | null;
}

/** The session's tool calls, in the order they first appear. */
export function collectCalls(timeline: readonly TimelineEntry[]): Call[] {
  const calls = new Map<string, Call>();
  for (const [index, { event, at }] of timeline.entries()) {
    if (event.callId === null) continue;
    const call = calls.get(event.callId) ?? newCall(event.callId, index);
    calls.set(event.callId, call);

    if (event.type.startsWith("command.")) call.isCommand = true;
    if (event.type.startsWith("test.")) call.isTest = true;
    if (event.type === "test.completed" || event.type === "test.failed") call.hasTestResult = true;

    switch (event.type) {
      case "tool.call.started":
        call.tool = event.payload.tool;
        call.requestedAt = at;
        break;
      case "command.started":
        call.command = event.payload.command;
        break;
      case "tool.call.completed":
      case "tool.call.failed":
        call.result = event.type === "tool.call.completed" ? "completed" : event.payload.reason;
        call.resultAt = at;
        call.resultIndex = index;
        call.durationMs = event.payload.durationMs;
        call.approvalWaitMs = event.payload.approvalWaitMs;
        break;
    }
  }
  return [...calls.values()];
}

/**
 * When a call began to wait for the user, ran and ended, or null when no event says. It is worked back
 * from the result, because a call can also queue between its request and its start.
 */
export function callTimes({ requestedAt, resultAt, durationMs, approvalWaitMs }: Call) {
  if (resultAt !== null && (durationMs !== null || approvalWaitMs !== null)) {
    const ranAt = resultAt - (durationMs ?? 0);
    return { waitedFrom: ranAt - (approvalWaitMs ?? 0), ranAt, endedAt: resultAt };
  }
  // Without a result it was lost or is not there yet, so nothing says how long it ran.
  const from = requestedAt ?? resultAt;
  return from === null ? null : { waitedFrom: from, ranAt: from, endedAt: resultAt ?? from };
}

/**
 * Calls that may have been running when the session was saved, in the order they started. One from before
 * the last prompt or interruption was not, so its result was lost. One without a captured request
 * is only known from what came after it.
 */
export function runningCalls(timeline: readonly TimelineEntry[], calls: readonly Call[]): Call[] {
  const turnStart = timeline.findLastIndex(
    ({ event }) =>
      event.subagent === null &&
      (event.type === "prompt.submitted" || event.type === "session.interrupted"),
  );
  return calls.filter(
    (call) => call.tool !== null && call.result === null && call.index > turnStart,
  );
}

function newCall(id: string, index: number): Call {
  return {
    id,
    tool: null,
    isCommand: false,
    command: null,
    isTest: false,
    hasTestResult: false,
    index,
    requestedAt: null,
    result: null,
    resultAt: null,
    resultIndex: -1,
    durationMs: null,
    approvalWaitMs: null,
  };
}
