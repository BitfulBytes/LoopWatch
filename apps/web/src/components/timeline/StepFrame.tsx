import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { hookNotes } from "./hook-text.ts";
import { OutputExcerpt } from "./OutputExcerpt.tsx";
import type { StepRow } from "./rows.ts";
import { stepStatus } from "./step-status.ts";
import { TimelineRow } from "./TimelineRow.tsx";

interface StepFrameProps {
  row: StepRow;
  longestMs: number;
  icon: LucideIcon;
  type: string;
  /** Shown after what every step says about its result. */
  note?: string;
  children: ReactNode;
}

/** The row of a tool call, with the status, output and duration that all kinds of calls share. */
export function StepFrame({ row, longestMs, icon, type, note, children }: StepFrameProps) {
  const { flag, notes, output } = stepStatus(row);
  const { approvalWaitMs, durationMs, result } = row.call;
  const lines = [...notes, ...(note === undefined ? [] : [note]), ...hookNotes(row)];
  const hasTiming = approvalWaitMs !== null || durationMs !== null;

  return (
    <TimelineRow
      row={row}
      icon={icon}
      type={type}
      tone={result === "error" ? "failed" : undefined}
      flag={flag}
      details={
        (lines.length > 0 || output !== null) && (
          <>
            {lines.map((line) => (
              <div key={line}>{line}</div>
            ))}
            {output !== null && <OutputExcerpt text={output} />}
          </>
        )
      }
      timing={
        hasTiming ? { waitedMs: approvalWaitMs ?? 0, ranMs: durationMs ?? 0, longestMs } : null
      }
    >
      <span className="font-mono">{children}</span>
    </TimelineRow>
  );
}
