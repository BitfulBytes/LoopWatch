import { AlarmClock, User } from "lucide-react";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

export function PromptRow({ row }: { row: EventRow<EventOf<"prompt.submitted">> }) {
  const { actor, payload } = row.event;
  const isAutomatic = actor === "system";
  return (
    <TimelineRow
      row={row}
      icon={isAutomatic ? AlarmClock : User}
      type="Prompt"
      tone="prompt"
      flag={isAutomatic ? "Automatic" : null}
      details={isAutomatic && <span className="font-normal">Nobody typed this</span>}
    >
      {payload.text}
    </TimelineRow>
  );
}
