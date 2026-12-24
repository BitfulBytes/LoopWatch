import { Webhook } from "lucide-react";
import { describeBlockingHook, describeFailedHooks, hookOutput } from "../hook-text.ts";
import { OutputExcerpt } from "../OutputExcerpt.tsx";
import { hasFailed } from "../row-type.ts";
import { type EventOf, type EventRow, eventsOfType } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

const FLAGS = { error: "Failed", "timed-out": "Timed out", cancelled: "Cancelled" };

/** A hook that is not about a tool call. The others are on the row of their call. */
export function HookRow({ row }: { row: EventRow<EventOf<"hook.failed" | "hook.blocked">> }) {
  const { event } = row;
  if (event.type === "hook.blocked") {
    return (
      <TimelineRow
        row={row}
        icon={Webhook}
        type="Hook"
        flag="Blocked"
        details={event.payload.message && <OutputExcerpt text={event.payload.message.trim()} />}
      >
        {describeBlockingHook(event)}
      </TimelineRow>
    );
  }

  const [, ...others] = eventsOfType(row, "hook.failed");
  const outputs = new Set([event, ...others].map(hookOutput).filter(Boolean));
  return (
    <TimelineRow
      row={row}
      icon={Webhook}
      type="Hook"
      tone={hasFailed(row) ? "failed" : undefined}
      flag={FLAGS[event.payload.reason]}
      details={outputs.size > 0 && <OutputExcerpt text={[...outputs].join("\n")} />}
    >
      {describeFailedHooks([event, ...others])}
    </TimelineRow>
  );
}
