import { asObject, asString, type JsonObject } from "./record.ts";

/** Whose work a transcript holds. */
export interface TranscriptIdentity {
  sessionId: string;
  /** Null for the main agent. */
  subagentId: string | null;
}

/**
 * Finds out from its lines which session and subagent a transcript belongs to, because a file can have
 * been renamed or taken out of its folder. Null when no line names a session, so it is probably not a
 * transcript.
 *
 * A subagent's messages all have `isSidechain` and its `agentId`. Old versions also wrote such messages
 * in the main transcript, but never as the first one.
 *
 * Messages that a desktop fork repeats keep the ID of its parent (see `createForkTracker`), and a new fork
 * has no others. Session details, which have no `uuid`, always have the fork's own ID. Transcripts without
 * any go by the last message, since what a fork repeats comes first.
 */
export function identifyRecords(lines: { text: string }[]): TranscriptIdentity | null {
  const first = firstMessage(lines);
  const subagentId = first?.isSidechain === true ? asString(first.agentId) : null;

  let lastMessageId: string | null = null;
  for (let index = lines.length - 1; index >= 0; index--) {
    const data = parse(lines[index]?.text);
    const sessionId = asString(data?.sessionId);
    if (sessionId === null) continue;
    if (!isMessage(data)) return { sessionId, subagentId };
    lastMessageId ??= sessionId;
  }
  return lastMessageId === null ? null : { sessionId: lastMessageId, subagentId };
}

function firstMessage(lines: { text: string }[]): JsonObject | null {
  for (const { text } of lines) {
    const data = parse(text);
    if (isMessage(data)) return data;
  }
  return null;
}

function isMessage(data: JsonObject | null): boolean {
  return asString(data?.uuid) !== null;
}

function parse(text = ""): JsonObject | null {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return null;
  }
}
