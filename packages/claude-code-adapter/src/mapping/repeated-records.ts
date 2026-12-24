import { createForkTracker } from "./fork.ts";
import { asObject, asString, identifyTranscript, type JsonObject } from "./record.ts";

/** What tells which of two sessions repeats the other. */
export interface SessionRecords {
  sessionId: string;
  /** When each record with a `uuid` was written, in milliseconds since 1970. */
  times: Map<string, number | null>;
  /** Records that the session itself shows to be copies. See `createForkTracker`. */
  marked: Set<string>;
  /** Sessions that this one says it continues in. */
  continuedIn: Set<string>;
}

export function createSessionRecords(sessionId: string): SessionRecords {
  return { sessionId, times: new Map(), marked: new Set(), continuedIn: new Set() };
}

/** Adds the lines of one of the session's transcripts, in order and from the first one. */
export function addRecords(records: SessionRecords, file: string, lines: { text: string }[]): void {
  const trackFork = createForkTracker(identifyTranscript(file).sessionId);
  for (const { text } of lines) {
    const data = parse(text);
    if (data === null) continue;
    const { copiedByFork } = trackFork(data);
    if (data.type === "continued-in" && data.sessionId === records.sessionId) {
      const next = asString(data.continuedInSessionId);
      if (next !== null) records.continuedIn.add(next);
    }
    const uuid = asString(data.uuid);
    if (uuid === null) continue;
    const time = Date.parse(asString(data.timestamp) ?? "");
    records.times.set(uuid, Number.isNaN(time) ? null : time);
    if (copiedByFork) records.marked.add(uuid);
  }
}

/** True when a line can say which session this one continues in. */
export function namesContinuation(text: string): boolean {
  return text.includes('"continued-in"');
}

/** Records of the first session that are also in the second. */
export function sharedRecords(a: SessionRecords, b: SessionRecords): string[] {
  return [...a.times.keys()].filter((uuid) => b.times.has(uuid));
}

/**
 * Which of two sessions repeats records of the other, or null when nothing tells.
 *
 * A session that continues in a new one leaves no mark on the copies, and only sometimes a
 * `continued-in` record in the old file. But the new session's own work starts after everything it
 * repeats, while the old one has work from before that, or stopped there. So the copy is the session
 * whose own work started later.
 */
export function findCopy(a: SessionRecords, b: SessionRecords): SessionRecords | null {
  const shared = sharedRecords(a, b);
  // A mark in both came along from a third session, and says nothing about these two.
  if (shared.some((uuid) => a.marked.has(uuid) && !b.marked.has(uuid))) return a;
  if (shared.some((uuid) => b.marked.has(uuid) && !a.marked.has(uuid))) return b;
  if (a.continuedIn.has(b.sessionId)) return b;
  if (b.continuedIn.has(a.sessionId)) return a;

  const lastShared = shared.reduce(
    (last, uuid) => Math.max(last, a.times.get(uuid) ?? last),
    Number.NEGATIVE_INFINITY,
  );
  const aStart = startOfOwnWork(a, b) ?? lastShared;
  const bStart = startOfOwnWork(b, a) ?? lastShared;
  if (aStart === bStart) return null;
  return aStart > bStart ? a : b;
}

/** Null when everything in the session is also in the other one. */
export function startOfOwnWork(session: SessionRecords, other: SessionRecords): number | null {
  let start: number | null = null;
  for (const [uuid, time] of session.times) {
    if (time === null || other.times.has(uuid)) continue;
    if (start === null || time < start) start = time;
  }
  return start;
}

function parse(text: string): JsonObject | null {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return null;
  }
}
