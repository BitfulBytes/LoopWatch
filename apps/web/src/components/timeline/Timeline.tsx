import { ownWork } from "@loopwatch/shared/timeline";
import { useMemo, useState } from "react";
import { PageMessage } from "@/components/Page.tsx";
import type { StoredEvent } from "@/session-stream.ts";
import { FilterBar } from "./FilterBar.tsx";
import { filterRows, NO_FILTER } from "./filter.ts";
import { GapNotice } from "./GapNotice.tsx";
import { findGaps, GAP_TYPES } from "./gaps.ts";
import { EventInspector } from "./inspector/EventInspector.tsx";
import { RowRenderer } from "./RowRenderer.tsx";
import { rowType } from "./row-type.ts";
import { buildRows, eventsOf } from "./rows.ts";
import { SummaryBar } from "./SummaryBar.tsx";
import { summarize } from "./summary.ts";

/**
 * Everything that happened in a session, in time order, below a summary of it. A fork starts where it
 * left its parent.
 */
export function Timeline({ events }: { events: StoredEvent[] }) {
  const { allRows, rows, summary, gaps, longestMs } = useMemo(() => {
    const allRows = buildRows(events);
    // Not from the events, so that a call the parent started is left out with its result.
    const rows = ownWork(allRows);
    const durations = rows.map((row) =>
      row.kind === "step" ? (row.call.durationMs ?? 0) + (row.call.approvalWaitMs ?? 0) : 0,
    );
    // Not `Math.max(...durations)`, which fails on very long lists.
    const longestMs = durations.reduce((longest, ms) => Math.max(longest, ms), 0);
    return { allRows, rows, summary: summarize(rows), gaps: findGaps(rows), longestMs };
  }, [events]);
  // A name is recorded without the version and branch that the summary shows.
  const lastRow = rows.findLast((row) => row.kind === "step" || row.event.type !== "session.named");
  // By time, because an older event can arrive last.
  const latest = lastRow && eventsOf(lastRow).at(-1);
  const [filter, setFilter] = useState(NO_FILTER);
  const { shown, counts } = useMemo(() => filterRows(rows, filter), [rows, filter]);

  /** Only the types that occur, because the filter lists every type that is selected. */
  function showGaps() {
    const types = GAP_TYPES.filter((type) => rows.some((row) => rowType(row) === type));
    setFilter({ types, failuresOnly: false });
  }

  return (
    <>
      <GapNotice gaps={gaps} onShow={showGaps} />
      {latest && (
        <>
          <SummaryBar summary={summary} latest={latest} shown={shown} />
          <FilterBar filter={filter} counts={counts} onChange={setFilter} />
        </>
      )}
      <div className="relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto">
          {rows.length > 0 && shown.length === 0 ? (
            <PageMessage title="Nothing matches this filter" />
          ) : (
            <ol aria-label="Timeline" className="min-w-240 py-1">
              {shown.map((row) => (
                <RowRenderer key={row.id} row={row} longestMs={longestMs} />
              ))}
            </ol>
          )}
        </div>
        {/* All rows, so that a link works and the panel stays open whatever the timeline hides. */}
        <EventInspector rows={allRows} />
      </div>
    </>
  );
}
