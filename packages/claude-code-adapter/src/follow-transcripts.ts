import { existsSync, type FSWatcher, watch } from "node:fs";
import { open, stat } from "node:fs/promises";
import { join } from "node:path";
import { findTranscripts, isTranscript, transcriptRoot } from "./find-transcripts.ts";
import { hasCode } from "./has-code.ts";
import { isLineStart, readLines, type TranscriptLine } from "./read-lines.ts";

export interface FollowOptions {
  /**
   * Receives consecutive lines of one file, in order. The next batch waits until this settles. If it
   * throws, the same lines are delivered again on a later scan.
   */
  onLines: (lines: TranscriptLine[]) => void | Promise<void>;
  /** Where to continue a file, asked once when it is first seen. Defaults to its start. */
  startOffset?: (file: string) => number | undefined;
  /**
   * A file or folder could not be read, or `onLines` threw. Following continues, and the error is
   * reported again on each rescan while it lasts.
   */
  onError: (error: unknown, path: string) => void;
  /** Defaults to Claude Code's own folder. It does not have to exist yet. */
  root?: string;
  /** How often to look for changes that the file watcher missed. */
  rescanMs?: number;
}

export interface Follower {
  /** Resolves when the first scan has delivered everything that was already written. */
  caughtUp: Promise<void>;
  /**
   * Forgets how far the matching files were read, and asks `startOffset` for them again. It can be
   * called inside `onLines`: the rest of the current file is then not delivered from the old position.
   */
  restart: (matches: (file: string) => boolean) => void;
  /** Stops and waits for the current batch. Do not await it inside `onLines`. */
  stop: () => Promise<void>;
}

interface FileState {
  offset: number;
  /** Size and modification time when last read, so that unchanged files are not opened again. */
  seen?: string;
}

/**
 * Delivers every complete transcript line, first what is already on disk and then as it is written.
 * It only ever opens files for reading.
 *
 * A file that was cut short or replaced is read again from the start, so lines can repeat. Losing
 * lines would be worse, and callers can recognise repeats by record `uuid`.
 */
export function followTranscripts(options: FollowOptions): Follower {
  const { onLines, startOffset, onError, rescanMs = 2000 } = options;
  const root = options.root ?? transcriptRoot();
  const files = new Map<string, FileState>();
  const changed = new Set<string>();
  let scanDue = true;
  let stopped = false;
  let watcher: FSWatcher | undefined;
  let working: Promise<void> | undefined;

  async function readFile(file: string) {
    let state = files.get(file);
    if (!state) {
      state = { offset: startOffset?.(file) ?? 0 };
      files.set(file, state);
    }
    const { size, mtimeMs } = await stat(file);
    const seen = `${size}:${mtimeMs}`;
    if (state.seen === seen) return;

    const handle = await open(file, "r");
    try {
      if (size < state.offset || !(await isLineStart(handle, state.offset))) state.offset = 0;
      // A restart replaces the state, and then this position no longer counts.
      while (!stopped && files.get(file) === state) {
        const lines = await readLines(handle, file, state.offset);
        const last = lines.at(-1);
        if (!last) break;
        await onLines(lines);
        state.offset = last.nextOffset;
      }
      state.seen = seen;
    } finally {
      await handle.close();
    }
  }

  async function work() {
    while (!stopped && (scanDue || changed.size > 0)) {
      if (scanDue) {
        scanDue = false;
        startWatching();
        for (const file of await findTranscripts(root, onError)) changed.add(file);
      }
      for (const file of changed) {
        if (stopped) return;
        changed.delete(file);
        try {
          await readFile(file);
        } catch (error) {
          // Claude Code deletes old transcripts, so a missing file is not a problem.
          if (existsSync(file)) onError(error, file);
          else files.delete(file);
        }
      }
    }
  }

  function wake(): Promise<void> {
    working ??= work().finally(() => {
      working = undefined;
    });
    return working;
  }

  function rescan() {
    scanDue = true;
    return wake();
  }

  // The watcher only makes updates fast. Rescans find anything it misses, including a new root.
  function startWatching() {
    if (watcher) return;
    try {
      watcher = watch(root, { recursive: true }, (_event, name) => {
        if (stopped) return;
        if (name === null) return void rescan();
        const file = join(root, name);
        if (!isTranscript(root, file)) return;
        changed.add(file);
        void wake();
      });
      watcher.on("error", (error) => {
        watcher?.close();
        watcher = undefined;
        onError(error, root);
      });
    } catch (error) {
      if (!hasCode(error, "ENOENT")) onError(error, root);
    }
  }

  const caughtUp = rescan();
  const timer = setInterval(() => void rescan(), rescanMs);

  return {
    caughtUp,
    restart(matches) {
      if (stopped) return;
      for (const file of [...files.keys()].filter(matches)) {
        files.delete(file);
        changed.add(file);
      }
      void wake();
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      watcher?.close();
      await working;
    },
  };
}
