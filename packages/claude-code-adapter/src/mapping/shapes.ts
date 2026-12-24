import {
  asObject,
  asString,
  contentBlocks,
  type JsonObject,
  messageContent,
  type TranscriptRecord,
  textBlocks,
} from "./record.ts";
import { isKnownType } from "./unmapped.ts";

/**
 * The parts of a record that decide what it means, each with the values that somebody has looked at.
 * A value is known when a mapper uses it, or when it was left out on purpose.
 */
const KNOWN = {
  "system record": [],
  attachment: ["queued_command"],
  "reply block": ["text", "thinking", "redacted_thinking", "tool_use"],
  "message block": ["text", "image", "document", "tool_result"],
  "result block": ["text", "image"],
  "message origin": ["human"],
  "queued message": ["prompt"],
  "message tag": [
    "system-reminder",
    "task-notification",
    "command-name",
    "command-message",
    "local-command-caveat",
    "local-command-stdout",
    "local-command-stderr",
    "bash-input",
    "bash-stdout",
    "bash-stderr",
  ],
  "call ending": ["stopped_during_run", "stopped_before_run"],
  "denial kind": ["user-rejected", "cancelled", "permission-rule"],
  decision: ["accept", "reject"],
  "decision source": ["config", "hook"],
} satisfies Record<string, string[]>;

export type ShapeKind = "record" | "tool" | keyof typeof KNOWN;

/** One thing found in a record, such as the attachment `queued_command`. */
export interface Shape {
  kind: ShapeKind;
  /** Null when the record does not name it. */
  value: string | null;
  known: boolean;
}

/** Everything in a record that the mappers have to understand. Holds names only, never content. */
export function shapesOf(record: TranscriptRecord): Shape[] {
  const { data, type } = record;
  const shapes: Shape[] = [{ kind: "record", value: type, known: isKnownType(type) }];
  const add = (kind: keyof typeof KNOWN, value: unknown) => {
    const name = asString(value);
    const known = name !== null && (KNOWN[kind] as string[]).includes(name);
    shapes.push({ kind, value: name, known });
  };

  if (type === "system") add("system record", data.subtype);
  if (type === "attachment") {
    const attachment = asObject(data.attachment);
    add("attachment", attachment?.type);
    if (attachment?.commandMode !== undefined) add("queued message", attachment.commandMode);
    if (attachment) addOrigin(attachment);
  }
  if (type === "assistant") {
    for (const block of blocks(messageContent(record))) add("reply block", block.type);
    for (const { name } of contentBlocks(record, "tool_use")) {
      // Every tool gives the same events, so a new one is never unknown.
      shapes.push({ kind: "tool", value: asString(name), known: true });
    }
  }
  if (type === "user") {
    const content = messageContent(record);
    addOrigin(data);
    for (const block of blocks(content)) add("message block", block.type);
    for (const text of textBlocks(content)) {
      const tag = /^\s*<([a-z]+(?:[-_][a-z]+)+)>/.exec(text)?.[1];
      if (tag) add("message tag", tag);
    }
    for (const result of contentBlocks(record, "tool_result")) {
      for (const block of blocks(result.content)) add("result block", block.type);
    }
    if (data.toolCallEnded !== undefined) add("call ending", data.toolCallEnded);
    if (data.toolDenialKind !== undefined) add("denial kind", data.toolDenialKind);
    const decision = asObject(data.permissionDecision);
    if (decision) {
      add("decision", decision.decision);
      if (!asString(decision.source)?.startsWith("user_")) add("decision source", decision.source);
    }
  }
  return shapes;

  function addOrigin(from: JsonObject) {
    const origin = asObject(from.origin);
    if (origin) add("message origin", origin.kind);
  }
}

/** The blocks of a message or a result. Plain text has none. */
function blocks(content: unknown): JsonObject[] {
  if (!Array.isArray(content)) return [];
  return content.map(asObject).filter((block) => block !== null);
}
