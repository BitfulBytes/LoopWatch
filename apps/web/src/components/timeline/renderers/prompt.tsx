import { describeAttachments } from "@loopwatch/shared/prompt";
import { User } from "lucide-react";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

export function PromptRow({ row }: { row: EventRow<EventOf<"prompt.submitted">> }) {
  const { payload } = row.event;
  const attached = describeAttachments(payload);
  return (
    <TimelineRow row={row} icon={User} type="Prompt" tone="prompt">
      {payload.text}
      {attached !== null && <div className="font-normal text-muted-foreground">{attached}</div>}
    </TimelineRow>
  );
}
