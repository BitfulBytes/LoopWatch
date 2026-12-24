import { type FileChange, fileChanges } from "./file-changes.ts";
import { hasFailed } from "./row-type.ts";
import { type EventRow, eventsOf, type Row, type SessionEvent, type StepRow } from "./rows.ts";

export interface Segment {
  /** The row it belongs to. */
  row: Row;
  kind: "activity" | "waited" | "failed";
  /** Milliseconds since 1970. */
  from: number;
  to: number;
}

export interface TimelineSummary {
  steps: number;
  /** Refused and interrupted calls do not count. */
  failedSteps: number;
  /** Null when no wait was recorded, which is not the same as 0. */
  waitedMs: number | null;
  /** From the first event to the last. Null when no event says when it happened. */
  period: { from: number; to: number } | null;
  changedFiles: number;
  /** Null when some change was recorded without its lines. */
  changedLines: FileChange["lines"];
  /** Null when no usage was recorded. */
  tokens: { used: number; readFromCache: number } | null;
  segments: Segment[];
}

/** Works the summary out from the rows. */
export function summarize(rows: readonly Row[]): TimelineSummary {
  const steps = rows.filter((row) => row.kind === "step");
  const events = rows.flatMap(eventsOf);
  const waits = steps.flatMap(({ call }) => call.approvalWaitMs ?? []);
  const changes = steps.flatMap(fileChanges);
  const period = findPeriod(events);

  return {
    steps: steps.length,
    failedSteps: steps.filter(({ call }) => call.result === "error").length,
    waitedMs: waits.length === 0 ? null : sum(waits),
    period,
    changedFiles: new Set(changes.map(({ path }) => path)).size,
    changedLines: sumLines(changes),
    tokens: countTokens(events),
    segments: period === null ? [] : rows.flatMap((row) => segmentsOf(row, period)),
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

function sumLines(changes: readonly FileChange[]): FileChange["lines"] {
  const total = { added: 0, removed: 0 };
  for (const { lines } of changes) {
    if (lines === null) return null;
    total.added += lines.added;
    total.removed += lines.removed;
  }
  return total;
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

function segmentsOf(row: Row, period: { from: number; to: number }): Segment[] {
  return row.kind === "step" ? stepSegments(row, period) : eventSegments(row);
}

/** From the event to the last time it was repeated, which is usually a single moment. */
function eventSegments(row: EventRow): Segment[] {
  const times = findPeriod(eventsOf(row));
  return times === null ? [] : [{ row, kind: hasFailed(row) ? "failed" : "activity", ...times }];
}

/** The time spent waiting for approval, if any, and then the call itself. */
function stepSegments(row: StepRow, period: { from: number; to: number }): Segment[] {
  const { requestedAt, resultAt, durationMs, approvalWaitMs, result } = row.call;
  const wait = approvalWaitMs ?? 0;
  const from = requestedAt ?? (resultAt === null ? null : resultAt - (durationMs ?? 0) - wait);
  if (from === null) return [];

  const ranAt = from + wait;
  // Without any of these, nothing says how long it ran.
  let to = resultAt ?? ranAt;
  if (durationMs !== null) to = ranAt + durationMs;

  /** A start worked out from a duration can fall before the session. */
  const within = (at: number) => Math.min(Math.max(at, period.from), period.to);
  const segment = (kind: Segment["kind"], start: number, end: number): Segment => ({
    row,
    kind,
    from: within(start),
    to: within(Math.max(start, end)),
  });
  const run = segment(hasFailed(row) ? "failed" : "activity", ranAt, to);
  if (wait === 0) return [run];
  // A refused call only waited.
  const waited = segment("waited", from, ranAt);
  return result === "refused" ? [waited] : [waited, run];
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
