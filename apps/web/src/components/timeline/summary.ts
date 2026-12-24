import { callTimes } from "@loopwatch/shared/calls";
import { type ChangeTotal, fileChanges, totalChanges } from "@loopwatch/shared/file-changes";
import { clip, lengthOf, overlaps, type Period } from "./period.ts";
import { hasFailed } from "./row-type.ts";
import { type EventRow, eventsOf, type Row, type SessionEvent, type StepRow } from "./rows.ts";

export interface Segment extends Period {
  /** The row it belongs to. */
  row: Row;
  kind: "activity" | "waited" | "failed";
}

export interface TimelineSummary {
  steps: number;
  /** Refused and interrupted calls do not count. */
  failedSteps: number;
  /** Null when no wait was recorded, which is not the same as 0. */
  waitedMs: number | null;
  /** From the first event to the last. Null when no event says when it happened. */
  period: Period | null;
  changes: ChangeTotal;
  /** Null when no usage was recorded. */
  tokens: { used: number; readFromCache: number } | null;
  segments: Segment[];
}

/** Works the summary out from the rows. */
export function summarize(rows: readonly Row[]): TimelineSummary {
  const steps = rows.filter((row) => row.kind === "step");
  const events = rows.flatMap(eventsOf);
  const waits = steps.flatMap(({ call }) => call.approvalWaitMs ?? []);
  const period = findPeriod(events);

  return {
    steps: steps.length,
    failedSteps: steps.filter(({ call }) => call.result === "error").length,
    waitedMs: waits.length === 0 ? null : sum(waits),
    period,
    changes: totalChanges(steps.flatMap((step) => fileChanges(step.events))),
    tokens: countTokens(events),
    segments: period === null ? [] : rows.flatMap((row) => segmentsOf(row, period)),
  };
}

/** The rows that were going on in the period, also when only partly. Leaves out those without a time. */
export function rowsWithin(session: TimelineSummary, period: Period): ReadonlySet<Row> {
  return new Set(
    session.segments.filter((segment) => overlaps(segment, period)).map(({ row }) => row),
  );
}

/**
 * The summary of the rows in a period. A row that is only partly inside counts as a whole, except for how
 * long it waited, because that could be more than the period itself.
 */
export function summarizePeriod(
  session: TimelineSummary,
  rows: ReadonlySet<Row>,
  period: Period,
): TimelineSummary {
  const segments = session.segments.filter((segment) => overlaps(segment, period));
  const waits = segments.filter(({ kind }) => kind === "waited");
  const waitedMs = sum(waits.map((wait) => lengthOf(clip(wait, period))));
  return {
    ...summarize([...rows]),
    period,
    segments,
    waitedMs: waitedMs === 0 ? null : waitedMs,
  };
}

function findPeriod(events: readonly SessionEvent[]): TimelineSummary["period"] {
  const times = events.flatMap(({ occurredAt }) =>
    occurredAt === null ? [] : [Date.parse(occurredAt)],
  );
  const [first] = times;
  if (first === undefined) return null;
  return times.reduce(({ from, to }, at) => ({ from: Math.min(from, at), to: Math.max(to, at) }), {
    from: first,
    to: first,
  });
}

/** Several events can come from one model response, and each repeats its usage. */
function countTokens(events: readonly SessionEvent[]): TimelineSummary["tokens"] {
  const responses = new Map(
    events.flatMap((event) => {
      if (event.type !== "assistant.message" && event.type !== "tool.call.started") return [];
      const response = event.payload.modelResponse;
      return response?.usage ? [[response.id, response.usage] as const] : [];
    }),
  );
  if (responses.size === 0) return null;
  const usages = [...responses.values()];
  return {
    used: sum(
      usages.map((usage) => usage.inputTokens + usage.outputTokens + usage.cacheCreationTokens),
    ),
    readFromCache: sum(usages.map((usage) => usage.cacheReadTokens)),
  };
}

function segmentsOf(row: Row, period: Period): Segment[] {
  return row.kind === "step" ? stepSegments(row, period) : eventSegments(row);
}

/** From the event to the last time it was repeated, which is usually a single moment. */
function eventSegments(row: EventRow): Segment[] {
  const times = findPeriod(eventsOf(row));
  return times === null ? [] : [{ row, kind: hasFailed(row) ? "failed" : "activity", ...times }];
}

/** The time spent waiting for approval, if any, and then the call itself. */
function stepSegments(row: StepRow, period: Period): Segment[] {
  const times = callTimes(row.call);
  if (times === null) return [];
  const { waitedFrom, ranAt, endedAt } = times;

  /** A start worked out from a duration can fall before the session. */
  const within = (at: number) => Math.min(Math.max(at, period.from), period.to);
  const segment = (kind: Segment["kind"], start: number, end: number): Segment => ({
    row,
    kind,
    from: within(start),
    to: within(Math.max(start, end)),
  });
  const run = segment(hasFailed(row) ? "failed" : "activity", ranAt, endedAt);
  if (ranAt === waitedFrom) return [run];
  // A refused call or an answered question only waited.
  const waited = segment("waited", waitedFrom, ranAt);
  return row.call.durationMs === null ? [waited] : [waited, run];
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
