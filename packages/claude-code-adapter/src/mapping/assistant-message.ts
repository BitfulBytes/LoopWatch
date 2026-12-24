import type { CreateEventMapper } from "./event-mapper.ts";
import { isFilledInReply } from "./interruption.ts";
import { modelResponse } from "./model-response.ts";
import { asString, messageContent, type TranscriptRecord, textBlocks } from "./record.ts";

/**
 * What the agent said. Each text block of a response has its own record, so text before and after a
 * tool call gives two events with the same `modelResponse`. Thinking is left out, because its text is
 * not reliably available.
 */
export const createAssistantMessageMapper: CreateEventMapper = () => (record) => {
  if (record.type !== "assistant" || isFilledInReply(record)) return [];
  const text = textBlocks(messageContent(record)).join("\n");
  const error = requestError(record);
  // Models sometimes write only whitespace before a tool call.
  if (text.trim() === "" && error === null) return [];
  const payload = { text, modelResponse: modelResponse(record), error };
  return [{ type: "assistant.message", actor: "assistant", payload }];
};

/** Kind of failure, such as `max_output_tokens`, when Claude Code reports one in place of a reply. */
function requestError(record: TranscriptRecord): string | null {
  if (record.data.isApiErrorMessage !== true) return null;
  return asString(record.data.error) ?? "unknown";
}
