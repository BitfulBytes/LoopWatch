import { messageContent, type TranscriptRecord, textBlocks } from "./record.ts";

const MARKERS = ["[Request interrupted by user]", "[Request interrupted by user for tool use]"];

/** Claude Code writes this as a user message when the user stops a reply or a tool call. */
export function isInterruptionMarker(record: TranscriptRecord): boolean {
  if (record.type !== "user") return false;
  const [text, ...others] = textBlocks(messageContent(record));
  return text !== undefined && others.length === 0 && MARKERS.includes(text);
}
