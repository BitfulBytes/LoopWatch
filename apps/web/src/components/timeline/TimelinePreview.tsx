import { useMemo, useRef } from "react";
import { filterRows, NO_FILTER } from "./filter.ts";
import { RowRenderer } from "./RowRenderer.tsx";
import type { SessionEvent } from "./rows.ts";
import { SummaryBar } from "./SummaryBar.tsx";
import { summarize } from "./summary.ts";
import { toTimelineRows } from "./timeline-rows.ts";

/**
 * The start of a session's timeline, to look at and not to use. It is cut off where its parent ends, and
 * leaves columns out in a narrow window.
 */
export function TimelinePreview({ events }: { events: readonly SessionEvent[] }) {
  const { rows, latest, longestMs, session, filtered } = useMemo(() => {
    const timelineRows = toTimelineRows(events);
    const { rows } = timelineRows;
    return {
      ...timelineRows,
      session: summarize(rows),
      filtered: filterRows(rows, new Set(rows), NO_FILTER),
    };
  }, [events]);
  const list = useRef<HTMLDivElement>(null);

  return (
    <div inert className="flex min-h-0 flex-1 flex-col">
      {latest && (
        <SummaryBar
          session={session}
          summary={session}
          latest={latest}
          filtered={filtered}
          selection={null}
          onSelect={() => {}}
          list={list}
        />
      )}
      <div ref={list} className="min-h-0 flex-1 overflow-hidden">
        {/* The rows adapt to the width of this container. The timeline itself scrolls sideways instead. */}
        <ol className="@container py-1">
          {rows.map((row) => (
            <RowRenderer key={row.id} row={row} longestMs={longestMs} />
          ))}
        </ol>
      </div>
    </div>
  );
}
