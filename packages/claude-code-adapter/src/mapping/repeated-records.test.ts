import { describe, expect, it } from "bun:test";
import type { JsonObject } from "./record.ts";
import {
  addRecords,
  createRepeatFinder,
  createSessionRecords,
  findCopy,
} from "./repeated-records.ts";
import { prompt, storedLines } from "./sample-lines.ts";

function at(uuid: string, second: number, more: JsonObject = {}): JsonObject {
  const { sessionId, ...record } = prompt(uuid, null, uuid);
  const timestamp = new Date(Date.UTC(2026, 0, 2, 3, 4, second)).toISOString();
  return { ...record, timestamp, ...more };
}

function session(sessionId: string, records: JsonObject[]) {
  const session = createSessionRecords(sessionId);
  // Copies carry the ID of the session they are in, unless a test says otherwise.
  addRecords(session, storedLines(records.map((record) => ({ sessionId, ...record }))));
  return session;
}

/** The ID of the copy, which must not depend on which session comes first. */
function copyOf(old: JsonObject[], next: JsonObject[]) {
  const a = session("old", old);
  const b = session("new", next);
  const copy = findCopy(a, b)?.sessionId;
  expect(findCopy(b, a)?.sessionId).toBe(copy as string);
  return copy;
}

describe("the copy of two sessions that share records", () => {
  const shared = [at("s1", 10), at("s2", 20)];

  it("is the one that continues where the other stopped", () => {
    expect(copyOf(shared, [...shared, at("n1", 30)])).toBe("new");
  });

  it("is the one without work of its own from before the shared records", () => {
    expect(copyOf([at("o1", 1), ...shared], shared)).toBe("new");
    // Starts with a summary, and repeats records from the middle of the other.
    const boundary = { type: "system", subtype: "compact_boundary" };
    expect(
      copyOf([at("o1", 1), ...shared, at("o2", 25)], [at("b1", 30, boundary), ...shared]),
    ).toBe("new");
  });

  it("is the one that started later when the old session went on as well", () => {
    expect(copyOf([...shared, at("o1", 25)], [...shared, at("n1", 30)])).toBe("new");
  });

  it("is the one that the other says it continues in, whatever the times are", () => {
    const continued = { type: "continued-in", continuedInSessionId: "new" };
    expect(copyOf([...shared, continued, at("o1", 40)], [...shared, at("n1", 30)])).toBe("new");
    // Repeated from the old session, so it is not about this one.
    const repeated = { ...continued, sessionId: "older", continuedInSessionId: "old" };
    expect(copyOf(shared, [...shared, repeated, at("n1", 30)])).toBe("new");
  });

  it("is the one that says so itself, whatever the times are", () => {
    const marked = shared.map((record) => ({ ...record, forkedFrom: { sessionId: "old" } }));
    expect(copyOf([...shared, at("o1", 40)], [...marked, at("n1", 30)])).toBe("new");
    // Marks from an older fork are in both.
    expect(copyOf(marked, [...marked, at("n1", 30)])).toBe("new");
  });

  it("is not known when neither has anything of its own", () => {
    expect(copyOf(shared, shared)).toBeUndefined();
  });
});

it("compares two sessions once, however many records they share", () => {
  const shared = Array.from({ length: 50 }, (_, index) => at(`s${index}`, index));
  const sessions = new Map(
    ["a", "b", "c", "d"].map((id, index) => [
      id,
      session(id, [...shared, at(`${id}-own`, 100 + index)]),
    ]),
  );
  let reads = 0;
  const find = createRepeatFinder({
    recordsOf(id) {
      reads += 1;
      return sessions.get(id) ?? createSessionRecords(id);
    },
    sharingWith: () => sessions.keys(),
  });
  const origins = find("d");
  expect([...new Set(origins.values())]).toEqual(["a"]);
  expect(origins.size).toBe(50);
  expect(reads).toBeLessThan(50);
});
