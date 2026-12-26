import {
  type AgentEvent,
  type AgentEventType,
  EVENT_SCHEMA_VERSION,
  eventId,
} from "@loopwatch/shared";
import { createAssistantMessageMapper } from "./assistant-message.ts";
import { createCommandMapper } from "./command.ts";
import { createCompactionMapper } from "./compaction.ts";
import { createEarlyResultTracker } from "./early-result.ts";
import type { CreateEventMapper, EventDraft, EventMapper } from "./event-mapper.ts";
import { createFileChangeMapper } from "./file-change.ts";
import { createForkTracker } from "./fork.ts";
import { createGoalMapper } from "./goal.ts";
import { createHookMapper } from "./hook.ts";
import type { TranscriptIdentity } from "./identify-records.ts";
import { createInterruptionMapper } from "./interruption.ts";
import { createModelChangeMapper } from "./model-change.ts";
import { createModelRequestMapper } from "./model-request.ts";
import { createNoticeMapper } from "./notice.ts";
import { createPromptMapper } from "./prompt.ts";
import { asObject, asString, type StoredLine, type TranscriptRecord } from "./record.ts";
import { createSessionMapper } from "./session.ts";
import { createToolCallMapper } from "./tool-call.ts";
import { createUnmappedMapper } from "./unmapped.ts";

/** Identifies events captured by this adapter. */
export const ADAPTER_SOURCE = "claude-code";

/** One mapper per kind of event. The order is that of events from the same line. */
const MAPPERS: CreateEventMapper[] = [
  createInterruptionMapper,
  createSessionMapper,
  createPromptMapper,
  createAssistantMessageMapper,
  createToolCallMapper,
  createCommandMapper,
  createFileChangeMapper,
  createHookMapper,
  createModelRequestMapper,
  createGoalMapper,
  createCompactionMapper,
  createModelChangeMapper,
  createNoticeMapper,
  createUnmappedMapper,
];

/** The mappers that need a call's request to describe its result. */
const CALL_MAPPERS = new Set([createToolCallMapper, createCommandMapper, createFileChangeMapper]);

/** What LoopWatch knows about a transcript besides its lines. */
export interface TranscriptContext {
  /** Root of the repository the user chose to follow. */
  repositoryPath: string;
  /** From `readLaunchingCall`. Null for the main agent, or when it is not known. */
  launchedByCallId: string | null;
  /**
   * For records that this session repeats from another one: that session, by record `uuid`. Only needed
   * for copies that the transcript itself does not mark. See `findCopy`.
   */
  repeatedFrom?: ReadonlyMap<string, string>;
}

/**
 * Starts mapping one transcript. Call the result with every line, in order and from the first one,
 * because some events depend on earlier lines. To continue after a restart or a failure, start again
 * and pass the stored lines first: the same lines always give the same events.
 *
 * A tool result can be written before its request. It is mapped at once with what is known, and again
 * when the request arrives. Those events have the same IDs and a higher sequence, and replace the first.
 *
 * The identity comes from `identifyRecords`, or from `identifyTranscript` when the file is still where
 * Claude Code wrote it.
 *
 * It only uses its arguments. Claude Code's own files may be gone when events are rebuilt.
 */
export function createTranscriptMapper(
  { sessionId, subagentId }: TranscriptIdentity,
  context: TranscriptContext,
): (line: StoredLine) => AgentEvent[] {
  const trackFork = createForkTracker(sessionId, context.repeatedFrom);
  const trackEarlyResults = createEarlyResultTracker<StoredLine>();
  const mappers = MAPPERS.map((create) => ({ create, map: create() }));
  const allMappers = mappers.map(({ map }) => map);
  const callMappers = mappers.flatMap(({ create, map }) => (CALL_MAPPERS.has(create) ? [map] : []));

  return (line) => {
    const data = parse(line.text);
    if (data === null) {
      return toEvents(line, null, [warning("unreadable-line", "The line is not a JSON object")]);
    }
    const record: TranscriptRecord = {
      data,
      type: asString(data.type),
      uuid: asString(data.uuid),
      // Compacting starts a new chain, and keeps the link to the old one here.
      parentUuid: asString(data.parentUuid) ?? asString(data.logicalParentUuid),
      subagentId,
      fullOutput: line.fullOutput ?? null,
      ...trackFork(data),
    };
    const events = toEvents(line, record, draft(allMappers, record));
    for (const early of trackEarlyResults(line, record)) {
      const mapped = toEvents(early.line, early.record, draft(callMappers, early.record));
      // The line can also hold results of other calls, which this request says nothing about.
      for (const event of mapped.filter(({ callId }) => callId === early.callId)) {
        // After the request, whose line also has far more bytes than there are events.
        events.push({ ...event, sequence: line.offset + events.length });
      }
    }
    return events;
  };

  function draft(using: EventMapper[], record: TranscriptRecord): EventDraft[] {
    return using.flatMap((map) => {
      try {
        return map(record);
      } catch (error) {
        return [warning("mapping-failed", String(error))];
      }
    });
  }

  function toEvents(
    line: StoredLine,
    record: TranscriptRecord | null,
    drafts: EventDraft[],
  ): AgentEvent[] {
    const key = record?.uuid ? { uuid: record.uuid } : { offset: line.offset, subagentId };
    const branch = asString(record?.data.gitBranch);
    const counts = new Map<AgentEventType, number>();

    return drafts.map(({ parentType, ...draft }, position) => {
      const index = counts.get(draft.type) ?? 0;
      counts.set(draft.type, index + 1);
      return {
        id: eventId(sessionId, key, draft.type, index),
        schemaVersion: EVENT_SCHEMA_VERSION,
        sessionId,
        repository: {
          path: context.repositoryPath,
          // Git reports `HEAD` when no branch is checked out.
          branch: branch === "HEAD" ? null : branch,
        },
        source: { name: ADAPTER_SOURCE, version: asString(record?.data.version) },
        subagent:
          subagentId === null
            ? null
            : { id: subagentId, launchedByCallId: context.launchedByCallId },
        // A line has far more bytes than events, so this never reaches the next line's offset.
        sequence: line.offset + position,
        occurredAt: timestamp(record?.data.timestamp),
        receivedAt: line.receivedAt,
        inferred: false,
        copiedByFork: record?.copiedByFork ?? false,
        raw: { file: line.file, offset: line.offset },
        callId: null,
        parentEventId: parentType ? eventId(sessionId, key, parentType) : null,
        ...draft,
        // Each draft is typed by its event type, which TypeScript cannot follow through a spread.
      } as AgentEvent;
    });
  }
}

function parse(text: string) {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return null;
  }
}

function timestamp(value: unknown): string | null {
  const date = new Date(asString(value) ?? Number.NaN);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function warning(code: "unreadable-line" | "mapping-failed", message: string): EventDraft {
  return { type: "collector.warning", actor: "collector", payload: { code, message } };
}
