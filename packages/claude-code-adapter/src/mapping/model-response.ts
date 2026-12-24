import type { AgentEventOf } from "@loopwatch/shared";
import { asObject, asString, type TranscriptRecord } from "./record.ts";

type ModelResponse = NonNullable<AgentEventOf<"assistant.message">["payload"]["modelResponse"]>;

/** Named as the model of messages that Claude Code writes itself, such as errors. */
export const NO_MODEL = "<synthetic>";

/**
 * The model response a record belongs to. Claude Code writes one record per block of a response, and
 * each repeats the response's ID and its full usage.
 */
export function modelResponse(record: TranscriptRecord): ModelResponse | null {
  if (record.type !== "assistant" || record.data.isApiErrorMessage === true) return null;
  const message = asObject(record.data.message);
  const id = asString(message?.id);
  const model = asString(message?.model);
  if (id === null || model === null || model === NO_MODEL) return null;
  return { id, model, usage: usage(message?.usage) };
}

function usage(value: unknown): ModelResponse["usage"] {
  const data = asObject(value);
  const inputTokens = asCount(data?.input_tokens);
  const outputTokens = asCount(data?.output_tokens);
  if (inputTokens === null || outputTokens === null) return null;
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens: asCount(data?.cache_read_input_tokens) ?? 0,
    cacheCreationTokens: asCount(data?.cache_creation_input_tokens) ?? 0,
  };
}

function asCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
