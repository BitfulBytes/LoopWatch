import { describe, expect, it } from "bun:test";
import { createTranscriptChecker } from "./check-transcripts.ts";
import type { JsonObject } from "./mapping/record.ts";
import {
  attachment,
  FILE,
  prompt,
  reply,
  SESSION,
  storedLines,
  toolCall,
  toolResult,
  userMessage,
} from "./mapping/sample-lines.ts";

const SUBAGENT_FILE = `/transcripts/-work-demo/${SESSION}/subagents/agent-a1.jsonl`;

function check(records: (JsonObject | string)[], subagent?: { launchedByCallId: string | null }) {
  const checker = createTranscriptChecker();
  const transcripts = [{ file: FILE, lines: storedLines(records), launchedByCallId: null }];
  if (subagent) {
    const lines = storedLines([reply("s1", "s0", "Done")], SUBAGENT_FILE);
    checker.addSession([...transcripts, { file: SUBAGENT_FILE, lines, ...subagent }]);
  } else {
    checker.addSession(transcripts);
  }
  return checker.report();
}

const problems = (...args: Parameters<typeof check>) =>
  check(...args).problems.map(({ problem }) => problem);

const unknown = (...records: JsonObject[]) =>
  check(records)
    .shapes.filter(({ known }) => !known)
    .map(({ kind, value }) => `${kind}: ${value}`);

describe("the transcript checker", () => {
  it("finds nothing wrong in a session that LoopWatch understands", () => {
    const report = check(
      [
        prompt("p1", null, "Build it"),
        toolCall("c1", "p1", "call-1", "Agent", {}),
        toolResult("t1", "c1", "call-1", [{ type: "text", text: "Done" }]),
      ],
      { launchedByCallId: "call-1" },
    );
    expect(report).toMatchObject({ sessions: 1, transcripts: 2, lines: 4, problems: [] });
    expect(report.shapes.filter(({ known }) => !known)).toEqual([]);
  });

  it("names what it does not know at every level of a record", () => {
    expect(
      unknown(
        { type: "new-record" },
        { type: "system", subtype: "new_system" },
        attachment("a1", "p1", { type: "new_attachment" }),
        { type: "assistant", message: { content: [{ type: "new_reply" }] } },
        userMessage("u1", null, [{ type: "new_message" }]),
        userMessage("u2", null, "<new-tag>hello</new-tag>"),
        toolResult("t1", "c1", "call-1", [{ type: "new_result" }]),
        { ...toolResult("t2", "c1", "call-2", "no"), toolCallEnded: "new_ending" },
        { ...toolResult("t3", "c1", "call-3", "no"), toolDenialKind: "new_denial" },
      ),
    ).toEqual([
      "record: new-record",
      "system record: new_system",
      "attachment: new_attachment",
      "reply block: new_reply",
      "message block: new_message",
      "message tag: new-tag",
      "result block: new_result",
      "call ending: new_ending",
      "denial kind: new_denial",
    ]);
  });

  it("knows a decision by the user, and one that does not say who made it", () => {
    const result = toolResult("t1", "c1", "call-1", "text");
    const decided = (source?: string) => ({
      ...result,
      permissionDecision: { decision: "accept", source },
    });
    expect(unknown(decided(), decided("user_new"))).toEqual([]);
    expect(unknown(decided("new"))).toEqual(["decision source: new"]);
  });

  it("finds calls and results that do not match", () => {
    const call = toolCall("c1", "p1", "call-1", "Read", {});
    const result = toolResult("t1", "c1", "call-1", "text");
    expect(problems([call])).toEqual(["call without a result"]);
    expect(problems([result])).toEqual(["result without a request"]);
    expect(problems([call, result, { ...result, uuid: "t2" }])).toEqual(["call that ended twice"]);
  });

  it("accepts a result that is written before its request", () => {
    const call = toolCall("c1", "p1", "call-1", "Bash", { command: "ls" });
    const result = toolResult("t1", "c1", "call-1", "text");
    const report = check([result, call]);
    expect(report.problems).toEqual([]);
    expect(report.events).toBe(check([call, result]).events);
  });

  it("finds subagents that are not linked to a call", () => {
    expect(problems([], { launchedByCallId: null })).toEqual(["subagent without a launching call"]);
    expect(problems([], { launchedByCallId: "call-9" })).toEqual(["subagent of an unknown call"]);
  });

  it("finds empty prompts, but not those with an image or a document", () => {
    expect(problems([prompt("p1", null, "")])).toEqual(["empty prompt"]);
    expect(problems([prompt("p1", null, [{ type: "image" }])])).toEqual([]);
    expect(problems([prompt("p1", null, [{ type: "document" }])])).toEqual([]);
  });

  it("finds lines that cannot be read, and lines of another session", () => {
    expect(problems(["{broken"])).toEqual(["unreadable-line"]);
    // After a message of its own, so that it cannot be the start of a fork.
    const own = prompt("p1", null, "Hi");
    const other = { ...reply("a1", "p1", "Hello"), sessionId: "session-0" };
    expect(problems([own, other])).toEqual(["line from another session, not marked as copied"]);
  });

  it("finds records that two sessions share, unless a fork marks them as copied", () => {
    const shared = prompt("p1", null, "Hi");
    const checkBoth = (copy: JsonObject) => {
      const checker = createTranscriptChecker();
      const other = FILE.replace(SESSION, "session-2");
      checker.addSession([{ file: FILE, lines: storedLines([shared]), launchedByCallId: null }]);
      checker.addSession([
        { file: other, lines: storedLines([copy], other), launchedByCallId: null },
      ]);
      return checker.report().problems.map(({ problem }) => problem);
    };
    const copy = { ...shared, sessionId: "session-2" };
    expect(checkBoth(copy)).toEqual(["record in two sessions, unknown which one is the copy"]);
    expect(checkBoth({ ...copy, forkedFrom: { sessionId: SESSION } })).toEqual([]);
  });

  it("knows which session repeats the other from when their own work started", () => {
    const at = (record: JsonObject, second: number) => ({
      ...record,
      timestamp: `2026-01-02T03:04:${second}.000Z`,
    });
    const shared = [at(prompt("p1", null, "Hi"), 10), at(reply("r1", "p1", "Hello"), 20)];
    const checkBoth = (own: JsonObject[]) => {
      const checker = createTranscriptChecker();
      const other = FILE.replace(SESSION, "session-2");
      const copies = [...shared, ...own].map((record) => ({ ...record, sessionId: "session-2" }));
      for (const [file, records] of [[FILE, shared] as const, [other, copies] as const]) {
        checker.addSession([{ file, lines: storedLines(records, file), launchedByCallId: null }]);
      }
      return checker.report().problems;
    };
    expect(checkBoth([at(prompt("p2", "r1", "More"), 30)])).toEqual([]);
    expect(checkBoth([])).toMatchObject([
      { problem: "record in two sessions, unknown which one is the copy", count: 2, sessions: 1 },
    ]);
  });

  it("says when sessions stopped showing anything new", () => {
    const checker = createTranscriptChecker();
    const session = (records: JsonObject[]) => [
      { file: FILE, lines: storedLines(records), launchedByCallId: null },
    ];
    checker.addSession(session([prompt("p1", null, "One")]));
    checker.addSession(session([{ type: "new-record", version: "2.1.10" }]));
    checker.addSession(session([{ type: "new-record", version: "2.1.9" }]));
    const report = checker.report();
    expect(report.lastNewShapeIn).toBe(2);
    expect(report.shapes.at(-1)).toMatchObject({
      count: 2,
      sessions: 2,
      versions: ["2.1.9", "2.1.10"],
      example: `${SESSION}@0`,
    });
  });
});
