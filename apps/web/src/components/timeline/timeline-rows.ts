import { ownWork } from "@loopwatch/shared/timeline";
import { buildRows, eventsOf, type Row, type SessionEvent } from "./rows.ts";

interface TimelineRows {
  /** Also what a fork repeats from its parent. */
  allRows: Row[];
  rows: Row[];
  /** The latest event, which says what the agent and branch are now. Undefined without rows. */
  latest: SessionEvent | undefined;
  /** Duration of the longest step, which the bars are drawn relative to. */
  longestMs: number;
}

/** Works out what the timeline of a session shows. */
export function toTimelineRows(events: readonly SessionEvent[]): TimelineRows {
  const allRows = buildRows(events);
  // Not from the events, so that a call the parent started is left out with its result.
  const rows = ownWork(allRows);
  const durations = rows.map((row) =>
    row.kind === "step" ? (row.call.durationMs ?? 0) + (row.call.approvalWaitMs ?? 0) : 0,
  );
  // Not `Math.max(...durations)`, which fails on very long lists.
  const longestMs = durations.reduce((longest, ms) => Math.max(longest, ms), 0);
  // A name is recorded without the version and branch that the summary shows.
  const lastRow = rows.findLast((row) => row.kind === "step" || row.event.type !== "session.named");
  // By time, because an older event can arrive last.
  const latest = lastRow && eventsOf(lastRow).at(-1);
  return { allRows, rows, latest, longestMs };
}
