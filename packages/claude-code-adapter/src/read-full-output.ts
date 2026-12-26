import { basename, dirname, join } from "node:path";
import { identifyTranscript, subagentSessionFolder } from "./identify-transcript.ts";
import { savedOutputPath } from "./mapping/cut-output.ts";
import { asObject, type StoredLine } from "./mapping/record.ts";

/**
 * Reads the full text of an output that is cut in this line. Null when nothing is cut, or when the
 * file is gone. Claude Code deletes these files, so read it once and store it with the line.
 */
export async function readFullOutput({
  file,
  text,
}: Pick<StoredLine, "file" | "text">): Promise<string | null> {
  const path = findSavedPath(text);
  if (path === null) return null;

  // The path is part of the session's text, so only its name is used. That also finds the file when
  // the transcripts were moved. Subagents share the folder of their session.
  const session =
    subagentSessionFolder(file) ?? join(dirname(file), identifyTranscript(file).sessionId);
  const saved = Bun.file(join(session, "tool-results", basename(path)));
  return (await saved.exists()) ? await saved.text() : null;
}

function findSavedPath(line: string): string | null {
  // Most lines have none, and parsing every line twice would be slow.
  if (!line.includes("<persisted-output>")) return null;
  try {
    const record = asObject(JSON.parse(line));
    const content = asObject(record?.message)?.content;
    if (record?.type !== "user" || !Array.isArray(content)) return null;
    for (const item of content) {
      const block = asObject(item);
      const path = block?.type === "tool_result" ? savedOutputPath(block.content) : null;
      if (path !== null) return path;
    }
  } catch {
    // The mapper reports lines that cannot be parsed.
  }
  return null;
}
