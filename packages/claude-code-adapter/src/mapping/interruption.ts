import type { CreateEventMapper, EventDraft } from "./event-mapper.ts";
import { isInterruptionMarker } from "./interruption-marker.ts";
import { NO_MODEL } from "./model-response.ts";
import { promptText } from "./prompt.ts";
import { asObject, messageContent, type TranscriptRecord, textBlocks } from "./record.ts";

/** The time is left empty because the transcript does not say when it happened. */
const INFERRED: EventDraft = {
  type: "session.interrupted",
  actor: "user",
  inferred: true,
  occurredAt: null,
  payload: {},
};

/**
 * A prompt that is cancelled before any reply has no marker. It shows in one of two later records:
 *
 * - The next prompt does not follow the cancelled one, but what came before it.
 * - Claude Code was closed as well. When the session is resumed, it fills in an empty reply. This
 *   also happens after a crash.
 *
 * Until one of these is written, there is nothing to tell it from a reply that takes long.
 */
export const createInterruptionMapper: CreateEventMapper = () => {
  /** The latest prompt without a reply, and every record that follows from it. */
  let unanswered: Set<string> | null = null;

  return (record) => {
    if (isInterruptionMarker(record)) {
      unanswered = null;
      return [{ type: "session.interrupted", actor: "user", payload: {} }];
    }
    if (record.uuid === null) return [];
    const follows = record.parentUuid !== null && unanswered?.has(record.parentUuid) === true;

    if (record.type === "user" && promptText(record) !== null) {
      const interrupted = unanswered !== null && !follows;
      unanswered = new Set([record.uuid]);
      return interrupted ? [INFERRED] : [];
    }
    if (!follows) return [];
    if (record.type === "assistant") {
      unanswered = null;
      return isFilledInReply(record) ? [INFERRED] : [];
    }
    unanswered?.add(record.uuid);
    return [];
  };
};

/** Written by Claude Code when a session is resumed after a prompt without a reply. */
export function isFilledInReply(record: TranscriptRecord): boolean {
  return (
    asObject(record.data.message)?.model === NO_MODEL &&
    textBlocks(messageContent(record)).join() === "No response requested."
  );
}
