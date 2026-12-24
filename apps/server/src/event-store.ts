import type { Database } from "bun:sqlite";
import { type AgentEvent, agentEventSchema } from "@loopwatch/shared";
import { z } from "zod";
import { openDatabase } from "./database.ts";

/** Points to one stored transcript line, like `raw` on an event. */
export interface LineRef {
  file: string;
  offset: number;
}

/** A transcript line as the reader delivers it. */
export interface NewLine extends LineRef {
  /** Where the next line starts. */
  nextOffset: number;
  text: string;
  receivedAt: string;
}

export interface StoredLine extends LineRef {
  text: string;
  receivedAt: string;
  /** The complete output, when the line holds a cut one and the full text was found. */
  fullOutput: string | null;
}

export interface StoredTranscript {
  file: string;
  nextOffset: number;
  launchedByCallId: string | null;
}

export interface StoredEvent {
  /** Arrival order. Pass the last one seen as the cursor to get what came after it. */
  position: number;
  event: AgentEvent;
}

/** A session's events have changed when either number has: a new event always gets a higher position. */
export interface StoredSession {
  id: string;
  lastPosition: number;
  eventCount: number;
}

export interface Batch {
  /** Consecutive lines of one transcript, in order. */
  lines: NewLine[];
  /** The events mapped from those lines. They are validated here, so they can be anything. */
  events: unknown[];
  /** Full text of outputs that were cut in those lines. The first copy stored is kept. */
  fullOutputs?: (LineRef & { content: string })[];
  /** The call that launched this subagent. Once stored it is kept, also when later batches omit it. */
  launchedByCallId?: string | null;
}

export interface QuarantinedEvent {
  /** Its place in the batch. */
  index: number;
  /** Why it is invalid. Names fields, but never quotes what they hold. */
  error: string;
}

export interface Appended {
  /** The events that were new, or that replaced an earlier version of themselves. */
  stored: StoredEvent[];
  /** How many events were stored already. */
  duplicates: number;
  quarantined: QuarantinedEvent[];
}

export type EventStore = ReturnType<typeof openEventStore>;

/** Opens the store in the given data folder, creating it when needed. */
export function openEventStore(folder: string) {
  const db = openDatabase(folder);
  const lines = lineQueries(db);
  const events = eventQueries(db);

  /**
   * Stores a batch completely or not at all, so the saved offset never runs ahead of the data.
   * An invalid event does not fail the batch. It is kept apart, in `quarantined_events`.
   */
  const append = db.transaction((batch: Batch): Appended => {
    lines.save(batch);
    const result: Appended = { stored: [], duplicates: 0, quarantined: [] };
    for (const [index, candidate] of batch.events.entries()) {
      const checked = events.check(candidate);
      if ("error" in checked) {
        events.quarantine(candidate, checked.error);
        result.quarantined.push({ index, error: checked.error });
        continue;
      }
      const stored = events.insert(checked.event);
      if (stored) result.stored.push(stored);
      else result.duplicates += 1;
    }
    return result;
  });

  /**
   * Swaps all events of the given lines for newly mapped ones, which get new positions. Lines, full
   * outputs and transcripts stay as they are. It throws, and changes nothing, when an event is invalid.
   */
  const replaceEvents = db.transaction((refs: LineRef[], mapped: AgentEvent[]): StoredEvent[] => {
    const keys = new Set(refs.map(lineKey));
    if (mapped.some(({ raw }) => raw === null || !keys.has(lineKey(raw)))) {
      throw new Error("Replacement events must come from the lines being replaced");
    }
    for (const ref of refs) events.deleteOfLine(ref);
    const stored = new Map<string, StoredEvent>();
    for (const event of mapped) {
      const added = events.insert(agentEventSchema.parse(event));
      // The same event can come twice, and then the later one has taken the place of the first.
      if (added) stored.set(event.id, added);
    }
    return [...stored.values()];
  });

  return {
    append: (batch: Batch) => append.immediate(batch),
    replaceEvents: (refs: LineRef[], mapped: AgentEvent[]) => replaceEvents.immediate(refs, mapped),
    transcript: lines.transcript,
    transcripts: lines.transcripts,
    line: lines.line,
    linesOf: lines.linesOf,
    filesSharing: lines.filesSharing,
    /** Runs everything in it completely or not at all. */
    atomically: <T>(work: () => T): T => db.transaction(work).immediate(),
    eventsOf: events.ofSession,
    hasSession: events.hasSession,
    repositoryOf: events.repositoryOf,
    sessions: events.sessions,
    quarantined: events.quarantined,
    close: () => db.close(),
  };
}

function lineKey({ file, offset }: LineRef): string {
  return `${offset}:${file}`;
}

const REPLACED = /^replaced-(\d+):/;

/** Name for the lines that a transcript no longer has. The path stays intact at the end. */
function replacedName(file: string, version: number): string {
  return `replaced-${version}:${file}`;
}

/** The path of the transcript on disk, also for lines that it no longer has. */
export function originalFile(file: string): string {
  return file.replace(REPLACED, "");
}

/** Higher for content that was read later. The transcript as it is now comes last. */
export function versionOf(file: string): number {
  const version = REPLACED.exec(file)?.[1];
  return version === undefined ? Number.POSITIVE_INFINITY : Number(version);
}

function lineQueries(db: Database) {
  const transcriptColumns =
    "file, next_offset AS nextOffset, launched_by_call_id AS launchedByCallId";
  const selectTranscript = db.query<StoredTranscript, [string]>(
    `SELECT ${transcriptColumns} FROM transcripts WHERE file = ?`,
  );
  const selectTranscripts = db.query<StoredTranscript, []>(
    `SELECT ${transcriptColumns} FROM transcripts ORDER BY file`,
  );
  const upsertTranscript = db.query<null, [string, number, string | null]>(`
    INSERT INTO transcripts (file, next_offset, launched_by_call_id) VALUES (?, ?, ?)
    ON CONFLICT (file) DO UPDATE SET
      next_offset = excluded.next_offset,
      launched_by_call_id = coalesce(launched_by_call_id, excluded.launched_by_call_id)
  `);
  const selectContent = db.query<{ content: string }, [string, number]>(
    "SELECT content FROM raw_lines WHERE file = ? AND byte_offset = ?",
  );
  const insertLine = db.query<null, [string, number, string, string]>(
    "INSERT INTO raw_lines (file, byte_offset, received_at, content) VALUES (?, ?, ?, ?)",
  );
  const moveLines = db.query<null, [string, string, number]>(
    "UPDATE raw_lines SET file = ? WHERE file = ? AND byte_offset >= ?",
  );
  const insertFullOutput = db.query<null, [string, number, string]>(`
    INSERT INTO full_outputs (file, byte_offset, content) VALUES (?, ?, ?)
    ON CONFLICT (file, byte_offset) DO NOTHING
  `);
  const storedLines = `
    SELECT file, byte_offset AS offset, raw_lines.content AS text, received_at AS receivedAt,
      full_outputs.content AS fullOutput
    FROM raw_lines LEFT JOIN full_outputs USING (file, byte_offset)
  `;
  const selectLine = db.query<StoredLine, [string, number]>(
    `${storedLines} WHERE file = ? AND byte_offset = ?`,
  );
  const selectLines = db.query<StoredLine, [string]>(
    `${storedLines} WHERE file = ? ORDER BY byte_offset`,
  );
  const selectSharing = db.query<{ file: string }, [string, number]>(`
    SELECT DISTINCT other.file
    FROM raw_lines AS mine JOIN raw_lines AS other ON other.uuid = mine.uuid
    WHERE mine.file = ? AND mine.byte_offset >= ? AND other.file <> mine.file
  `);

  /** Keeps the lines from `offset` on, with their outputs and events, under another name. */
  function setAside({ file, nextOffset, launchedByCallId }: StoredTranscript, offset: number) {
    let version = 1;
    while (selectTranscript.get(replacedName(file, version))) version++;
    const name = replacedName(file, version);
    upsertTranscript.run(name, nextOffset, launchedByCallId);
    moveLines.run(name, file, offset);
  }

  return {
    save({ lines, fullOutputs = [], launchedByCallId = null }: Batch) {
      const last = lines.at(-1);
      if (last) {
        if (lines.some(({ file }) => file !== last.file)) {
          throw new Error("A batch must hold lines of one transcript");
        }
        const before = selectTranscript.get(last.file);
        upsertTranscript.run(last.file, last.nextOffset, launchedByCallId);
        for (const { file, offset, receivedAt, text } of lines) {
          const stored = selectContent.get(file, offset);
          if (stored?.content === text) continue;
          // The file was replaced. Up to here it is the same, so only the rest is set aside.
          if (stored && before) setAside(before, offset);
          insertLine.run(file, offset, receivedAt, text);
        }
      }
      for (const { file, offset, content } of fullOutputs) {
        insertFullOutput.run(file, offset, content);
      }
    },

    /** One transcript, for its next offset. Null when nothing of it is stored. */
    transcript: (file: string) => selectTranscript.get(file),

    /** Every transcript, including the set-aside parts of replaced ones. */
    transcripts: () => selectTranscripts.all(),

    /** The line stored at this place, or null. */
    line: ({ file, offset }: LineRef) => selectLine.get(file, offset),

    /** All stored lines of one transcript, in order, with what is needed to map them again. */
    linesOf: (file: string) => selectLines.all(file),

    /** Other transcripts that hold a record with the same `uuid` as this one has from `offset` on. */
    filesSharing: (file: string, offset = 0) =>
      selectSharing.all(file, offset).map((other) => other.file),
  };
}

type EventRow = {
  id: string;
  schema_version: number;
  session_id: string;
  repository_path: string;
  repository_branch: string | null;
  source_name: string;
  source_version: string | null;
  subagent_id: string | null;
  launched_by_call_id: string | null;
  sequence: number;
  occurred_at: string | null;
  received_at: string;
  type: string;
  actor: string;
  inferred: number;
  copied_by_fork: number;
  call_id: string | null;
  parent_event_id: string | null;
  raw_file: string | null;
  raw_offset: number | null;
  payload: string;
};

function toRow(event: AgentEvent): EventRow {
  return {
    id: event.id,
    schema_version: event.schemaVersion,
    session_id: event.sessionId,
    repository_path: event.repository.path,
    repository_branch: event.repository.branch,
    source_name: event.source.name,
    source_version: event.source.version,
    subagent_id: event.subagent?.id ?? null,
    launched_by_call_id: event.subagent?.launchedByCallId ?? null,
    sequence: event.sequence,
    occurred_at: event.occurredAt,
    received_at: event.receivedAt,
    type: event.type,
    actor: event.actor,
    inferred: Number(event.inferred),
    copied_by_fork: Number(event.copiedByFork),
    call_id: event.callId,
    parent_event_id: event.parentEventId,
    raw_file: event.raw?.file ?? null,
    raw_offset: event.raw?.offset ?? null,
    payload: JSON.stringify(event.payload),
  };
}

function toEvent(row: EventRow): AgentEvent {
  // Validated before it was stored.
  return {
    id: row.id,
    schemaVersion: row.schema_version,
    sessionId: row.session_id,
    repository: { path: row.repository_path, branch: row.repository_branch },
    source: { name: row.source_name, version: row.source_version },
    subagent:
      row.subagent_id === null
        ? null
        : { id: row.subagent_id, launchedByCallId: row.launched_by_call_id },
    sequence: row.sequence,
    occurredAt: row.occurred_at,
    receivedAt: row.received_at,
    type: row.type,
    actor: row.actor,
    inferred: row.inferred === 1,
    copiedByFork: row.copied_by_fork === 1,
    callId: row.call_id,
    parentEventId: row.parent_event_id,
    raw: row.raw_file === null ? null : { file: row.raw_file, offset: row.raw_offset },
    payload: JSON.parse(row.payload),
  } as AgentEvent;
}

/** The line that a stored event is from, and the event's place in the order. */
interface EventLine {
  file: string | null;
  offset: number | null;
  content: string | null;
  sequence: number;
}

function eventQueries(db: Database) {
  const insertEvent = db.query<{ position: number }, EventRow>(`
    INSERT INTO events (
      id, schema_version, session_id, repository_path, repository_branch, source_name,
      source_version, subagent_id, launched_by_call_id, sequence, occurred_at, received_at, type,
      actor, inferred, copied_by_fork, call_id, parent_event_id, raw_file, raw_offset, payload
    ) VALUES (
      $id, $schema_version, $session_id, $repository_path, $repository_branch, $source_name,
      $source_version, $subagent_id, $launched_by_call_id, $sequence, $occurred_at, $received_at,
      $type, $actor, $inferred, $copied_by_fork, $call_id, $parent_event_id, $raw_file, $raw_offset,
      $payload
    ) RETURNING position
  `);
  const selectLineOfEvent = db.query<EventLine, [string]>(`
    SELECT raw_file AS file, raw_offset AS offset, content, sequence
    FROM events LEFT JOIN raw_lines ON file = raw_file AND byte_offset = raw_offset
    WHERE id = ?
  `);
  const selectContent = db.query<{ content: string }, [string, number]>(
    "SELECT content FROM raw_lines WHERE file = ? AND byte_offset = ?",
  );
  const deleteEvent = db.query<null, [string]>("DELETE FROM events WHERE id = ?");
  const deleteOfLine = db.query<null, [string, number]>(
    "DELETE FROM events WHERE raw_file = ? AND raw_offset = ?",
  );
  const selectOfSession = db.query<EventRow & { position: number }, [string, number, number]>(
    "SELECT * FROM events WHERE session_id = ? AND position > ? ORDER BY position LIMIT ?",
  );

  const selectSession = db.query<{ found: 1 }, [string]>(
    "SELECT 1 AS found FROM events WHERE session_id = ? LIMIT 1",
  );
  const selectSessions = db.query<StoredSession, []>(`
    SELECT session_id AS id, max(position) AS lastPosition, count(*) AS eventCount
    FROM events GROUP BY session_id
  `);
  const selectRepository = db.query<{ path: string }, [string]>(`
    SELECT repository_path AS path FROM events
    WHERE session_id = ? AND raw_file IS NOT NULL ORDER BY position LIMIT 1
  `);
  const insertQuarantined = db.query<null, [string, string, string]>(`
    INSERT INTO quarantined_events (received_at, error, content) VALUES (?, ?, ?)
    ON CONFLICT (content) DO NOTHING
  `);
  const selectQuarantined = db.query<{ receivedAt: string; error: string; content: string }, []>(
    "SELECT received_at AS receivedAt, error, content FROM quarantined_events ORDER BY id",
  );

  /**
   * True when the stored event with this ID came from an older version of a replaced transcript, and
   * the line behind the new one says something else. IDs can hold a byte offset, so the two need not
   * even be about the same record.
   */
  function isOutdated(stored: EventLine, event: AgentEvent) {
    if (stored.file === null || event.raw === null) return false;
    if (versionOf(stored.file) >= versionOf(event.raw.file)) return false;
    const line = selectContent.get(event.raw.file, event.raw.offset);
    return line !== null && line.content !== stored.content;
  }

  /**
   * True when a later line completed the event, such as the request of a tool result that was written
   * first. It is still about the same line, but has its place in the order after the later one. So
   * reading the lines again never brings the incomplete event back.
   */
  function isCompleted(stored: EventLine, event: AgentEvent) {
    const isSameLine = stored.file === event.raw?.file && stored.offset === event.raw?.offset;
    return isSameLine && event.sequence > stored.sequence;
  }

  return {
    /** Whether the event can be stored, which also needs the line it points to. */
    check(candidate: unknown): { event: AgentEvent } | { error: string } {
      const { success, data: event, error } = agentEventSchema.safeParse(candidate);
      if (!success) return { error: z.prettifyError(error) };
      if (event.raw && !selectContent.get(event.raw.file, event.raw.offset)) {
        return { error: "The transcript line it points to is not stored\n  → at raw" };
      }
      return { event };
    },

    /** Stores a valid event. Returns null when it is stored already, and this one is not newer. */
    insert(event: AgentEvent): StoredEvent | null {
      const stored = selectLineOfEvent.get(event.id);
      if (stored) {
        if (!isOutdated(stored, event) && !isCompleted(stored, event)) return null;
        deleteEvent.run(event.id);
      }
      const row = insertEvent.get(toRow(event));
      return row && { position: row.position, event };
    },

    /** Keeps an invalid event as it was received. The same one is kept once. */
    quarantine(candidate: unknown, error: string) {
      insertQuarantined.run(new Date().toISOString(), error, JSON.stringify(candidate));
    },

    /** Every invalid event, in order of arrival, with its content as JSON. */
    quarantined: () => selectQuarantined.all(),

    hasSession: (sessionId: string) => selectSession.get(sessionId) !== null,

    /** The repository of a session that was read from a transcript, or null when it has no events. */
    repositoryOf: (sessionId: string) => selectRepository.get(sessionId)?.path ?? null,

    sessions: () => selectSessions.all(),

    deleteOfLine: ({ file, offset }: LineRef) => deleteOfLine.run(file, offset),

    /**
     * Events of a session that arrived after the given position, in order of arrival. An unknown
     * session gives none.
     */
    ofSession(
      sessionId: string,
      { after = 0, limit = 500 }: { after?: number; limit?: number } = {},
    ): StoredEvent[] {
      return selectOfSession.all(sessionId, after, limit).map((row) => ({
        position: row.position,
        event: toEvent(row),
      }));
    },
  };
}
