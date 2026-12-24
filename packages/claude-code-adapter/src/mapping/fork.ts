import { asObject, asString, type JsonObject } from "./record.ts";

/**
 * Tells which records a fork repeats from its parent. They come first in the fork's transcript.
 *
 * A fork made in the desktop app leaves the parent's session ID on them, up to the first message with
 * its own. Session details have no `uuid` and can come before that. Other forks replace the ID with
 * their own. Then `/branch` marks each one with `forkedFrom`, and `--fork-session` only leaves traces:
 * replies name the session that requested them, and prompts keep the original ID in `turnPromptId`
 * while `promptId` is replaced. Records without any of these are like the one before.
 */
export function createForkTracker(sessionId: string) {
  let copiedByFork = false;
  let forkParentId: string | null = null;
  let keepsParentId = false;
  let hasOwnMessage = false;

  return (data: JsonObject) => {
    const writtenBy = asString(data.sessionId);
    if (writtenBy === sessionId && asString(data.uuid) !== null) hasOwnMessage = true;
    const keptParentId = hasOwnMessage || writtenBy === sessionId ? null : writtenBy;
    const requestedBy = asString(data.requestSessionId);
    const source =
      asString(asObject(data.forkedFrom)?.sessionId) ??
      keptParentId ??
      (requestedBy === sessionId ? null : requestedBy);
    const promptId = asString(data.promptId);
    const originalPromptId = asString(data.turnPromptId);

    if (source !== null) {
      copiedByFork = true;
      // The latest wins: a fork of a fork starts with records from its grandparent.
      forkParentId = source;
      if (keptParentId !== null) keepsParentId = true;
    } else if (keepsParentId && hasOwnMessage) {
      copiedByFork = false;
    } else if (promptId !== null && originalPromptId !== null) {
      copiedByFork = promptId !== originalPromptId;
    }
    return { copiedByFork, forkParentId };
  };
}
