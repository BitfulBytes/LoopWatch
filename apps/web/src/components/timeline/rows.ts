import { type Call, collectCalls, runningCalls } from "@loopwatch/shared/calls";
import { type TimelineEntry, toTimeline } from "@loopwatch/shared/timeline";
import type { StoredEvent } from "@/session-stream.ts";

export type SessionEvent = StoredEvent["event"];
export type EventType = SessionEvent["type"];
export type EventOf<T extends EventType> = Extract<SessionEvent, { type: T }>;

interface BaseRow {
  /** ID of the row's first event. */
  id: string;
  /** Milliseconds since 1970. Null when the source does not say when it happened. */
  at: number | null;
  /** The subagent that did this, or null for the main agent. */
  subagent: { task: string | null } | null;
  copiedByFork: boolean;
}

/** An event that is not about a tool call. */
export interface EventRow<E extends SessionEvent = SessionEvent> extends BaseRow {
  kind: "event";
  event: E;
  /** Later events that say the same again, such as further retries. They have no row of their own. */
  repeats: SessionEvent[];
}

/** One tool call, with everything that was recorded about it. */
export interface StepRow extends BaseRow {
  kind: "step";
  call: Call;
  /** In time order. */
  events: SessionEvent[];
  /** It has no result, but nothing shows that the agent moved on without one. */
  mayBeRunning: boolean;
}

export type Row = EventRow | StepRow;

/** Every event that describes a call. An unknown type that names a call still gets its own row. */
const STEP_TYPES: ReadonlySet<string> = new Set<EventType>([
  "tool.call.started",
  "tool.call.completed",
  "tool.call.failed",
  "command.started",
  "command.completed",
  "command.failed",
  "file.changed",
  "test.started",
  "test.completed",
  "test.failed",
  "approval.granted",
  "approval.denied",
  // Only those that name a call. The others get their own row.
  "hook.failed",
  "hook.blocked",
]);

/**
 * The rows of the timeline, in the order things started. All events of one tool call share a row, so a
 * test run is not shown again as a command and as a tool call. Failures that repeat share one as well.
 */
export function buildRows(stored: readonly StoredEvent[]): Row[] {
  const timeline = toTimeline(stored.map(({ event }) => event));
  const calls = new Map(collectCalls(timeline).map((call) => [call.id, call]));
  const running = new Set(runningCalls(timeline, [...calls.values()]));
  const tasks = subagentTasks(timeline);

  const rows: Row[] = [];
  const steps = new Map<string, StepRow>();
  /** The latest row of each transcript. */
  const latest = new Map<string | null, Row>();
  for (const { event } of timeline) {
    const call = STEP_TYPES.has(event.type) ? calls.get(event.callId ?? "") : undefined;
    const known = call && steps.get(call.id);
    if (known) {
      known.events.push(event);
      continue;
    }
    const transcript = event.subagent?.id ?? null;
    const previous = latest.get(transcript);
    if (previous?.kind === "event" && isRepeat(event, previous)) {
      previous.repeats.push(event);
      continue;
    }

    const base = {
      id: event.id,
      at: event.occurredAt === null ? null : Date.parse(event.occurredAt),
      subagent: event.subagent && {
        task: tasks.get(event.subagent.launchedByCallId ?? "") ?? null,
      },
      copiedByFork: event.copiedByFork,
    };
    let row: Row;
    if (call) {
      row = { ...base, kind: "step", call, events: [event], mayBeRunning: running.has(call) };
      steps.set(call.id, row);
    } else {
      row = { ...base, kind: "event", event, repeats: [] };
    }
    rows.push(row);
    latest.set(transcript, row);
  }
  return rows;
}

/** Whether the event is another retry of the same request, or another hook that failed the same way. */
function isRepeat(event: SessionEvent, row: EventRow): boolean {
  const last = row.repeats.at(-1) ?? row.event;
  if (event.copiedByFork !== last.copiedByFork) return false;
  if (event.type === "model.request.failed" && last.type === event.type) {
    return (event.payload.attempt ?? 0) > (last.payload.attempt ?? 0);
  }
  return (
    event.type === "hook.failed" &&
    last.type === event.type &&
    event.payload.hookEvent === last.payload.hookEvent &&
    event.payload.reason === last.payload.reason
  );
}

/** The step's event of the given type, if there is one. */
export function eventOf<T extends EventType>(step: StepRow, type: T): EventOf<T> | undefined {
  return step.events.find((event): event is EventOf<T> => event.type === type);
}

/** Every event the row stands for, in time order. */
export function eventsOf(row: Row): SessionEvent[] {
  return row.kind === "step" ? row.events : [row.event, ...row.repeats];
}

/** The row's events of the given type, in time order. */
export function eventsOfType<T extends EventType>(row: Row, type: T): EventOf<T>[] {
  return eventsOf(row).filter((event): event is EventOf<T> => event.type === type);
}

/** What each subagent was asked to do, by the call that launched it. */
function subagentTasks(timeline: readonly TimelineEntry[]): Map<string, string> {
  const tasks = new Map<string, string>();
  for (const { event } of timeline) {
    if (event.type !== "tool.call.started") continue;
    const { input } = event.payload;
    if (typeof input !== "object" || input === null || !("description" in input)) continue;
    if (typeof input.description === "string") tasks.set(event.callId, input.description);
  }
  return tasks;
}
