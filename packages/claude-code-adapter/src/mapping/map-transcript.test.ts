import { describe, expect, it } from "bun:test";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import {
  attachment,
  costState,
  FILE,
  prompt,
  reply,
  SESSION,
  sessionDetails,
  storedLines,
  userMessage,
} from "./sample-lines.ts";

/** Maps a whole transcript and checks every event against the schema. */
function map(records: (JsonObject | string)[], file = FILE): AgentEvent[] {
  const mapLine = createTranscriptMapper(file, {
    repositoryPath: "/work/demo",
    launchedByCallId: file === FILE ? null : "call-1",
  });
  const events = storedLines(records, file).flatMap(mapLine);
  for (const event of events) expect(agentEventSchema.parse(event)).toEqual(event);
  return events;
}

/** One word per event: its type, and whether it was inferred or copied. */
function outline(events: AgentEvent[]): string[] {
  return events.map(
    ({ type, inferred, copiedByFork }) =>
      `${type}${inferred ? " (inferred)" : ""}${copiedByFork ? " (copied)" : ""}`,
  );
}

function prompts(events: AgentEvent[]): string[] {
  return events.flatMap((event) => (event.type === "prompt.submitted" ? [event.payload.text] : []));
}

const conversation = [prompt("p1", null, "Fix the clock"), reply("r1", "p1", "Done.")];

describe("events", () => {
  it("fills in where an event came from", () => {
    const [started, submitted] = map(conversation);
    expect(started).toMatchObject({ type: "session.started", sequence: 0 });
    expect(submitted).toEqual({
      id: `${SESSION}:p1:prompt.submitted`,
      schemaVersion: 1,
      sessionId: SESSION,
      repository: { path: "/work/demo", branch: "main" },
      source: { name: "claude-code", version: "2.1.357" },
      subagent: null,
      sequence: 1,
      occurredAt: "2026-01-02T03:04:05.678Z",
      receivedAt: "2026-01-02T03:04:05.700Z",
      actor: "user",
      inferred: false,
      copiedByFork: false,
      raw: { file: FILE, offset: 0 },
      callId: null,
      parentEventId: null,
      type: "prompt.submitted",
      payload: { text: "Fix the clock" },
    });
  });

  it("are the same when the lines are mapped again, with unique IDs and rising sequence", () => {
    const records = [
      ...conversation,
      { type: "from-the-future" },
      { type: "from-the-future" },
      prompt("p2", "r1", "Cancelled"),
      costState,
      prompt("p3", "r1", "And the alarm"),
    ];
    const events = map(records);
    expect(map(records)).toEqual(events);
    expect(new Set(events.map((event) => event.id)).size).toBe(events.length);
    const sequence = events.map((event) => event.sequence);
    expect(sequence).toEqual([...new Set(sequence)].sort((a, b) => a - b));
  });

  it("have no branch when none is checked out", () => {
    const [event] = map([prompt("p1", null, "Hello", { gitBranch: "HEAD" })]);
    expect(event?.repository.branch).toBeNull();
  });
});

describe("sessions", () => {
  it("start once", () => {
    expect(outline(map([...conversation, prompt("p2", "r1", "Thanks")]))).toEqual([
      "session.started",
      "prompt.submitted",
      "assistant.message",
      "prompt.submitted",
    ]);
  });

  it("are resumed when there is activity after Claude Code left", () => {
    const events = map([...conversation, costState, costState, prompt("p2", "r1", "One more")]);
    expect(outline(events).slice(3)).toEqual(["session.resumed (inferred)", "prompt.submitted"]);
  });

  it("do not get an end that nobody recorded", () => {
    expect(outline(map([...conversation, costState]))).toEqual([
      "session.started",
      "prompt.submitted",
      "assistant.message",
    ]);
  });
});

describe("forks", () => {
  const forked = [
    "prompt.submitted (copied)",
    "assistant.message (copied)",
    "session.interrupted (copied)",
    "session.forked",
    "prompt.submitted",
    "assistant.message",
  ];
  const marker = [{ type: "text", text: "[Request interrupted by user]" }];

  it("made with /branch mark what they repeat", () => {
    const forkedFrom = { sessionId: "session-0" };
    const events = map([
      prompt("p1", null, "Fix the clock", { forkedFrom }),
      reply("r1", "p1", "Working on", { forkedFrom }),
      userMessage("i1", "r1", marker, { forkedFrom }),
      prompt("p2", "i1", "Try another way"),
      reply("r2", "p2", "Done."),
    ]);
    expect(outline(events)).toEqual(forked);
    expect(events[3]?.payload).toEqual({ parentSessionId: "session-0" });
  });

  it("made with --fork-session mark what they repeat", () => {
    const promptId = "prompt-p2";
    const events = map([
      prompt("p1", null, "Fix the clock", { promptId }),
      reply("r1", "p1", "Working on", { requestSessionId: "session-0" }),
      userMessage("i1", "r1", marker, { promptId }),
      prompt("p2", "i1", "Try another way"),
      reply("r2", "p2", "Done."),
    ]);
    expect(outline(events)).toEqual(forked);
    expect(events[3]?.payload).toEqual({ parentSessionId: "session-0" });
  });

  it("made in the desktop app mark what they repeat", () => {
    const sessionId = "session-0";
    const events = map([
      prompt("p1", null, "Fix the clock", { sessionId }),
      reply("r1", "p1", "Working on", { sessionId }),
      { type: "file-history-snapshot" },
      userMessage("i1", "r1", marker, { sessionId }),
      prompt("p2", "i1", "Try another way"),
      reply("r2", "p2", "Done."),
    ]);
    expect(outline(events)).toEqual(forked);
    expect(events[3]?.payload).toEqual({ parentSessionId: "session-0" });
  });

  it("made in the desktop app can hold their own session details between what they repeat", () => {
    const sessionId = "session-0";
    const events = map([
      ...sessionDetails,
      prompt("p1", null, "Fix the clock", { sessionId }),
      reply("r1", "p1", "Working on", { sessionId }),
      ...sessionDetails,
      userMessage("i1", "r1", marker, { sessionId: undefined }),
      prompt("p2", "i1", "Try another way"),
      reply("r2", "p2", "Done."),
    ]);
    expect(outline(events)).toEqual(forked);
  });

  it("made in the desktop app from such a fork name the closest parent", () => {
    const events = map([
      prompt("p1", null, "One", { sessionId: "session-a" }),
      prompt("p2", "p1", "Two", { sessionId: "session-b" }),
      prompt("p3", "p2", "Three"),
    ]);
    expect(events.find((event) => event.type === "session.forked")?.payload).toEqual({
      parentSessionId: "session-b",
    });
  });

  it("are not assumed when another session's ID appears after the session's own messages", () => {
    const events = map([...conversation, prompt("p2", "r1", "Two", { sessionId: "session-0" })]);
    expect(events.some((event) => event.copiedByFork)).toBe(false);
  });

  it("of a fork name the closest parent", () => {
    const promptId = "prompt-p3";
    const events = map([
      prompt("p1", null, "One", { promptId }),
      reply("r1", "p1", "1", { requestSessionId: "session-a" }),
      prompt("p2", "r1", "Two", { promptId }),
      reply("r2", "p2", "2", { requestSessionId: "session-b" }),
      prompt("p3", "r2", "Three"),
    ]);
    expect(events.find((event) => event.type === "session.forked")?.payload).toEqual({
      parentSessionId: "session-b",
    });
  });

  it("have no parent when nothing names it", () => {
    const events = map([
      prompt("p1", null, "One", { promptId: "prompt-p2" }),
      prompt("p2", "p1", "Two"),
    ]);
    expect(events[1]).toMatchObject({
      type: "session.forked",
      payload: { parentSessionId: null },
    });
  });
});

describe("interruptions", () => {
  it.each(["[Request interrupted by user]", "[Request interrupted by user for tool use]"])(
    "come from the marker %s",
    (text) => {
      const events = map([...conversation, userMessage("i1", "r1", [{ type: "text", text }])]);
      expect(outline(events).slice(3)).toEqual(["session.interrupted"]);
    },
  );

  it("are inferred when the next prompt does not follow the last one", () => {
    const events = map([
      ...conversation,
      prompt("p2", "r1", "Cancelled"),
      attachment("a1", "p2", { type: "date" }),
      prompt("p3", "r1", "Instead"),
    ]);
    expect(outline(events).slice(3)).toEqual([
      "prompt.submitted",
      "session.interrupted (inferred)",
      "prompt.submitted",
    ]);
    expect(events[4]?.occurredAt).toBeNull();
  });

  it("are inferred for the very first prompt", () => {
    const events = map([prompt("p1", null, "Cancelled"), prompt("p2", null, "Instead")]);
    expect(outline(events)).toContain("session.interrupted (inferred)");
  });

  it("are inferred when a resumed session fills in an empty reply", () => {
    const message = {
      model: "<synthetic>",
      content: [{ type: "text", text: "No response requested." }],
    };
    const events = map([
      prompt("p1", null, "Cancelled"),
      costState,
      reply("r1", "p1", "", { message }),
      prompt("p2", "r1", "Instead"),
    ]);
    expect(outline(events).slice(2)).toEqual([
      "session.interrupted (inferred)",
      "session.resumed (inferred)",
      "prompt.submitted",
    ]);
  });

  it.each<[string, JsonObject[]]>([
    ["the user goes back to an answered prompt", [...conversation, prompt("p2", null, "Again")]],
    ["two prompts are sent together", [prompt("p1", null, "One"), prompt("p2", "p1", "Two")]],
    [
      "the conversation is compacted before the reply",
      [
        prompt("p1", null, "Go on"),
        { type: "system", uuid: "c1", parentUuid: null, logicalParentUuid: "p1" },
        userMessage("s1", "c1", "Summary", { isCompactSummary: true }),
        reply("r1", "s1", "Done."),
        prompt("p2", "r1", "Thanks"),
      ],
    ],
    ["the last prompt has no reply yet", [prompt("p1", null, "Hello")]],
  ])("are not inferred when %s", (_, records) => {
    expect(outline(map(records)).join()).not.toContain("interrupted");
  });
});

describe("prompts", () => {
  it("keep the full text", () => {
    const text = `  ${"long line\n".repeat(5000)}<b>end</b> `;
    expect(prompts(map([prompt("p1", null, text)]))).toEqual([text]);
  });

  it("keep what the user wrote after something that was added to the same text", () => {
    const reminder = "<system-reminder>\nBe nice\n</system-reminder>\n";
    const selection = "<ide_selection>a.ts</ide_selection>";
    const textOf = (content: string | JsonObject[]) => prompts(map([prompt("p1", null, content)]));

    expect(textOf(`${reminder}${selection}\nFix the bug`)).toEqual(["Fix the bug"]);
    expect(textOf([{ type: "text", text: `${reminder}Fix the bug` }])).toEqual(["Fix the bug"]);
    expect(textOf(`Why is ${selection} here?`)).toEqual([`Why is ${selection} here?`]);
    expect(textOf(`${reminder}<task-notification>Done</task-notification>`)).toEqual([]);
  });

  it("join the user's text blocks, without what an editor added", () => {
    const content = [
      { type: "text", text: "<ide_opened_file>notes.md</ide_opened_file>" },
      { type: "text", text: "What is this?" },
      { type: "image", source: {} },
      { type: "text", text: "And this?" },
    ];
    expect(prompts(map([prompt("p1", null, content)]))).toEqual(["What is this?\nAnd this?"]);
  });

  it("say which images and documents were sent along", () => {
    const image = { type: "image", source: { type: "base64", data: "invented" } };
    const document = { type: "document", source: { type: "base64", data: "invented" } };
    const text = { type: "text", text: "Compare these" };
    const queued = { type: "queued_command", commandMode: "prompt", prompt: [text, image] };
    const events = map([
      prompt("p1", null, [image]),
      prompt("p2", "p1", [text, image, document, image]),
      attachment("a1", "p2", queued),
      prompt("p3", "a1", [text]),
    ]);
    const payloads = events.flatMap(({ type, payload }) =>
      type === "prompt.submitted" ? [payload] : [],
    );
    expect(payloads).toEqual([
      { text: "", attachments: ["image"] },
      { text: "Compare these", attachments: ["image", "document", "image"] },
      { text: "Compare these", attachments: ["image"] },
      { text: "Compare these" },
    ]);
  });

  it("show commands as they were typed", () => {
    const command = (args: string) =>
      `<command-message>tidy</command-message>\n<command-name>/tidy</command-name>${args}`;
    const events = map([
      prompt("p1", null, command("\n<command-args>the shed</command-args>")),
      prompt("p2", "p1", command("")),
      userMessage("p3", "p2", "<bash-input>ls</bash-input>"),
    ]);
    expect(prompts(events)).toEqual(["/tidy the shed", "/tidy", "!ls"]);
  });

  it("include one sent while the agent was working", () => {
    const queued = { type: "queued_command", commandMode: "prompt", origin: { kind: "human" } };
    const events = map([
      ...conversation,
      attachment("a1", "r1", { ...queued, prompt: "Also this" }),
      attachment("a2", "a1", { ...queued, prompt: [{ type: "text", text: "And that" }] }),
    ]);
    expect(prompts(events).slice(1)).toEqual(["Also this", "And that"]);
  });

  it.each<[string, JsonObject]>([
    [
      "a background task notification",
      userMessage("x", "r1", "Task finished", { origin: { kind: "task-notification" } }),
    ],
    [
      "a notification without an origin",
      userMessage("x", "r1", "<task-notification>\n<task-id>1</task-id></task-notification>"),
    ],
    [
      "a notification that arrived while the agent was working",
      attachment("x", "r1", {
        type: "queued_command",
        commandMode: "task-notification",
        prompt: "Task finished",
      }),
    ],
    ["the text a command expands to", userMessage("x", "r1", "Tidy up.", { isMeta: true })],
    ["a summary after compacting", userMessage("x", "r1", "So far…", { isCompactSummary: true })],
    ["a command that is not sent", userMessage("x", "r1", "<command-name>/clear</command-name>")],
    ["command output", userMessage("x", "r1", "<local-command-stdout>ok</local-command-stdout>")],
    ["shell output", userMessage("x", "r1", "<bash-stdout>ok</bash-stdout><bash-stderr>")],
    ["a tool result", userMessage("x", "r1", [{ type: "tool_result", content: "ok" }])],
    ["an attachment", attachment("x", "r1", { type: "date" })],
  ])("leave out %s", (_, record) => {
    expect(outline(map([...conversation, record]))).toEqual(outline(map(conversation)));
  });
});

describe("assistant messages", () => {
  const usage = {
    input_tokens: 10,
    output_tokens: 20,
    cache_read_input_tokens: 30,
    cache_creation_input_tokens: 40,
  };
  const modelResponse = {
    id: "msg-1",
    model: "some-model",
    usage: { inputTokens: 10, outputTokens: 20, cacheReadTokens: 30, cacheCreationTokens: 40 },
  };

  /** One record of a model response, which has one block of it. */
  function part(uuid: string, parentUuid: string, block: JsonObject, id = "msg-1") {
    return reply(uuid, parentUuid, "", {
      message: { id, model: "some-model", content: [block], usage },
    });
  }

  function messages(events: AgentEvent[]) {
    return events.flatMap((event) => (event.type === "assistant.message" ? [event] : []));
  }

  it("keep the full text, the model and the usage", () => {
    const text = `  ${"long line\n".repeat(5000)}end `;
    const [message] = messages(map([part("r1", "p1", { type: "text", text })]));
    expect(message).toMatchObject({
      id: `${SESSION}:r1:assistant.message`,
      actor: "assistant",
      payload: { text, modelResponse, error: null },
    });
  });

  it("split across lines name the same response, so its usage counts once", () => {
    const events = messages(
      map([
        prompt("p1", null, "Fix the clock"),
        part("r1", "p1", { type: "thinking", thinking: "Hidden" }),
        part("r2", "r1", { type: "text", text: "First" }),
        part("r3", "r2", { type: "tool_use", id: "call-1", name: "Bash", input: {} }),
        part("r4", "r3", { type: "text", text: "Second" }),
        part("r5", "r4", { type: "text", text: "Third" }, "msg-2"),
      ]),
    );
    expect(events.map(({ payload }) => [payload.text, payload.modelResponse?.id])).toEqual([
      ["First", "msg-1"],
      ["Second", "msg-1"],
      ["Third", "msg-2"],
    ]);

    const outputTokens = new Map(
      events.map(({ payload }) => [
        payload.modelResponse?.id,
        payload.modelResponse?.usage?.outputTokens ?? 0,
      ]),
    );
    expect([...outputTokens.values()]).toEqual([20, 20]);
  });

  it("have no usage when the line does not state it", () => {
    const message = { id: "msg-1", model: "some-model", content: "Hello" };
    const [event] = messages(map([reply("r1", "p1", "", { message })]));
    expect(event?.payload.modelResponse).toEqual({ id: "msg-1", model: "some-model", usage: null });
  });

  it("show a failed request as an error, not as a model response", () => {
    const text = "API Error: 400";
    const message = { id: "x", model: "<synthetic>", content: [{ type: "text", text }], usage };
    const failed = (more: JsonObject) =>
      messages(map([reply("r1", "p1", "", { message, isApiErrorMessage: true, ...more })]))[0];
    expect(failed({ error: "rate_limit" })?.payload).toEqual({
      text,
      modelResponse: null,
      error: "rate_limit",
    });
    expect(failed({})?.payload.error).toBe("unknown");
    const namesModel = { ...message, model: "some-model" };
    expect(failed({ message: namesModel })?.payload.modelResponse).toBeNull();
  });

  it.each<[string, JsonObject]>([
    ["thinking", { type: "thinking", thinking: "Hidden" }],
    ["tool calls", { type: "tool_use", id: "call-1", name: "Bash", input: {} }],
    ["blank text", { type: "text", text: "\n\n" }],
  ])("leave out %s", (_, block) => {
    expect(messages(map([part("r1", "p1", block)]))).toEqual([]);
  });

  it("leave out the empty reply that a resumed session fills in", () => {
    const content = [{ type: "text", text: "No response requested." }];
    const message = { id: "x", model: "<synthetic>", content };
    expect(messages(map([reply("r1", "p1", "", { message })]))).toEqual([]);
  });
});

describe("subagents", () => {
  const file = `/transcripts/-work-demo/${SESSION}/subagents/agent-a1.jsonl`;

  it("have no session or prompt events, but can be interrupted", () => {
    const text = "[Request interrupted by user]";
    const events = map([...conversation, userMessage("i1", "r1", [{ type: "text", text }])], file);
    expect(outline(events)).toEqual(["assistant.message", "session.interrupted"]);
    expect(events[1]).toMatchObject({
      type: "session.interrupted",
      sessionId: SESSION,
      subagent: { id: "a1", launchedByCallId: "call-1" },
    });
  });
});

describe("a workflow's subagent", () => {
  it("belongs to the session that ran the workflow, and is not a copy", () => {
    const file = `/transcripts/-work-demo/${SESSION}/subagents/workflows/wf_1/agent-a1.jsonl`;
    const mapLine = createTranscriptMapper(file, {
      repositoryPath: "/work/demo",
      launchedByCallId: null,
    });
    const events = storedLines([reply("s1", "s0", "Done")], file).flatMap(mapLine);
    expect(events).toMatchObject([
      { sessionId: SESSION, subagent: { id: "a1" }, copiedByFork: false },
    ]);
  });
});

describe("other lines", () => {
  it("give no event for known bookkeeping", () => {
    expect(map([{ type: "mode", mode: "normal" }, { type: "file-history-snapshot" }])).toEqual([]);
  });

  it("give no event for the data flow records of a browser session", () => {
    const records = [...conversation, { type: "data-flow-records", sessionId: SESSION }];
    expect(map(records)).toEqual(map(conversation));
  });

  it("give no event for session details repeated around every request", () => {
    const records = conversation.flatMap((record) => [...sessionDetails, record]);
    expect(outline(map(records))).toEqual(outline(map(conversation)));
  });

  it("become unmapped when the type is not known", () => {
    const events = map([{ type: "from-the-future" }, { note: "no type" }]);
    expect(events.map((event) => event.payload)).toEqual([
      { recordType: "from-the-future" },
      { recordType: null },
    ]);
    expect(events[0]?.id).toBe(`${SESSION}:main@0:unmapped`);
  });

  it("become unmapped when something inside a known record is not known", () => {
    const events = map([
      { type: "system", subtype: "new" },
      { type: "attachment", attachment: { type: "new" } },
      { type: "assistant", message: { content: [{ type: "new" }, { type: "new" }] } },
    ]);
    const unmapped = events.filter(({ type }) => type === "unmapped");
    expect(unmapped.map(({ payload }) => payload)).toEqual([
      { recordType: "system record: new" },
      { recordType: "attachment: new" },
      { recordType: "reply block: new" },
    ]);
  });

  it("become unmapped when a stop hook failed, and not when it worked", () => {
    const hooks = { type: "system", subtype: "stop_hook_summary", hookErrors: [] };
    expect(map([hooks])).toEqual([]);
    expect(map([{ ...hooks, hookErrors: ["failed"] }])).toMatchObject([{ type: "unmapped" }]);
  });

  it("give no event for progress, also when it repeats the work of a subagent", () => {
    const progress = (type: string) => ({ type: "progress", data: { type } });
    expect(map([progress("hook_progress"), progress("agent_progress")])).toEqual([]);
  });

  it("know the blocks of tools that run on the server", () => {
    const content = [
      { type: "server_tool_use", id: "srv-1", name: "web_search", input: { query: "clocks" } },
      { type: "web_search_tool_result", tool_use_id: "srv-1", content: [] },
    ];
    const events = map([{ type: "assistant", message: { content } }]);
    expect(events.map(({ type }) => type)).toEqual([
      "session.started",
      "tool.call.started",
      "tool.call.completed",
    ]);
  });

  it("become unmapped when a message was relayed from a project conversation", () => {
    const origin = { kind: "task-notification", subkind: "projects-relay" };
    const events = map([...conversation, userMessage("u9", "a1", "Hello", { origin })]);
    expect(events.at(-1)?.payload).toEqual({ recordType: "message origin: projects-relay" });
  });

  it.each(["{ half", "[]", "null", ""])("give a warning for %j and mapping goes on", (text) => {
    const events = map([text, ...conversation]);
    expect(events[0]?.payload).toMatchObject({ code: "unreadable-line" });
    expect(outline(events).slice(1)).toEqual(outline(map(conversation)));
  });
});
