import { afterEach, beforeEach, expect, it, type Mock, spyOn } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixtures } from "@loopwatch/fixtures";
import { type EventStore, openEventStore } from "./event-store.ts";
import { MemorySessionStore } from "./memory-session-store.ts";
import { samplePrompt } from "./sample-event.ts";
import { SqliteSessionStore } from "./sqlite-session-store.ts";

let folder: string;
let events: EventStore;
let store: SqliteSessionStore;
let warn: Mock<typeof console.warn>;

function open() {
  events = openEventStore(folder);
  store = new SqliteSessionStore(events);
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "loopwatch-sessions-"));
  open();
  warn = spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
  events.close();
  rmSync(folder, { recursive: true, force: true });
});

it("keeps what it acknowledged after a restart, and still ignores repeats", () => {
  expect(store.append([samplePrompt("a", 1), samplePrompt("a", 2)])).toMatchObject({ stored: 2 });
  events.close();
  open();

  expect(store.readEvents("a", 1, 10)).toEqual([{ position: 2, event: samplePrompt("a", 2) }]);
  expect(store.append([samplePrompt("a", 2)])).toEqual({
    stored: 0,
    duplicates: 1,
    quarantined: [],
  });
});

it("tells a session's streams once per batch, and only about new events", () => {
  const seen: number[] = [];
  const unsubscribe = store.subscribe("a", () => seen.push(store.readEvents("a", 0, 10).length));

  store.append([samplePrompt("a", 1), samplePrompt("a", 2), samplePrompt("b", 1)]);
  store.append([samplePrompt("a", 1), samplePrompt("b", 2)]);
  expect(seen).toEqual([2]);

  unsubscribe();
  store.append([samplePrompt("a", 3)]);
  expect(seen).toEqual([2]);
});

it("logs why an event was quarantined, without its content", () => {
  store.append([samplePrompt("a", 1, { sequence: -1, payload: { text: "private words" } })]);

  expect(events.quarantined()).toMatchObject([{ content: expect.stringContaining("private") }]);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0]?.[0]).toContain("sequence");
  expect(warn.mock.calls[0]?.[0]).not.toContain("private");
});

it("lists sessions like the in-memory store", () => {
  const sample = [
    samplePrompt("old", 1),
    samplePrompt("new", 5),
    samplePrompt("newest", 9, { repository: { path: "/repos/fernlog", branch: null } }),
  ];
  const memory = new MemorySessionStore();
  memory.append(sample);
  store.append(sample);

  expect(store.listSessions()).toEqual(memory.listSessions());
  expect(store.hasSession("old")).toBe(true);
  expect(store.hasSession("unknown")).toBe(false);
});

it("lists every invented session like the in-memory store", () => {
  const memory = new MemorySessionStore();
  for (const sample of Object.values(fixtures)) {
    memory.append([...sample]);
    store.append([...sample]);
  }
  expect(store.listSessions()).toEqual(memory.listSessions());
});

it("only reads the events of idle sessions again when they changed", () => {
  const listed = () =>
    store.listSessions().flatMap(({ sessions }) => sessions.map(({ id, title }) => [id, title]));
  const now = new Date().toISOString();
  store.append([
    samplePrompt("changed", 2),
    samplePrompt("same", 1),
    samplePrompt("active", 3, { occurredAt: now, receivedAt: now }),
  ]);
  const first = [
    ["active", "Prompt 3"],
    ["changed", "Prompt 2"],
    ["same", "Prompt 1"],
  ];
  expect(listed()).toEqual(first);

  const read = spyOn(store, "readEvents");
  expect(listed()).toEqual(first);
  expect(read.mock.calls.map(([id]) => id)).toEqual(["active"]);

  read.mockClear();
  store.append([samplePrompt("changed", 0)]);
  expect(listed()).toContainEqual(["changed", "Prompt 0"]);
  expect(read.mock.calls.map(([id]) => id)).toEqual(["active", "changed"]);
});

it("lists a session as it is after its events were mapped again by another process", () => {
  const line = {
    file: "/t/a.jsonl",
    offset: 0,
    nextOffset: 2,
    text: "a",
    receivedAt: "2026-01-01T12:00:00.000Z",
  };
  const raw = { file: line.file, offset: line.offset };
  store.ingest({
    lines: [line],
    events: [samplePrompt("a", 1, { raw }), samplePrompt("a", 2, { raw })],
  });
  expect(store.listSessions()[0]?.sessions[0]?.title).toBe("Prompt 1");

  const other = openEventStore(folder);
  other.replaceEvents([raw], [samplePrompt("a", 1, { raw, payload: { text: "Fixed" } })]);
  expect(store.listSessions()[0]?.sessions[0]?.title).toBe("Fixed");
  other.replaceEvents([raw], []);
  other.close();
  expect(store.listSessions()).toEqual([]);
});
