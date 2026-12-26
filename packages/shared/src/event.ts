import { z } from "zod";

// Zod otherwise tries to compile its checks with `eval`, which the content security policy of the web app
// blocks and reports. It has to be set before the schemas below are made.
z.config({ jitless: true });

export const EVENT_SCHEMA_VERSION = 1;

const id = z.string().min(1);
/** Always UTC with milliseconds, as `Date.toISOString()` writes it, so timestamps sort as text. */
const timestamp = z.iso.datetime({ precision: 3 });
const count = z.int().nonnegative();
const durationMs = z.number().nonnegative();

const envelope = {
  /** Built with `eventId`, so mapping the same line again gives the same ID. */
  id,
  schemaVersion: z.literal(EVENT_SCHEMA_VERSION),
  sessionId: id,
  repository: z.strictObject({
    /** Where the session ran. */
    path: id,
    branch: z.string().min(1).nullable(),
  }),
  source: z.strictObject({
    /** The coding agent, for example `claude-code`. */
    name: id,
    version: z.string().min(1).nullable(),
  }),
  /** The subagent that produced the event, or null for the main agent. */
  subagent: z
    .strictObject({
      id,
      /** Call ID of the tool call that launched it. Null when the source does not say. */
      launchedByCallId: id.nullable(),
    })
    .nullable(),
  /**
   * Increases in source order, with gaps allowed. Only comparable between events of the same
   * session and the same subagent (or main agent), because each has its own transcript.
   */
  sequence: count,
  /** When the source says it happened. Null when it does not say. */
  occurredAt: timestamp.nullable(),
  /** When LoopWatch read it. */
  receivedAt: timestamp,
  actor: z.enum(["user", "assistant", "tool", "system", "collector"]),
  /** LoopWatch concluded this from other evidence. The source does not state it. */
  inferred: z.boolean(),
  /** Repeated from the parent session by a fork. Skip these when comparing sessions. */
  copiedByFork: z.boolean(),
  /** The transcript line. Null when there is none, as in fixtures. */
  raw: z.strictObject({ file: id, offset: count }).nullable(),
};

/** Not about one tool call. */
const standalone = { callId: z.null(), parentEventId: z.null() };
/** About one tool call. Every event of that call has the same `callId`. */
const ofCall = { callId: id, parentEventId: z.null() };
/** A closer look at another event from the same transcript line, which is its parent. */
const detailOfCall = { callId: id, parentEventId: id };

/** About one tool call when it has a `callId`, and about the session when it has none. */
const maybeOfCall = { callId: id.nullable(), parentEventId: z.null() };

/** Why a call, command or test run did not complete. */
const failureReason = z.enum(["error", "refused", "interrupted"]);

/**
 * The model response an event came from. One response can produce several events that repeat its
 * usage, so count usage once per `id`. Calls that share an `id` were requested together.
 */
const modelResponse = z.strictObject({
  id,
  model: id,
  usage: z
    .strictObject({
      inputTokens: count,
      outputTokens: count,
      cacheReadTokens: count,
      cacheCreationTokens: count,
    })
    .nullable(),
});

const empty = z.strictObject({});

const anyEvent = z.discriminatedUnion("type", [
  z.strictObject({
    ...envelope,
    ...standalone,
    type: z.literal("session.started"),
    payload: empty,
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    type: z.literal("session.resumed"),
    payload: empty,
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    type: z.literal("session.forked"),
    payload: z.strictObject({ parentSessionId: id.nullable() }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    /** The session got a name, or another one. Null when its name was taken away. */
    type: z.literal("session.named"),
    payload: z.strictObject({ name: id.nullable() }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    type: z.literal("session.interrupted"),
    payload: empty,
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    /**
     * The actor is `system` when nobody typed it: a schedule sent it, a monitor of pull requests did, or
     * Claude Code went on by itself after a usage limit.
     */
    type: z.literal("prompt.submitted"),
    payload: z.strictObject({
      text: z.string(),
      /** What was sent along, in order. Left out when there was nothing, and in older events. */
      attachments: z
        .array(z.enum(["image", "document"]))
        .min(1)
        .optional(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    /**
     * Another agent passed this on from a conversation outside the session. The actor is who wrote it:
     * the user, or an agent (`assistant`) that is not the one in this session.
     */
    type: z.literal("message.relayed"),
    actor: z.enum(["user", "assistant"]),
    payload: z.strictObject({
      text: z.string(),
      /**
       * The agent wrote this for the session, instead of quoting it from the conversation. Left out for
       * quotes, and in older events.
       */
      isNote: z.literal(true).optional(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    type: z.literal("assistant.message"),
    payload: z.strictObject({
      text: z.string(),
      modelResponse: modelResponse.nullable(),
      /** Set when the agent reports a failed model request in place of a reply. */
      error: id.nullable(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...ofCall,
    /** The call was requested. It may still be waiting for approval, or be refused. */
    type: z.literal("tool.call.started"),
    payload: z.strictObject({
      tool: id,
      input: z.json(),
      modelResponse: modelResponse.nullable(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...ofCall,
    type: z.literal("tool.call.completed"),
    payload: z.strictObject({
      output: z.json(),
      /** Excludes `approvalWaitMs` when that is known, and may include waiting when it is not. */
      durationMs: durationMs.nullable(),
      approvalWaitMs: durationMs.nullable(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...ofCall,
    type: z.literal("tool.call.failed"),
    payload: z.strictObject({
      reason: failureReason,
      output: z.json(),
      durationMs: durationMs.nullable(),
      approvalWaitMs: durationMs.nullable(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...detailOfCall,
    type: z.literal("command.started"),
    payload: z.strictObject({ command: z.string(), cwd: id.nullable() }),
  }),
  z.strictObject({
    ...envelope,
    ...detailOfCall,
    type: z.literal("command.completed"),
    payload: z.strictObject({ output: z.string(), durationMs: durationMs.nullable() }),
  }),
  z.strictObject({
    ...envelope,
    ...detailOfCall,
    type: z.literal("command.failed"),
    payload: z.strictObject({
      reason: failureReason,
      output: z.string(),
      exitCode: z.int().nullable(),
      durationMs: durationMs.nullable(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...detailOfCall,
    type: z.literal("file.changed"),
    payload: z.strictObject({
      path: id,
      /** Null when the result does not say whether the file already existed. */
      operation: z.enum(["created", "modified"]).nullable(),
      /** Unified diff hunks. */
      diff: z.string().nullable(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...detailOfCall,
    type: z.literal("test.started"),
    inferred: z.literal(true),
    payload: empty,
  }),
  z.strictObject({
    ...envelope,
    ...detailOfCall,
    /** The test command reported no failure. That is weaker than "all tests passed". */
    type: z.literal("test.completed"),
    inferred: z.literal(true),
    payload: empty,
  }),
  z.strictObject({
    ...envelope,
    ...detailOfCall,
    type: z.literal("test.failed"),
    inferred: z.literal(true),
    payload: empty,
  }),
  z.strictObject({
    ...envelope,
    ...ofCall,
    type: z.literal("approval.granted"),
    payload: z.strictObject({ decidedBy: z.enum(["user", "policy"]).nullable() }),
  }),
  z.strictObject({
    ...envelope,
    ...ofCall,
    type: z.literal("approval.denied"),
    payload: z.strictObject({ decidedBy: z.enum(["user", "policy"]).nullable() }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    /** A model request failed, and the agent tried it again. One that it gave up on is a message. */
    type: z.literal("model.request.failed"),
    payload: z.strictObject({
      message: id.nullable(),
      /** HTTP status. Null when no answer came. */
      status: z.int().nullable(),
      /** Name of a connection error, such as `ECONNRESET`. */
      code: id.nullable(),
      /** Counts up from 1 until a request succeeds. */
      attempt: count.nullable(),
      maxAttempts: count.nullable(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...maybeOfCall,
    /** A hook did not work. What it was attached to went on without it. */
    type: z.literal("hook.failed"),
    payload: z.strictObject({
      /** What the hook reacts to, such as `PreToolUse`. */
      hookEvent: id.nullable(),
      command: id.nullable(),
      /** `cancelled` can be a timeout as well, because older versions do not tell them apart. */
      reason: z.enum(["error", "timed-out", "cancelled"]),
      output: z.string(),
      exitCode: z.int().nullable(),
      durationMs: durationMs.nullable(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...maybeOfCall,
    /** A hook refused something, or told the agent to fix something first. */
    type: z.literal("hook.blocked"),
    payload: z.strictObject({
      hookEvent: id.nullable(),
      command: id.nullable(),
      message: z.string(),
      /** The hook ended the agent's turn. One that blocks `Stop` does the opposite: the agent goes on. */
      endedTurn: z.boolean(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    /** The user set a goal, or the agent wanted to stop and the goal was checked. */
    type: z.literal("goal.updated"),
    payload: z.strictObject({
      status: z.enum(["set", "reached", "not-reached"]),
      goal: z.string(),
      reason: z.string().nullable(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    /** Something was removed from what the model sees. It is all still in the transcript. */
    type: z.literal("context.compacted"),
    payload: z.strictObject({
      /** The conversation became a summary, or only old tool output was taken out. */
      removed: z.enum(["conversation", "tool-output"]),
      trigger: z.enum(["auto", "manual"]).nullable(),
      tokensBefore: count.nullable(),
      tokensAfter: count.nullable(),
      durationMs: durationMs.nullable(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    /** The agent switched to another model by itself. A switch by the user is not recorded. */
    type: z.literal("model.changed"),
    payload: z.strictObject({
      from: id.nullable(),
      to: id.nullable(),
      /** The first model refused the request, or the user did not agree to what it needs. */
      reason: z.enum(["refusal", "consent"]),
      /** What the refusal was about, such as `cyber`. */
      refusalCategory: id.nullable(),
      /** The first model stays in use after this one reply. */
      onlyThisReply: z.boolean(),
      /** What the agent told the user about it. */
      message: z.string(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    /** Subagents that ran in the background were stopped. The source does not say which, or by whom. */
    type: z.literal("subagents.stopped"),
    payload: empty,
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    /** Something the agent program told the user, not the model. */
    type: z.literal("agent.notice"),
    payload: z.strictObject({
      /** As the source names it, such as `warning`. */
      level: id.nullable(),
      text: z.string(),
    }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    type: z.literal("collector.warning"),
    payload: z.strictObject({
      code: z.enum(["unreadable-line", "mapping-failed", "missing-output"]),
      message: id,
    }),
  }),
  z.strictObject({
    ...envelope,
    ...standalone,
    /** A line of a type LoopWatch does not know. Its content is in the raw line. */
    type: z.literal("unmapped"),
    payload: z.strictObject({ recordType: id.nullable() }),
  }),
]);

export type AgentEvent = z.infer<typeof anyEvent>;
export type AgentEventType = AgentEvent["type"];
/** The event with the given type, for example `AgentEventOf<"command.failed">`. */
export type AgentEventOf<T extends AgentEventType> = Extract<AgentEvent, { type: T }>;

/** Which event a detail hangs from. Both always come from the same transcript line. */
const PARENT_TYPE: Partial<Record<AgentEventType, AgentEventType>> = {
  "command.started": "tool.call.started",
  "command.completed": "tool.call.completed",
  "command.failed": "tool.call.failed",
  "file.changed": "tool.call.completed",
  "test.started": "command.started",
  "test.completed": "command.completed",
  "test.failed": "command.failed",
};

/** Validates one event, including that its ID and parent link agree with its other fields. */
export const agentEventSchema = anyEvent.superRefine((event, ctx) => {
  const record = recordPrefix(event.id, event.sessionId, event.type);
  if (record === null) {
    ctx.addIssue({
      code: "custom",
      path: ["id"],
      message: "Must be built from the session ID, record key and event type",
    });
    return;
  }

  const parentType = PARENT_TYPE[event.type];
  if (
    parentType !== undefined &&
    recordPrefix(event.parentEventId ?? "", event.sessionId, parentType) !== record
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["parentEventId"],
      message: `Must be the ${parentType} event from the same record`,
    });
  }
});

/**
 * Identifies the source record. Records without a `uuid` use their byte offset, which is only
 * unique within one transcript, so a subagent's ID is needed as well.
 */
export type RecordKey = { uuid: string } | { offset: number; subagentId: string | null };

/**
 * Builds a stable event ID. Pass `index` when one record produces several events of the same type,
 * counting from 0, so the later ones are not dropped as duplicates.
 */
export function eventId(
  sessionId: string,
  record: RecordKey,
  type: AgentEventType,
  index = 0,
): string {
  const key = "uuid" in record ? record.uuid : `${record.subagentId ?? "main"}@${record.offset}`;
  return `${sessionId}:${key}:${type}${index === 0 ? "" : `.${index}`}`;
}

/** The part of an event ID that names its source record, or null if the ID does not fit. */
function recordPrefix(value: string, sessionId: string, type: AgentEventType): string | null {
  const start = `${sessionId}:`;
  const end = value.lastIndexOf(":");
  if (!value.startsWith(start) || end <= start.length) return null;
  const suffix = value.slice(end + 1);
  const index = suffix.slice(type.length);
  if (!suffix.startsWith(type) || !/^(\.[1-9]\d*)?$/.test(index)) return null;
  return value.slice(0, end);
}
