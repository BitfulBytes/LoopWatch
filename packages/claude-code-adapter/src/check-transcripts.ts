import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { createForkTracker } from "./mapping/fork.ts";
import { createTranscriptMapper } from "./mapping/map-transcript.ts";
import { asObject, asString, identifyTranscript, type StoredLine } from "./mapping/record.ts";
import { type Shape, shapesOf } from "./mapping/shapes.ts";

export interface Transcript {
  file: string;
  lines: StoredLine[];
  /** From `readLaunchingCall`. */
  launchedByCallId: string | null;
}

/** How often something was found, and where to look for it. */
export interface Finding {
  count: number;
  sessions: number;
  /** Claude Code versions, oldest first. */
  versions: string[];
  /** `<session or subagent>@<byte offset>` of the first one. */
  example: string;
}

export interface CheckReport {
  sessions: number;
  transcripts: number;
  lines: number;
  events: number;
  versions: string[];
  shapes: (Shape & Finding)[];
  problems: (Finding & { problem: string })[];
  /** Number of the session that last showed something new. Later ones added nothing. */
  lastNewShapeIn: number;
}

/**
 * Looks for transcript lines that LoopWatch does not map, or maps wrongly. Add sessions one by one,
 * each with all its transcripts. The report holds names from the transcript format and never what was
 * said, but tool names can be the user's own.
 */
export function createTranscriptChecker() {
  const shapes = new Map<string, Shape & Tally>();
  const problems = new Map<string, Tally>();
  const versions = new Set<string>();
  /** Where each record was first seen, and whether that one is marked as a copy. */
  const records = new Map<string, { session: number; copied: boolean }>();
  const totals = { sessions: 0, transcripts: 0, lines: 0, events: 0, lastNewShapeIn: 0 };

  function addSession(transcripts: Transcript[]): void {
    totals.sessions += 1;
    const requested = new Set<string>();
    for (const transcript of transcripts) checkTranscript(transcript, requested);

    for (const { file, lines, launchedByCallId } of transcripts) {
      if (identifyTranscript(file).subagentId === null) continue;
      const version = lines.map(({ text }) => asString(parse(text)?.version)).find(Boolean) ?? null;
      const at = { version, example: place(file, 0) };
      if (launchedByCallId === null) problem("subagent without a launching call", at);
      else if (!requested.has(launchedByCallId)) problem("subagent of an unknown call", at);
    }
  }

  function checkTranscript({ file, lines, launchedByCallId }: Transcript, requested: Set<string>) {
    totals.transcripts += 1;
    const { sessionId, subagentId } = identifyTranscript(file);
    const map = createTranscriptMapper(file, { repositoryPath: "/", launchedByCallId });
    const trackFork = createForkTracker(sessionId);
    const eventIds = new Set<string>();
    const open = new Map<string, Place>();
    const ended = new Set<string>();
    /** Results whose request has not been seen. It can still follow. */
    const unrequested = new Map<string, Place>();

    for (const line of lines) {
      totals.lines += 1;
      const data = parse(line.text);
      const at = { version: asString(data?.version), example: place(file, line.offset) };
      if (at.version) versions.add(at.version);

      if (data !== null) {
        const fork = trackFork(data);
        const recordSession = asString(data.sessionId);
        if (recordSession !== null && recordSession !== sessionId && !fork.copiedByFork) {
          problem("line from another session, not marked as copied", at);
        }
        const uuid = asString(data.uuid);
        if (uuid !== null) {
          const first = records.get(uuid);
          if (first === undefined) {
            records.set(uuid, { session: totals.sessions, copied: fork.copiedByFork });
          } else if (first.session !== totals.sessions && !first.copied && !fork.copiedByFork) {
            problem("record that is also in another session, not marked as copied", at);
          }
        }
        const record = {
          data,
          type: asString(data.type),
          uuid,
          parentUuid: null,
          subagentId,
          fullOutput: null,
          ...fork,
        };
        for (const shape of shapesOf(record)) addShape(shape, at);
      }
      for (const event of map(line)) checkEvent(event, at, event.raw?.offset !== line.offset);
    }
    for (const at of open.values()) problem("call without a result", at);
    for (const at of unrequested.values()) problem("result without a request", at);

    /** `isLate` is for an event of an earlier line, which this one completes. */
    function checkEvent(event: AgentEvent, at: Place, isLate: boolean) {
      if (!agentEventSchema.safeParse(event).success) problem(`invalid ${event.type}`, at);
      if (isLate && eventIds.has(event.id)) return;
      totals.events += 1;
      if (eventIds.has(event.id)) problem("event with an id that was used before", at);
      eventIds.add(event.id);

      if (event.type === "collector.warning") {
        // Full outputs are not read here, so a cut one says nothing about the mapper.
        if (event.payload.code !== "missing-output") problem(event.payload.code, at);
      } else if (event.type === "prompt.submitted") {
        const { text, attachments } = event.payload;
        if (text.trim() === "" && attachments === undefined) problem("empty prompt", at);
      } else if (event.type === "tool.call.started") {
        requested.add(event.callId);
        unrequested.delete(event.callId);
        if (!ended.has(event.callId)) open.set(event.callId, at);
      } else if (event.type === "tool.call.completed" || event.type === "tool.call.failed") {
        if (ended.has(event.callId)) problem("call that ended twice", at);
        else if (!open.has(event.callId)) unrequested.set(event.callId, at);
        open.delete(event.callId);
        ended.add(event.callId);
      }
    }
  }

  function addShape(shape: Shape, at: Place) {
    const key = `${shape.kind}\0${shape.value}`;
    let found = shapes.get(key);
    if (found === undefined) {
      found = { ...shape, ...createTally(at) };
      shapes.set(key, found);
      if (shape.kind !== "tool") totals.lastNewShapeIn = totals.sessions;
    }
    count(found, at);
  }

  function problem(name: string, at: Place) {
    const found = problems.get(name) ?? createTally(at);
    problems.set(name, found);
    count(found, at);
  }

  function count(tally: Tally, { version }: Place) {
    tally.count += 1;
    if (tally.lastSession !== totals.sessions) tally.sessions += 1;
    tally.lastSession = totals.sessions;
    if (version) tally.versions.add(version);
  }

  function report(): CheckReport {
    return {
      ...totals,
      versions: sortVersions(versions),
      shapes: [...shapes.values()].map(({ kind, value, known, ...tally }) => ({
        kind,
        value,
        known,
        ...finding(tally),
      })),
      problems: [...problems].map(([problem, tally]) => ({ problem, ...finding(tally) })),
    };
  }

  return { addSession, report };
}

interface Place {
  version: string | null;
  example: string;
}

interface Tally {
  count: number;
  sessions: number;
  lastSession: number;
  versions: Set<string>;
  example: string;
}

function createTally({ example }: Place): Tally {
  return { count: 0, sessions: 0, lastSession: 0, versions: new Set(), example };
}

function finding({ count, sessions, versions, example }: Tally): Finding {
  return { count, sessions, versions: sortVersions(versions), example };
}

function sortVersions(versions: Set<string>): string[] {
  return [...versions].sort(Bun.semver.order);
}

function place(file: string, offset: number): string {
  const { sessionId, subagentId } = identifyTranscript(file);
  return `${subagentId ?? sessionId}@${offset}`;
}

function parse(text: string) {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return null;
  }
}
