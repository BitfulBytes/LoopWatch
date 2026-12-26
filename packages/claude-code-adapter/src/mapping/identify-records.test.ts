import { describe, expect, it } from "bun:test";
import type { AgentEvent } from "@loopwatch/shared";
import { identifyTranscript } from "../identify-transcript.ts";
import { identifyRecords } from "./identify-records.ts";
import { createTranscriptMapper } from "./map-transcript.ts";
import type { JsonObject } from "./record.ts";
import {
  FILE,
  prompt,
  reply,
  SESSION,
  sessionDetails,
  storedLines,
  toolCall,
} from "./sample-lines.ts";
import { splitLines } from "./split-lines.ts";

const conversation = [
  prompt("p1", null, "Fix the clock"),
  reply("r1", "p1", "Done."),
  ...sessionDetails,
];

const identify = (records: (JsonObject | string)[]) => identifyRecords(storedLines(records));

/** Maps a file that somebody opened, of which the name says nothing. */
function open(records: JsonObject[], lineEnding = "\n") {
  const text = records.map((record) => JSON.stringify(record)).join(lineEnding);
  const lines = splitLines(new TextEncoder().encode(text), {
    file: `${SESSION} (1).jsonl`,
    receivedAt: "2026-01-02T03:04:05.700Z",
  });
  const identity = identifyRecords(lines);
  if (identity === null) throw new Error("No line names a session");
  return lines.flatMap(
    createTranscriptMapper(identity, { repositoryPath: "/work/demo", launchedByCallId: null }),
  );
}

describe("a renamed transcript", () => {
  it.each([
    ["Unix", "\n"],
    ["Windows", "\r\n"],
  ])("with %s line endings gives the same events as the original", (_, lineEnding) => {
    const context = { repositoryPath: "/work/demo", launchedByCallId: null };
    const original = storedLines(conversation).flatMap(
      createTranscriptMapper(identifyTranscript(FILE), context),
    );
    // Windows line endings move the offsets, and so the IDs of events from lines without a `uuid`.
    const comparable = (events: AgentEvent[]) =>
      events.map(({ type, sessionId, subagent, copiedByFork, payload }) => ({
        type,
        sessionId,
        subagent,
        copiedByFork,
        payload,
      }));
    expect(comparable(open(conversation, lineEnding))).toEqual(comparable(original));
  });
});

describe("a fork made in the desktop app", () => {
  const sessionId = "session-0";
  const repeated = [
    prompt("p1", null, "Fix the clock", { sessionId }),
    reply("r1", "p1", "Working on it", { sessionId }),
  ];
  const own = [prompt("p2", "r1", "Try another way"), reply("r2", "p2", "Done.")];

  it("is not taken for its parent, whose ID comes first", () => {
    expect(identify([...repeated, ...own])).toEqual({ sessionId: SESSION, subagentId: null });
    const events = open([...repeated, ...own]);
    expect(events.map(({ type, copiedByFork }) => [type, copiedByFork])).toEqual([
      ["session.started", true],
      ["prompt.submitted", true],
      ["assistant.message", true],
      ["session.forked", false],
      ["prompt.submitted", false],
      ["assistant.message", false],
    ]);
  });

  it("is known from its session details when it has no messages of its own yet", () => {
    const expected = { sessionId: SESSION, subagentId: null };
    expect(identify([...sessionDetails, ...repeated])).toEqual(expected);
    expect(identify([...repeated, ...sessionDetails])).toEqual(expected);
  });
});

describe("a subagent's transcript", () => {
  const sidechain = { isSidechain: true, agentId: "a1" };
  const work = [
    { ...prompt("s1", null, "Look for clocks"), ...sidechain },
    { ...reply("s2", "s1", "Found one."), ...sidechain },
  ];

  it("is recognised on its own, without the folder it was in", () => {
    expect(identify(work)).toEqual({ sessionId: SESSION, subagentId: "a1" });
    expect(open(work)).toMatchObject([
      { type: "assistant.message", sessionId: SESSION, subagent: { id: "a1" } },
    ]);
  });

  it("is recognised when it starts with a reference to the conversation it was given", () => {
    const reference = { type: "fork-context-ref", agentId: "a1", parentSessionId: SESSION };
    expect(identify([reference, ...work])?.subagentId).toBe("a1");
  });

  it("is not confused with a main transcript that also holds a subagent's messages", () => {
    const main = [
      { ...prompt("p1", null, "Fix the clock"), isSidechain: false },
      { ...toolCall("r1", "p1", "call-1", "Task", {}), isSidechain: false },
    ];
    expect(identify([...main, ...work])).toEqual({ sessionId: SESSION, subagentId: null });
  });
});

describe("other files", () => {
  it("are identified in spite of lines that cannot be read", () => {
    expect(identify(["{cut", ...conversation, "{cut"])?.sessionId).toBe(SESSION);
  });

  it("have no identity when no line names a session", () => {
    expect(identify([])).toBeNull();
    expect(identify(["not JSON", { name: "something else" }])).toBeNull();
  });
});
