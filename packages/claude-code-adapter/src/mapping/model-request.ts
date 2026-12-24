import type { CreateEventMapper } from "./event-mapper.ts";
import { asNumber, asObject, asString } from "./record.ts";

/**
 * Model requests that failed and were tried again. When Claude Code gives up, it writes a message with
 * the error, see `assistant-message.ts`.
 */
export const createModelRequestMapper: CreateEventMapper = () => (record) => {
  const { data } = record;
  if (record.type !== "system" || data.subtype !== "api_error") return [];
  const error = asObject(data.error);
  // The answer of the API is in `error`, and holds an `error` of its own.
  const answer = asObject(error?.error);
  const cause = asObject(error?.cause) ?? asObject(data.cause) ?? asObject(error?.connection);
  const payload = {
    message:
      asString(error?.formatted) ??
      asString(asObject(answer?.error)?.message) ??
      asString(answer?.message) ??
      asString(error?.message),
    status: asNumber(error?.status),
    code: asString(cause?.code),
    attempt: asNumber(data.retryAttempt),
    maxAttempts: asNumber(data.maxRetries),
  };
  return [{ type: "model.request.failed", actor: "system", payload }];
};
