import type { CreateEventMapper } from "./event-mapper.ts";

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

const KNOWN = new Set([...CONVERSATION, ...BOOKKEEPING]);

export function isKnownType(type: string | null): boolean {
  return type !== null && KNOWN.has(type);
}

/** Reports record types that nobody has looked at yet, so that a format change is noticed. */
export const createUnmappedMapper: CreateEventMapper = () => (record) =>
  isKnownType(record.type)
    ? []
    : [{ type: "unmapped", actor: "collector", payload: { recordType: record.type } }];
