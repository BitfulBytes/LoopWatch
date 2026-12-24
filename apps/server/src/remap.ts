import {
  createTranscriptMapper,
  identifyTranscript,
  workingFolder,
} from "@loopwatch/claude-code-adapter";
import { type EventStore, originalFile, type StoredLine, versionOf } from "./event-store.ts";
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

  function remapTranscript(file: string, versions: ReturnType<EventStore["transcripts"]>): number {
    const newestFirst = versions
      .toSorted((a, b) => versionOf(b.file) - versionOf(a.file))
      .map((version) => ({ ...version, lines: events.linesOf(version.file) }));
    const lines = newestFirst.flatMap((version) => version.lines);
    const repositoryPath =
      events.repositoryOf(identifyTranscript(file).sessionId) ?? findRepository(lines);
    if (repositoryPath === null) throw new Error("No line says which repository it is from");

    // An older version only has its own lines from where it differs. Before that it is like the newer.
    let content: StoredLine[] = [];
    const mapped = newestFirst.map((version) => {
      const start = version.lines[0]?.offset ?? Number.POSITIVE_INFINITY;
      content = [...content.filter(({ offset }) => offset < start), ...version.lines];
      const map = createTranscriptMapper(file, {
        repositoryPath,
        launchedByCallId: version.launchedByCallId,
      });
      return content.flatMap(map).filter(({ raw }) => raw?.file === version.file);
    });
    // Oldest first, as they arrived, so that newer lines win when both lead to the same event.
    return events.replaceEvents(lines, mapped.reverse().flat()).length;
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
