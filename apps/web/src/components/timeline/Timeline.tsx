import { useMemo } from "react";
import type { StoredEvent } from "@/session-stream.ts";
import { EventInspector } from "./inspector/EventInspector.tsx";
import { RowRenderer } from "./RowRenderer.tsx";
import { buildRows } from "./rows.ts";
import { SummaryBar } from "./SummaryBar.tsx";
import { summarize } from "./summary.ts";

/** Everything that happened in a session, in time order, below a summary of it. */
export function Timeline({ events }: { events: StoredEvent[] }) {
  const { rows, summary, longestMs } = useMemo(() => {
    const rows = buildRows(events);
    const durations = rows.map((row) =>
      row.kind === "step" ? (row.call.durationMs ?? 0) + (row.call.approvalWaitMs ?? 0) : 0,
    );
    // Not `Math.max(...durations)`, which fails on very long lists.
    const longestMs = durations.reduce((longest, ms) => Math.max(longest, ms), 0);
    return { rows, summary: summarize(rows), longestMs };
  }, [events]);
  const latest = events.at(-1)?.event;

  return (
    <>
      {latest && <SummaryBar summary={summary} latest={latest} />}
      <div className="relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-auto">
          <ol aria-label="Timeline" className="min-w-240 py-1">
            {rows.map((row) => (
              <RowRenderer key={row.id} row={row} longestMs={longestMs} />
            ))}
          </ol>
        </div>
        <EventInspector rows={rows} />
      </div>
    </>
  );
}
