import type { AgentEventOf } from "@loopwatch/shared";
import type { CreateEventMapper, EventDraft } from "./event-mapper.ts";
import { asNumber, asObject, asString, type JsonObject } from "./record.ts";

type FailedHook = AgentEventOf<"hook.failed">["payload"];
type BlockingHook = AgentEventOf<"hook.blocked">["payload"];

/** Hooks on these events are about one tool call, and `toolUseID` is its call ID. */
const TOOL_EVENTS = [
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PermissionRequest",
  "PermissionDenied",
];

/** How Claude Code starts the error of a hook that did not work. Any other error is the hook's own. */
const DID_NOT_WORK = /^(Failed (with|to) |JSON validation failed)/;

/**
 * Hooks that did not work, and hooks that blocked something. Those that worked are left out, because
 * there are far more of them and they change nothing. What a hook decided about a permission is in the
 * approval events, see `tool-call.ts`.
 */
export const createHookMapper: CreateEventMapper = () => {
  /** Runs of hooks whose errors had a record of their own. */
  const reported = new Set<string>();

  return ({ type, data }) => {
    if (type === "system" && data.subtype === "stop_hook_summary") {
      // The summary repeats those errors. Older versions only have the summary.
      return reported.has(asString(data.toolUseID) ?? "") ? [] : fromStopSummary(data);
    }
    const hook = type === "attachment" ? asObject(data.attachment) : null;
    if (hook === null) return [];

    const hookEvent = asString(hook.hookEvent);
    const run = asString(hook.toolUseID);
    const callId = TOOL_EVENTS.includes(hookEvent ?? "") ? run : null;
    const failure = {
      hookEvent,
      command: asString(hook.command),
      output: [hook.stderr, hook.stdout].flatMap((text) => asString(text) ?? []).join("\n"),
      exitCode: asNumber(hook.exitCode),
      durationMs: asNumber(hook.durationMs),
    };

    switch (hook.type) {
      case "hook_non_blocking_error":
        if (run !== null) reported.add(run);
        return [failed({ ...failure, reason: "error" }, callId)];
      case "hook_cancelled": {
        const reason = hook.timedOut === true ? "timed-out" : "cancelled";
        return [failed({ ...failure, reason }, callId)];
      }
      case "hook_blocking_error": {
        if (run !== null) reported.add(run);
        const error = asObject(hook.blockingError);
        const command = asString(error?.command);
        const message = asString(error?.blockingError) ?? "";
        return [blocked({ hookEvent, command, message, endedTurn: false }, callId)];
      }
      default:
        return [];
    }
  };
};

function fromStopSummary(data: JsonObject): EventDraft[] {
  const hookEvent = "Stop";
  const hooks = Array.isArray(data.hookInfos) ? data.hookInfos : [];
  // With more hooks, nothing says which one an error came from.
  const command = hooks.length === 1 ? asString(asObject(hooks[0])?.command) : null;
  const errors = Array.isArray(data.hookErrors) ? data.hookErrors : [];

  const drafts = errors.flatMap((error) => {
    const text = asString(error);
    if (text === null) return [];
    return DID_NOT_WORK.test(text)
      ? [
          failed({
            hookEvent,
            command,
            reason: "error",
            output: text,
            exitCode: null,
            durationMs: null,
          }),
        ]
      : [blocked({ hookEvent, command, message: text, endedTurn: false })];
  });
  if (data.preventedContinuation === true) {
    const message = asString(data.stopReason) ?? "";
    drafts.push(blocked({ hookEvent, command, message, endedTurn: true }));
  }
  return drafts;
}

function failed(payload: FailedHook, callId: string | null = null): EventDraft {
  return { type: "hook.failed", actor: "system", callId, payload };
}

function blocked(payload: BlockingHook, callId: string | null = null): EventDraft {
  return { type: "hook.blocked", actor: "system", callId, payload };
}
