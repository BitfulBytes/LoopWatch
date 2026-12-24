import {
  addRecords,
  createSessionRecords,
  findCopy,
  identifyTranscript,
  type SessionRecords,
  sharedRecords,
  startOfOwnWork,
} from "@loopwatch/claude-code-adapter";
import { type EventStore, originalFile, versionOf } from "./event-store.ts";

/** What a session repeats from others. */
export interface Repeated {
  /** The session that each repeated record came from, by record `uuid`. */
  origins: Map<string, string>;
  /** Sessions with some of the same records, whichever of them is the copy. */
  related: string[];
  /** It has no work of its own next to one of those. Its first can change which one is the copy. */
  undecided: boolean;
}

export const sessionOf = (file: string) => identifyTranscript(originalFile(file)).sessionId;

/**
 * Compares stored sessions by the `uuid`s of their records. A session that continues in a new one is
 * only recognisable that way, and either can be read first. The result depends on stored lines alone.
 *
 * It remembers what it read, so use a new one after lines were added.
 */
export function createRepeatedRecordFinder(events: EventStore) {
  const files = Map.groupBy(
    events.transcripts().map(({ file }) => file),
    sessionOf,
  );
  const read = new Map<string, SessionRecords>();
  const found = new Map<string, Repeated>();

  function recordsOf(sessionId: string): SessionRecords {
    let records = read.get(sessionId);
    if (records === undefined) {
      records = createSessionRecords(sessionId);
      for (const file of files.get(sessionId) ?? []) {
        addRecords(records, originalFile(file), events.linesOf(file));
      }
      read.set(sessionId, records);
    }
    return records;
  }

  /** True when the first session repeats what it shares with the second. */
  function isCopy(sessionId: string, otherId: string): boolean {
    const copy = findCopy(recordsOf(sessionId), recordsOf(otherId));
    if (copy !== null) return copy.sessionId === sessionId;
    // Neither has done anything else yet, so the one that was there first is the original.
    const [first] = [sessionId, otherId].sort(
      (a, b) => firstReceived(a).localeCompare(firstReceived(b)) || a.localeCompare(b),
    );
    return first !== sessionId;
  }

  function firstReceived(sessionId: string): string {
    const [file] = (files.get(sessionId) ?? []).toSorted((a, b) => versionOf(a) - versionOf(b));
    return (file && events.linesOf(file)[0]?.receivedAt) ?? "";
  }

  function compare(sessionId: string): Repeated {
    const sharing = (files.get(sessionId) ?? []).flatMap((file) => events.filesSharing(file));
    const related = [...new Set(sharing.map(sessionOf))].filter((id) => id !== sessionId);
    if (related.length === 0) return { origins: new Map(), related, undecided: false };

    const records = recordsOf(sessionId);
    const candidates = new Map<string, string[]>();
    for (const id of related.filter((other) => isCopy(sessionId, other))) {
      for (const uuid of sharedRecords(records, recordsOf(id))) {
        candidates.set(uuid, [...(candidates.get(uuid) ?? []), id]);
      }
    }
    const origins = new Map<string, string>();
    for (const [uuid, ids] of candidates) {
      // When one of them repeats it as well, it came from the other.
      const origin = ids.find((id) => ids.every((other) => other === id || !isCopy(id, other)));
      origins.set(uuid, origin ?? (ids[0] as string));
    }
    const undecided = related.some((id) => startOfOwnWork(records, recordsOf(id)) === null);
    return { origins, related, undecided };
  }

  return (sessionId: string): Repeated => {
    const known = found.get(sessionId) ?? compare(sessionId);
    found.set(sessionId, known);
    return known;
  };
}
