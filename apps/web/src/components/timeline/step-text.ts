import type { EventOf } from "./rows.ts";

type Json = EventOf<"tool.call.started">["payload"]["input"];

/** Inputs that say best what a call does, the clearest first. Search terms are put in quotes. */
const TELLING_INPUTS = [
  { name: "command" },
  { name: "file_path" },
  { name: "notebook_path" },
  { name: "pattern", quoted: true },
  { name: "query", quoted: true },
  { name: "url" },
  { name: "description" },
  { name: "skill" },
  { name: "path" },
];

/** The input that says what the call does, or null when none is known to. */
export function describeInput(input: Json, repository: string): string | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const values: Record<string, unknown> = input;
  for (const { name, quoted } of TELLING_INPUTS) {
    const value = values[name];
    if (typeof value !== "string" || value === "") continue;
    return quoted ? `"${value}"` : relativePath(value, repository);
  }
  return null;
}

/** Shortens a path inside the repository. Anything else stays as it is. */
export function relativePath(path: string, repository: string): string {
  const next = path[repository.length];
  const inside = path.startsWith(repository) && (next === "/" || next === "\\");
  return inside ? path.slice(repository.length + 1) : path;
}

/** Tools answer with text, or with a list of blocks that hold it. */
export function outputText(output: Json): string {
  if (typeof output === "string") return output;
  if (output === null) return "";
  if (!Array.isArray(output)) return JSON.stringify(output);
  return output
    .map((block) => {
      const isText = typeof block === "object" && block !== null && "text" in block;
      return isText && typeof block.text === "string" ? block.text : JSON.stringify(block);
    })
    .join("\n");
}
