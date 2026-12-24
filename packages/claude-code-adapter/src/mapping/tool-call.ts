import type { AgentEventOf } from "@loopwatch/shared";
import { savedOutputPath } from "./cut-output.ts";
import type { CreateEventMapper, EventDraft } from "./event-mapper.ts";
import { modelResponse } from "./model-response.ts";
import {
  asObject,
  asString,
  type JsonObject,
  messageContent,
  type TranscriptRecord,
} from "./record.ts";

type Json = AgentEventOf<"tool.call.started">["payload"]["input"];
type FailureReason = AgentEventOf<"tool.call.failed">["payload"]["reason"];
type DecidedBy = AgentEventOf<"approval.granted">["payload"]["decidedBy"];

interface Approval {
  granted: boolean;
  decidedBy: DecidedBy;
}

/** How a call ended, apart from its output. */
interface Ending {
  /** Null when the call completed. */
  failure: FailureReason | null;
  /** Null when the transcript does not record a decision. */
  approval: Approval | null;
  /** False when it was refused or stopped before it ran, or when that cannot be told. */
  hasRun: boolean;
}

/**
 * Reports each tool call when it is requested, and again when its result is written. The result also
 * says whether the call was approved, and by whom. A call without a result only has its request.
 */
export const createToolCallMapper: CreateEventMapper = () => {
  const requestedAt = new Map<string, number>();
  /** From `call-started`, which can come before the request in the file. Many calls have none. */
  const startedAt = new Map<string, number>();

  return (record) => {
    const time = Date.parse(asString(record.data.timestamp) ?? "");

    if (record.type === "call-started") {
      const callId = asString(record.data.toolUseId);
      if (callId !== null && !Number.isNaN(time)) startedAt.set(callId, time);
      return [];
    }

    if (record.type === "assistant") {
      return toolUses(record).map(({ callId, tool, input }) => {
        if (!Number.isNaN(time)) requestedAt.set(callId, time);
        const payload = { tool, input: input as Json, modelResponse: modelResponse(record) };
        return { type: "tool.call.started", actor: "assistant", callId, payload };
      });
    }

    const results = toolResults(record);
    return results.flatMap(({ callId, content, isError }) => {
      const ending = findEnding(record.data, isError);
      const requested = requestedAt.get(callId);
      const started = startedAt.get(callId);
      const timing = findTiming(ending, requested, started, time);

      // Claude Code writes one record per result. With more, the full text could belong to any.
      const fullOutput = results.length === 1 ? record.fullOutput : null;
      const isCut = savedOutputPath(content) !== null;
      const output = ((isCut ? fullOutput : null) ?? content) as Json;

      const drafts: EventDraft[] = [];
      if (ending.approval !== null) {
        drafts.push(approvalEvent(callId, ending.approval, started));
      }
      drafts.push(
        ending.failure === null
          ? { type: "tool.call.completed", actor: "tool", callId, payload: { output, ...timing } }
          : {
              type: "tool.call.failed",
              actor: "tool",
              callId,
              payload: { reason: ending.failure, output, ...timing },
            },
      );
      if (isCut && fullOutput === null) {
        const message = `Claude Code cut the output of call ${callId}, and its full text was not found`;
        drafts.push({
          type: "collector.warning",
          actor: "collector",
          payload: { code: "missing-output", message },
        });
      }
      return drafts;
    });
  };
};

function findEnding(data: JsonObject, isError: boolean): Ending {
  const decision = asString(asObject(data.permissionDecision)?.decision);
  const granted = decision === "accept" ? { granted: true, decidedBy: findDecidedBy(data) } : null;
  if (!isError) return { failure: null, approval: granted, hasRun: true };

  // The user stopped it. Claude Code also marks these as rejected, so look at this first.
  if (data.toolCallEnded === "stopped_during_run") {
    return { failure: "interrupted", approval: granted, hasRun: true };
  }
  if (data.toolCallEnded === "stopped_before_run") {
    return { failure: "interrupted", approval: null, hasRun: false };
  }

  const kind = data.toolDenialKind;
  const isDecided = decision === "reject" || data.toolDenialByPerson === true;
  // Older versions, such as 2.1.303, write the same for a call that the user refused and one that
  // the user stopped while it was running. Both interrupt the agent.
  if (!isDecided && (kind === "user-rejected" || kind === "cancelled")) {
    return { failure: "interrupted", approval: null, hasRun: false };
  }
  if (isDecided || kind !== undefined) {
    const denied = { granted: false, decidedBy: findDecidedBy(data) };
    return { failure: "refused", approval: denied, hasRun: false };
  }
  return { failure: "error", approval: granted, hasRun: true };
}

/** Rules, modes and hooks decide without asking the user, so they are all policy. */
function findDecidedBy(data: JsonObject): DecidedBy {
  if (data.toolDenialByPerson === true) return "user";
  const source = asString(asObject(data.permissionDecision)?.source);
  if (source === null) return data.toolDenialKind === "permission-rule" ? "policy" : null;
  if (source.startsWith("user_")) return "user";
  return source === "config" || source === "hook" ? "policy" : null;
}

function approvalEvent(
  callId: string,
  { granted, decidedBy }: Approval,
  started: number | undefined,
): EventDraft {
  const actor = decidedBy === "user" ? "user" : "system";
  // A refusal is written at once, but an approval only with the result, after the call has run.
  return granted
    ? {
        type: "approval.granted",
        actor,
        callId,
        occurredAt: started === undefined ? null : new Date(started).toISOString(),
        payload: { decidedBy },
      }
    : { type: "approval.denied", actor, callId, payload: { decidedBy } };
}

function findTiming(
  { approval, hasRun }: Ending,
  requested: number | undefined,
  started: number | undefined,
  ended: number,
) {
  if (approval?.granted === false) {
    const wasAsked = approval.decidedBy === "user";
    return { durationMs: null, approvalWaitMs: wasAsked ? elapsed(requested, ended) : null };
  }
  // A stopped call does not record who allowed it. Its gap is kept, because it can be a long wait for
  // the user, while calls that policy allowed start within milliseconds.
  const mayHaveWaited = approval === null || approval.decidedBy === "user";
  return {
    durationMs: hasRun || started !== undefined ? elapsed(started ?? requested, ended) : null,
    approvalWaitMs: mayHaveWaited ? elapsed(requested, started) : null,
  };
}

/** Null when either time is missing, or when the clock was set back in between. */
function elapsed(from: number | undefined, to: number | undefined): number | null {
  if (from === undefined || to === undefined) return null;
  const ms = to - from;
  return ms >= 0 ? ms : null;
}

function toolUses(record: TranscriptRecord) {
  return blocks(record, "tool_use").flatMap((block) => {
    const callId = asString(block.id);
    const tool = asString(block.name);
    if (callId === null || tool === null) return [];
    return [{ callId, tool, input: block.input ?? null }];
  });
}

function toolResults(record: TranscriptRecord) {
  // `api-request-blob` records repeat results too, so the type matters.
  if (record.type !== "user") return [];
  return blocks(record, "tool_result").flatMap((block) => {
    const callId = asString(block.tool_use_id);
    if (callId === null) return [];
    return [{ callId, content: block.content ?? null, isError: block.is_error === true }];
  });
}

function blocks(record: TranscriptRecord, type: string): JsonObject[] {
  const content = messageContent(record);
  if (!Array.isArray(content)) return [];
  return content.flatMap((item) => {
    const block = asObject(item);
    return block?.type === type ? [block] : [];
  });
}
