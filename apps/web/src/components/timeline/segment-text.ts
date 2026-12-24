import { promptTitle } from "@loopwatch/shared/prompt";
import { describeInput } from "@loopwatch/shared/tool-input";
import { formatDuration } from "@/lib/format-duration.ts";
import { describeBlockingHook, describeFailedHooks } from "./hook-text.ts";
import { rowType } from "./row-type.ts";
import { type EventRow, eventOf, eventsOfType, type StepRow } from "./rows.ts";
import type { Segment } from "./summary.ts";

const MAX_LENGTH = 160;
const MODEL_FAILURE = "The model request failed";

/** What a segment of the overview stands for, such as "Command: git push 3s, failed". */
export function describeSegment({ row, kind }: Segment): string {
  const type = rowType(row);
  if (row.kind === "event") {
    const text = describeEvent(row);
    return text === null ? type : `${type}: ${shorten(text)}`;
  }
  const { approvalWaitMs, durationMs } = row.call;
  if (kind === "waited") return `Waited for you ${formatDuration(approvalWaitMs ?? 0)}`;
  const duration = durationMs === null ? "" : ` ${formatDuration(durationMs)}`;
  return `${type}: ${shorten(describeStep(row))}${duration}${kind === "failed" ? ", failed" : ""}`;
}

function describeStep(row: StepRow): string {
  const { call } = row;
  const started = eventOf(row, "tool.call.started");
  const input = started && describeInput(started.payload.input, started.repository.path);
  return call.command ?? [call.tool ?? "Unknown tool", input].filter(Boolean).join(" ");
}

/** Null when there is only the type to go by. */
function describeEvent(row: EventRow): string | null {
  const { event } = row;
  switch (event.type) {
    case "prompt.submitted":
      return promptTitle(event.payload);
    case "message.relayed":
    case "agent.notice":
      return event.payload.text || null;
    case "assistant.message":
      return event.payload.error === null ? event.payload.text : MODEL_FAILURE;
    case "model.request.failed":
      return MODEL_FAILURE;
    case "hook.failed":
      return describeFailedHooks([event, ...eventsOfType(row, "hook.failed").slice(1)]);
    case "hook.blocked":
      return describeBlockingHook(event);
    default:
      return null;
  }
}

function shorten(text: string): string {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length > MAX_LENGTH ? `${line.slice(0, MAX_LENGTH)}…` : line;
}
