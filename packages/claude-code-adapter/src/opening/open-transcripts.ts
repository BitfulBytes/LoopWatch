import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { groupByRepository } from "@loopwatch/shared/group-by-repository";
import { toListed } from "@loopwatch/shared/listed-session";
import type { OpenedSessions } from "@loopwatch/shared/opened-sessions";
import { plural } from "@loopwatch/shared/plural";
import {
  addRecords,
  createRepeatFinder,
  createSessionRecords,
  createTranscriptMapper,
  identifyRecords,
  type SessionRecords,
  type StoredLine,
  sharedRecords,
  splitLines,
  type TranscriptIdentity,
  workingFolder,
} from "../mapping/index.ts";
import { findLaunches, subagentPrompt } from "./find-launches.ts";

/** A file that somebody chose to open. It can be anything. */
export interface ChosenFile {
  /** Its name, or its path in the folder that was chosen. Only used to say which file it is. */
  path: string;
  bytes: Uint8Array;
}

export interface FileProblem {
  /** The path of the file. */
  file: string;
  /**
   * - `empty`: there is no text in it.
   * - `not-a-transcript`: it has no message of a Claude Code session.
   * - `damaged`: some lines could not be read. The rest is shown.
   * - `other-version`: another file of the same session has more, and is shown instead. But this one has
   *   messages that the other does not. A copy without any is left out without a word.
   */
  kind: "empty" | "not-a-transcript" | "damaged" | "other-version";
  /** The same for people, without the name of the file. */
  message: string;
}

/** Files that would show more of a session. */
export interface MissingTranscripts {
  /** There are only subagents, without the session that launched them. */
  main: boolean;
  /** Calls that launched subagents whose files were not given. One call can stand for many. */
  subagentCallIds: string[];
}

export interface OpenedTranscripts extends OpenedSessions {
  /** The given files that are shown. The others add nothing, so leave them out when opening more. */
  used: ChosenFile[];
  problems: FileProblem[];
  /** By session ID, only for sessions that miss something. */
  missing: ReadonlyMap<string, MissingTranscripts>;
}

/** When no line says where a session ran. */
const UNKNOWN_FOLDER = "Unknown folder";

interface Transcript {
  source: ChosenFile;
  file: string;
  identity: TranscriptIdentity;
  lines: StoredLine[];
  records: SessionRecords;
}

/**
 * Turns files into sessions. A session and its subagents each have a file, and belong together by what
 * is in them, whatever they are called. A file with a problem does not stop the others.
 *
 * Sessions are compared with each other, so to open more files later, pass the used ones again.
 */
export function openTranscripts(files: readonly ChosenFile[]): OpenedTranscripts {
  const problems: FileProblem[] = [];
  const receivedAt = new Date().toISOString();
  const read = files.flatMap((file) => readTranscript(file, receivedAt, problems));
  const chosen = chooseVersions(read, problems);
  const sessions = Map.groupBy(chosen, ({ identity }) => identity.sessionId);
  const findRepeated = compareSessions(sessions);

  const events = new Map<string, AgentEvent[]>();
  const missing = new Map<string, MissingTranscripts>();
  const used: ChosenFile[] = [];
  const listed = [...sessions].flatMap(([sessionId, transcripts]) => {
    const opened = openSession(transcripts, findRepeated(sessionId).origins, problems);
    const session = toListed(sessionId, opened.events);
    if (session === null) return [];
    events.set(sessionId, opened.events);
    used.push(...opened.used);
    if (opened.missing.main || opened.missing.subagentCallIds.length > 0) {
      missing.set(sessionId, opened.missing);
    }
    return [session];
  });
  return { repositories: groupByRepository(listed), events, problems, missing, used };
}

/** Nothing, and a problem, when the file is not a transcript. */
function readTranscript(
  source: ChosenFile,
  receivedAt: string,
  problems: FileProblem[],
): Transcript[] {
  const { path, bytes } = source;
  // An editor can leave empty lines at the end. Nothing is missing there.
  const lines = splitLines(bytes, { file: path, receivedAt }).filter(({ text }) => text.trim());
  if (lines.length === 0) {
    problems.push({ file: path, kind: "empty", message: "This file is empty." });
    return [];
  }
  const identity = identifyRecords(lines);
  const records = createSessionRecords(identity?.sessionId ?? "");
  addRecords(records, lines);
  // Claude Code's prompt history names sessions too, but has no messages.
  if (identity === null || records.times.size === 0) {
    problems.push(notATranscript(path));
    return [];
  }
  return [{ source, file: path, identity, lines, records }];
}

function notATranscript(file: string): FileProblem {
  const message = "This file has no messages of a Claude Code session.";
  return { file, kind: "not-a-transcript", message };
}

/** Keeps one file per session and subagent: the one with the most messages, and then the most lines. */
function chooseVersions(transcripts: Transcript[], problems: FileProblem[]): Transcript[] {
  const versions = Map.groupBy(transcripts, ({ identity }) =>
    JSON.stringify([identity.sessionId, identity.subagentId]),
  );
  return [...versions.values()].flatMap((same) => {
    const [longest, ...others] = same.toSorted(
      (a, b) => b.records.times.size - a.records.times.size || b.lines.length - a.lines.length,
    );
    if (longest === undefined) return [];
    for (const { file, records } of others) {
      const own = records.times.size - sharedRecords(records, longest.records).length;
      if (own === 0) continue;
      const message = `${longest.file} is a longer version of the same session, and is shown instead. It does not have ${plural(own, "message")} of this file.`;
      problems.push({ file, kind: "other-version", message });
    }
    return [longest];
  });
}

/** Tells what each session repeats from the others. */
function compareSessions(sessions: ReadonlyMap<string, Transcript[]>) {
  const recordsById = new Map<string, SessionRecords>();
  const holders = new Map<string, string[]>();
  for (const [sessionId, transcripts] of sessions) {
    const all = createSessionRecords(sessionId);
    for (const { records } of transcripts) {
      for (const [uuid, time] of records.times) all.times.set(uuid, time);
      for (const uuid of records.marked) all.marked.add(uuid);
      for (const id of records.continuedIn) all.continuedIn.add(id);
    }
    recordsById.set(sessionId, all);
    for (const uuid of all.times.keys()) {
      const ids = holders.get(uuid);
      if (ids) ids.push(sessionId);
      else holders.set(uuid, [sessionId]);
    }
  }
  const recordsOf = (sessionId: string) =>
    recordsById.get(sessionId) ?? createSessionRecords(sessionId);
  return createRepeatFinder({
    recordsOf,
    sharingWith: (sessionId) =>
      new Set([...recordsOf(sessionId).times.keys()].flatMap((uuid) => holders.get(uuid) ?? [])),
  });
}

function openSession(
  transcripts: Transcript[],
  repeatedFrom: ReadonlyMap<string, string>,
  problems: FileProblem[],
): { events: AgentEvent[]; missing: MissingTranscripts; used: ChosenFile[] } {
  // The main agent first, because it says where the session ran.
  const ordered = [
    ...transcripts.filter(({ identity }) => identity.subagentId === null),
    ...transcripts.filter(({ identity }) => identity.subagentId !== null),
  ];
  const repositoryPath = findFolder(ordered) ?? UNKNOWN_FOLDER;
  const byId = new Map<string, AgentEvent>();
  const used: ChosenFile[] = [];
  for (const { source, file, identity, lines } of ordered) {
    const context = { repositoryPath, launchedByCallId: null, repeatedFrom };
    const mapped = lines.flatMap(createTranscriptMapper(identity, context)).map(checked);
    if (mapped.length === 0) problems.push(notATranscript(file));
    else used.push(source);
    const unreadable = mapped.filter(
      ({ type, payload }) => type === "collector.warning" && payload.code === "unreadable-line",
    ).length;
    if (unreadable > 0) {
      const message = `${plural(unreadable, "line")} of this file could not be read. The rest is shown.`;
      problems.push({ file, kind: "damaged", message });
    }
    for (const event of mapped) {
      const known = byId.get(event.id);
      if (known === undefined || isCompleted(known, event)) byId.set(event.id, event);
    }
  }

  const events = [...byId.values()];
  const subagents = ordered.flatMap(({ identity: { subagentId }, lines }) =>
    subagentId === null ? [] : [{ id: subagentId, prompt: subagentPrompt(lines) }],
  );
  const { callIds, withoutTranscript } = findLaunches(events, subagents);
  return {
    events: events.map((event) => {
      const launchedByCallId = event.subagent && callIds.get(event.subagent.id);
      if (!event.subagent || !launchedByCallId) return event;
      return { ...event, subagent: { ...event.subagent, launchedByCallId } };
    }),
    missing: {
      main: subagents.length === ordered.length,
      subagentCallIds: withoutTranscript,
    },
    used,
  };
}

/** A browser cannot run Git, so worktrees and subfolders of a repository are folders of their own. */
function findFolder(transcripts: Transcript[]): string | null {
  for (const { lines } of transcripts) {
    for (const { text } of lines) {
      const folder = workingFolder(text);
      if (folder !== null) return folder;
    }
  }
  return null;
}

/** True when a later line completed the event. See `createTranscriptMapper`. */
function isCompleted(known: AgentEvent, event: AgentEvent): boolean {
  const isSameLine = known.raw?.file === event.raw?.file && known.raw?.offset === event.raw?.offset;
  return isSameLine && event.sequence > known.sequence;
}

/**
 * The pages rely on the event schema, so an event that does not fit becomes a warning in its place. One
 * is enough for all events of a line, so they share an ID.
 */
function checked(event: AgentEvent): AgentEvent {
  if (agentEventSchema.safeParse(event).success) return event;
  return {
    ...event,
    id: `${event.id.slice(0, event.id.lastIndexOf(":"))}:collector.warning`,
    type: "collector.warning",
    actor: "collector",
    // Its time can be what is wrong. Without one, it stays after the event before it.
    occurredAt: null,
    inferred: false,
    callId: null,
    parentEventId: null,
    payload: { code: "mapping-failed", message: `The ${event.type} event is not valid` },
  };
}
