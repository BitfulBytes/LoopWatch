import { asObject, asString, type JsonObject } from "./record.ts";

/**
 * Tells which records a fork repeats from its parent. They come first in the fork's transcript.
 *
 * A fork made in the desktop app leaves the parent's session ID on them, up to the first message with
 * its own. Session details have no `uuid` and can come before that. Other forks replace the ID with
 * their own. Then `/branch` marks each one with `forkedFrom`, and `--fork-session` only leaves traces:
 * replies name the session that requested them, and prompts keep the original ID in `turnPromptId`
 * while `promptId` is replaced. Records without any of these are like the one before.
 *
 * A session that continues another one leaves nothing in its own transcript. Its copies are only known
 * from `repeatedFrom`, which gives the session that each repeated `uuid` came from.
 */
export function createForkTracker(
  sessionId: string,
  repeatedFrom: ReadonlyMap<string, string> = new Map(),
) {
  let copiedByFork = false;
  let forkParentId: string | null = null;
  let keepsParentId = false;
  let hasOwnMessage = false;
  let namesParent = false;
  let isRepeating = false;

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
      namesParent = true;
      if (keptParentId !== null) keepsParentId = true;
    } else if (keepsParentId && hasOwnMessage) {
      copiedByFork = false;
    } else if (promptId !== null && originalPromptId !== null) {
      copiedByFork = promptId !== originalPromptId;
    }

    const uuid = asString(data.uuid);
    const origin = uuid === null ? undefined : repeatedFrom.get(uuid);
    if (uuid !== null) isRepeating = origin !== undefined;
    // What a record itself says about its source is more exact than the comparison.
    if (origin !== undefined && (!copiedByFork || !namesParent)) forkParentId = origin;
    return { copiedByFork: copiedByFork || isRepeating, forkParentId };
  };
}
