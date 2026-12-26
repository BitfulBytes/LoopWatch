import { describe, expect, it } from "bun:test";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { identifyTranscript } from "../identify-transcript.ts";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import { attachment, FILE, storedLines, system, toolCall, toolResult } from "./sample-lines.ts";

/** Maps a transcript, checks every event against the schema and gives those of the types asked for. */
function map(records: JsonObject[], ...types: AgentEvent["type"][]): AgentEvent[] {
  const mapLine = createTranscriptMapper(identifyTranscript(FILE), {
    repositoryPath: "/work/demo",
    launchedByCallId: null,
  });
  const events = storedLines(records).flatMap(mapLine);
  for (const event of events) expect(agentEventSchema.parse(event)).toEqual(event);
  expect(events.filter(({ type }) => type === "unmapped")).toEqual([]);
  return events.filter(({ type }) => types.includes(type));
}

const HOOKS = ["hook.failed", "hook.blocked"] as const;
const call = toolCall("t1", "p1", "call-1", "Bash", { command: "ls" });
const hook = (type: string, more: JsonObject) =>
  attachment("h1", "t1", { type, hookEvent: "PreToolUse", toolUseID: "call-1", ...more });

describe("a hook that did not work", () => {
  it("is linked to its call, with its command and output", () => {
    const more = { command: "lint", stderr: "not found", stdout: "", exitCode: 127, durationMs: 5 };
    expect(map([call, hook("hook_non_blocking_error", more)], ...HOOKS)).toMatchObject([
      {
        type: "hook.failed",
        actor: "system",
        callId: "call-1",
        payload: {
          hookEvent: "PreToolUse",
          command: "lint",
          reason: "error",
          output: "not found",
          exitCode: 127,
          durationMs: 5,
        },
      },
    ]);
  });

  it("is not linked to a call when it is about the session", () => {
    const more = { hookEvent: "SessionStart", toolUseID: "run-1" };
    expect(map([hook("hook_cancelled", more)], ...HOOKS)).toMatchObject([
      { type: "hook.failed", callId: null, payload: { reason: "cancelled", command: null } },
    ]);
  });

  it("says when it timed out", () => {
    const reasonOf = (timedOut?: boolean) =>
      map([call, hook("hook_cancelled", { timedOut })], ...HOOKS)[0]?.payload;
    expect(reasonOf(true)).toMatchObject({ reason: "timed-out" });
    expect(reasonOf(false)).toMatchObject({ reason: "cancelled" });
    expect(reasonOf()).toMatchObject({ reason: "cancelled" });
  });

  it("is left out when it worked", () => {
    expect(map([call, hook("hook_success", {})], ...HOOKS)).toEqual([]);
  });
});

describe("a hook that blocked something", () => {
  const blockingError = { blockingError: "No secrets", command: "guard" };
  const error = toolResult("u1", "t1", "call-1", "No secrets", undefined, true);

  it("before a call refuses that call", () => {
    const events = map(
      [call, hook("hook_blocking_error", { blockingError }), error],
      ...HOOKS,
      "approval.denied",
      "tool.call.failed",
    );
    expect(events).toMatchObject([
      {
        type: "hook.blocked",
        callId: "call-1",
        payload: { command: "guard", message: "No secrets", endedTurn: false },
      },
      { type: "approval.denied", callId: "call-1", payload: { decidedBy: "policy" } },
      { type: "tool.call.failed", payload: { reason: "refused", durationMs: null } },
    ]);
  });

  it("after a call leaves its result as it is", () => {
    const after = hook("hook_blocking_error", { blockingError, hookEvent: "PostToolUse" });
    const events = map([call, after, error], "hook.blocked", "approval.denied", "tool.call.failed");
    expect(events).toMatchObject([
      { type: "hook.blocked", callId: "call-1" },
      { type: "tool.call.failed", payload: { reason: "error" } },
    ]);
  });
});

describe("a hook that decided on a permission", () => {
  const approvals = ["approval.granted", "approval.denied", ...HOOKS] as const;
  const decided = (decision: string) =>
    hook("hook_permission_decision", { decision, hookEvent: "PermissionRequest" });

  it("gives an approval", () => {
    const events = map(
      [call, decided("allow"), toolResult("u1", "t1", "call-1", "ok")],
      ...approvals,
    );
    expect(events).toMatchObject([{ type: "approval.granted", payload: { decidedBy: "policy" } }]);
  });

  it("gives one refusal, also when the result names it too", () => {
    const denied = toolResult("u1", "t1", "call-1", "No", undefined, true);
    for (const result of [denied, { ...denied, toolDenialKind: "permission-rule" }]) {
      const events = map([call, decided("deny"), result], ...approvals);
      expect(events).toMatchObject([{ type: "approval.denied", payload: { decidedBy: "policy" } }]);
    }
  });
});

describe("the summary of stop hooks", () => {
  const summary = (more: JsonObject) =>
    system("s1", "h1", "stop_hook_summary", { toolUseID: "run-1", hookErrors: [], ...more });

  it("gives an event for each error, as older versions have no other record of it", () => {
    const hookErrors = ["Failed with non-blocking status code: no notes", "Run the tests first"];
    const events = map([summary({ hookErrors, hookInfos: [{ command: "check" }] })], ...HOOKS);
    expect(events).toMatchObject([
      { type: "hook.failed", callId: null, payload: { hookEvent: "Stop", command: "check" } },
      { type: "hook.blocked", callId: null, payload: { message: "Run the tests first" } },
    ]);
  });

  it("does not repeat an error that has a record of its own", () => {
    const stop = { hookEvent: "Stop", toolUseID: "run-1" };
    const blockingError = { blockingError: "Run the tests first", command: "check" };
    const blocking = hook("hook_blocking_error", { ...stop, blockingError });
    const events = map([blocking, summary({ hookErrors: ["Run the tests first"] })], ...HOOKS);
    expect(events).toMatchObject([{ type: "hook.blocked", callId: null }]);
  });

  it("says when a hook ended the turn", () => {
    const more = { preventedContinuation: true, stopReason: "Enough for today" };
    expect(map([summary(more)], ...HOOKS)).toMatchObject([
      { type: "hook.blocked", payload: { message: "Enough for today", endedTurn: true } },
    ]);
  });

  it("gives nothing when the hooks worked", () => {
    expect(map([summary({ hookCount: 2 })], ...HOOKS)).toEqual([]);
  });
});
