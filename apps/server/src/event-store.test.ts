import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AgentEvent, type AgentEventOf, eventId, type RecordKey } from "@loopwatch/shared";
import { type EventStore, type NewLine, openEventStore } from "./event-store.ts";

const FILE = "/transcripts/session-1.jsonl";
const REPLACED = `replaced-1:${FILE}`;

let root: string;
let folder: string;
let store: EventStore;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "loopwatch-store-"));
  folder = join(root, "data");
  store = openEventStore(folder);
});

afterEach(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

/** Lays out texts as consecutive lines of one file. */
function linesOf(texts: string[], { file = FILE, from = 0 } = {}): NewLine[] {
  let offset = from;
  return texts.map((text) => {
    const nextOffset = offset + Buffer.byteLength(text) + 1;
    const line = { file, offset, nextOffset, text, receivedAt: "2026-01-02T03:04:05.700Z" };
    offset = nextOffset;
    return line;
  });
}

/** Stands in for the mapper: one prompt per line, with the text as both record ID and prompt. */
function prompt(
  line: NewLine,
  record: RecordKey = { uuid: line.text },
): AgentEventOf<"prompt.submitted"> {
  return {
    id: eventId("session-1", record, "prompt.submitted"),
    schemaVersion: 1,
    sessionId: "session-1",
    repository: { path: "/work/demo", branch: "main" },
    source: { name: "claude-code", version: "2.1.357" },
    subagent: null,
    sequence: line.offset,
    occurredAt: "2026-01-02T03:04:05.678Z",
    receivedAt: line.receivedAt,
    actor: "user",
    inferred: false,
    copiedByFork: false,
    callId: null,
    parentEventId: null,
    raw: { file: line.file, offset: line.offset },
    type: "prompt.submitted",
    payload: { text: line.text },
  };
}

function append(lines: NewLine[]) {
  return store.append({ lines, events: lines.map((line) => prompt(line)) }).stored;
}

const texts = (file = FILE) => store.linesOf(file).map(({ text }) => text);
const timeline = (after = 0) =>
  store
    .eventsOf("session-1", { after })
    .map(({ position, event }) => [position, event.raw && store.line(event.raw)?.text]);

describe("append", () => {
  it("returns every field of an event as it was stored", () => {
    const [line] = linesOf(["a"]) as [NewLine];
    const full: AgentEvent = {
      ...prompt(line),
      id: eventId("session-1", { uuid: "a" }, "test.started"),
      subagent: { id: "agent-1", launchedByCallId: "call-0" },
      inferred: true,
      copiedByFork: true,
      callId: "call-1",
      parentEventId: eventId("session-1", { uuid: "a" }, "command.started"),
      type: "test.started",
      payload: {},
    };
    const sparse: AgentEvent = {
      ...prompt(line),
      repository: { path: "/work/demo", branch: null },
      source: { name: "claude-code", version: null },
      occurredAt: null,
      raw: null,
    };
    store.append({ lines: [line], events: [full, sparse] });
    expect(store.eventsOf("session-1")).toEqual([
      { position: 1, event: full },
      { position: 2, event: sparse },
    ]);
  });

  it("ignores lines and events that are delivered again", () => {
    const lines = linesOf(["a", "b"]);
    expect(append(lines).map(({ position }) => position)).toEqual([1, 2]);
    expect(append(lines)).toEqual([]);
    expect(texts()).toEqual(["a", "b"]);
    expect(timeline()).toEqual([
      [1, "a"],
      [2, "b"],
    ]);
    expect(store.transcripts()).toHaveLength(1);
  });

  it("stores nothing of a batch that fails", () => {
    const lines = linesOf(["a", "b"]);
    const [a, b] = lines.map((line) => prompt(line));
    const invalid = { ...b, sequence: -1 };
    const fullOutputs = [{ file: "/unknown.jsonl", offset: 0, content: "x" }];
    expect(() => store.append({ lines, events: [a, invalid], fullOutputs })).toThrow("FOREIGN KEY");
    expect(store.transcripts()).toEqual([]);
    expect(timeline()).toEqual([]);
    expect(store.quarantined()).toEqual([]);
  });

  it("quarantines invalid events once, and stores the rest with every line", () => {
    const lines = linesOf(["a", "b", "c"]);
    const [a, b, c] = lines.map((line) => prompt(line));
    const invalid = { ...b, sequence: -1 };
    const events = [a, invalid, "not an event", c];
    const quarantined = [
      { index: 1, error: expect.stringContaining("sequence") },
      { index: 2, error: expect.any(String) },
    ];
    expect(store.append({ lines, events })).toMatchObject({
      stored: [{ position: 1 }, { position: 2 }],
      duplicates: 0,
      quarantined,
    });
    expect(store.append({ lines, events })).toEqual({ stored: [], duplicates: 2, quarantined });

    expect(timeline().map(([, text]) => text)).toEqual(["a", "c"]);
    expect(texts()).toEqual(["a", "b", "c"]);
    expect(store.quarantined().map(({ content }) => JSON.parse(content))).toEqual([
      invalid,
      "not an event",
    ]);
  });

  it("quarantines an event whose line is not stored", () => {
    const [a, b] = linesOf(["a", "b"]) as [NewLine, NewLine];
    const result = store.append({ lines: [a], events: [prompt(a), prompt(b)] });
    expect(result.stored).toHaveLength(1);
    expect(result.quarantined).toEqual([{ index: 1, error: expect.stringContaining("raw") }]);
  });

  it("rejects lines of two transcripts in one batch", () => {
    expect(() => append([...linesOf(["a"]), ...linesOf(["b"], { file: "/other.jsonl" })])).toThrow(
      "one transcript",
    );
  });

  it("keeps unusual text unchanged", () => {
    const unusual = ["", "\u0000\u0000 zeros \u0000", "\ufffd é 🙂", "\r"];
    store.append({ lines: linesOf(unusual), events: [] });
    store.append({ lines: linesOf(unusual), events: [] });
    expect(texts()).toEqual(unusual);
    expect(store.transcripts()).toHaveLength(1);
  });

  it("remembers the next offset and the call that launched a subagent", () => {
    expect(store.transcript(FILE)).toBeNull();
    const [a, b] = linesOf(["a", "b"]) as [NewLine, NewLine];
    store.append({ lines: [a], events: [] });
    expect(store.transcript(FILE)).toEqual({ file: FILE, nextOffset: 2, launchedByCallId: null });
    store.append({ lines: [b], events: [], launchedByCallId: "call-0" });
    store.append({ lines: linesOf(["c"], { from: 4 }), events: [] });
    expect(store.transcript(FILE)).toEqual({
      file: FILE,
      nextOffset: 6,
      launchedByCallId: "call-0",
    });
  });
});

describe("eventsOf", () => {
  it("gives late events after the cursor, whatever time they happened", () => {
    const [first, late] = linesOf(["first", "late"]) as [NewLine, NewLine];
    append([first]);
    const early = { ...prompt(late), occurredAt: "2026-01-02T03:00:00.000Z", sequence: 0 };
    store.append({ lines: [late], events: [early] });
    expect(timeline(1)).toEqual([[2, "late"]]);
  });

  it("pages through one session and leaves out others", () => {
    const lines = linesOf(["a", "b", "c"]);
    append(lines.slice(0, 1));
    const other = {
      ...prompt(lines[1] as NewLine),
      sessionId: "session-2",
      id: eventId("session-2", { uuid: "b" }, "prompt.submitted"),
    };
    store.append({ lines: lines.slice(1, 2), events: [other] });
    append(lines.slice(2));
    const page = (after: number) =>
      store.eventsOf("session-1", { after, limit: 1 }).map(({ position }) => position);
    expect([page(0), page(1), page(3)]).toEqual([[1], [3], []]);
    expect(store.eventsOf("unknown")).toEqual([]);
  });
});

describe("replaceEvents", () => {
  it("gives new positions and keeps lines, full outputs and transcripts", () => {
    const lines = linesOf(["a", "b"]);
    const [a, b] = lines as [NewLine, NewLine];
    const fullOutputs = [{ file: FILE, offset: b.offset, content: "all of b" }];
    store.append({ lines, events: lines.map((line) => prompt(line)), fullOutputs });
    const before = [store.linesOf(FILE), store.transcripts()];
    expect(before[0]).toMatchObject([{ fullOutput: null }, { fullOutput: "all of b" }]);

    const fixed: AgentEvent = { ...prompt(b), payload: { text: "fixed" } };
    expect(store.replaceEvents([b], [fixed])).toEqual([{ position: 3, event: fixed }]);
    expect(timeline()).toEqual([
      [1, "a"],
      [3, "b"],
    ]);

    // Positions stay unused even when the newest events are gone.
    store.replaceEvents([a, b], []);
    expect(timeline()).toEqual([]);
    expect(store.replaceEvents([a], [prompt(a)])[0]?.position).toBe(4);
    expect([store.linesOf(FILE), store.transcripts()]).toEqual(before);
  });

  it("changes nothing when an event is invalid or comes from another line", () => {
    const [a, b] = linesOf(["a", "b"]) as [NewLine, NewLine];
    append([a, b]);
    expect(() => store.replaceEvents([a], [{ ...prompt(a), sequence: -1 }])).toThrow();
    expect(() => store.replaceEvents([a], [prompt(b)])).toThrow("being replaced");
    expect(timeline()).toHaveLength(2);
  });
});

describe("a replaced transcript", () => {
  it("keeps the old lines under another name, from the first difference on", () => {
    const old = linesOf(["same", "old1", "old2"]);
    const fullOutputs = [{ file: FILE, offset: old[1]?.offset ?? 0, content: "all of old1" }];
    store.append({ lines: old, events: old.map((line) => prompt(line)), fullOutputs });
    append(linesOf(["same", "new1"]));

    expect(texts()).toEqual(["same", "new1"]);
    expect(store.linesOf(REPLACED)).toMatchObject([
      { text: "old1", fullOutput: "all of old1" },
      { text: "old2", fullOutput: null },
    ]);
    expect(store.transcripts()).toMatchObject([
      { file: FILE, nextOffset: 10 },
      { file: REPLACED, nextOffset: 15 },
    ]);
    // Old events still point to their own lines.
    expect(timeline()).toEqual([
      [1, "same"],
      [2, "old1"],
      [3, "old2"],
      [4, "new1"],
    ]);
  });

  it("does not repeat records that only moved", () => {
    append(linesOf(["a", "b"]));
    expect(append(linesOf(["c", "a", "b"])).map(({ event }) => event.payload)).toEqual([
      { text: "c" },
    ]);
  });

  it("does not take a new line for the old one when their events share an ID", () => {
    const byOffset = (line: NewLine) => prompt(line, { offset: line.offset, subagentId: null });
    const [old] = linesOf(["old"]) as [NewLine];
    const [current] = linesOf(["new"]) as [NewLine];
    store.append({ lines: [old], events: [byOffset(old)] });
    store.append({ lines: [current], events: [byOffset(current)] });
    expect(timeline()).toEqual([[2, "new"]]);

    // Mapping the old line again does not bring its event back.
    const [setAside] = store.linesOf(REPLACED);
    const again = { ...byOffset(old), raw: { file: REPLACED, offset: 0 } };
    expect(setAside?.text).toBe("old");
    expect(store.replaceEvents([{ file: REPLACED, offset: 0 }], [again])).toEqual([]);
    expect(timeline()).toEqual([[2, "new"]]);
  });

  it("keeps every version when it happens more than once", () => {
    for (const text of ["one", "two", "three"]) append(linesOf([text]));
    expect([texts(REPLACED), texts(`replaced-2:${FILE}`), texts()]).toEqual([
      ["one"],
      ["two"],
      ["three"],
    ]);
  });
});

describe("filesSharing", () => {
  it("finds other transcripts with the same records, also in an older database", () => {
    const record = (uuid: string) => JSON.stringify({ uuid });
    append(linesOf([record("a"), "{broken", record("b")]));
    append(linesOf([record("b"), "nul \0"], { file: "/other.jsonl" }));
    append(linesOf(["{broken", "{}", "[]"], { file: "/third.jsonl" }));
    store.close();
    const db = new Database(join(folder, "loopwatch.db"));
    db.run("DROP INDEX raw_lines_by_uuid");
    db.run("ALTER TABLE raw_lines DROP COLUMN uuid");
    db.run("PRAGMA user_version = 2");
    db.close();
    store = openEventStore(folder);

    expect(store.filesSharing(FILE)).toEqual(["/other.jsonl"]);
    expect(store.filesSharing(FILE, store.linesOf(FILE)[2]?.offset)).toEqual(["/other.jsonl"]);
    expect(store.filesSharing("/other.jsonl", 1)).toEqual([]);
    expect(store.filesSharing("/third.jsonl")).toEqual([]);
  });
});

describe("the database file", () => {
  it("keeps everything when opened again, and never reuses a position", () => {
    const [a, b] = linesOf(["a", "b"]) as [NewLine, NewLine];
    append([a, b]);
    store.replaceEvents([b], []);
    const before = [store.linesOf(FILE), store.transcripts(), store.eventsOf("session-1")];
    store.close();
    store = openEventStore(folder);
    expect([store.linesOf(FILE), store.transcripts(), store.eventsOf("session-1")]).toEqual(before);
    expect(store.replaceEvents([b], [prompt(b)])[0]?.position).toBe(3);
  });

  it("can only be read by the user", () => {
    append(linesOf(["a"]));
    const mode = (path: string) => statSync(path).mode & 0o777;
    expect(mode(folder)).toBe(0o700);
    for (const name of ["loopwatch.db", "loopwatch.db-wal"]) {
      expect(mode(join(folder, name))).toBe(0o600);
    }
  });

  it("refuses a database from a newer version", () => {
    store.close();
    const db = new Database(join(folder, "loopwatch.db"));
    db.run("PRAGMA user_version = 999");
    db.close();
    expect(() => openEventStore(folder)).toThrow("newer version");
  });
});
