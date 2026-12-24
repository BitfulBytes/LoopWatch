import type { EventType, Row, StepRow } from "./rows.ts";

/** The types that a row can show, in the order the filter lists them. */
export const ROW_TYPES = [
  "Session",
  "Prompt",
  "Relayed",
  "Message",
  "Model",
  "Tool",
  "Command",
  "File",
  "Test",
  "Hook",
  "Goal",
  "Context",
  "Notice",
  "Collector",
  "Unmapped",
] as const;

export type RowType = (typeof ROW_TYPES)[number];
export type StepType = Extract<RowType, "Tool" | "Command" | "File" | "Test">;

const EVENT_ROW_TYPES: Partial<Record<EventType, RowType>> = {
  "session.started": "Session",
  "session.resumed": "Session",
  "session.forked": "Session",
  "session.named": "Session",
  "session.interrupted": "Session",
  "prompt.submitted": "Prompt",
  "message.relayed": "Relayed",
  "assistant.message": "Message",
  "model.request.failed": "Model",
  "hook.failed": "Hook",
  "hook.blocked": "Hook",
  "goal.updated": "Goal",
  "context.compacted": "Context",
  "model.changed": "Model",
  "agent.notice": "Notice",
  "subagents.stopped": "Notice",
  "collector.warning": "Collector",
};

export function rowType(row: Row): RowType {
  return row.kind === "step" ? stepType(row) : (EVENT_ROW_TYPES[row.event.type] ?? "Unmapped");
}

/** The most specific thing that is known about the call. */
export function stepType({ call, events }: StepRow): StepType {
  if (call.isTest) return "Test";
  if (call.isCommand) return "Command";
  return events.some(({ type }) => type === "file.changed") ? "File" : "Tool";
}

/**
 * Refused and interrupted calls are not failures, and neither are hooks that blocked something or were
 * cancelled. A failed model request is, also when it was tried again. A failed hook does not make its
 * call a failure.
 */
export function hasFailed(row: Row): boolean {
  if (row.kind === "step") return row.call.result === "error";
  const { event } = row;
  switch (event.type) {
    case "assistant.message":
      return event.payload.error !== null;
    case "model.request.failed":
      return true;
    case "hook.failed":
      return event.payload.reason !== "cancelled";
    default:
      return false;
  }
}
