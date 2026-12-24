import { ServerCrash } from "lucide-react";
import { describeModelError } from "../model-error.ts";
import { OutputExcerpt } from "../OutputExcerpt.tsx";
import { type EventOf, type EventRow, eventsOfType } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

/** Requests that were tried again. One that the agent gave up on is a failed message. */
export function ModelRequestRow({ row }: { row: EventRow<EventOf<"model.request.failed">> }) {
  const failures = eventsOfType(row, "model.request.failed");
  const reasons = new Set(failures.map(describeModelError));
  return (
    <TimelineRow
      row={row}
      icon={ServerCrash}
      type="Model"
      tone="failed"
      flag="Retried"
      details={<OutputExcerpt text={[...reasons].join("\n")} />}
    >
      The model request failed{failures.length > 1 && ` ${failures.length} times`}
    </TimelineRow>
  );
}
