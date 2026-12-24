import { Forward } from "lucide-react";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

/** Only the user's own words look like a prompt. */
export function RelayedRow({ row }: { row: EventRow<EventOf<"message.relayed">> }) {
  const { actor, payload } = row.event;
  const isFromUser = actor === "user";
  return (
    <TimelineRow
      row={row}
      icon={Forward}
      type="Relayed"
      tone={isFromUser ? "prompt" : undefined}
      details={
        <span className="font-normal">
          {isFromUser ? "You wrote this" : "Another agent wrote this"} in the project conversation
        </span>
      }
    >
      {payload.text}
    </TimelineRow>
  );
}
