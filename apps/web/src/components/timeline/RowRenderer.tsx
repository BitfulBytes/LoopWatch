import { type ComponentType, memo } from "react";
import { CollectorRow } from "./renderers/collector.tsx";
import { CommandRow } from "./renderers/command.tsx";
import { CompactionRow } from "./renderers/compaction.tsx";
import { FileRow } from "./renderers/file.tsx";
import { GoalRow } from "./renderers/goal.tsx";
import { HookRow } from "./renderers/hook.tsx";
import { MessageRow } from "./renderers/message.tsx";
import { ModelRow } from "./renderers/model.tsx";
import { ModelRequestRow } from "./renderers/model-request.tsx";
import { NoticeRow } from "./renderers/notice.tsx";
import { PromptRow } from "./renderers/prompt.tsx";
import { RelayedRow } from "./renderers/relayed.tsx";
import { SessionRow } from "./renderers/session.tsx";
import { TestRow } from "./renderers/test.tsx";
import { ToolRow } from "./renderers/tool.tsx";
import { UnmappedRow } from "./renderers/unmapped.tsx";
import { type StepType, stepType } from "./row-type.ts";
import type { EventRow, Row, StepRow } from "./rows.ts";

interface RowRendererProps {
  row: Row;
  /** Duration of the longest step in the timeline, which the bars are drawn relative to. */
  longestMs: number;
}

const STEP_RENDERERS: Record<StepType, ComponentType<{ row: StepRow; longestMs: number }>> = {
  Tool: ToolRow,
  Command: CommandRow,
  File: FileRow,
  Test: TestRow,
};

/**
 * Picks the renderer for a row. To show a new event type, add a file to `renderers`, a case here and its
 * type to `row-type.ts`. A row that stays when the filter or the selected period changes is not drawn again.
 */
export const RowRenderer = memo(function RowRenderer({ row, longestMs }: RowRendererProps) {
  if (row.kind === "event") return renderEvent(row);
  const Step = STEP_RENDERERS[stepType(row)];
  return <Step row={row} longestMs={longestMs} />;
});

function renderEvent(row: EventRow) {
  const { event } = row;
  switch (event.type) {
    case "session.started":
    case "session.resumed":
    case "session.forked":
    case "session.named":
    case "session.interrupted":
      return <SessionRow row={{ ...row, event }} />;
    case "prompt.submitted":
      return <PromptRow row={{ ...row, event }} />;
    case "message.relayed":
      return <RelayedRow row={{ ...row, event }} />;
    case "assistant.message":
      return <MessageRow row={{ ...row, event }} />;
    case "context.compacted":
      return <CompactionRow row={{ ...row, event }} />;
    case "model.changed":
      return <ModelRow row={{ ...row, event }} />;
    case "agent.notice":
    case "subagents.stopped":
      return <NoticeRow row={{ ...row, event }} />;
    case "model.request.failed":
      return <ModelRequestRow row={{ ...row, event }} />;
    case "hook.failed":
    case "hook.blocked":
      return <HookRow row={{ ...row, event }} />;
    case "goal.updated":
      return <GoalRow row={{ ...row, event }} />;
    case "collector.warning":
      return <CollectorRow row={{ ...row, event }} />;
    default:
      return <UnmappedRow row={row} />;
  }
}
