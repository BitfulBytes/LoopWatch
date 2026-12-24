import { isRelay, isWake, relayedMessages, wakeMessages } from "./project-message.ts";
import {
  asObject,
  asString,
  contentBlocks,
  type JsonObject,
  messageContent,
  type TranscriptRecord,
  textBlocks,
} from "./record.ts";
import { CALL_BLOCKS, SERVER_RESULT_BLOCKS } from "./reply-blocks.ts";

/** Types that hold the conversation. Their own mappers decide what becomes an event. */
const CONVERSATION = ["user", "assistant", "system", "attachment", "call-started"];

/** Say something about the session as a whole. See `session.ts`. */
const SESSION_DETAILS = ["custom-title"];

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
  // Names the session that this one continues in. See `findCopy`.
  "continued-in",
  "artifact-autoreact-ledger",
  // Links to a published page, to the parent of a fork, and to a session's remote control.
  "frame-link",
  "fork-context-ref",
  "bridge-session",
  "artifact-comment-monitor",
  // Repeated while a tool runs, up to 2.1.84. That of a subagent only repeats calls and results that are
  // in the subagent's own transcript as well. See docs/decisions/capture.md.
  "progress",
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
  record: [...CONVERSATION, ...SESSION_DETAILS, ...BOOKKEEPING],
  "system record": [
    // The output of a command that Claude Code handles itself, which is left out as well.
    "local_command",
    "stop_hook_summary",
    "api_error",
    "scheduled_task_fire",
    // Which memory files were changed. Too rare to be worth an event.
    "memory_saved",
    // How long a turn took, and a recap for a user who was away.
    "turn_duration",
    "bridge_status",
    "away_summary",
    "compact_boundary",
    "microcompact_boundary",
    "model_refusal_fallback",
    "model_consent_fallback",
    "agents_killed",
    "informational",
  ],
  attachment: [
    "queued_command",
    "goal_status",
    "hook_non_blocking_error",
    "hook_cancelled",
    "hook_blocking_error",
    "hook_permission_decision",
    // Hooks that worked, and what they told the model.
    "hook_success",
    "async_hook_response",
    "hook_additional_context",
    "hook_system_message",
    // A background task's state. Its end is left out as well.
    "task_status",
    // Context and instructions for the model, or facts about the session's setup.
    "agent_listing_delta",
    "agent_mention",
    "already_read_file",
    "auto_mode",
    "auto_mode_exit",
    "bash_output_audience_note",
    "batching_reminder_sent",
    "budget_usd",
    "command_permissions",
    "companion_intro",
    "compact_file_reference",
    "context_tip",
    "credential_org",
    "critical_system_reminder",
    "date",
    "date_change",
    "deferred_tools_delta",
    "deferred_tools_record",
    "diagnostics",
    "directory",
    "dynamic_skill",
    "environment",
    "instructions",
    "invoked_skills",
    "mcp_instructions_delta",
    "model",
    "nested_memory",
    "opened_file_in_ide",
    "output_style",
    "plan_file_reference",
    "plan_mode",
    "plan_mode_exit",
    "plan_mode_reentry",
    "prompt_snapshot",
    "read_truncation_notice",
    "remote_session_change",
    "sandbox_instructions",
    "selected_lines_in_ide",
    "session_context",
    "silent_turn_reminder",
    "skill_listing",
    "task_reminder",
    "todo_reminder",
    "total_tokens_reminder",
    "ultra_effort_enter",
    "ultra_effort_exit",
    "ultrathink_effort",
    "workflow_keyword_request",
    // Text of a file that the user mentioned, or that changed outside the session.
    "file",
    "edited_text_file",
  ],
  "reply block": [
    "text",
    "thinking",
    "redacted_thinking",
    ...CALL_BLOCKS,
    ...SERVER_RESULT_BLOCKS,
    // Repeats the `model_refusal_fallback` record of the same request.
    "fallback",
  ],
  "message block": ["text", "image", "document", "tool_result"],
  "result block": ["text", "image", "tool_reference"],
  "message origin": [
    "human",
    // A background task that ended, and a subagent's report, which is in its own transcript too.
    "task-notification",
    "peer",
    // Passed on from a project conversation. Only when its messages were found. See `shapesOf`.
    "projects-relay",
    // A reminder from Claude Code.
    "unclassified",
    // Claude Code goes on by itself. For a goal that was set, `goal_status` says so too.
    "auto-continuation",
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
    "ci-monitor-event",
  ],
  "call ending": ["stopped_during_run", "stopped_before_run"],
  "denial kind": [
    "user-rejected",
    "cancelled",
    "interrupted",
    "permission-rule",
    "automode-blocked",
    "automode-unavailable",
    "automode-parsing-error",
  ],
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
  if (type === "system") add("system record", data.subtype);
  if (type === "attachment") {
    const attachment = asObject(data.attachment);
    add("attachment", attachment?.type);
    if (attachment?.commandMode !== undefined) add("queued message", attachment.commandMode);
    if (attachment) addOrigin(attachment);
  }
  if (type === "assistant") {
    for (const block of blocks(messageContent(record))) add("reply block", block.type);
    for (const { name } of contentBlocks(record, ...CALL_BLOCKS)) {
      // Every tool gives the same events, so a new one is never unknown.
      shapes.push({ kind: "tool", value: asString(name), known: true });
    }
  }
  if (type === "user") {
    const content = messageContent(record);
    addOrigin(data);
    for (const block of blocks(content)) add("message block", block.type);
    for (const text of textBlocks(content)) {
      if (isWake(text) && wakeMessages(text).length === 0) {
        add("message origin", "wake without a message");
      }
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
    if (!origin) return;
    if (!isRelay(record)) add("message origin", origin.kind);
    else if (relayedMessages(record).length > 0) add("message origin", "projects-relay");
    else add("message origin", "projects-relay without a message");
  }
}

/** The blocks of a message or a result. Plain text has none. */
function blocks(content: unknown): JsonObject[] {
  if (!Array.isArray(content)) return [];
  return content.map(asObject).filter((block) => block !== null);
}
