import { hasCode } from "./has-code.ts";
import { identifyTranscript } from "./identify-transcript.ts";
import { asObject, asString } from "./mapping/record.ts";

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
  try {
    const text = await Bun.file(file.replace(/\.jsonl$/, ".meta.json")).text();
    return asString(asObject(JSON.parse(text))?.toolUseId);
  } catch (error) {
    if (error instanceof SyntaxError || hasCode(error, "ENOENT")) return null;
    throw error;
  }
}
