import { type AgentEventOf, EVENT_SCHEMA_VERSION, eventId } from "@loopwatch/shared";

/** An invented prompt for tests. `n` sets its place in the session. */
export function samplePrompt(
  sessionId: string,
  n: number,
  overrides: Partial<AgentEventOf<"prompt.submitted">> = {},
): AgentEventOf<"prompt.submitted"> {
  const at = new Date(Date.UTC(2026, 0, 1, 12, 0, n)).toISOString();
  return {
    id: eventId(sessionId, { uuid: `record-${n}` }, "prompt.submitted"),
    schemaVersion: EVENT_SCHEMA_VERSION,
    sessionId,
    repository: { path: "/repos/tidepool", branch: "main" },
    source: { name: "claude-code", version: null },
    subagent: null,
    sequence: n,
    occurredAt: at,
    receivedAt: at,
    actor: "user",
    inferred: false,
    copiedByFork: false,
    raw: null,
    callId: null,
    parentEventId: null,
    type: "prompt.submitted",
    payload: { text: `Prompt ${n}` },
    ...overrides,
  };
}
