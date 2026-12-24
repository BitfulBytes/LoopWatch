import { describeInput } from "@loopwatch/shared/tool-input";
import { Code } from "lucide-react";
import { eventOf, type StepRow } from "../rows.ts";
import { StepFrame } from "../StepFrame.tsx";

export function ToolRow({ row, longestMs }: { row: StepRow; longestMs: number }) {
  const started = eventOf(row, "tool.call.started");
  const input = started && describeInput(started.payload.input, started.repository.path);
  return (
    <StepFrame
      row={row}
      longestMs={longestMs}
      icon={Code}
      type="Tool"
      note={started ? undefined : "The request was not recorded"}
    >
      {started ? [started.payload.tool, input].filter(Boolean).join(" ") : "Unknown tool"}
    </StepFrame>
  );
}
