import { plural } from "@loopwatch/shared/plural";
import { type EventOf, eventsOfType, type StepRow } from "./rows.ts";

type FailedHook = EventOf<"hook.failed">;
type BlockingHook = EventOf<"hook.blocked">;

const MAX_EXCERPT_LENGTH = 160;

/** Such as "2 PreToolUse hooks were cancelled". All of them failed on the same event, the same way. */
export function describeFailedHooks([first, ...others]: [FailedHook, ...FailedHook[]]): string {
  const { hookEvent, reason } = first.payload;
  const count = others.length + 1;
  const name = hookEvent === null ? "hook" : `${hookEvent} hook`;
  const hooks = count === 1 ? `A ${name}` : plural(count, name);
  switch (reason) {
    case "error":
      return `${hooks} failed`;
    case "timed-out":
      return `${hooks} timed out`;
    case "cancelled":
      return `${hooks} ${count === 1 ? "was" : "were"} cancelled`;
  }
}

export function describeBlockingHook({ payload }: BlockingHook): string {
  const { hookEvent, endedTurn } = payload;
  const hook = hookEvent === null ? "A hook" : `A ${hookEvent} hook`;
  if (endedTurn) return `${hook} ended the turn`;
  switch (hookEvent) {
    case "Stop":
    case "SubagentStop":
      return `${hook} kept the agent from stopping`;
    // The call has already run by then.
    case "PostToolUse":
    case "PostToolUseFailure":
      return `${hook} reported a problem`;
    default:
      return `${hook} blocked this`;
  }
}

/** What hooks did to a call, one line each. The details panel has their full output. */
export function hookNotes(step: StepRow): string[] {
  const blocking = eventsOfType(step, "hook.blocked").map((event) =>
    withExcerpt(describeBlockingHook(event), event.payload.message),
  );
  const failed = Map.groupBy(
    eventsOfType(step, "hook.failed"),
    ({ payload }) => `${payload.hookEvent} ${payload.reason}`,
  );
  return [
    ...blocking,
    ...[...failed.values()].flatMap(([first, ...others]) => {
      if (first === undefined) return [];
      return withExcerpt(describeFailedHooks([first, ...others]), hookOutput(first));
    }),
  ];
}

/** Claude Code starts the output with this, which the row already says. */
export function hookOutput({ payload }: FailedHook): string {
  return payload.output.replace(/^Failed with non-blocking status code: /, "").trim();
}

function withExcerpt(what: string, text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  if (line === "") return what;
  const isLong = line.length > MAX_EXCERPT_LENGTH;
  return `${what}: ${isLong ? `${line.slice(0, MAX_EXCERPT_LENGTH)}…` : line}`;
}
