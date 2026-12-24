import { FlaskConical } from "lucide-react";
import type { StepRow } from "../rows.ts";
import { StepFrame } from "../StepFrame.tsx";

export function TestRow({ row, longestMs }: { row: StepRow; longestMs: number }) {
  return (
    <StepFrame
      row={row}
      longestMs={longestMs}
      icon={FlaskConical}
      type="Test"
      // Weaker than "passed", which nothing records.
      note={row.call.result === "completed" ? "No failure reported" : undefined}
    >
      {row.call.command ?? "Unknown command"}
    </StepFrame>
  );
}
