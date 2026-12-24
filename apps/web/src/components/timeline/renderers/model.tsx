import { Shuffle } from "lucide-react";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

export function ModelRow({ row }: { row: EventRow<EventOf<"model.changed">> }) {
  const { from, to, reason, refusalCategory, onlyThisReply, message } = row.event.payload;
  const isRefusal = reason === "refusal";
  const refused = `${from ?? "The first model"} refused the request`;
  return (
    <TimelineRow
      row={row}
      icon={Shuffle}
      type="Model"
      flag={isRefusal ? "Model refused" : null}
      details={
        // The message about a refusal is long and always the same. The inspector shows it.
        isRefusal
          ? refusalCategory === null
            ? refused
            : `${refused} (${refusalCategory})`
          : message
      }
    >
      {onlyThisReply ? "One reply came from " : "Switched to "}
      <span className="font-mono">{to ?? "another model"}</span>
    </TimelineRow>
  );
}
