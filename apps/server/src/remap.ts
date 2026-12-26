import {
  createTranscriptMapper,
  identifyTranscript,
  type TranscriptContext,
  workingFolder,
} from "@loopwatch/claude-code-adapter";
import type { AgentEvent } from "@loopwatch/shared";
import {
  type EventStore,
  originalFile,
  type StoredLine,
  type StoredTranscript,
  versionOf,
} from "./event-store.ts";
import { createRepeatedRecordFinder, sessionOf } from "./repeated-records.ts";
import { storedRepository } from "./repositories.ts";

export interface Remapped {
  transcripts: number;
  events: number;
  /** Transcripts whose events were left as they were. */
  failed: { file: string; error: string }[];
}

/**
 * Maps every stored transcript line again and swaps the events for the new ones. Only stored data is
 * used, because Claude Code deletes its files. One transcript that fails does not stop the others.
 */
export function remapTranscripts(events: EventStore, dataFolder: string): Remapped {
  const result: Remapped = { transcripts: 0, events: 0, failed: [] };
  const byOriginal = Map.groupBy(events.transcripts(), ({ file }) => originalFile(file));
  const findRepeated = createRepeatedRecordFinder(events);
  for (const [file, versions] of byOriginal) {
    try {
      const stored = remapTranscript(file, versions);
      result.transcripts += 1;
      result.events += stored;
    } catch (error) {
      result.failed.push({ file, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;

  function remapTranscript(file: string, versions: StoredTranscript[]): number {
    const { sessionId } = identifyTranscript(file);
    const newestFirst = withLines(events, versions);
    const lines = newestFirst.flatMap((version) => version.lines);
    const repositoryPath = events.repositoryOf(sessionId) ?? findRepository(lines);
    if (repositoryPath === null) throw new Error("No line says which repository it is from");
    const repeatedFrom = findRepeated(sessionId).origins;
    const mapped = mapVersions(file, newestFirst, { repositoryPath, repeatedFrom });
    return events.replaceEvents(lines, mapped).length;
  }

  function findRepository(lines: StoredLine[]): string | null {
    for (const { text } of lines) {
      const cwd = workingFolder(text);
      const path = cwd === null ? null : storedRepository(dataFolder, cwd);
      if (path !== null) return path;
    }
    return null;
  }
}

/**
 * Marks what a session repeats from others, and what others repeat from it, in events that were stored
 * before that was known. Returns every session that was compared, and those whose events changed.
 */
export function updateRepeated(
  events: EventStore,
  sessionId: string,
  onError: (error: unknown, file: string) => void,
): { compared: string[]; changed: string[]; undecided: string[] } {
  const findRepeated = createRepeatedRecordFinder(events);
  const { related } = findRepeated(sessionId);
  if (related.length === 0) return { compared: [], changed: [], undecided: [] };

  const compared = [sessionId, ...related];
  const changed = new Set<string>();
  const transcripts = Map.groupBy(events.transcripts(), ({ file }) => originalFile(file));
  for (const [file, versions] of transcripts) {
    const id = sessionOf(file);
    const repositoryPath = compared.includes(id) ? events.repositoryOf(id) : null;
    if (repositoryPath === null) continue;
    const newestFirst = withLines(events, versions);
    const lines = newestFirst.flatMap((version) => version.lines);
    const repeatedFrom = findRepeated(id).origins;
    const mapped = mapVersions(file, newestFirst, { repositoryPath, repeatedFrom });
    if (!marksDiffer(events, id, versions, mapped)) continue;
    try {
      events.replaceEvents(lines, mapped);
      changed.add(id);
    } catch (error) {
      onError(error, file);
    }
  }
  const undecided = compared.filter((id) => findRepeated(id).undecided);
  return { compared, changed: [...changed], undecided };
}

type VersionWithLines = StoredTranscript & { lines: StoredLine[] };

/** The versions of one transcript, newest first. */
function withLines(events: EventStore, versions: StoredTranscript[]): VersionWithLines[] {
  return versions
    .toSorted((a, b) => versionOf(b.file) - versionOf(a.file))
    .map((version) => ({ ...version, lines: events.linesOf(version.file) }));
}

/** Maps every version of one transcript. */
function mapVersions(
  file: string,
  newestFirst: VersionWithLines[],
  context: Omit<TranscriptContext, "launchedByCallId">,
): AgentEvent[] {
  // An older version only has its own lines from where it differs. Before that it is like the newer.
  let content: StoredLine[] = [];
  const mapped = newestFirst.map(({ file: name, lines, launchedByCallId }) => {
    const start = lines[0]?.offset ?? Number.POSITIVE_INFINITY;
    content = [...content.filter(({ offset }) => offset < start), ...lines];
    const map = createTranscriptMapper(identifyTranscript(file), { ...context, launchedByCallId });
    return content.flatMap(map).filter(({ raw }) => raw?.file === name);
  });
  // Oldest first, as they arrived, so that newer lines win when both lead to the same event.
  return mapped.reverse().flat();
}

/** Whether stored events say something else about what is copied, and from which session. */
function marksDiffer(
  events: EventStore,
  sessionId: string,
  versions: StoredTranscript[],
  mapped: AgentEvent[],
): boolean {
  const files = new Set(versions.map(({ file }) => file));
  const marks = (list: AgentEvent[]) =>
    new Set(
      list.map(({ id, copiedByFork, type, payload }) =>
        JSON.stringify([id, copiedByFork, type === "session.forked" && payload]),
      ),
    );
  const stored = events
    .eventsOf(sessionId, { limit: Number.MAX_SAFE_INTEGER })
    .flatMap(({ event }) => (event.raw && files.has(event.raw.file) ? [event] : []));
  return marks(stored).symmetricDifference(marks(mapped)).size > 0;
}
