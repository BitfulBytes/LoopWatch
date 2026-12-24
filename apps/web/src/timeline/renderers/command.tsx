import { Terminal } from "lucide-react";
import type { StepRow } from "../rows.ts";
import { StepFrame } from "../StepFrame.tsx";

export function CommandRow({ row, longestMs }: { row: StepRow; longestMs: number }) {
  return (
    <StepFrame row={row} longestMs={longestMs} icon={Terminal} type="Command">
      {row.call.command ?? "Unknown command"}
    </StepFrame>
  );
}
