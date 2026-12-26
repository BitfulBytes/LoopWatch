import { describe, expect, it } from "bun:test";
import { exampleTranscript } from "@loopwatch/fixtures/example-transcript";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import type { JsonObject } from "../mapping/record.ts";
import {
  prompt,
  reply,
  SESSION,
  storedLines,
  toolCall,
  toolResult,
  userMessage,
} from "../mapping/sample-lines.ts";
import { type ChosenFile, openTranscripts } from "./open-transcripts.ts";

const encoder = new TextEncoder();

function file(path: string, records: (JsonObject | string)[], more: JsonObject = {}): ChosenFile {
  const lines = records.map((record) =>
    typeof record === "string" ? record : { cwd: "/work/demo", ...record, ...more },
  );
  const text = storedLines(lines).map((line) => `${line.text}\n`);
  return { path, bytes: encoder.encode(text.join("")) };
}

const at = (second: number) => ({
  timestamp: new Date(Date.UTC(2026, 0, 2, 3, 4, second)).toISOString(),
});

/** A session with one question and one answer. */
const talk = (id: string) => [
  prompt(`${id}1`, null, `Ask ${id}`, at(1)),
  reply(`${id}2`, `${id}1`, `Answer ${id}`, at(2)),
];

const idsOf = ({ repositories }: ReturnType<typeof openTranscripts>) =>
  repositories.flatMap(({ sessions }) => sessions.map(({ id }) => id));

describe("several files", () => {
  it("become sessions, grouped by the folder each ran in", () => {
    const opened = openTranscripts([
      file("one.jsonl", talk("a"), { sessionId: "a" }),
      file("two (1).jsonl", talk("b"), { sessionId: "b", cwd: "/work/other" }),
      file("three.jsonl", talk("c"), { sessionId: "c" }),
    ]);
    expect(opened.problems).toEqual([]);
    expect(opened.missing.size).toBe(0);
    const folders = opened.repositories.map(({ path, sessions }) => [
      path,
      sessions.map(({ id }) => id).sort(),
    ]);
    expect(folders.sort()).toEqual([
      ["/work/demo", ["a", "c"]],
      ["/work/other", ["b"]],
    ]);
    expect([...opened.events.keys()].sort()).toEqual(["a", "b", "c"]);
  });

  it("are all over, also when the last thing in them just happened", () => {
    const now = { timestamp: new Date().toISOString() };
    const [question] = talk("a");
    const call = toolCall("a2", "a1", "call-1", "Bash", { command: "sleep 9" });
    const opened = openTranscripts([file("a.jsonl", [question as JsonObject, call], now)]);
    const [session] = opened.repositories[0]?.sessions ?? [];
    expect(session?.status).toBe("idle");
    expect(["working", "ready"]).not.toContain(session?.outcome);
  });

  it("have a folder also when no line names one", () => {
    const opened = openTranscripts([file("a.jsonl", talk("a"), { cwd: undefined })]);
    expect(opened.repositories.map(({ path }) => path)).toEqual(["Unknown folder"]);
  });

  it("can be the example session", () => {
    const encoded = exampleTranscript
      .filter(({ path }) => path.endsWith(".jsonl"))
      // Without their folders, as a browser gives them.
      .map(({ path, text }) => ({
        path: path.split("/").at(-1) ?? "",
        bytes: encoder.encode(text),
      }));
    const opened = openTranscripts(encoded);
    expect(opened.problems).toEqual([]);
    expect(opened.missing.size).toBe(0);
    expect(opened.repositories).toMatchObject([
      { path: "/work/bookshop-api", sessions: [{ outcome: "changed", failedSteps: 3 }] },
    ]);
  });
});

describe("a session that repeats another", () => {
  const shared = talk("s");
  const parent = file("parent.jsonl", shared, { sessionId: "parent" });
  const own = [prompt("f1", "s2", "Go on", at(30)), reply("f2", "f1", "Done", at(31))];
  // Nothing in the file marks these as copies.
  const fork = file("fork.jsonl", [...shared, ...own], { sessionId: "fork" });

  it.each([
    ["first", [parent, fork]],
    ["last", [fork, parent]],
  ])("is marked as its fork when the parent comes %s", (_, files) => {
    const opened = openTranscripts(files);
    const events = opened.events.get("fork") ?? [];
    expect(events.find(({ type }) => type === "session.forked")?.payload).toEqual({
      parentSessionId: "parent",
    });
    const copied = events.filter(({ copiedByFork }) => copiedByFork);
    expect(copied.map(({ type }) => type)).toContain("assistant.message");
    expect(opened.events.get("parent")?.some(({ copiedByFork }) => copiedByFork)).toBe(false);
    const fork = opened.repositories[0]?.sessions.find(({ id }) => id === "fork");
    expect(fork).toMatchObject({ title: "Go on", durationMs: 1000 });
  });

  it("is a session like any other without its parent", () => {
    const opened = openTranscripts([fork]);
    expect(opened.events.get("fork")?.some(({ copiedByFork }) => copiedByFork)).toBe(false);
  });
});

describe("subagents", () => {
  const launch = (id: string, task: string, tool = "Agent") =>
    toolCall(`${id}-request`, "p1", id, tool, { description: "Look", prompt: task });
  const result = (id: string, text: string, isError = false) =>
    toolResult(`${id}-result`, `${id}-request`, id, [{ type: "text", text }], undefined, isError);
  const subagent = (agentId: string, task: string, more: JsonObject[] = []) =>
    file(
      `agent-${agentId}.jsonl`,
      [userMessage(`${agentId}1`, null, task), reply(`${agentId}2`, `${agentId}1`, "Ok"), ...more],
      { isSidechain: true, agentId },
    );
  const session = (...records: JsonObject[]) =>
    file("main.jsonl", [prompt("p1", null, "Ask somebody else"), ...records]);

  /** The launching call of each subagent. */
  function launchers(opened: ReturnType<typeof openTranscripts>) {
    const own = (opened.events.get(SESSION) ?? []).flatMap(({ subagent }) => subagent ?? []);
    return Object.fromEntries(own.map(({ id, launchedByCallId }) => [id, launchedByCallId]));
  }

  it("join their session, in any order, and also when they were asked the same", () => {
    const opened = openTranscripts([
      subagent("b", "Look"),
      subagent("a", "Look"),
      session(
        launch("call-1", "Look"),
        launch("call-2", "Look"),
        result("call-1", "agentId: a (internal ID)"),
        result("call-2", "Report\nagentId: b (internal ID)"),
      ),
    ]);
    expect(idsOf(opened)).toEqual([SESSION]);
    expect(launchers(opened)).toEqual({ a: "call-1", b: "call-2" });
    expect(opened.missing.size).toBe(0);
    expect(opened.problems).toEqual([]);
  });

  it("are found by what they were asked when no result names them", () => {
    const opened = openTranscripts([
      session(launch("call-1", "Look"), launch("call-2", "Search", "Task")),
      subagent("a", "Search"),
      subagent("b", "Look"),
    ]);
    expect(launchers(opened)).toEqual({ a: "call-2", b: "call-1" });
    expect(opened.missing.size).toBe(0);
  });

  it("can be launched by another subagent", () => {
    const opened = openTranscripts([
      session(launch("call-1", "Ask"), result("call-1", "agentId: a")),
      subagent("a", "Ask", [launch("call-2", "Look"), result("call-2", "agentId: b")]),
      subagent("b", "Look"),
    ]);
    expect(launchers(opened)).toEqual({ a: "call-1", b: "call-2" });
  });

  it("are shown on their own without their session, which is said", () => {
    const opened = openTranscripts([subagent("a", "Look")]);
    expect(idsOf(opened)).toEqual([SESSION]);
    expect(launchers(opened)).toEqual({ a: null });
    expect(opened.missing.get(SESSION)).toEqual({ main: true, subagentCallIds: [] });
  });

  it("are missed when their files are not there", () => {
    const opened = openTranscripts([
      session(
        launch("call-1", "Look"),
        launch("call-2", "Search"),
        launch("call-3", "Fail"),
        launch("call-4", "Wait"),
        result("call-1", "agentId: a"),
        result("call-2", "agentId: b"),
        result("call-3", "Agent type 'nobody' not found", true),
      ),
      subagent("b", "Search"),
    ]);
    expect(opened.missing.get(SESSION)).toEqual({
      main: false,
      subagentCallIds: ["call-1", "call-4"],
    });
  });

  it("of a workflow are missed when there are none", () => {
    const main = session(
      toolCall("w1", "p1", "call-1", "Workflow", { script: "…" }),
      toolResult("w2", "w1", "call-1", "Workflow launched in background."),
    );
    expect(openTranscripts([main]).missing.get(SESSION)?.subagentCallIds).toEqual(["call-1"]);
    expect(openTranscripts([main, subagent("a", "Computed task")]).missing.size).toBe(0);
  });

  it("of the parent are not missed in a fork", () => {
    const work = [
      prompt("p1", null, "Ask", at(1)),
      { ...launch("call-1", "Look"), ...at(2) },
      { ...result("call-1", "agentId: a"), ...at(3) },
    ];
    const opened = openTranscripts([
      file("parent.jsonl", work, { sessionId: "parent" }),
      file("fork.jsonl", [...work, prompt("f1", null, "Go on", at(9))], { sessionId: "fork" }),
    ]);
    expect([...opened.missing.keys()]).toEqual(["parent"]);
  });
});

describe("two files of the same session", () => {
  const more = [prompt("a3", "a2", "And then?"), reply("a4", "a3", "That is all")];

  it("count once when they are the same", () => {
    const opened = openTranscripts([file("a.jsonl", talk("a")), file("a (1).jsonl", talk("a"))]);
    expect(idsOf(opened)).toEqual([SESSION]);
    const once = openTranscripts([file("a.jsonl", talk("a"))]);
    const ids = (events: readonly AgentEvent[] = []) => events.map(({ id }) => id);
    expect(ids(opened.events.get(SESSION))).toEqual(ids(once.events.get(SESSION)));
    expect(opened.problems).toEqual([]);
  });

  it("give the longer one, whichever comes first", () => {
    const short = file("short.jsonl", talk("a"));
    const long = file("long.jsonl", [...talk("a"), ...more]);
    for (const files of [
      [short, long],
      [long, short],
    ]) {
      const opened = openTranscripts(files);
      const texts = opened.events
        .get(SESSION)
        ?.flatMap((event) => (event.type === "assistant.message" ? [event.payload.text] : []));
      expect(texts).toEqual(["Answer a", "That is all"]);
      expect(opened.problems).toEqual([]);
    }
  });

  it("are a problem when the shorter one has something else", () => {
    const opened = openTranscripts([
      file("other.jsonl", [...talk("a"), prompt("x1", "a2", "Something else")]),
      file("long.jsonl", [...talk("a"), ...more]),
    ]);
    expect(opened.problems).toMatchObject([{ file: "other.jsonl", kind: "other-version" }]);
    expect(opened.problems[0]?.message).toContain("1 message of this file");
  });
});

describe("files with a problem", () => {
  const good = file("good.jsonl", talk("a"));

  it.each<[string, ChosenFile["bytes"], string]>([
    ["is empty", new Uint8Array(), "empty"],
    ["only has empty lines", encoder.encode("\n\r\n \n"), "empty"],
    ["is text", encoder.encode("# Notes\n\nNothing here\n"), "not-a-transcript"],
    ["is not text", new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff, 0x0a]), "not-a-transcript"],
    ["is other JSON", encoder.encode('{"toolUseId":"call-1"}'), "not-a-transcript"],
    [
      "is Claude Code's prompt history",
      encoder.encode(`{"display":"Hi","project":"/work","sessionId":"${SESSION}"}\n`),
      "not-a-transcript",
    ],
    [
      "has messages without anything to show",
      file("", [{ type: "progress", uuid: "u1", sessionId: "quiet" }]).bytes,
      "not-a-transcript",
    ],
  ])("say so when one %s, and the others still open", (_, bytes, kind) => {
    const opened = openTranscripts([{ path: "bad.jsonl", bytes }, good]);
    expect(opened.problems).toMatchObject([{ file: "bad.jsonl", kind }]);
    expect(idsOf(opened)).toEqual([SESSION]);
    expect(opened.events.size).toBe(1);
  });

  it("show what can be read of a damaged one", () => {
    const opened = openTranscripts([file("cut.jsonl", [...talk("a"), '{"type":"assis'])]);
    expect(opened.problems).toEqual([
      {
        file: "cut.jsonl",
        kind: "damaged",
        message: "1 line of this file could not be read. The rest is shown.",
      },
    ]);
    const types = opened.events.get(SESSION)?.map(({ type }) => type);
    expect(types).toContain("assistant.message");
    expect(types).toContain("collector.warning");
  });

  it("are not those with an empty line at the end", () => {
    expect(openTranscripts([file("a.jsonl", [...talk("a"), "", ""])]).problems).toEqual([]);
  });

  it("can hold values that do not fit, which become a warning", () => {
    const question = prompt("a1", null, "Ask");
    const far = { ...reply("a2", "a1", "Answer"), timestamp: "+012026-01-02T03:04:05.000Z" };
    const events = openTranscripts([file("a.jsonl", [question, far])]).events.get(SESSION) ?? [];
    expect(events.filter((event) => !agentEventSchema.safeParse(event).success)).toEqual([]);
    expect(events.at(-1)).toMatchObject({
      type: "collector.warning",
      payload: { code: "mapping-failed" },
    });
  });
});

it("gives a result that was written before its request the details of the request", () => {
  const opened = openTranscripts([
    file("a.jsonl", [
      prompt("p1", null, "Run it"),
      toolResult("r1", "c1", "call-1", "ok", { stdout: "ok", stderr: "" }),
      toolCall("c1", "p1", "call-1", "Bash", { command: "ls" }),
    ]),
  ]);
  const types = opened.events.get(SESSION)?.map(({ type }) => type) ?? [];
  expect(types.filter((type) => type === "tool.call.completed")).toHaveLength(1);
  expect(types).toContain("command.completed");
});
