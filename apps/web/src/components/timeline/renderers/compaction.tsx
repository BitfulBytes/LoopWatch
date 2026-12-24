import { Shrink } from "lucide-react";
import { formatCount } from "@/lib/format-count.ts";
import { formatDuration } from "@/lib/format-duration.ts";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

type Compaction = EventOf<"context.compacted">;

const DESCRIPTIONS: Record<Compaction["payload"]["removed"], string> = {
  conversation: "Conversation replaced by a summary",
  "tool-output": "Old tool output removed",
};

const FLAGS = { auto: "Automatic", manual: "You asked for it" };

export function CompactionRow({ row }: { row: EventRow<Compaction> }) {
  const { removed, trigger, durationMs } = row.event.payload;
  const details = [
    tokens(row.event.payload),
    durationMs === null ? null : `Took ${formatDuration(durationMs)}`,
  ].filter((line) => line !== null);
  return (
    <TimelineRow
      row={row}
      icon={Shrink}
      type="Context"
      flag={trigger && FLAGS[trigger]}
      details={details.join("\n")}
    >
      {DESCRIPTIONS[removed]}
    </TimelineRow>
  );
}

function tokens({ tokensBefore, tokensAfter }: Compaction["payload"]): string | null {
  if (tokensBefore === null) return null;
  const before = `${formatCount(tokensBefore)} tokens before`;
  return tokensAfter === null ? before : `${before}, ${formatCount(tokensAfter)} after`;
}
