import type { AgentEvent, AgentEventOf } from "./event.ts";
import { plural } from "./plural.ts";

type Operation = AgentEventOf<"file.changed">["payload"]["operation"];
type Json = AgentEventOf<"tool.call.started">["payload"]["input"];

export interface FileChange {
  path: string;
  operation: Operation;
  /** Null when the change was recorded without its lines. */
  lines: { added: number; removed: number } | null;
}

export interface ChangeTotal {
  /** Each file counts once, however often it changed. */
  files: number;
  /** Null when some change was recorded without its lines. */
  lines: FileChange["lines"];
}

/** The file changes among the events, which should include the requests of the calls that made them. */
export function fileChanges(events: readonly AgentEvent[]): FileChange[] {
  const inputs = new Map(
    events.flatMap((event) =>
      event.type === "tool.call.started" ? [[event.callId, event.payload.input] as const] : [],
    ),
  );
  return events.flatMap((event) => {
    if (event.type !== "file.changed") return [];
    const { path, operation, diff } = event.payload;
    const lines =
      diff === null ? newFileLines(inputs.get(event.callId) ?? null, operation) : countDiff(diff);
    return [{ path, operation, lines }];
  });
}

export function totalChanges(changes: readonly FileChange[]): ChangeTotal {
  const files = new Set(changes.map(({ path }) => path)).size;
  const lines = { added: 0, removed: 0 };
  for (const change of changes) {
    if (change.lines === null) return { files, lines: null };
    lines.added += change.lines.added;
    lines.removed += change.lines.removed;
  }
  return { files, lines };
}

/** Such as "2 files changed, +12 −3", or without the lines when those are not known. */
export function describeChanges({ files, lines }: ChangeTotal): string {
  const counts = lines ? `, +${lines.added} −${lines.removed}` : "";
  return `${plural(files, "file")} changed${counts}`;
}

/** A new file has no diff. Its text is what the call was asked to write. */
function newFileLines(input: Json, operation: Operation): FileChange["lines"] {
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
