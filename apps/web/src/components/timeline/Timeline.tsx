import { ownWork } from "@loopwatch/shared/timeline";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PageMessage } from "@/components/Page.tsx";
import { useHighlightChanges } from "@/lib/use-highlight-changes.ts";
import type { StoredEvent } from "@/session-stream.ts";
import { FilterBar } from "./FilterBar.tsx";
import { filterRows, NO_FILTER } from "./filter.ts";
import { GapNotice } from "./GapNotice.tsx";
import { findGaps, GAP_TYPES } from "./gaps.ts";
import { EventInspector } from "./inspector/EventInspector.tsx";
import type { Period } from "./period.ts";
import { RowRenderer } from "./RowRenderer.tsx";
import { rowType } from "./row-type.ts";
import { buildRows, eventsOf } from "./rows.ts";
import { SummaryBar } from "./SummaryBar.tsx";
import { rowsWithin, summarize, summarizePeriod } from "./summary.ts";
import { visibleRows } from "./visible-rows.ts";

/**
 * Everything that happened in a session, in time order, below a summary of it. A fork starts where it
 * left its parent.
 */
export function Timeline({ events }: { events: StoredEvent[] }) {
  const { allRows, rows, versions, session, gaps, longestMs } = useMemo(() => {
    const allRows = buildRows(events);
    // Not from the events, so that a call the parent started is left out with its result.
    const rows = ownWork(allRows);
    const durations = rows.map((row) =>
      row.kind === "step" ? (row.call.durationMs ?? 0) + (row.call.approvalWaitMs ?? 0) : 0,
    );
    // Not `Math.max(...durations)`, which fails on very long lists.
    const longestMs = durations.reduce((longest, ms) => Math.max(longest, ms), 0);
    // A row changes when it gets another event, such as the result of a tool call.
    const versions = new Map(rows.map((row) => [row.id, eventsOf(row).length]));
    return { allRows, rows, versions, session: summarize(rows), gaps: findGaps(rows), longestMs };
  }, [events]);
  useHighlightChanges(versions);
  // A name is recorded without the version and branch that the summary shows.
  const lastRow = rows.findLast((row) => row.kind === "step" || row.event.type !== "session.named");
  // By time, because an older event can arrive last.
  const latest = lastRow && eventsOf(lastRow).at(-1);
  const [filter, setFilter] = useState(NO_FILTER);
  /** Null is the whole session. It stays where it is when events arrive. */
  const [selection, setSelection] = useState<Period | null>(null);
  const { inPeriod, summary } = useMemo(() => {
    if (selection === null) return { inPeriod: new Set(rows), summary: session };
    const inPeriod = rowsWithin(session, selection);
    return { inPeriod, summary: summarizePeriod(session, inPeriod, selection) };
  }, [rows, session, selection]);
  const filtered = useMemo(() => filterRows(rows, inPeriod, filter), [rows, inPeriod, filter]);
  const { shown, counts } = filtered;
  const list = useRef<HTMLDivElement>(null);

  /** Starts at the top of a period, and keeps the reader's place when going back to the whole session. */
  function select(next: Period | null) {
    const scroller = list.current;
    const place = scroller && visibleRows(scroller);
    const row = place && shown[place.first];
    flushSync(() => setSelection(next));
    if (next !== null) scroller?.scrollTo({ top: 0 });
    else if (row) document.getElementById(row.id)?.scrollIntoView({ block: "start" });
  }

  /** Only the types that occur, because the filter lists every type that is selected. */
  function showGaps() {
    const types = GAP_TYPES.filter((type) => rows.some((row) => rowType(row) === type));
    setFilter({ types, failuresOnly: false });
    setSelection(null);
  }

  return (
    <>
      <GapNotice gaps={gaps} onShow={showGaps} />
      {latest && (
        <>
          <SummaryBar
            session={session}
            summary={summary}
            latest={latest}
            filtered={filtered}
            selection={selection}
            onSelect={select}
            list={list}
          />
          <FilterBar filter={filter} counts={counts} onChange={setFilter} />
        </>
      )}
      {/* Clipped, because the details slide in from outside it. */}
      <div className="relative flex min-h-0 flex-1 overflow-clip">
        <div ref={list} className="min-w-0 flex-1 overflow-auto">
          {rows.length > 0 && shown.length === 0 ? (
            <PageMessage
              title={
                inPeriod.size === 0
                  ? "Nothing happened in this period"
                  : "Nothing matches this filter"
              }
            />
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
