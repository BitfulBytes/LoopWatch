import {
  type ChosenFile,
  type FileProblem,
  openTranscripts,
} from "@loopwatch/claude-code-adapter/opening";
import { createStore } from "./lib/create-store.ts";
import { clearSessions, isSessionOpen, openSessions } from "./opened-sessions.ts";

export interface OpeningProblem extends Omit<FileProblem, "kind"> {
  /** `unreadable`: the browser could not read it, for example because it is a folder. */
  kind: FileProblem["kind"] | "unreadable";
}

interface FileOpening {
  /** How many files are being read. Stays 0 when that is over in a moment. */
  reading: number;
  /** What was wrong with the files that were opened last. */
  problems: readonly OpeningProblem[];
  hasFiles: boolean;
}

const NOTHING: FileOpening = { reading: 0, problems: [], hasFiles: false };

/** Reading that takes longer than this is shown. */
const MOMENT_MS = 200;
/** Mapping this much takes about as long, and the page cannot change during it. */
const LARGE_BYTES = 10_000_000;
/** Enough for the browser to draw. Not `requestAnimationFrame`, which waits while the tab is hidden. */
const DRAW_MS = 50;

const store = createStore(NOTHING);

/**
 * With their contents, because opening more files maps these again, and by then a file on disk can have
 * changed. Only in memory, so a refresh clears it.
 */
let files: readonly ChosenFile[] = [];
let queue: Promise<unknown> = Promise.resolve();
/** Changes when everything is cleared, so that files that are still being read do not come back. */
let round = 0;

export const useFileOpening = store.use;

/**
 * Adds files to the ones that are open. Gives the IDs of all open sessions, or null when there is no new
 * one among them.
 */
export function openFiles(chosen: readonly File[]): Promise<string[] | null> {
  const startedIn = round;
  // One after the other, or the last to finish would undo the others.
  const opening = queue.then(() => (startedIn === round ? addFiles(chosen) : null));
  queue = opening.catch(() => {});
  return opening;
}

export function clearFiles() {
  round += 1;
  files = [];
  clearSessions();
  store.set(NOTHING);
}

export function dismissProblems() {
  store.set({ ...store.get(), problems: [] });
}

async function addFiles(chosen: readonly File[]): Promise<string[] | null> {
  if (chosen.length === 0) return null;
  const startedIn = round;
  const showReading = () => {
    if (startedIn === round) store.set({ ...store.get(), reading: chosen.length });
  };
  const timer = setTimeout(showReading, MOMENT_MS);
  try {
    const unreadable: OpeningProblem[] = [];
    const read = await Promise.all(chosen.map((file) => readFile(file, unreadable)));
    const added = read.flatMap((file) => file ?? []);
    const all = [...files, ...added];
    if (all.reduce((sum, { bytes }) => sum + bytes.length, 0) > LARGE_BYTES) {
      showReading();
      await new Promise((resolve) => setTimeout(resolve, DRAW_MS));
    }
    if (startedIn !== round) return null;

    // Without a readable file nothing changes, and invented sessions stay.
    const opened = added.length === 0 ? null : openTranscripts(all);
    const names = new Set(added.map(({ path }) => path));
    const problems = [
      ...unreadable,
      // Damage in a file from before was already reported.
      ...(opened?.problems ?? []).filter(({ kind, file }) => kind !== "damaged" || names.has(file)),
    ];
    if (opened === null || opened.used.length === 0) {
      store.set({ ...store.get(), problems });
      return null;
    }

    const { used, repositories, events, missing } = opened;
    const ids = [...events.keys()];
    const hasNew = ids.some((id) => !isSessionOpen(id));
    files = used;
    // Without the files, because React keeps what it showed last for a while, also after clearing.
    openSessions({ repositories, events, missing });
    store.set({ ...store.get(), problems, hasFiles: true });
    return hasNew ? ids : null;
  } finally {
    clearTimeout(timer);
    if (startedIn === round) store.set({ ...store.get(), reading: 0 });
  }
}

async function readFile(file: File, unreadable: OpeningProblem[]): Promise<ChosenFile | null> {
  try {
    return { path: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  } catch {
    const message =
      "The browser could not read this. If it is a folder, open the files in it instead.";
    unreadable.push({ file: file.name, kind: "unreadable", message });
    return null;
  }
}
