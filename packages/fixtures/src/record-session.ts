import {
  type AgentEvent,
  type AgentEventOf,
  type AgentEventType,
  EVENT_SCHEMA_VERSION,
  eventId,
  type RecordKey,
} from "@loopwatch/shared";

interface SessionOptions {
  /** Also the prefix of every record, call and response ID, so none repeats in another fixture. */
  id: string;
  repository: { path: string; branch: string | null };
  /** An ISO 8601 timestamp in UTC with milliseconds. */
  startedAt: string;
  sourceVersion?: string | null;
}

/** A tool call that has been requested. Pass it to `complete`, `fail`, `approve` or `subagent`. */
export interface Call {
  id: string;
  startedAt: number;
  approvalWaitMs: number | null;
  /** Set for shell commands, whose results also give command and test events. */
  command: { isTest: boolean } | null;
}

type Failure = AgentEventOf<"tool.call.failed">["payload"]["reason"];
type Actor = AgentEvent["actor"];

/** How long LoopWatch takes to notice a new line. */
const READ_DELAY_MS = 100;

const standalone = { callId: null, parentEventId: null };

/**
 * Writes the events of one invented session in the order they happen. Time only passes when `wait`
 * is called. Each step produces the events that one transcript line would, so their IDs and parent
 * links follow the event schema.
 */
export function recordSession(options: SessionOptions) {
  const { id: sessionId, repository, sourceVersion = "2.1.357" } = options;
  const events: AgentEvent[] = [];
  let now = Date.parse(options.startedAt);
  let recordCount = 0;
  let callCount = 0;
  let responseCount = 0;

  /** The main agent and each subagent have their own transcript, so their own sequence. */
  function transcript(subagent: AgentEvent["subagent"]) {
    let sequence = 0;
    /** The model response that new calls belong to. A result or prompt closes it. */
    let response: AgentEventOf<"tool.call.started">["payload"]["modelResponse"] = null;

    /** Starts a transcript line. Call the result once for each event the line gives. */
    function line(key?: RecordKey) {
      recordCount++;
      const record = key ?? { uuid: `${sessionId}-record-${recordCount}` };
      return <T extends AgentEventType>(type: T, actor: Actor) => ({
        id: eventId(sessionId, record, type),
        schemaVersion: EVENT_SCHEMA_VERSION as typeof EVENT_SCHEMA_VERSION,
        sessionId,
        repository,
        source: { name: "claude-code", version: sourceVersion },
        subagent,
        sequence: sequence++,
        occurredAt: new Date(now).toISOString(),
        receivedAt: new Date(now + READ_DELAY_MS).toISOString(),
        actor,
        inferred: false,
        copiedByFork: false,
        raw: null,
        type,
      });
    }

    function currentResponse() {
      if (response) return response;
      responseCount++;
      response = {
        id: `${sessionId}-response-${responseCount}`,
        model: "example-model",
        usage: {
          inputTokens: 12,
          outputTokens: 80 + responseCount * 15,
          cacheReadTokens: 9000 + responseCount * 600,
          cacheCreationTokens: 600,
        },
      };
      return response;
    }

    function start(tool: string, input: AgentEventOf<"tool.call.started">["payload"]["input"]) {
      callCount++;
      const call: Call = {
        id: `${sessionId}-call-${callCount}`,
        startedAt: now,
        approvalWaitMs: null,
        command: null,
      };
      const event = line();
      const started: AgentEvent = {
        ...event("tool.call.started", "assistant"),
        callId: call.id,
        parentEventId: null,
        payload: { tool, input, modelResponse: currentResponse() },
      };
      events.push(started);
      return { call, event, started };
    }

    const timing = (call: Call) => ({
      durationMs: now - call.startedAt - (call.approvalWaitMs ?? 0),
      approvalWaitMs: call.approvalWaitMs,
    });

    const agent = {
      /** Text from the agent. Calls that follow it directly belong to the same response. */
      say(text: string) {
        response = null;
        events.push({
          ...line()("assistant.message", "assistant"),
          ...standalone,
          payload: { text, modelResponse: currentResponse(), error: null },
        });
      },

      /** Requests a tool call. Calls with no result between them are parallel. */
      call(tool: string, input: AgentEventOf<"tool.call.started">["payload"]["input"]): Call {
        return start(tool, input).call;
      },

      /** Requests a shell command, which is recognised as a test run when it is `bun test`. */
      run(command: string): Call {
        const { call, event, started } = start("Bash", { command });
        const isTest = command.startsWith("bun test");
        call.command = { isTest };
        const commandStarted: AgentEvent = {
          ...event("command.started", "assistant"),
          callId: call.id,
          parentEventId: started.id,
          payload: { command, cwd: repository.path },
        };
        events.push(commandStarted);
        if (isTest) {
          events.push({
            ...event("test.started", "assistant"),
            callId: call.id,
            parentEventId: commandStarted.id,
            inferred: true,
            payload: {},
          });
        }
        return call;
      },

      /** The user allows a call that was waiting for them. */
      approve(call: Call) {
        call.approvalWaitMs = now - call.startedAt;
        events.push({
          ...line()("approval.granted", "user"),
          callId: call.id,
          parentEventId: null,
          payload: { decidedBy: "user" },
        });
      },

      /** A hook that did not work. Give the call when it was about one. */
      hookFailed(
        hookEvent: string,
        failure: Partial<AgentEventOf<"hook.failed">["payload"]>,
        call?: Call,
      ) {
        events.push({
          ...line()("hook.failed", "system"),
          callId: call?.id ?? null,
          parentEventId: null,
          payload: {
            hookEvent,
            command: null,
            reason: "error",
            output: "",
            exitCode: null,
            durationMs: null,
            ...failure,
          },
        });
      },

      hookBlocked(hookEvent: string, command: string, message: string, call?: Call) {
        events.push({
          ...line()("hook.blocked", "system"),
          callId: call?.id ?? null,
          parentEventId: null,
          payload: { hookEvent, command, message, endedTurn: false },
        });
      },

      /** A model request that fails and is tried again. */
      requestFailed(attempt: number, message: string, status: number | null = null) {
        events.push({
          ...line()("model.request.failed", "system"),
          ...standalone,
          payload: { message, status, code: null, attempt, maxAttempts: 10 },
        });
      },

      complete(call: Call, output: string, change?: AgentEventOf<"file.changed">["payload"]) {
        response = null;
        const event = line();
        const completed: AgentEvent = {
          ...event("tool.call.completed", "tool"),
          callId: call.id,
          parentEventId: null,
          payload: { output, ...timing(call) },
        };
        events.push(completed);
        if (change) {
          events.push({
            ...event("file.changed", "tool"),
            callId: call.id,
            parentEventId: completed.id,
            payload: change,
          });
        }
        if (!call.command) return;
        const commandCompleted: AgentEvent = {
          ...event("command.completed", "tool"),
          callId: call.id,
          parentEventId: completed.id,
          payload: { output, durationMs: timing(call).durationMs },
        };
        events.push(commandCompleted);
        if (call.command.isTest) {
          events.push({
            ...event("test.completed", "tool"),
            callId: call.id,
            parentEventId: commandCompleted.id,
            inferred: true,
            payload: {},
          });
        }
      },

      fail(call: Call, output: string, reason: Failure = "error") {
        response = null;
        const event = line();
        const { approvalWaitMs, ...ran } = timing(call);
        // A refused call never ran.
        const durationMs = reason === "refused" ? null : ran.durationMs;
        const failed: AgentEvent = {
          ...event("tool.call.failed", "tool"),
          callId: call.id,
          parentEventId: null,
          payload: { reason, output, durationMs, approvalWaitMs },
        };
        events.push(failed);
        if (!call.command) return;
        // Claude Code has no field for the exit code. It starts the output with it instead.
        const exitCode = /^Exit code (\d+)/.exec(output)?.[1];
        const commandFailed: AgentEvent = {
          ...event("command.failed", "tool"),
          callId: call.id,
          parentEventId: failed.id,
          payload: {
            reason,
            output,
            exitCode: exitCode === undefined ? null : Number(exitCode),
            durationMs,
          },
        };
        events.push(commandFailed);
        if (call.command.isTest) {
          events.push({
            ...event("test.failed", "tool"),
            callId: call.id,
            parentEventId: commandFailed.id,
            inferred: true,
            payload: {},
          });
        }
      },

      /** Changes one line of a file, as a call that takes a moment. */
      edit(path: string, line: number, before: string, after: string) {
        const file = `${repository.path}/${path}`;
        const call = agent.call("Edit", { file_path: file, old_string: before, new_string: after });
        wait(0.2);
        agent.complete(call, `The file ${file} has been updated.`, {
          path: file,
          operation: "modified",
          diff: `@@ -${line} +${line} @@\n-${before}\n+${after}`,
        });
      },
    };

    return {
      line,
      nextSequence: () => sequence++,
      agent,
      closeResponse() {
        response = null;
      },
    };
  }

  const main = transcript(null);

  function wait(seconds: number) {
    now += Math.round(seconds * 1000);
  }

  return {
    ...main.agent,
    events,
    wait,

    start() {
      events.push({
        ...main.line()("session.started", "system"),
        ...standalone,
        payload: {},
      });
    },

    /** Pass an empty text for a prompt that is only an attachment. */
    prompt(text: string, attachments?: AgentEventOf<"prompt.submitted">["payload"]["attachments"]) {
      main.closeResponse();
      events.push({
        ...main.line()("prompt.submitted", "user"),
        ...standalone,
        payload: attachments ? { text, attachments } : { text },
      });
    },

    /** A prompt that nobody typed, such as one from a schedule. */
    automaticPrompt(text: string) {
      main.closeResponse();
      events.push({
        ...main.line()("prompt.submitted", "system"),
        ...standalone,
        payload: { text },
      });
    },

    goal(
      status: AgentEventOf<"goal.updated">["payload"]["status"],
      goal: string,
      reason: string | null = null,
    ) {
      events.push({
        ...main.line()("goal.updated", "system"),
        ...standalone,
        payload: { status, goal, reason },
      });
    },

    /** Another agent passes on messages from a project conversation, all in one transcript line. */
    relay(...messages: { from: "user" | "agent" | "note"; text: string }[]) {
      main.closeResponse();
      const event = main.line();
      for (const [index, { from, text }] of messages.entries()) {
        const actor = from === "user" ? "user" : "assistant";
        const payload = from === "note" ? { text, isNote: true as const } : { text };
        const relayed = event("message.relayed", actor);
        const id = index === 0 ? relayed.id : `${relayed.id}.${index}`;
        events.push({ ...relayed, actor, id, ...standalone, payload });
      }
    },

    /** Repeats the parent's main transcript under this session's ID. The fork starts at the prompt. */
    forkFrom(parent: readonly AgentEvent[], text: string) {
      const parentId = parent[0]?.sessionId ?? null;
      const own = (id: string) => id.replace(`${parentId}:`, `${sessionId}:`);
      for (const event of parent) {
        if (event.subagent !== null) continue;
        events.push({
          ...event,
          id: own(event.id),
          parentEventId: event.parentEventId && own(event.parentEventId),
          sessionId,
          sequence: main.nextSequence(),
          receivedAt: new Date(now + READ_DELAY_MS).toISOString(),
          copiedByFork: true,
        } as AgentEvent);
      }
      const event = main.line();
      events.push(
        {
          ...event("session.forked", "system"),
          ...standalone,
          payload: { parentSessionId: parentId },
        },
        { ...event("prompt.submitted", "user"), ...standalone, payload: { text } },
      );
    },

    /** The session gets a name. Claude Code does not record when, or anything else about it. */
    rename(name: string) {
      events.push({
        ...main.line()("session.named", "system"),
        ...standalone,
        source: { name: "claude-code", version: null },
        repository: { ...repository, branch: null },
        occurredAt: null,
        payload: { name },
      });
    },

    /** The user stops the agent, and Claude Code leaves its marker. */
    interrupt() {
      main.closeResponse();
      events.push({
        ...main.line()("session.interrupted", "user"),
        ...standalone,
        payload: {},
      });
    },

    /** A prompt stopped before any reply. There is no marker, so LoopWatch infers it. */
    promptWithoutReply(text: string) {
      main.closeResponse();
      const event = main.line();
      events.push(
        { ...event("prompt.submitted", "user"), ...standalone, payload: { text } },
        {
          ...event("session.interrupted", "user"),
          ...standalone,
          // Nothing says when the user stopped it.
          occurredAt: null,
          inferred: true,
          payload: {},
        },
      );
    },

    /** An agent with its own transcript. Its launching call is null when that is not known. */
    subagent(id: string, launchedBy: Call | null) {
      const subagent = { id: `${sessionId}-${id}`, launchedByCallId: launchedBy?.id ?? null };
      return transcript(subagent).agent;
    },

    /** Claude Code made room in the context window. */
    compact(payload: AgentEventOf<"context.compacted">["payload"]) {
      main.closeResponse();
      events.push({ ...main.line()("context.compacted", "system"), ...standalone, payload });
    },

    /** Claude Code continued with another model. */
    changeModel(payload: AgentEventOf<"model.changed">["payload"]) {
      main.closeResponse();
      events.push({ ...main.line()("model.changed", "system"), ...standalone, payload });
    },

    /** Claude Code told the user something. */
    notice(level: string, text: string) {
      const payload = { level, text };
      events.push({ ...main.line()("agent.notice", "system"), ...standalone, payload });
    },

    stopSubagents() {
      events.push({ ...main.line()("subagents.stopped", "system"), ...standalone, payload: {} });
    },

    /** A line that is not valid JSON, so nothing in it is known, not even its time. */
    unreadableLine(offset: number) {
      events.push({
        ...main.line({ offset, subagentId: null })("collector.warning", "collector"),
        ...standalone,
        occurredAt: null,
        payload: { code: "unreadable-line", message: "The line is not valid JSON" },
      });
    },

    warn(code: "mapping-failed" | "missing-output", message: string) {
      events.push({
        ...main.line()("collector.warning", "collector"),
        ...standalone,
        payload: { code, message },
      });
    },

    unmapped(recordType: string) {
      events.push({
        ...main.line()("unmapped", "collector"),
        ...standalone,
        payload: { recordType },
      });
    },

    /** The result of a call whose request was lost, so neither tool nor duration is known. */
    resultWithoutCall(output: string) {
      callCount++;
      events.push({
        ...main.line()("tool.call.completed", "tool"),
        callId: `${sessionId}-call-${callCount}`,
        parentEventId: null,
        payload: { output, durationMs: null, approvalWaitMs: null },
      });
    },
  };
}
