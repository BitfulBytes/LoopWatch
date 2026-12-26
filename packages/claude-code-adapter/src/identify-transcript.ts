import { basename, dirname } from "node:path";
import type { TranscriptIdentity } from "./mapping/identify-records.ts";

/**
 * Session and subagent of a transcript, from `<session>.jsonl`, `<session>/subagents/agent-<id>.jsonl`
 * or `<session>/subagents/workflows/<workflow>/agent-<id>.jsonl`. Lines that cannot be parsed belong to
 * a session too. For a file that can have been renamed or moved, use `identifyRecords`.
 */
export function identifyTranscript(file: string): TranscriptIdentity {
  const name = basename(file, ".jsonl");
  const session = subagentSessionFolder(file);
  if (session === null) return { sessionId: name, subagentId: null };
  return { sessionId: basename(session), subagentId: name.replace(/^agent-/, "") };
}

/** The `<session>` folder that a subagent's transcript is in. Null for the main agent. */
export function subagentSessionFolder(file: string): string | null {
  const folder = dirname(file);
  if (basename(folder) === "subagents") return dirname(folder);
  const workflows = dirname(folder);
  const isWorkflow = basename(workflows) === "workflows";
  return isWorkflow && basename(dirname(workflows)) === "subagents"
    ? dirname(dirname(workflows))
    : null;
}
