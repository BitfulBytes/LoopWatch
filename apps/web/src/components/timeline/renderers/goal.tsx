import { Target } from "lucide-react";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

export function GoalRow({ row }: { row: EventRow<EventOf<"goal.updated">> }) {
  const { status, goal, reason } = row.event.payload;
  return (
    <TimelineRow row={row} icon={Target} type="Goal" details={reason}>
      {status === "set" && `Goal set: ${goal}`}
      {status === "reached" && "Goal reached"}
      {status === "not-reached" && "Goal not reached yet"}
    </TimelineRow>
  );
}
