import {
  createTranscriptMapper,
  followTranscripts,
  identifyTranscript,
  readFullOutput,
  readLaunchingCall,
  type TranscriptLine,
  workingFolder,
} from "@loopwatch/claude-code-adapter";
import type { AgentEvent } from "@loopwatch/shared";
import type { EventStore, StoredLine } from "./event-store.ts";
import { followedRepository, isOutsideRepositories, listRepositories } from "./repositories.ts";
import type { SqliteSessionStore } from "./sqlite-session-store.ts";

export interface CaptureOptions {
  dataFolder: string;
  events: EventStore;
  /** Stores the batches, so that live streams hear about them. It must use `events`. */
  sessions: SqliteSessionStore;
  /** Defaults to Claude Code's own folder. */
  root?: string;
  /** How often to look for missed changes, and for changes to the chosen repositories. */
  rescanMs?: number;
}

export interface Capture {
  /** Resolves when everything that was already written is stored. */
  caughtUp: Promise<void>;
  stop: () => Promise<void>;
}

/**
 * Stores the transcripts of followed repositories, first what is already on disk and then as they
 * grow. Lines, events and the next offset are saved together, so stopping at any moment loses nothing.
 *
 * A session belongs to the first Git repository it is in, for all its lines and subagents. Until it
 * is in one, nothing of it is stored. Then it is read again from the start.
 */
export function captureTranscripts(options: CaptureOptions): Capture {
  const { dataFolder, events, sessions, root, rescanMs = 2000 } = options;
  let followed = new Set<string>();
  /** Per session, its followed repository, or null when it is not to be stored. */
  const repositories = new Map<string, string | null>();
  /** The same per folder, because finding out runs Git. Undefined when it is in no repository. */
  const folders = new Map<string, string | null | undefined>();
  const mappers = new Map<
    string,
    { nextOffset: number; map: (line: StoredLine) => AgentEvent[] }
  >();
  const reported = new Map<string, string>();

  /** Logs a lasting problem once, because the follower repeats it on every scan. */
  function report(error: unknown, path: string) {
    const message = error instanceof Error ? error.message : String(error);
    if (reported.get(path) === message) return;
    reported.set(path, message);
    console.error(`Could not capture ${path}: ${message}`);
  }

  function repositoryOfFolder(cwd: string): string | null | undefined {
    if (!folders.has(cwd)) {
      const path = followedRepository(dataFolder, cwd);
      folders.set(cwd, path === null && isOutsideRepositories(cwd) ? undefined : path);
    }
    return folders.get(cwd);
  }

  /** Undefined when none of the lines is from inside a repository. */
  function findRepository(lines: { text: string }[]): string | null | undefined {
    for (const { text } of lines) {
      const cwd = workingFolder(text);
      const path = cwd === null ? undefined : repositoryOfFolder(cwd);
      if (path !== undefined) return path;
    }
    return undefined;
  }

  /** Where to store these lines, or null when they must not be stored, or not yet. */
  function repositoryFor(file: string, lines: TranscriptLine[]): string | null {
    const { sessionId, subagentId } = identifyTranscript(file);
    const decided = repositories.get(sessionId);
    if (decided !== undefined) return decided;

    const known = events.repositoryOf(sessionId);
    if (known !== null) {
      const path = followed.has(known) ? known : null;
      repositories.set(sessionId, path);
      return path;
    }
    // Only the main transcript decides, so that the order in which files are read does not matter.
    if (subagentId !== null) return null;
    const path = findRepository([...events.linesOf(file), ...lines]);
    if (path === undefined) return null;
    repositories.set(sessionId, path);
    // Earlier lines and subagents were skipped, so read the whole session again.
    if (path !== null) {
      follower.restart((other) => identifyTranscript(other).sessionId === sessionId);
    }
    return null;
  }

  async function onLines(lines: TranscriptLine[]) {
    const [first] = lines;
    const last = lines.at(-1);
    if (!first || !last || followed.size === 0) return;
    const { file } = first;
    const repositoryPath = repositoryFor(file, lines);
    if (repositoryPath === null) return;

    const before = events.transcript(file);
    // Claude Code can still be writing it at first. Once stored it is kept, as the file gets deleted.
    const launchedByCallId =
      before?.launchedByCallId ?? (await readBeside(readLaunchingCall(file), file));
    const complete: StoredLine[] = [];
    const fullOutputs = [];
    for (const line of lines) {
      // A line that is delivered again is mapped as it was stored, since its full output may be gone.
      const stored = events.line(line);
      if (stored?.text === line.text) {
        complete.push(stored);
        continue;
      }
      const fullOutput = await readBeside(readFullOutput(line), file);
      complete.push({ ...line, fullOutput });
      if (fullOutput !== null) fullOutputs.push({ file, offset: line.offset, content: fullOutput });
    }

    const mapper = mappers.get(file);
    // Only kept again once the batch is stored. After a failure it has seen lines that are not.
    mappers.delete(file);
    let map = mapper?.map;
    const callFound = before !== null && before.launchedByCallId !== launchedByCallId;
    if (!map || mapper?.nextOffset !== first.offset || callFound) {
      map = createTranscriptMapper(file, { repositoryPath, launchedByCallId });
      const earlier = events.linesOf(file).filter(({ offset }) => offset < first.offset);
      const remapped = earlier.flatMap(map);
      if (callFound) replaceEarlier(earlier, remapped);
    }
    sessions.ingest({ lines, events: complete.flatMap(map), fullOutputs, launchedByCallId });
    mappers.set(file, { nextOffset: last.nextOffset, map });
    reported.delete(file);
  }

  /** A file beside the transcript that cannot be read must not hold back the transcript. */
  async function readBeside(reading: Promise<string | null>, file: string) {
    try {
      return await reading;
    } catch (error) {
      report(error, `a file that belongs to ${file}`);
      return null;
    }
  }

  /** Adds the launching call to events that were stored before it was known. */
  function replaceEarlier(lines: StoredLine[], remapped: AgentEvent[]) {
    try {
      events.replaceEvents(lines, remapped);
    } catch (error) {
      // They are still correct without it, so continue with the new lines.
      report(error, `the launching call of ${lines[0]?.file}`);
    }
  }

  /** The list is changed by a separate command, so look at it regularly. */
  function refreshRepositories() {
    try {
      const chosen = listRepositories(dataFolder).filter(({ removed }) => !removed);
      const paths = new Set(chosen.map(({ path }) => path));
      reported.delete(dataFolder);
      if (paths.size === followed.size && paths.isSubsetOf(followed)) return;
      followed = paths;
    } catch (error) {
      report(error, dataFolder);
      return;
    }
    repositories.clear();
    folders.clear();
    follower.restart(() => true);
  }

  const follower = followTranscripts({
    root,
    rescanMs,
    onLines,
    startOffset: (file) => events.transcript(file)?.nextOffset,
    onError: report,
  });
  // The first scan has not delivered anything yet, because it starts by reading folders.
  refreshRepositories();
  const timer = setInterval(refreshRepositories, rescanMs);

  return {
    caughtUp: follower.caughtUp,
    async stop() {
      clearInterval(timer);
      await follower.stop();
    },
  };
}
