import { textBlocks } from "./record.ts";

/** What Claude Code puts in place of a long output. The path is on the second line. */
const CUT_OUTPUT = /^<persisted-output>\n.*saved to: (.+)\n/;

/** Where Claude Code saved the full text of this output, or null when the output is not cut. */
export function savedOutputPath(output: unknown): string | null {
  const [text] = textBlocks(output);
  return CUT_OUTPUT.exec(text ?? "")?.[1] ?? null;
}
