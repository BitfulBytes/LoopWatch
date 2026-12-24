import type { ComponentType } from "react";
import { CollectorRow } from "./renderers/collector.tsx";
import { CommandRow } from "./renderers/command.tsx";
import { FileRow } from "./renderers/file.tsx";
import { MessageRow } from "./renderers/message.tsx";
import { PromptRow } from "./renderers/prompt.tsx";
import { SessionRow } from "./renderers/session.tsx";
import { TestRow } from "./renderers/test.tsx";
import { ToolRow } from "./renderers/tool.tsx";
import { UnmappedRow } from "./renderers/unmapped.tsx";
import type { EventRow, Row, StepRow } from "./rows.ts";

interface RowRendererProps {
  row: Row;
  /** Duration of the longest step in the timeline, which the bars are drawn relative to. */
  longestMs: number;
}

/** Picks the renderer for a row. To show a new event type, add a file to `renderers` and a case here. */
export function RowRenderer({ row, longestMs }: RowRendererProps) {
  if (row.kind === "event") return renderEvent(row);
  const Step = stepRenderer(row);
  return <Step row={row} longestMs={longestMs} />;
}

function renderEvent(row: EventRow) {
  const { event } = row;
  switch (event.type) {
    case "session.started":
    case "session.resumed":
    case "session.forked":
    case "session.interrupted":
      return <SessionRow row={{ ...row, event }} />;
    case "prompt.submitted":
      return <PromptRow row={{ ...row, event }} />;
    case "assistant.message":
      return <MessageRow row={{ ...row, event }} />;
    case "collector.warning":
      return <CollectorRow row={{ ...row, event }} />;
    default:
      return <UnmappedRow row={row} />;
  }
}

/** The most specific thing that is known about the call. */
function stepRenderer({
  call,
  events,
}: StepRow): ComponentType<{ row: StepRow; longestMs: number }> {
  if (call.isTest) return TestRow;
  if (call.isCommand) return CommandRow;
  return events.some(({ type }) => type === "file.changed") ? FileRow : ToolRow;
}
