import { asObject, asString, identifyTranscript } from "./mapping/record.ts";

/**
 * Reads which tool call launched the subagent that a transcript belongs to. For a nested subagent,
 * that call is in the transcript of another subagent. Null for the main agent, and when the
 * `.meta.json` file beside the transcript is missing, damaged or does not name a call.
 *
 * Claude Code deletes these files, so store the result with the transcript. It also rewrites them
 * while the subagent runs, so after a null it is worth reading again with the next lines.
 */
export async function readLaunchingCall(file: string): Promise<string | null> {
  if (identifyTranscript(file).subagentId === null) return null;
  const meta = Bun.file(file.replace(/\.jsonl$/, ".meta.json"));
  if (!(await meta.exists())) return null;
  const text = await meta.text();
  try {
    return asString(asObject(JSON.parse(text))?.toolUseId);
  } catch {
    return null;
  }
}
