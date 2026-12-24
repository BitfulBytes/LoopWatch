import { type EventOf, eventOf, type StepRow } from "./rows.ts";

export interface FileChange {
  path: string;
  operation: EventOf<"file.changed">["payload"]["operation"];
  /** Null when the change was recorded without its lines. */
  lines: { added: number; removed: number } | null;
}

export function fileChanges(step: StepRow): FileChange[] {
  return step.events.flatMap((event) => {
    if (event.type !== "file.changed") return [];
    const { path, operation, diff } = event.payload;
    const lines = diff === null ? newFileLines(step, operation) : countDiff(diff);
    return [{ path, operation, lines }];
  });
}

/** A new file has no diff. Its text is what the call was asked to write. */
function newFileLines(step: StepRow, operation: FileChange["operation"]): FileChange["lines"] {
  const input = eventOf(step, "tool.call.started")?.payload.input;
  if (operation !== "created" || typeof input !== "object" || input === null) return null;
  if (!("content" in input) || typeof input.content !== "string") return null;
  const text = input.content.replace(/\n$/, "");
  return { added: text === "" ? 0 : text.split("\n").length, removed: 0 };
}

/** The diff holds only hunks, without the `---` and `+++` lines that name the files. */
function countDiff(diff: string): { added: number; removed: number } {
  const lines = diff.split("\n");
  return {
    added: lines.filter((line) => line.startsWith("+")).length,
    removed: lines.filter((line) => line.startsWith("-")).length,
  };
}
