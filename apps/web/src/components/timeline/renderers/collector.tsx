import { TriangleAlert } from "lucide-react";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

type Warning = EventOf<"collector.warning">;

const DESCRIPTIONS: Record<Warning["payload"]["code"], { what: string; effect: string }> = {
  "unreadable-line": {
    what: "One transcript line could not be read",
    effect: "Something may be missing here",
  },
  "mapping-failed": {
    what: "One transcript line could not be understood",
    effect: "Something may be missing here",
  },
  "missing-output": {
    what: "The full output of a tool call was not found",
    effect: "Only the shortened output is stored",
  },
};

export function CollectorRow({ row }: { row: EventRow<Warning> }) {
  const { what, effect } = DESCRIPTIONS[row.event.payload.code];
  return (
    <TimelineRow
      row={row}
      icon={TriangleAlert}
      type="Collector"
      tone="gap"
      flag="Incomplete"
      details={effect}
    >
      {what}
    </TimelineRow>
  );
}
