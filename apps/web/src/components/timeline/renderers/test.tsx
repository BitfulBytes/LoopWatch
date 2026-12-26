import { FlaskConical } from "lucide-react";
import type { StepRow } from "../rows.ts";
import { StepFrame } from "../StepFrame.tsx";

export function TestRow({ row, longestMs }: { row: StepRow; longestMs: number }) {
  const { command, hasTestResult, result } = row.call;
  // Weaker than "passed", which nothing records.
  const ending = hasTestResult ? "No failure reported" : "Test result unknown";
  return (
    <StepFrame
      row={row}
      longestMs={longestMs}
      icon={FlaskConical}
      type="Test"
      note={result === "completed" ? ending : undefined}
    >
      {command ?? "Unknown command"}
    </StepFrame>
  );
}
