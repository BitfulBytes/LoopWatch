import type { AgentEvent, AgentEventType } from "@loopwatch/shared";
import type { TranscriptRecord } from "./record.ts";

type DraftOf<E extends AgentEvent> = E extends AgentEvent
  ? Pick<E, "type" | "payload" | "actor"> &
      Partial<Pick<E, "inferred" | "callId" | "occurredAt">> & {
        /** For a detail of another event from the same record: the type of that event. */
        parentType?: AgentEventType;
      }
  : never;

/**
 * What a mapper decides about an event. The rest is filled in from the line. Left out, `inferred`
 * is false, `callId` is null, there is no parent, and `occurredAt` is the record's own time.
 */
export type EventDraft = DraftOf<AgentEvent>;

/** Turns one record into the events of one kind, usually none. */
export type EventMapper = (record: TranscriptRecord) => EventDraft[];

/**
 * Starts a mapper for one transcript. It gets every record from the first one on, in order, so it
 * can remember what it needs from earlier records.
 */
export type CreateEventMapper = () => EventMapper;
