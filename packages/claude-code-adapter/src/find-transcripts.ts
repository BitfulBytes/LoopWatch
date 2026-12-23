import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";

/** Where Claude Code keeps its transcripts. `CLAUDE_CONFIG_DIR` moves it. */
export function transcriptRoot(env: Record<string, string | undefined> = process.env): string {
  return join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");
}

/** True for `<folder>/<session>.jsonl` and `<folder>/<session>/subagents/<agent>.jsonl`. */
export function isTranscript(root: string, file: string): boolean {
  if (!file.endsWith(".jsonl")) return false;
  const parts = relative(root, file).split(sep);
  if (parts[0] === "..") return false;
  return parts.length === 2 || (parts.length === 4 && parts[2] === "subagents");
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
      found.push(...candidates.filter((file) => isTranscript(root, file)));
    }
  }
  return found;
}

export function hasCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof Error && "code" in error && codes.includes(String(error.code));
}
