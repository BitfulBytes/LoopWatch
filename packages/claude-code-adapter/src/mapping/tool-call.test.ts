import { describe, expect, it } from "bun:test";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { identifyTranscript } from "../identify-transcript.ts";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import {
  FILE,
  reply,
  SESSION,
  storedLines,
  toolCall,
  toolResult,
  userMessage,
} from "./sample-lines.ts";

const KINDS = ["tool.call.", "approval.", "collector.warning"];

/** Maps a transcript, and gives the events about its tool calls after checking them. */
function map(records: JsonObject[], fullOutput?: string): AgentEvent[] {
  const mapLine = createTranscriptMapper(identifyTranscript(FILE), {
    repositoryPath: "/work",
    launchedByCallId: null,
  });
  return storedLines(records)
    .map((line, index) => (index === records.length - 1 ? { ...line, fullOutput } : line))
    .flatMap(mapLine)
    .filter(({ type }) => KINDS.some((kind) => type.startsWith(kind)))
    .map((event) => {
      expect(agentEventSchema.parse(event)).toEqual(event);
      return event;
    });
}

/** Type and payload of the events that follow the request. */
function results(records: JsonObject[], fullOutput?: string) {
  return map(records, fullOutput)
    .filter(({ type }) => type !== "tool.call.started")
    .map(({ type, payload }) => ({ type, ...payload }));
}

/** A time in the invented session, in seconds after it started. */
const at = (seconds: number) => ({
  timestamp: new Date(Date.UTC(2026, 0, 2, 3, 4, 0) + seconds * 1000).toISOString(),
});

function request(
  seconds: number,
  id = "call-1",
  input: JsonObject = { command: "ls" },
  name = "Bash",
) {
  const content = [{ type: "tool_use", id, name, input }];
  const usage = { input_tokens: 1, output_tokens: 2 };
  const message = { id: "msg-1", model: "some-model", content, usage };
  return reply(`request-${id}`, "p1", "", { message, ...at(seconds) });
}

/** Claude Code writes this when a call begins that may change something. */
function started(seconds: number, toolUseId = "call-1") {
  return { type: "call-started", toolUseId, name: "Bash", input: {}, ...at(seconds) };
}

function result(seconds: number, content: unknown, more: JsonObject = {}, id = "call-1") {
  const block = { type: "tool_result", tool_use_id: id, content };
  return userMessage(`result-${id}`, `request-${id}`, [block], { ...at(seconds), ...more });
}

function failure(seconds: number, content: unknown, more: JsonObject = {}, id = "call-1") {
  const block = { type: "tool_result", tool_use_id: id, content, is_error: true };
  return userMessage(`result-${id}`, `request-${id}`, [block], { ...at(seconds), ...more });
}

const decision = (decision: string, source: string) => ({
  permissionDecision: { decision, source },
});
const byUser = decision("accept", "user_temporary");
const byRule = decision("accept", "config");

describe("a successful call", () => {
  it("has its full input and output, linked by call ID", () => {
    const input = { command: "long line\n".repeat(5000), nested: { list: [1, null, true] } };
    const [call, completed] = map([request(0, "call-1", input), result(2, "a\nb")]);
    expect(call).toMatchObject({
      id: `${SESSION}:request-call-1:tool.call.started`,
      type: "tool.call.started",
      actor: "assistant",
      callId: "call-1",
      parentEventId: null,
      occurredAt: at(0).timestamp,
      payload: { tool: "Bash", input, modelResponse: { id: "msg-1", model: "some-model" } },
    });
    expect(completed).toMatchObject({
      id: `${SESSION}:result-call-1:tool.call.completed`,
      type: "tool.call.completed",
      actor: "tool",
      callId: "call-1",
      occurredAt: at(2).timestamp,
      payload: { output: "a\nb", durationMs: 2000, approvalWaitMs: null },
    });
  });

  it("keeps output that is not plain text", () => {
    const blocks = [{ type: "text", text: "Found it" }, { type: "image" }];
    expect(results([request(0), result(1, blocks)])).toMatchObject([{ output: blocks }]);
    expect(results([request(0), result(1, undefined)])).toMatchObject([{ output: null }]);
  });

  it("is matched when parallel results arrive in another order", () => {
    const events = map([
      request(0, "call-1"),
      request(1, "call-2"),
      result(3, "two", {}, "call-2"),
      result(9, "one", {}, "call-1"),
    ]);
    expect(events.slice(2)).toMatchObject([
      { callId: "call-2", payload: { output: "two", durationMs: 2000 } },
      { callId: "call-1", payload: { output: "one", durationMs: 9000 } },
    ]);
  });
});

it("comes before the file change that is a detail of it", () => {
  const mapLine = createTranscriptMapper(identifyTranscript(FILE), {
    repositoryPath: "/work",
    launchedByCallId: null,
  });
  const events = storedLines([
    toolCall("c1", "p1", "call-1", "Write", { file_path: "/work/a", content: "" }),
    toolResult("t1", "c1", "call-1", "File created successfully at: /work/a"),
  ]).flatMap(mapLine);
  const [completed, change] = events.slice(-2);
  expect(completed?.type).toBe("tool.call.completed");
  expect(change).toMatchObject({ type: "file.changed", parentEventId: completed?.id });
});

describe("a failed call", () => {
  it("has the error as its output", () => {
    const text = "Exit code 1\nnot found";
    expect(results([request(0), failure(2, text, byRule)])).toEqual([
      { type: "approval.granted", decidedBy: "policy" },
      {
        type: "tool.call.failed",
        reason: "error",
        output: text,
        durationMs: 2000,
        approvalWaitMs: null,
      },
    ]);
  });
});

describe("an approved call", () => {
  it("has the wait for the user apart from the time it ran", () => {
    const events = map([request(0), started(60), result(62, "ok", byUser)]);
    expect(events.slice(1)).toMatchObject([
      {
        type: "approval.granted",
        actor: "user",
        callId: "call-1",
        occurredAt: at(60).timestamp,
        payload: { decidedBy: "user" },
      },
      { type: "tool.call.completed", payload: { durationMs: 2000, approvalWaitMs: 60_000 } },
    ]);
  });

  it("can have its start written before its request", () => {
    expect(results([started(60), request(0), result(62, "ok", byUser)])[1]).toMatchObject({
      durationMs: 2000,
      approvalWaitMs: 60_000,
    });
  });

  it("does not say when it was approved without a start", () => {
    const [, approval, completed] = map([request(0), result(62, "ok", byUser)]);
    expect(approval?.occurredAt).toBeNull();
    expect(completed?.payload).toMatchObject({ durationMs: 62_000, approvalWaitMs: null });
  });

  it.each<[string, "policy" | null]>([
    ["config", "policy"],
    ["from-the-future", null],
  ])("has no wait when %s decided, not the user", (source, decidedBy) => {
    const more = decision("accept", source);
    expect(results([request(0), started(1), result(3, "ok", more)])).toMatchObject([
      { type: "approval.granted", decidedBy },
      { durationMs: 2000, approvalWaitMs: null },
    ]);
  });

  it.each<[string, "user" | "policy" | null]>([
    ["user_permanent", "user"],
    ["hook", "policy"],
    ["from-the-future", null],
  ])("that was decided by %s is decided by %p", (source, decidedBy) => {
    const [approval] = results([request(0), result(1, "ok", decision("accept", source))]);
    expect(approval).toEqual({ type: "approval.granted", decidedBy });
  });
});

describe("a question", () => {
  const question = request(0, "call-1", { questions: [] }, "AskUserQuestion");

  it("waits until the user answers, and never runs", () => {
    expect(results([question, result(14, "Red", byUser)])).toEqual([
      { type: "approval.granted", decidedBy: "user" },
      { type: "tool.call.completed", output: "Red", durationMs: null, approvalWaitMs: 14_000 },
    ]);
  });

  it("has no wait when a hook answered it", () => {
    const byHook = decision("accept", "hook");
    expect(results([question, result(1, "Red", byHook)])).toMatchObject([
      { type: "approval.granted", decidedBy: "policy" },
      { durationMs: 1000, approvalWaitMs: null },
    ]);
  });

  it("waits until the user closes it", () => {
    const closed = { toolDenialKind: "user-rejected", toolDenialByPerson: true };
    expect(results([question, failure(14, "No", closed)])).toMatchObject([
      { type: "approval.denied", decidedBy: "user" },
      { reason: "refused", durationMs: null, approvalWaitMs: 14_000 },
    ]);
  });
});

describe("a call that queued behind another", () => {
  const both = [request(0, "call-1"), request(0, "call-2")];

  it("only waits for the user after the other ended", () => {
    const events = map([
      ...both,
      started(13, "call-1"),
      // As in real transcripts, the next start can be written before the result.
      started(25, "call-2"),
      result(18, "one", byUser, "call-1"),
      result(26, "two", byUser, "call-2"),
    ]);
    expect(events.filter(({ type }) => type === "tool.call.completed")).toMatchObject([
      { callId: "call-1", payload: { durationMs: 5000, approvalWaitMs: 13_000 } },
      { callId: "call-2", payload: { durationMs: 1000, approvalWaitMs: 7000 } },
    ]);
  });

  it("only waits after the other ended when it is refused", () => {
    const refused = { toolDenialKind: "user-rejected", toolDenialByPerson: true };
    const [, , , failed] = results([
      ...both,
      result(18, "one", byRule, "call-1"),
      failure(25, "No", refused, "call-2"),
    ]);
    expect(failed).toMatchObject({ reason: "refused", approvalWaitMs: 7000 });
  });

  it("has no wait when it was stopped", () => {
    const stopped = { toolDenialKind: "user-rejected", toolCallEnded: "stopped_during_run" };
    const [, , failed] = results([
      ...both,
      started(0, "call-1"),
      started(8, "call-2"),
      result(8, "one", byRule, "call-1"),
      failure(14, "No", stopped, "call-2"),
    ]);
    expect(failed).toMatchObject({
      reason: "interrupted",
      durationMs: 6000,
      approvalWaitMs: null,
    });
  });
});

describe("a refused call", () => {
  it.each<[string, JsonObject, "user" | "policy" | null, number | null]>([
    ["the user", { toolDenialKind: "user-rejected", toolDenialByPerson: true }, "user", 5000],
    ["the user with a reason", decision("reject", "user_reject"), "user", 5000],
    [
      "a rule",
      { toolDenialKind: "permission-rule", ...decision("reject", "config") },
      "policy",
      null,
    ],
    ["a rule, without details", { toolDenialKind: "permission-rule" }, "policy", null],
    ["auto mode", { toolDenialKind: "automode-blocked" }, "policy", null],
    [
      "nobody being there to ask",
      { toolDenialKind: "user-rejected", ...decision("reject", "config") },
      "policy",
      null,
    ],
    ["something unknown", decision("reject", "from-the-future"), null, null],
    ["a kind of denial we do not know", { toolDenialKind: "from-the-future" }, null, null],
  ])("by %s never ran", (_, more, decidedBy, approvalWaitMs) => {
    expect(results([request(0), failure(5, "No", more)])).toEqual([
      { type: "approval.denied", decidedBy },
      {
        type: "tool.call.failed",
        reason: "refused",
        output: "No",
        durationMs: null,
        approvalWaitMs,
      },
    ]);
  });
});

describe("a call that the user stopped", () => {
  const stopped = (toolCallEnded: string) => ({ toolDenialKind: "user-rejected", toolCallEnded });

  it.each<[string, JsonObject[], number | null, number | null]>([
    [
      "while it ran",
      [request(0), started(4), failure(9, "No", stopped("stopped_during_run"))],
      5000,
      null,
    ],
    [
      "while it ran, without a start",
      [request(0), failure(9, "No", stopped("stopped_during_run"))],
      9000,
      null,
    ],
    ["before it ran", [request(0), failure(9, "No", stopped("stopped_before_run"))], null, null],
    [
      "in a version that does not say if it ran",
      [request(0), failure(9, "No", { toolDenialKind: "user-rejected" })],
      null,
      null,
    ],
    [
      "without saying by whom",
      [request(0), failure(9, "No", { toolDenialKind: "interrupted" })],
      null,
      null,
    ],
  ])("%s is interrupted, not refused", (_, records, durationMs, approvalWaitMs) => {
    expect(results(records)).toEqual([
      { type: "tool.call.failed", reason: "interrupted", output: "No", durationMs, approvalWaitMs },
    ]);
  });
});

describe("a tool that runs on the server", () => {
  /** A reply with blocks as they are written for such a tool. */
  const serverReply = (uuid: string, seconds: number, ...content: JsonObject[]) =>
    reply(uuid, "p1", "", {
      message: { id: "msg-1", model: "some-model", content },
      ...at(seconds),
    });
  const call = { type: "server_tool_use", id: "srv-1", name: "advisor", input: {} };
  const answer = (type: string, content: unknown, more: JsonObject = {}) => ({
    type,
    tool_use_id: "srv-1",
    content,
    ...more,
  });

  it("has its request and result from the replies", () => {
    const advice = { type: "advisor_result", text: "Start with the test" };
    const events = map([
      serverReply("a1", 0, call),
      serverReply("a2", 8, answer("advisor_tool_result", advice)),
    ]);
    expect(events).toMatchObject([
      {
        type: "tool.call.started",
        actor: "assistant",
        callId: "srv-1",
        payload: { tool: "advisor", input: {}, modelResponse: { id: "msg-1" } },
      },
      {
        type: "tool.call.completed",
        actor: "tool",
        callId: "srv-1",
        payload: { output: [advice], durationMs: 8000, approvalWaitMs: null },
      },
    ]);
    expect(events).toHaveLength(2);
  });

  it.each<[string, JsonObject, JsonObject[] | string]>([
    [
      "names an error",
      answer("advisor_tool_result", {
        type: "advisor_tool_result_error",
        error_code: "overloaded",
      }),
      [{ type: "advisor_tool_result_error", error_code: "overloaded" }],
    ],
    ["is marked as one", answer("tool_result", "Not found", { is_error: true }), "Not found"],
  ])("has failed when its result %s", (_, block, output) => {
    const failed = { type: "tool.call.failed", reason: "error", durationMs: 1000 };
    expect(results([serverReply("a1", 0, call), serverReply("a2", 1, block)])).toMatchObject([
      { ...failed, output },
    ]);
  });

  it("leaves out an answer that only the model can read", () => {
    const content = { type: "advisor_redacted_result", encrypted_content: "c2VjcmV0" };
    const block = answer("advisor_tool_result", content);
    expect(results([serverReply("a1", 0, call), serverReply("a2", 1, block)])).toMatchObject([
      { type: "tool.call.completed", output: [{ type: "advisor_redacted_result" }] },
    ]);
  });

  it("has no duration when one record holds both", () => {
    const blocks = [{ type: "text", text: "Found it" }];
    const events = map([serverReply("a1", 0, call, answer("tool_result", blocks))]);
    expect(events).toMatchObject([
      { type: "tool.call.started" },
      { type: "tool.call.completed", payload: { output: blocks, durationMs: null } },
    ]);
  });
});

describe("a cut output", () => {
  const cut =
    "<persisted-output>\nOutput too large (106.3KB). Full output saved to: /x/tool-results/b1.txt\n\nPreview (first 2KB):\n1\n...\n</persisted-output>";

  it.each([
    ["text", cut],
    ["a text block", [{ type: "text", text: cut }]],
  ])("is replaced by the full text when it is %s", (_, content) => {
    expect(results([request(0), result(1, content)], "all of it")).toEqual([
      {
        type: "tool.call.completed",
        output: "all of it",
        durationMs: 1000,
        approvalWaitMs: null,
      },
    ]);
  });

  it("is kept, with a warning, when the full text is gone", () => {
    expect(results([request(0), result(1, cut)])).toMatchObject([
      { type: "tool.call.completed", output: cut },
      { type: "collector.warning", code: "missing-output" },
    ]);
  });
});

describe("missing data", () => {
  it("leaves a call without a result as only started", () => {
    const events = map([request(0), started(1)]);
    expect(events.map((event) => event.type)).toEqual(["tool.call.started"]);
  });

  it("gives no times for a result whose request was lost", () => {
    expect(results([result(5, "ok")])).toEqual([
      { type: "tool.call.completed", output: "ok", durationMs: null, approvalWaitMs: null },
    ]);
  });

  it("gives no times when the clock was set back", () => {
    expect(results([request(5), result(1, "ok")])).toMatchObject([{ durationMs: null }]);
  });

  it("does not count results that Claude Code repeats in its bookkeeping", () => {
    const { message } = failure(1, "No");
    const events = map([request(0), failure(1, "No"), { type: "api-request-blob", message }]);
    expect(events).toHaveLength(2);
  });
});
