import { type Call, runningCalls } from "@loopwatch/shared/calls";
import { describeChanges, fileChanges, totalChanges } from "@loopwatch/shared/file-changes";
import { plural } from "@loopwatch/shared/plural";
import { firstRequest, type TimelineEntry } from "@loopwatch/shared/timeline";
import { describeInput } from "@loopwatch/shared/tool-input";

export interface SessionOutcome {
  /**
   * What the session is doing or, once that is over, what is worth knowing about it. The first that
   * applies counts. None means success, because no event says that the task was done.
   *
   * - `interrupted`: the main agent did nothing after the user stopped it.
   * - `failed`: the last thing the main agent got was a failed model request. Or the session is idle, the
   *   last test run or the last command failed, and no file changed since.
   * - `working`: the session is active, and a call is running or a reply is due.
   * - `ready`: the session is active, but the agent replied and nothing is running.
   * - `incomplete`: a part of the session, or any reply, was not recorded.
   * - `tested`: the last tests reported no failure, and no file changed since they started.
   * - `changed`: files changed, and no later test run covers all of it.
   * - `ran-commands`: commands ran, and no file change was recorded. A command can change files unseen.
   * - `answered`: there is a reply, without any command or file change.
   */
  outcome:
    | "interrupted"
    | "failed"
    | "working"
    | "ready"
    | "incomplete"
    | "tested"
    | "changed"
    | "ran-commands"
    | "answered";
  /** The fact behind the outcome, such as the command that failed or is running. */
  outcomeReason: string;
  /** What else the session did, such as the files it changed. Null when there is nothing to add. */
  outcomeDetail: string | null;
}

/**
 * While the session is active, a failed command does not make it failed yet, because the agent may be
 * about to fix it.
 */
export function findOutcome(
  timeline: readonly TimelineEntry[],
  calls: readonly Call[],
  active: boolean,
): SessionOutcome {
  const activity = timeline.map(({ event }) => event).filter(({ type }) => isActivity(type));
  const main = activity.filter(({ subagent }) => subagent === null);
  const last = main.at(-1);

  const changes = totalChanges(fileChanges(timeline.map(({ event }) => event)));
  const steps = calls.length === 0 ? null : plural(calls.length, "step");
  const work = changes.files > 0 ? describeChanges(changes) : steps;

  if (last?.type === "session.interrupted") {
    const outcomeReason = last.inferred
      ? "May have been interrupted"
      : interruptedDuring(calls.find((call) => call.id === main.at(-2)?.callId));
    return { outcome: "interrupted", outcomeReason, outcomeDetail: work };
  }
  if (last?.type === "assistant.message" && last.payload.error !== null) {
    const outcomeReason = "The last model request failed";
    return { outcome: "failed", outcomeReason, outcomeDetail: work };
  }

  if (active) {
    return { ...currentActivity(timeline, calls, activity.at(-1)?.type), outcomeDetail: work };
  }

  const lastChange = timeline.findLastIndex(({ event }) => event.type === "file.changed");
  const commands = calls.filter((call) => call.isCommand);
  const tests = calls.filter((call) => call.isTest);
  const lastTest = lastFinished(tests);
  const unresolved = [lastFinished(commands), lastTest].find(
    (call) => call?.result === "error" && call.resultIndex > lastChange,
  );
  if (unresolved) {
    const outcomeReason = `Failed on ${nameOf(unresolved, timeline)}`;
    return { outcome: "failed", outcomeReason, outcomeDetail: work };
  }

  // Before the outcomes below, because those could be wrong when a line is missing.
  if (isIncomplete(timeline)) {
    const outcomeReason = "Part of this session is missing";
    return { outcome: "incomplete", outcomeReason, outcomeDetail: work };
  }

  const unfinishedTest = tests.some(
    (call) =>
      (call.result === null || call.result === "interrupted") &&
      call.index > (lastTest?.index ?? -1),
  );
  if (lastTest?.result === "completed" && !unfinishedTest && lastTest.index > lastChange) {
    const outcomeReason = "Last tests had no failure";
    return { outcome: "tested", outcomeReason, outcomeDetail: work };
  }
  if (changes.files > 0) {
    let outcomeDetail = "no tests run";
    if (unfinishedTest) outcomeDetail = "tests did not finish";
    else if (lastTest) {
      outcomeDetail = lastTest.result === "error" ? "last tests failed" : "not tested since";
    }
    return { outcome: "changed", outcomeReason: describeChanges(changes), outcomeDetail };
  }

  const ran = commands.filter((call) => call.result !== "refused").length;
  if (ran > 0) {
    const outcomeDetail = unfinishedTest ? "tests did not finish" : steps;
    return {
      outcome: "ran-commands",
      outcomeReason: `Ran ${plural(ran, "command")}`,
      outcomeDetail: ran === calls.length && !unfinishedTest ? null : outcomeDetail,
    };
  }
  if (!main.some(({ type }) => type === "assistant.message")) {
    const outcomeReason = "No reply was recorded";
    return { outcome: "incomplete", outcomeReason, outcomeDetail: steps };
  }
  return { outcome: "answered", outcomeReason: "Answered", outcomeDetail: steps };
}

function currentActivity(
  timeline: readonly TimelineEntry[],
  calls: readonly Call[],
  latest: TimelineEntry["event"]["type"] | undefined,
): Pick<SessionOutcome, "outcome" | "outcomeReason"> {
  const running = runningCalls(timeline, calls).at(-1);
  if (running) return { outcome: "working", outcomeReason: `Running ${nameOf(running, timeline)}` };
  if (latest === undefined) return { outcome: "ready", outcomeReason: "Nothing recorded yet" };
  // More can follow a message, but until it does nothing tells it from the last one.
  if (latest === "assistant.message") return { outcome: "ready", outcomeReason: "Replied" };
  return { outcome: "working", outcomeReason: "Working on a reply" };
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
function nameOf(call: Call, timeline: readonly TimelineEntry[]): string {
  const name = (call.command ?? toolAndInput(call, timeline)).trim().replace(/\s+/g, " ");
  if (name === "") return call.isCommand ? "a command" : "a tool call";
  return name.length > MAX_NAME_LENGTH ? `${name.slice(0, MAX_NAME_LENGTH - 1)}…` : name;
}

/** Such as "Read src/books.ts". Empty for a command, whose text was not captured then. */
function toolAndInput(call: Call, timeline: readonly TimelineEntry[]): string {
  if (call.isCommand || call.tool === null) return "";
  for (const { event } of timeline) {
    if (event.type !== "tool.call.started" || event.callId !== call.id) continue;
    const input = describeInput(event.payload.input, event.repository.path);
    return input === null ? call.tool : `${call.tool} ${input}`;
  }
  return call.tool;
}
