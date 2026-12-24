import type { AgentEventOf } from "@loopwatch/shared";
import type { CreateEventMapper } from "./event-mapper.ts";
import {
  asObject,
  asString,
  type JsonObject,
  messageContent,
  type TranscriptRecord,
} from "./record.ts";

type FileChange = AgentEventOf<"file.changed">["payload"];

interface FileCall {
  tool: string;
  path: string;
  input: JsonObject;
}

/** The tools that change files, and the input that names the file. */
const PATH_INPUT = new Map([
  ["Write", "file_path"],
  ["Edit", "file_path"],
  ["NotebookEdit", "notebook_path"],
]);

/**
 * Reports a file change for each call to a file tool that succeeded. The path comes from the call,
 * because results inside subagents are only a sentence, without the path as a field or a diff.
 */
export const createFileChangeMapper: CreateEventMapper = () => {
  const calls = new Map<string, FileCall>();

  return (record) => {
    if (record.type === "assistant") {
      for (const block of blocks(record, "tool_use")) {
        const id = asString(block.id);
        const call = fileCall(block);
        if (id !== null && call !== null) calls.set(id, call);
      }
      return [];
    }
    if (record.type !== "user") return [];

    // Claude Code writes one record per result, also for calls that ran in parallel.
    const [result] = blocks(record, "tool_result");
    const callId = asString(result?.tool_use_id);
    const call = callId === null ? undefined : calls.get(callId);
    if (result === undefined || callId === null || call === undefined) return [];
    calls.delete(callId);
    if (result.is_error === true) return [];

    const details = asObject(record.data.toolUseResult);
    return [
      {
        type: "file.changed",
        actor: "tool",
        callId,
        parentType: "tool.call.completed",
        payload: {
          path: call.path,
          operation: operation(call, details, result.content),
          diff: unifiedDiff(details?.structuredPatch),
        },
      },
    ];
  };
};

function blocks(record: TranscriptRecord, type: string): JsonObject[] {
  const content = messageContent(record);
  if (!Array.isArray(content)) return [];
  return content.flatMap((item) => {
    const block = asObject(item);
    return block?.type === type ? [block] : [];
  });
}

function fileCall(block: JsonObject): FileCall | null {
  const tool = asString(block.name);
  const input = asObject(block.input);
  const path = asString(input?.[PATH_INPUT.get(tool ?? "") ?? ""]);
  return tool === null || input === null || path === null ? null : { tool, path, input };
}

function operation(
  { tool, input }: FileCall,
  details: JsonObject | null,
  text: unknown,
): FileChange["operation"] {
  if (tool === "NotebookEdit") return "modified";
  // Replacing nothing can create a file, and its result reads the same as for an empty file.
  if (tool === "Edit") return asString(input.old_string) === null ? null : "modified";

  if (details?.type === "create") return "created";
  if (details?.type === "update") return "modified";
  if (typeof text !== "string") return null;
  if (text.startsWith("File created successfully")) return "created";
  return /^The file .* has been updated/.test(text) ? "modified" : null;
}

/**
 * Null when the result has no hunks. That is so for new files, whose text is in the call, and for a
 * file that was written again without changes.
 */
function unifiedDiff(patch: unknown): string | null {
  if (!Array.isArray(patch) || patch.length === 0) return null;
  const hunks = patch.map(formatHunk);
  return hunks.includes(null) ? null : hunks.join("\n");
}

function formatHunk(value: unknown): string | null {
  const hunk = asObject(value);
  if (!Array.isArray(hunk?.lines)) return null;
  const before = range(hunk.oldStart, hunk.oldLines);
  const after = range(hunk.newStart, hunk.newLines);
  if (before === null || after === null) return null;
  return [`@@ -${before} +${after} @@`, ...hunk.lines].join("\n");
}

/** In a unified diff, an empty range starts at the line before it. Claude Code gives the one after. */
function range(start: unknown, count: unknown): string | null {
  if (typeof start !== "number" || typeof count !== "number") return null;
  return `${count === 0 ? start - 1 : start},${count}`;
}
