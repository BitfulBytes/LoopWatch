import {
  asObject,
  asString,
  contentBlocks,
  type JsonObject,
  messageContent,
  type TranscriptRecord,
  textBlocks,
} from "./record.ts";

/** Types that hold the conversation. Their own mappers decide what becomes an event. */
const CONVERSATION = ["user", "assistant", "system", "attachment", "call-started"];

/** Claude Code's own bookkeeping, which says nothing about what happened in the session. */
const BOOKKEEPING = [
  // Seen in 2.1.357.
  "agent-name",
  "api-request",
  "api-request-blob",
  "api-request-route",
  "api-request-shape",
  "atis-latch",
  "cost-state",
  "custom-title",
  "file-history-snapshot",
  "last-prompt",
  "mode",
  "permission-mode",
  "queue-operation",
  // Names the session's working folder. Repeated about once per model request, also when it stays the same.
  "relocated",
  "tools-used",
  // Name where the session came from, and comments on artifacts.
  "derived-from",
  "artifact-autoreact-ledger",
  // Holds only numeric codes. What they mean is not known.
  "data-flow-incomplete",
  // Seen in a browser session, but its contents were not checked. Assumed to belong to the `data_flow`
  // field that the 2.1.358 program sends with API requests.
  "data-flow-records",
  // Named in the 2.1.357 program, but not seen in a transcript.
  "agent-color",
  "agent-setting",
  "ai-title",
  "api-request-resumed",
  "content-replacement",
  "file-history-delta",
  "pr-link",
  "summary",
  "tag",
  "worktree-state",
];

/**
 * The parts of a record that decide what it means, each with the values that somebody has looked at.
 * A value is known when a mapper uses it, or when it was left out on purpose.
 */
const KNOWN = {
  record: [...CONVERSATION, ...BOOKKEEPING],
  "system record": [
    // The output of a command that Claude Code handles itself, which is left out as well.
    "local_command",
    // Only when the hooks ran without errors. See `shapesOf`.
    "stop_hook_summary",
    // How long a turn took, and a recap for a user who was away.
    "turn_duration",
    "away_summary",
  ],
  attachment: [
    "queued_command",
    // Context and instructions for the model, or facts about the session's setup.
    "agent_listing_delta",
    "auto_mode",
    "command_permissions",
    "compact_file_reference",
    "credential_org",
    "critical_system_reminder",
    "date",
    "date_change",
    "deferred_tools_delta",
    "deferred_tools_record",
    "environment",
    "instructions",
    "invoked_skills",
    "mcp_instructions_delta",
    "model",
    "nested_memory",
    "prompt_snapshot",
    "remote_session_change",
    "sandbox_instructions",
    "session_context",
    "silent_turn_reminder",
    "skill_listing",
    "task_reminder",
    "total_tokens_reminder",
    "ultra_effort_enter",
    "ultra_effort_exit",
    // Text of a file that the user mentioned, or that changed outside the session.
    "file",
    "edited_text_file",
  ],
  "reply block": ["text", "thinking", "redacted_thinking", "tool_use"],
  "message block": ["text", "image", "document", "tool_result"],
  "result block": ["text", "image", "tool_reference"],
  "message origin": [
    "human",
    // A background task that ended, and a subagent's report, which is in its own transcript too.
    "task-notification",
    "peer",
    // A reminder from Claude Code.
    "unclassified",
  ],
  "queued message": ["prompt", "task-notification"],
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
    "ide_opened_file",
    "ide_selection",
  ],
  "call ending": ["stopped_during_run", "stopped_before_run"],
  "denial kind": ["user-rejected", "cancelled", "interrupted", "permission-rule"],
  decision: ["accept", "reject"],
  "decision source": ["config", "hook"],
} satisfies Record<string, string[]>;

export type ShapeKind = "tool" | keyof typeof KNOWN;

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
  const shapes: Shape[] = [];
  const add = (kind: keyof typeof KNOWN, value: unknown) => {
    const name = asString(value);
    const known = name !== null && (KNOWN[kind] as string[]).includes(name);
    shapes.push({ kind, value: name, known });
  };

  add("record", type);
  if (type === "system") {
    const failed = data.preventedContinuation === true || hasItems(data.hookErrors);
    const isFailedHook = data.subtype === "stop_hook_summary" && failed;
    add("system record", isFailedHook ? "stop_hook_summary with errors" : data.subtype);
  }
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
      // Every source that starts with `user_` is the user. Some decisions do not name one.
      const source = asString(decision.source);
      if (source !== null && !source.startsWith("user_")) add("decision source", source);
    }
  }
  return shapes;

  function addOrigin(from: JsonObject) {
    const origin = asObject(from.origin);
    // Sent from a project conversation. It can hold what the user asked for, so it is not known yet.
    const isRelay = origin?.subkind === "projects-relay";
    if (origin) add("message origin", isRelay ? "projects-relay" : origin.kind);
  }
}

/** The blocks of a message or a result. Plain text has none. */
function blocks(content: unknown): JsonObject[] {
  if (!Array.isArray(content)) return [];
  return content.map(asObject).filter((block) => block !== null);
}

function hasItems(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}
