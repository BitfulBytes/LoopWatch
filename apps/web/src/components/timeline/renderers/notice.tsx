import { Info } from "lucide-react";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

export function NoticeRow({
  row,
}: {
  row: EventRow<EventOf<"agent.notice" | "subagents.stopped">>;
}) {
  const { event } = row;
  const isWarning = event.type === "agent.notice" && event.payload.level === "warning";
  return (
    <TimelineRow row={row} icon={Info} type="Notice" flag={isWarning ? "Warning" : null}>
      {event.type === "agent.notice"
        ? event.payload.text || "A notice without text"
        : "Running subagents were stopped"}
    </TimelineRow>
  );
}
