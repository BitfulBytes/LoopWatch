import { describe, expect, it } from "bun:test";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { identifyTranscript } from "../identify-transcript.ts";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import { FILE, SESSION, storedLines, toolCall, toolResult } from "./sample-lines.ts";

const SUBAGENT_FILE = `/transcripts/-work-demo/${SESSION}/subagents/agent-a1.jsonl`;

/** Maps a transcript, and checks every event in it against the schema. */
function map(records: JsonObject[], { file = FILE, fullOutput = "" } = {}): AgentEvent[] {
  const mapLine = createTranscriptMapper(identifyTranscript(file), {
    repositoryPath: "/work/demo",
    launchedByCallId: null,
  });
  return storedLines(records, file)
    .map((line, index) =>
      fullOutput && index === records.length - 1 ? { ...line, fullOutput } : line,
    )
    .flatMap(mapLine)
    .map((event) => {
      expect(agentEventSchema.parse(event)).toEqual(event);
      return event;
    });
}

const onlyCommands = (events: AgentEvent[]) =>
  events.filter(({ type }) => type.startsWith("command."));

/** A time in the invented session, in seconds after it started. */
const at = (seconds: number) => ({
  timestamp: new Date(Date.UTC(2026, 0, 2, 3, 4, 0) + seconds * 1000).toISOString(),
});

function request(command = "bun run build", id = "call-1", tool = "Bash") {
  return { ...toolCall(`c-${id}`, "p1", id, tool, { command }), cwd: "/work/demo/web", ...at(0) };
}

function success(content: unknown, details?: unknown, id = "call-1") {
  return { ...toolResult(`t-${id}`, `c-${id}`, id, content, details), ...at(2) };
}

function failure(content: unknown, more: JsonObject = {}, id = "call-1") {
  return { ...toolResult(`t-${id}`, `c-${id}`, id, content, "Error", true), ...at(2), ...more };
}

describe("a command", () => {
  it("that succeeds has its directory, output and duration", () => {
    const events = map([request(), success("built", { stdout: "built" })]);
    expect(onlyCommands(events)).toMatchObject([
      {
        id: `${SESSION}:c-call-1:command.started`,
        type: "command.started",
        actor: "assistant",
        callId: "call-1",
        occurredAt: at(0).timestamp,
        inferred: false,
        payload: { command: "bun run build", cwd: "/work/demo/web" },
      },
      {
        id: `${SESSION}:t-call-1:command.completed`,
        type: "command.completed",
        actor: "tool",
        callId: "call-1",
        occurredAt: at(2).timestamp,
        payload: { output: "built", durationMs: 2000 },
      },
    ]);
  });

  it("is a detail of its tool call, so it is counted once", () => {
    const events = map([request(), success("built")]).filter((event) => event.callId !== null);
    expect(events.filter((event) => event.parentEventId === null).map(({ type }) => type)).toEqual([
      "tool.call.started",
      "tool.call.completed",
    ]);
    expect(onlyCommands(events).map((event) => event.parentEventId)).toEqual([
      `${SESSION}:c-call-1:tool.call.started`,
      `${SESSION}:t-call-1:tool.call.completed`,
    ]);
  });

  it.each<[string, number | null]>([
    ["Exit code 3\nnot found", 3],
    ["Exit code 1", 1],
    ["<tool_use_error>Something else went wrong</tool_use_error>", null],
    ["The log says:\nExit code 3", null],
  ])("that fails with %j has exit code %p", (output, exitCode) => {
    const events = map([request(), failure(output)]);
    expect(onlyCommands(events)[1]).toMatchObject({
      type: "command.failed",
      parentEventId: `${SESSION}:t-call-1:tool.call.failed`,
      payload: { reason: "error", output, exitCode, durationMs: 2000 },
    });
  });

  it("that the user interrupts has no exit code", () => {
    const output = "The user doesn't want to proceed with this tool use.";
    const stopped = { toolDenialKind: "user-rejected", toolCallEnded: "stopped_during_run" };
    expect(onlyCommands(map([request(), failure(output, stopped)]))[1]).toMatchObject({
      type: "command.failed",
      payload: { reason: "interrupted", output, exitCode: null, durationMs: 2000 },
    });
  });

  it("that is refused has no exit code or duration", () => {
    // The words can be the user's own.
    const refused = { toolDenialKind: "user-rejected", toolDenialByPerson: true };
    expect(onlyCommands(map([request(), failure("Exit code 1", refused)]))[1]).toMatchObject({
      type: "command.failed",
      payload: { reason: "refused", exitCode: null, durationMs: null },
    });
  });

  it("without a result has only its start", () => {
    expect(onlyCommands(map([request()])).map(({ type }) => type)).toEqual(["command.started"]);
  });

  it("can run in PowerShell", () => {
    const events = map([request("Get-Date", "call-1", "PowerShell"), success("today")]);
    expect(onlyCommands(events)).toHaveLength(2);
  });

  it("has the full text of a cut output", () => {
    const cut = "<persisted-output>\nOutput too large. Full output saved to: /x/b1.txt\n\n1\n";
    const events = map([request(), success(cut)], { fullOutput: "all of it" });
    expect(onlyCommands(events)[1]?.payload).toMatchObject({ output: "all of it" });
  });

  it("has the text of an output that is a list of blocks", () => {
    const blocks = [{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }];
    const events = map([request(), success(blocks)]);
    expect(onlyCommands(events)[1]?.payload).toMatchObject({ output: "a\nb" });
  });

  it("finds its call when parallel results arrive in another order", () => {
    const events = map([
      request("one", "call-1"),
      request("two", "call-2"),
      failure("Exit code 2", {}, "call-2"),
      success("1", undefined, "call-1"),
    ]);
    expect(onlyCommands(events).slice(2)).toMatchObject([
      { type: "command.failed", callId: "call-2" },
      { type: "command.completed", callId: "call-1" },
    ]);
  });
});

describe("a command in the background", () => {
  const texts = [
    "Command running in background with ID: b1. Output is being written to: /x/b1.output.",
    "Command did not complete within its 1s timeout and was moved to the background (ID: b1).",
    "Command was manually backgrounded by user with ID: b1. Output is being written to: /x/b1.output.",
  ];

  it.each(texts)("is not completed yet: %s", (text) => {
    const events = map([request(), success(text, { stdout: "", backgroundTaskId: "b1" })]);
    expect(onlyCommands(events).map(({ type }) => type)).toEqual(["command.started"]);
    expect(events.at(-1)?.type).toBe("tool.call.completed");
  });

  it.each(texts)("is recognised in a subagent, which has no details: %s", (text) => {
    const events = map([request(), success(text)], { file: SUBAGENT_FILE });
    expect(onlyCommands(events).map(({ type }) => type)).toEqual(["command.started"]);
  });

  it("is not confused with one that prints the same words", () => {
    const events = map([request(), success(texts[0], { stdout: texts[0] })]);
    expect(onlyCommands(events).at(-1)?.type).toBe("command.completed");
  });
});

describe("a command that runs tests", () => {
  const onlyTests = (events: AgentEvent[]) => events.filter(({ type }) => type.startsWith("test."));

  it("has test events, which are details of the command", () => {
    const events = map([request("npm test"), success("ok")]);
    expect(onlyTests(events)).toMatchObject([
      {
        type: "test.started",
        actor: "assistant",
        callId: "call-1",
        parentEventId: `${SESSION}:c-call-1:command.started`,
        inferred: true,
      },
      {
        type: "test.completed",
        actor: "tool",
        callId: "call-1",
        parentEventId: `${SESSION}:t-call-1:command.completed`,
        inferred: true,
      },
    ]);
  });

  it("says that the tests failed", () => {
    const events = map([request("npm test"), failure("Exit code 1")]);
    expect(onlyTests(events).at(-1)).toMatchObject({
      type: "test.failed",
      parentEventId: `${SESSION}:t-call-1:command.failed`,
    });
  });

  it.each([
    ["npm test | tail", success("1 failed")],
    ["npm test | tail", failure("Exit code 1")],
    ["npm test", success("Command running in background with ID: b1.", { backgroundTaskId: "b1" })],
  ])("has only its start when nothing says how the tests ended: %s", (command, result) => {
    const events = map([request(command), result]);
    expect(onlyTests(events).map(({ type }) => type)).toEqual(["test.started"]);
  });

  it("has them when the result was written first", () => {
    const events = map([success("ok"), request("npm test")]);
    expect(onlyTests(events).map(({ type }) => type)).toEqual(["test.started", "test.completed"]);
  });
});

it("is not reported for other tools, or for a result whose request was lost", () => {
  const read = toolCall("c1", "p1", "call-1", "Read", { file_path: "/work/demo/a" });
  expect(onlyCommands(map([read, success("tick")]))).toEqual([]);
  expect(onlyCommands(map([success("tick")]))).toEqual([]);
});
