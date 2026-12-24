import type { CreateEventMapper } from "./event-mapper.ts";
import { asString } from "./record.ts";

const REASONS = {
  model_refusal_fallback: "refusal",
  model_consent_fallback: "consent",
} as const;

/**
 * Claude Code continued with another model than the chosen one. The withdrawn messages that a refusal
 * lists are never written to the transcript, so there is nothing to mark.
 *
 * The reply that follows a refusal can start with a `fallback` block. That only repeats this record's
 * models, so it gives no event.
 */
export const createModelChangeMapper: CreateEventMapper =
  () =>
  ({ type, data }) => {
    if (type !== "system") return [];
    const { subtype } = data;
    if (subtype !== "model_refusal_fallback" && subtype !== "model_consent_fallback") return [];
    return [
      {
        type: "model.changed",
        actor: "system",
        payload: {
          from: asString(data.originalModel),
          to: asString(data.fallbackModel),
          reason: REASONS[subtype],
          refusalCategory: asString(data.apiRefusalCategory),
          // Older versions leave the scope out, and always switched the session.
          onlyThisReply: data.scope === "local",
          message: asString(data.content) ?? "",
        },
      },
    ];
  };
