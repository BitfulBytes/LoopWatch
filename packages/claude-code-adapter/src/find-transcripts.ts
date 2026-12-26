import { homedir } from "node:os";
import { join, relative, sep } from "node:path";

/** Where Claude Code keeps its transcripts. `CLAUDE_CONFIG_DIR` moves it. */
export function transcriptRoot(env: Record<string, string | undefined> = process.env): string {
  return join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");
}

/**
 * True for `<folder>/<session>.jsonl`, `<folder>/<session>/subagents/<agent>.jsonl`, and the agents of
 * a workflow in `<folder>/<session>/subagents/workflows/<workflow>/agent-<id>.jsonl`. A workflow's
 * `journal.jsonl` is not a transcript.
 */
export function isTranscript(root: string, file: string): boolean {
  if (!file.endsWith(".jsonl")) return false;
  const parts = relative(root, file).split(sep);
  if (parts[0] === "..") return false;
  if (parts.length === 2) return true;
  if (parts[2] !== "subagents") return false;
  if (parts.length === 4) return true;
  return parts.length === 6 && parts[3] === "workflows" && parts[5]?.startsWith("agent-") === true;
}
