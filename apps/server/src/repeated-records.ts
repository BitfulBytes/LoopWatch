import {
  addRecords,
  createRepeatFinder,
  createSessionRecords,
  identifyTranscript,
  type SessionRecords,
} from "@loopwatch/claude-code-adapter";
import { type EventStore, originalFile, versionOf } from "./event-store.ts";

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

  function recordsOf(sessionId: string): SessionRecords {
    let records = read.get(sessionId);
    if (records === undefined) {
      records = createSessionRecords(sessionId);
      for (const file of files.get(sessionId) ?? []) {
        addRecords(records, events.linesOf(file));
      }
      read.set(sessionId, records);
    }
    return records;
  }

  /** Of two sessions without work of their own, the one that was there first is the original. */
  function firstReceived(sessionId: string): string {
    const [file] = (files.get(sessionId) ?? []).toSorted((a, b) => versionOf(a) - versionOf(b));
    return (file && events.linesOf(file)[0]?.receivedAt) ?? "";
  }

  return createRepeatFinder({
    recordsOf,
    sharingWith: (sessionId) =>
      (files.get(sessionId) ?? []).flatMap((file) => events.filesSharing(file)).map(sessionOf),
    compareAge: (a, b) => firstReceived(a).localeCompare(firstReceived(b)),
  });
}
