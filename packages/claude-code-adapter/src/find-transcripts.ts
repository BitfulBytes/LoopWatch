import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { hasCode } from "./has-code.ts";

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

/** Lists every transcript under `root`. Folders that cannot be read go to `onError`. */
export async function findTranscripts(
  root: string,
  onError: (error: unknown, path: string) => void,
): Promise<string[]> {
  const list = async (dir: string): Promise<string[]> => {
    try {
      return (await readdir(dir)).map((name) => join(dir, name));
    } catch (error) {
      // Most sessions have no subagents, and folders can be deleted while we look.
      if (!hasCode(error, "ENOENT", "ENOTDIR")) onError(error, dir);
      return [];
    }
  };

  const found: string[] = [];
  for (const folder of await list(root)) {
    for (const entry of await list(folder)) {
      const candidates = entry.endsWith(".jsonl") ? [entry] : await list(join(entry, "subagents"));
      const workflows = candidates.find((path) => basename(path) === "workflows");
      if (workflows) {
        for (const workflow of await list(workflows)) candidates.push(...(await list(workflow)));
      }
      found.push(...candidates.filter((file) => isTranscript(root, file)));
    }
  }
  return found;
}
