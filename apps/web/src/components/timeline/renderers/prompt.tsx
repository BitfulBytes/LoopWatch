import { User } from "lucide-react";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

export function PromptRow({ row }: { row: EventRow<EventOf<"prompt.submitted">> }) {
  return (
    <TimelineRow row={row} icon={User} type="Prompt" tone="prompt">
      {row.event.payload.text}
    </TimelineRow>
  );
}
