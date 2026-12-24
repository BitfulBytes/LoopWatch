import { CircleQuestionMark } from "lucide-react";
import type { EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

/** For records LoopWatch does not know, and for any event type without a renderer of its own. */
export function UnmappedRow({ row }: { row: EventRow }) {
  const { event } = row;
  const isRecord = event.type === "unmapped";
  return (
    <TimelineRow
      row={row}
      icon={CircleQuestionMark}
      type="Unmapped"
      tone="gap"
      flag="Not understood"
      details={`${isRecord ? "Record" : "Event"} type not known to LoopWatch yet`}
    >
      <span className="font-mono">
        {isRecord ? (event.payload.recordType ?? "No type given") : event.type}
      </span>
    </TimelineRow>
  );
}
