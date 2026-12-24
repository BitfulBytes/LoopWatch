// Invented transcript lines for tests, shaped like those of Claude Code 2.1.357. Only the fields that
// mapping may look at are included. Never paste lines from a real session here.
import type { JsonObject, StoredLine } from "./record.ts";

export const SESSION = "session-1";
export const FILE = `/transcripts/-work-demo/${SESSION}.jsonl`;

/** Fields of every conversation record. `parentUuid` is the record it follows. */
function conversation(uuid: string, parentUuid: string | null) {
  return {
    uuid,
    parentUuid,
    timestamp: "2026-01-02T03:04:05.678Z",
    sessionId: SESSION,
    version: "2.1.357",
    gitBranch: "main",
  };
}

/** A message with the `user` role. Not all of these were written by the user. */
export function userMessage(
  uuid: string,
  parentUuid: string | null,
  content: unknown,
  more: JsonObject = {},
) {
  const message = { role: "user", content };
  return { ...conversation(uuid, parentUuid), type: "user", message, ...more };
}

/** A prompt as the user typed it. */
export function prompt(
  uuid: string,
  parentUuid: string | null,
  content: unknown,
  more: JsonObject = {},
) {
  const ids = { promptId: `prompt-${uuid}`, turnPromptId: `prompt-${uuid}` };
  return userMessage(uuid, parentUuid, content, { origin: { kind: "human" }, ...ids, ...more });
}

export function reply(uuid: string, parentUuid: string, text: string, more: JsonObject = {}) {
  const message = { role: "assistant", model: "some-model", content: [{ type: "text", text }] };
  return { ...conversation(uuid, parentUuid), type: "assistant", message, ...more };
}

/** A reply that requests one tool call. */
export function toolCall(
  uuid: string,
  parentUuid: string,
  callId: string,
  name: string,
  input: JsonObject,
) {
  const content = [{ type: "tool_use", id: callId, name, input }];
  return reply(uuid, parentUuid, "", {
    message: { role: "assistant", model: "some-model", content },
  });
}

/** The result of one tool call. `toolUseResult` holds the details, which subagents do not have. */
export function toolResult(
  uuid: string,
  parentUuid: string,
  callId: string,
  content: unknown,
  toolUseResult?: unknown,
  isError = false,
) {
  const error = isError ? { is_error: true } : {};
  const block = { type: "tool_result", tool_use_id: callId, content, ...error };
  return userMessage(uuid, parentUuid, [block], { toolUseResult });
}

export function attachment(uuid: string, parentUuid: string, content: JsonObject) {
  return { ...conversation(uuid, parentUuid), type: "attachment", attachment: content };
}

/** Something Claude Code itself did or said, with the subtype in `more`. */
export function system(uuid: string, parentUuid: string | null, more: JsonObject) {
  return { ...conversation(uuid, parentUuid), type: "system", isMeta: false, ...more };
}

/** Written when Claude Code leaves a session. */
export const costState = { type: "cost-state", sessionId: SESSION, totalCostUSD: 0.01 };

/** Session details that Claude Code repeats around each model request, also when none of them changed. */
export const sessionDetails = [
  { type: "last-prompt", sessionId: SESSION, lastPrompt: "Fix the clock" },
  { type: "custom-title", sessionId: SESSION, customTitle: "Fix the clock" },
  { type: "relocated", relocatedCwd: "/work/demo", sessionId: SESSION },
  { type: "agent-name", sessionId: SESSION, agentName: "Fix the clock" },
];

/** Lines of one transcript, with the offsets they would have in a file. Text is kept as it is. */
export function storedLines(records: (JsonObject | string)[], file = FILE): StoredLine[] {
  let offset = 0;
  return records.map((record) => {
    const text = typeof record === "string" ? record : JSON.stringify(record);
    const line = { file, offset, text, receivedAt: "2026-01-02T03:04:05.700Z" };
    offset += Buffer.byteLength(text) + 1;
    return line;
  });
}
