import { describe, expect, it } from "bun:test";
import {
  type AgentEvent,
  type AgentEventOf,
  type AgentEventType,
  agentEventSchema,
  eventId,
} from "./event.ts";

const SESSION = "session-1";

/** Fields that most examples share. Each example adds its own type, links and payload. */
function envelope<T extends AgentEventType>(type: T, record: string) {
  return {
    id: eventId(SESSION, { uuid: record }, type),
    schemaVersion: 1 as const,
    sessionId: SESSION,
    repository: { path: "/work/demo", branch: "main" },
    source: { name: "claude-code", version: "2.1.357" },
    subagent: null,
    sequence: 0,
    occurredAt: "2026-01-02T03:04:05.678Z",
    receivedAt: "2026-01-02T03:04:05.700Z",
    actor: "assistant" as const,
    inferred: false,
    copiedByFork: false,
    raw: { file: "session-1.jsonl", offset: 0 },
    type,
  };
}

const standalone = { callId: null, parentEventId: null };
const ofCall = { callId: "call-1", parentEventId: null };
const detailOf = (parent: AgentEventType, record: string) => ({
  callId: "call-1",
  parentEventId: eventId(SESSION, { uuid: record }, parent),
});

const modelResponse = {
  id: "msg-1",
  model: "some-model",
  usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheCreationTokens: 0 },
};

const commandFailed: AgentEventOf<"command.failed"> = {
  ...envelope("command.failed", "r2"),
  ...detailOf("tool.call.failed", "r2"),
  payload: { reason: "error", output: "1 test failed", exitCode: 1, durationMs: 1200 },
};

const toolCallStarted: AgentEventOf<"tool.call.started"> = {
  ...envelope("tool.call.started", "r1"),
  ...ofCall,
  payload: { tool: "Bash", input: { command: "bun test" }, modelResponse },
};

const testFailed: AgentEventOf<"test.failed"> = {
  ...envelope("test.failed", "r2"),
  ...detailOf("command.failed", "r2"),
  inferred: true,
  payload: {},
};

/** One valid example per type. The mapped type makes a missing one a type error. */
const examples: { [T in AgentEventType]: AgentEventOf<T> } = {
  "session.started": { ...envelope("session.started", "r0"), ...standalone, payload: {} },
  "session.resumed": { ...envelope("session.resumed", "r0"), ...standalone, payload: {} },
  "session.forked": {
    ...envelope("session.forked", "r0"),
    ...standalone,
    payload: { parentSessionId: "session-0" },
  },
  "session.named": {
    ...envelope("session.named", "r0"),
    ...standalone,
    payload: { name: "Fix the clock" },
  },
  "session.interrupted": {
    ...envelope("session.interrupted", "r0"),
    ...standalone,
    inferred: true,
    payload: {},
  },
  "prompt.submitted": {
    ...envelope("prompt.submitted", "r0"),
    ...standalone,
    actor: "user",
    payload: { text: "Fix the failing test" },
  },
  "message.relayed": {
    ...envelope("message.relayed", "r0"),
    ...standalone,
    actor: "user",
    payload: { text: "Fix the failing test" },
  },
  "assistant.message": {
    ...envelope("assistant.message", "r0"),
    ...standalone,
    payload: { text: "Looking now.", modelResponse, error: null },
  },
  "context.compacted": {
    ...envelope("context.compacted", "r0"),
    ...standalone,
    payload: {
      removed: "conversation",
      trigger: "auto",
      tokensBefore: 160_000,
      tokensAfter: null,
      durationMs: null,
    },
  },
  "model.changed": {
    ...envelope("model.changed", "r0"),
    ...standalone,
    payload: {
      from: "model-a",
      to: "model-b",
      reason: "refusal",
      refusalCategory: null,
      onlyThisReply: false,
      message: "Switched to Model B.",
    },
  },
  "subagents.stopped": { ...envelope("subagents.stopped", "r0"), ...standalone, payload: {} },
  "agent.notice": {
    ...envelope("agent.notice", "r0"),
    ...standalone,
    payload: { level: "warning", text: "Unknown command: /tidy" },
  },
  "tool.call.started": toolCallStarted,
  "tool.call.completed": {
    ...envelope("tool.call.completed", "r2"),
    ...ofCall,
    payload: { output: [{ type: "text", text: "ok" }], durationMs: 20, approvalWaitMs: 4000 },
  },
  "tool.call.failed": {
    ...envelope("tool.call.failed", "r2"),
    ...ofCall,
    payload: { reason: "refused", output: "Not allowed", durationMs: null, approvalWaitMs: null },
  },
  "command.started": {
    ...envelope("command.started", "r1"),
    ...detailOf("tool.call.started", "r1"),
    payload: { command: "bun test", cwd: "/work/demo" },
  },
  "command.completed": {
    ...envelope("command.completed", "r2"),
    ...detailOf("tool.call.completed", "r2"),
    payload: { output: "", durationMs: null },
  },
  "command.failed": commandFailed,
  "file.changed": {
    ...envelope("file.changed", "r2"),
    ...detailOf("tool.call.completed", "r2"),
    payload: { path: "/work/demo/a.ts", operation: "modified", diff: "@@ -1 +1 @@\n-a\n+b" },
  },
  "test.started": {
    ...envelope("test.started", "r1"),
    ...detailOf("command.started", "r1"),
    inferred: true,
    payload: {},
  },
  "test.completed": {
    ...envelope("test.completed", "r2"),
    ...detailOf("command.completed", "r2"),
    inferred: true,
    payload: {},
  },
  "test.failed": testFailed,
  "approval.granted": {
    ...envelope("approval.granted", "r1"),
    ...ofCall,
    actor: "user",
    payload: { decidedBy: "user" },
  },
  "approval.denied": {
    ...envelope("approval.denied", "r1"),
    ...ofCall,
    actor: "system",
    payload: { decidedBy: "policy" },
  },
  "model.request.failed": {
    ...envelope("model.request.failed", "r0"),
    ...standalone,
    actor: "system",
    payload: { message: "Overloaded", status: 529, code: null, attempt: 1, maxAttempts: 10 },
  },
  "hook.failed": {
    ...envelope("hook.failed", "r0"),
    ...ofCall,
    actor: "system",
    payload: {
      hookEvent: "PreToolUse",
      command: "lint",
      reason: "error",
      output: "not found",
      exitCode: 127,
      durationMs: 5,
    },
  },
  "hook.blocked": {
    ...envelope("hook.blocked", "r0"),
    ...standalone,
    actor: "system",
    payload: { hookEvent: "Stop", command: null, message: "Run the tests", endedTurn: false },
  },
  "goal.updated": {
    ...envelope("goal.updated", "r0"),
    ...standalone,
    actor: "system",
    payload: { status: "not-reached", goal: "All tests pass", reason: "One test fails" },
  },
  "collector.warning": {
    ...envelope("collector.warning", "r0"),
    ...standalone,
    actor: "collector",
    payload: { code: "unreadable-line", message: "The line is not valid JSON" },
  },
  unmapped: {
    ...envelope("unmapped", "r0"),
    ...standalone,
    actor: "collector",
    payload: { recordType: "something-new" },
  },
};

/** Paths of the fields that validation complains about. */
function problems(value: unknown): string[] {
  const result = agentEventSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

describe("valid events", () => {
  it.each(Object.values(examples))("accepts $type unchanged", (event: AgentEvent) => {
    expect(agentEventSchema.parse(event)).toEqual(event);
  });

  it("accepts an event with everything optional missing", () => {
    const event: AgentEvent = {
      ...toolCallStarted,
      repository: { path: "/work/demo", branch: null },
      source: { name: "claude-code", version: null },
      occurredAt: null,
      raw: null,
      payload: { tool: "Bash", input: {}, modelResponse: null },
    };
    expect(problems(event)).toEqual([]);
  });

  it("accepts a subagent event, linked to the call that launched it", () => {
    const subagent = { id: "agent-1", launchedByCallId: "call-0" };
    expect(problems({ ...toolCallStarted, subagent })).toEqual([]);
  });

  it("accepts the second event of one type from the same record", () => {
    const id = eventId(SESSION, { uuid: "r1" }, "tool.call.started", 1);
    expect(problems({ ...toolCallStarted, id })).toEqual([]);
  });
});

describe("invalid events", () => {
  it.each([[null], ["event"], [{}], [[]]])("rejects %j", (value) => {
    expect(agentEventSchema.safeParse(value).success).toBe(false);
  });

  it.each<[string, object, string]>([
    ["an unknown type", { type: "session.ended" }, "type"],
    ["another schema version", { schemaVersion: 2 }, "schemaVersion"],
    ["a missing receipt time", { receivedAt: undefined }, "receivedAt"],
    ["a time that is not UTC", { occurredAt: "2026-01-02T03:04:05.678+01:00" }, "occurredAt"],
    ["a time without milliseconds", { occurredAt: "2026-01-02T03:04:05Z" }, "occurredAt"],
    ["a negative sequence", { sequence: -1 }, "sequence"],
    ["an unknown actor", { actor: "robot" }, "actor"],
    ["a tool call without a call ID", { callId: null }, "callId"],
    ["a tool call with a parent event", { parentEventId: "x" }, "parentEventId"],
    ["an ID from another session", { sessionId: "session-2" }, "id"],
    ["an ID for another type", { id: `${SESSION}:r1:tool.call.failed` }, "id"],
    ["an ID with a malformed index", { id: `${SESSION}:r1:tool.call.started.1.2` }, "id"],
    ["an ID without a record", { id: `${SESSION}:tool.call.started` }, "id"],
  ])("rejects %s", (_, change, path) => {
    expect(problems({ ...toolCallStarted, ...change })).toContain(path);
  });

  it("rejects fields it does not know", () => {
    expect(agentEventSchema.safeParse({ ...toolCallStarted, severity: "high" }).success).toBe(
      false,
    );
    const payload = { ...commandFailed.payload, signal: "SIGTERM" };
    expect(problems({ ...commandFailed, payload })).toContain("payload");
  });

  it("rejects a payload from another type", () => {
    expect(problems({ ...commandFailed, payload: { text: "hello" } })).toContain("payload.output");
  });

  it("rejects a command without a parent, or with one from another record", () => {
    expect(problems({ ...commandFailed, parentEventId: null })).toContain("parentEventId");
    const parentEventId = eventId(SESSION, { uuid: "r1" }, "tool.call.failed");
    expect(problems({ ...commandFailed, parentEventId })).toContain("parentEventId");
  });

  it("rejects a test whose parent is the tool call instead of the command", () => {
    const parentEventId = eventId(SESSION, { uuid: "r2" }, "tool.call.failed");
    expect(problems({ ...testFailed, parentEventId })).toContain("parentEventId");
  });

  it("rejects a test that is not marked as inferred", () => {
    expect(problems({ ...testFailed, inferred: false })).toContain("inferred");
  });
});

describe("eventId", () => {
  it("is the same for the same record and type", () => {
    expect(eventId("s", { uuid: "r" }, "unmapped")).toBe("s:r:unmapped");
  });

  it("tells apart the same offset in different transcripts of one session", () => {
    const type = "collector.warning";
    const main = eventId("s", { offset: 0, subagentId: null }, type);
    const sub = eventId("s", { offset: 0, subagentId: "a1" }, type);
    expect(main).toBe("s:main@0:collector.warning");
    expect(sub).toBe("s:a1@0:collector.warning");
  });

  it("adds an index from the second event of one type", () => {
    expect(eventId("s", { uuid: "r" }, "file.changed", 0)).toBe("s:r:file.changed");
    expect(eventId("s", { uuid: "r" }, "file.changed", 1)).toBe("s:r:file.changed.1");
  });
});
