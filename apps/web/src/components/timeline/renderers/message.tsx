import { MessageSquare } from "lucide-react";
import { OutputExcerpt } from "../OutputExcerpt.tsx";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

export function MessageRow({ row }: { row: EventRow<EventOf<"assistant.message">> }) {
  const { text, error } = row.event.payload;
  if (error === null) {
    return (
      <TimelineRow row={row} icon={MessageSquare} type="Message">
        {text}
      </TimelineRow>
    );
  }
  return (
    <TimelineRow
      row={row}
      icon={MessageSquare}
      type="Message"
      tone="failed"
      flag="Failed"
      details={<OutputExcerpt text={`${error}\n${text}`.trim()} />}
    >
      The model request failed
    </TimelineRow>
  );
}
