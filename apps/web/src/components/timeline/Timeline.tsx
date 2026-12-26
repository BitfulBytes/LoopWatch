import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PageMessage } from "@/components/Page.tsx";
import { useDrawnCount } from "@/lib/use-drawn-count.ts";
import { useHighlightChanges } from "@/lib/use-highlight-changes.ts";
import { FilterBar } from "./FilterBar.tsx";
import { filterRows, NO_FILTER, type TimelineFilter } from "./filter.ts";
import { GapNotice } from "./GapNotice.tsx";
import { findGaps, GAP_TYPES } from "./gaps.ts";
import { EventInspector } from "./inspector/EventInspector.tsx";
import type { Period } from "./period.ts";
import { RowRenderer } from "./RowRenderer.tsx";
import { rowType } from "./row-type.ts";
import { eventsOf, type Row, type SessionEvent } from "./rows.ts";
import { SummaryBar } from "./SummaryBar.tsx";
import { rowsWithin, summarize, summarizePeriod } from "./summary.ts";
import { toTimelineRows } from "./timeline-rows.ts";
import { visibleRows } from "./visible-rows.ts";

/**
 * Everything that happened in a session, in time order, below a summary of it. A fork starts where it
 * left its parent.
 */
export function Timeline({ events }: { events: readonly SessionEvent[] }) {
  const { allRows, rows, latest, versions, session, gaps, longestMs } = useMemo(() => {
    const timelineRows = toTimelineRows(events);
    const { rows } = timelineRows;
    // A row changes when it gets another event, such as the result of a tool call.
    const versions = new Map(rows.map((row) => [row.id, eventsOf(row).length]));
    return { ...timelineRows, versions, session: summarize(rows), gaps: findGaps(rows) };
  }, [events]);
  useHighlightChanges(versions);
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
  /** The row to go back to, so it cannot wait until the rows before it are drawn. */
  const [place, setPlace] = useState<Row | null>(null);
  const drawnCount = useDrawnCount(
    shown,
    shown.length,
    useMemo(() => (place === null ? 0 : shown.indexOf(place) + 1), [shown, place]),
  );
  const drawn = useMemo(() => shown.slice(0, drawnCount), [shown, drawnCount]);

  /** Starts at the top of a period, and keeps the reader's place when going back to the whole session. */
  function select(next: Period | null) {
    const scroller = list.current;
    const visible = scroller && visibleRows(scroller);
    const row = (visible && shown[visible.first]) ?? null;
    flushSync(() => {
      setSelection(next);
      setPlace(next === null ? row : null);
    });
    if (next !== null) scroller?.scrollTo({ top: 0 });
    else if (row) document.getElementById(row.id)?.scrollIntoView({ block: "start" });
  }

  function changeFilter(next: TimelineFilter) {
    setFilter(next);
    setPlace(null);
  }

  /** Only the types that occur, because the filter lists every type that is selected. */
  function showGaps() {
    const types = GAP_TYPES.filter((type) => rows.some((row) => rowType(row) === type));
    changeFilter({ types, failuresOnly: false });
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
          <FilterBar filter={filter} counts={counts} onChange={changeFilter} />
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
            // Flex, because in a block Safari lays out all rows again whenever some are added.
            <ol aria-label="Timeline" className="flex min-w-240 flex-col py-1">
              {drawn.map((row) => (
                <RowRenderer key={row.id} row={row} longestMs={longestMs} />
              ))}
            </ol>
          )}
          {drawn.length < shown.length && (
            <p className="px-5 py-2 text-muted-foreground">Showing the rest…</p>
          )}
        </div>
        {/* All rows, so that a link works and the panel stays open whatever the timeline hides. */}
        <EventInspector rows={allRows} drawn={drawn} />
      </div>
    </>
  );
}
