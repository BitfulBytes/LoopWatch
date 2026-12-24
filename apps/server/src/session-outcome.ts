import { type Call, runningCalls } from "@loopwatch/shared/calls";
import { firstRequest, type TimelineEntry } from "@loopwatch/shared/timeline";

export interface SessionOutcome {
  /** `unknown` unless there is a reliable signal. */
  outcome: "failed" | "interrupted" | "unknown";
  /** Such as the command that failed or, for an unknown outcome, what is known. */
  outcomeReason: string;
}

/**
 * How the session ended, as far as the events show. A final message from the agent never counts as
 * success, because it only says what the agent believes.
 *
 * - `interrupted`: the main agent did nothing after the user stopped it.
 * - `failed`: the last thing the main agent got was a failed model request. Or the last test run or
 *   the last command failed, and no file changed since. While the session is active, a failed command
 *   does not count yet, because the agent may be about to fix it.
 */
export function findOutcome(
  timeline: readonly TimelineEntry[],
  calls: readonly Call[],
  active: boolean,
): SessionOutcome {
  const main = timeline.flatMap(({ event }) =>
    event.subagent === null && isActivity(event.type) ? [event] : [],
  );
  const last = main.at(-1);

  if (last?.type === "session.interrupted") {
    const outcomeReason = last.inferred
      ? "May have been interrupted"
      : interruptedDuring(calls.find((call) => call.id === main.at(-2)?.callId));
    return { outcome: "interrupted", outcomeReason };
  }
  if (last?.type === "assistant.message" && last.payload.error !== null) {
    return { outcome: "failed", outcomeReason: "The last model request failed" };
  }

  if (active) {
    const running = runningCalls(timeline, calls).at(-1);
    if (running) return { outcome: "unknown", outcomeReason: `Running ${nameOf(running)}` };
  } else {
    const lastChange = timeline.findLastIndex(({ event }) => event.type === "file.changed");
    const unresolved = [
      lastFinished(calls.filter((call) => call.isCommand)),
      lastFinished(calls.filter((call) => call.isTest)),
    ].find((call) => call?.result === "error" && call.resultIndex > lastChange);
    if (unresolved) {
      return { outcome: "failed", outcomeReason: `Failed on ${nameOf(unresolved)}` };
    }
  }
  return { outcome: "unknown", outcomeReason: whatIsKnown(timeline, calls) };
}

function isActivity(type: TimelineEntry["event"]["type"]): boolean {
  return (
    type === "prompt.submitted" ||
    type === "message.relayed" ||
    type === "assistant.message" ||
    type === "session.interrupted" ||
    type.startsWith("tool.call.")
  );
}

function interruptedDuring(call: Call | undefined): string {
  // A call that finished was followed by a reply, and that is what the user stopped.
  if (!call || call.result === "completed" || call.result === "error") {
    return "Interrupted during a reply";
  }
  return call.isCommand ? "Interrupted during a command" : "Interrupted during a tool call";
}

/** Refused and interrupted calls say nothing about whether the command works. */
function lastFinished(calls: readonly Call[]): Call | undefined {
  return calls
    .filter((call) => call.result === "completed" || call.result === "error")
    .toSorted((a, b) => a.resultIndex - b.resultIndex)
    .at(-1);
}

function whatIsKnown(timeline: readonly TimelineEntry[], calls: readonly Call[]): string {
  // First, because the statements below could be wrong when a line is missing.
  if (isIncomplete(timeline)) return "Part of this session is missing";

  const tests = calls.filter((call) => call.isTest);
  const lastTest = lastFinished(tests);
  if (lastTest) {
    return lastTest.result === "error" ? "Last tests failed" : "Last tests had no failure";
  }
  if (tests.length > 0) return "Tests did not finish";

  const commands = calls.filter((call) => call.isCommand);
  if (commands.length === 0) return "No commands were run";
  const isNotable =
    commands.some((call) => call.result === "error") ||
    timeline.some(({ event }) => event.type === "file.changed");
  return isNotable ? "No tests were run" : "No commands failed";
}

function isIncomplete(timeline: readonly TimelineEntry[]): boolean {
  return (
    firstRequest(timeline) === null ||
    timeline.some(
      ({ event }) => event.type === "collector.warning" && event.payload.code !== "missing-output",
    )
  );
}

const MAX_NAME_LENGTH = 80;

/** On one line and not too long, because a command can be a whole script. */
function nameOf(call: Call): string {
  const name = (call.command ?? "").trim().replace(/\s+/g, " ");
  if (name === "") return call.isCommand ? "a command" : (call.tool ?? "a tool call");
  return name.length > MAX_NAME_LENGTH ? `${name.slice(0, MAX_NAME_LENGTH - 1)}…` : name;
}
