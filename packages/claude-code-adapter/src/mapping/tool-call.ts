import type { AgentEventOf } from "@loopwatch/shared";
import { savedOutputPath } from "./cut-output.ts";
import type { CreateEventMapper, EventDraft } from "./event-mapper.ts";
import { modelResponse } from "./model-response.ts";
import {
  asObject,
  asString,
  contentBlocks,
  type JsonObject,
  type TranscriptRecord,
} from "./record.ts";
import { CALL_BLOCKS, SERVER_RESULT_BLOCKS } from "./reply-blocks.ts";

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
 *
 * A tool that runs on the model's server has its result in a reply too, and needs no approval.
 */
export const createToolCallMapper: CreateEventMapper = () => {
  const requestedAt = new Map<string, number>();
  /** From `call-started`, which can come before the request in the file. Many calls have none. */
  const startedAt = new Map<string, number>();
  /** Calls that a hook allowed or refused. Its record comes before the result, which may not say so. */
  const allowedByHook = new Map<string, boolean>();
  /** Calls that ask the user something. They have no `call-started`. */
  const questions = new Set<string>();
  /** By call ID, because a result written before its request is mapped twice. */
  const endedAt = new Map<string, number>();

  return (record) => {
    const time = Date.parse(asString(record.data.timestamp) ?? "");

    if (record.type === "call-started") {
      const callId = asString(record.data.toolUseId);
      if (callId !== null && !Number.isNaN(time)) startedAt.set(callId, time);
      return [];
    }

    if (record.type === "assistant") {
      const blocks = contentBlocks(record, ...CALL_BLOCKS, ...SERVER_RESULT_BLOCKS);
      const drafts = blocks.flatMap((block): EventDraft[] => {
        const isCall = CALL_BLOCKS.includes(String(block.type));
        if (!isCall)
          return serverResult(block, requestedAt.get(asString(block.tool_use_id) ?? ""), time);
        return toolUse(block).map(({ callId, tool, input }) => {
          if (tool === "AskUserQuestion") questions.add(callId);
          const payload = { tool, input: input as Json, modelResponse: modelResponse(record) };
          return { type: "tool.call.started", actor: "assistant", callId, payload };
        });
      });
      // Only now, because a result in the same record has the same time, which says nothing.
      for (const { type, callId } of drafts) {
        if (type === "tool.call.started" && callId && !Number.isNaN(time)) {
          requestedAt.set(callId, time);
        }
      }
      return drafts;
    }

    const decision = hookDecision(record);
    if (decision !== null) allowedByHook.set(decision.callId, decision.allowed);

    const results = toolResults(record);
    return results.flatMap(({ callId, content, isError }) => {
      const ending = findEnding(record.data, isError, allowedByHook.get(callId) ?? null);
      const requested = requestedAt.get(callId);
      const started = startedAt.get(callId);
      const timing = findTiming(ending, {
        requested,
        started,
        ended: time,
        isQuestion: questions.has(callId),
        othersEnded: () => [...endedAt].flatMap(([id, ended]) => (id === callId ? [] : ended)),
      });
      if (!Number.isNaN(time)) endedAt.set(callId, time);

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

function findEnding(data: JsonObject, isError: boolean, allowedByHook: boolean | null): Ending {
  const decision = asString(asObject(data.permissionDecision)?.decision);
  let granted: Approval | null = null;
  if (decision === "accept") granted = { granted: true, decidedBy: findDecidedBy(data) };
  else if (decision === null && allowedByHook) granted = { granted: true, decidedBy: "policy" };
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
  const isStopped = kind === "user-rejected" || kind === "cancelled" || kind === "interrupted";
  if (!isDecided && isStopped) {
    return { failure: "interrupted", approval: null, hasRun: false };
  }
  if (isDecided || kind !== undefined) {
    const denied = { granted: false, decidedBy: findDecidedBy(data) };
    return { failure: "refused", approval: denied, hasRun: false };
  }
  if (allowedByHook === false) {
    const denied: Approval = { granted: false, decidedBy: "policy" };
    return { failure: "refused", approval: denied, hasRun: false };
  }
  return { failure: "error", approval: granted, hasRun: true };
}

/** Whether a hook let a call run. Hooks that did not decide give nothing. */
function hookDecision({ type, data }: TranscriptRecord) {
  const hook = type === "attachment" ? asObject(data.attachment) : null;
  const callId = asString(hook?.toolUseID);
  if (hook === null || callId === null) return null;
  if (hook.type === "hook_blocking_error" && hook.hookEvent === "PreToolUse") {
    return { callId, allowed: false };
  }
  if (hook.type !== "hook_permission_decision") return null;
  if (hook.decision !== "allow" && hook.decision !== "deny") return null;
  return { callId, allowed: hook.decision === "allow" };
}

/** Rules, modes and hooks decide without asking the user, so they are all policy. */
function findDecidedBy(data: JsonObject): DecidedBy {
  if (data.toolDenialByPerson === true) return "user";
  const source = asString(asObject(data.permissionDecision)?.source);
  if (source === null) {
    const kind = asString(data.toolDenialKind);
    // In auto mode a classifier decides. It also refuses when it cannot be reached or understood.
    return kind === "permission-rule" || kind?.startsWith("automode-") ? "policy" : null;
  }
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

interface CallTimes {
  requested: number | undefined;
  started: number | undefined;
  ended: number;
  isQuestion: boolean;
  /** When the calls before it ended. Listing them takes long in a long session, and few calls need it. */
  othersEnded: () => readonly number[];
}

function findTiming(
  { approval, hasRun }: Ending,
  { requested, started, ended, isQuestion, othersEnded }: CallTimes,
) {
  // Only when the user is known to have decided. A stopped call does not say, and any call can start
  // late: it queues behind others in the same reply, or auto mode takes a while to allow it.
  const wasAsked = approval?.decidedBy === "user";
  const waitUntil = (answered: number | undefined) =>
    wasAsked ? elapsed(askedAt(requested, answered, othersEnded), answered) : null;

  // The answer is the result, so a question the user answered did nothing but wait.
  if (approval?.granted === false || (wasAsked && isQuestion)) {
    return { durationMs: null, approvalWaitMs: waitUntil(ended) };
  }
  return {
    durationMs: hasRun || started !== undefined ? elapsed(started ?? requested, ended) : null,
    approvalWaitMs: waitUntil(started),
  };
}

/** The user is only asked about a call once the calls before it have ended. */
function askedAt(
  requested: number | undefined,
  answered: number | undefined,
  othersEnded: () => readonly number[],
): number | undefined {
  if (requested === undefined || answered === undefined) return undefined;
  const previousEnded = othersEnded().findLast((time) => time <= answered);
  return Math.max(requested, previousEnded ?? requested);
}

/** Null when either time is missing or not a time, or when the clock was set back in between. */
function elapsed(from: number | undefined, to: number | undefined): number | null {
  if (from === undefined || to === undefined) return null;
  const ms = to - from;
  return ms >= 0 ? ms : null;
}

/** Most kinds of result hold one object, which names an error in its type. Others are like any result. */
function serverResult(
  block: JsonObject,
  requested: number | undefined,
  ended: number,
): EventDraft[] {
  const callId = asString(block.tool_use_id);
  if (callId === null) return [];
  const content = asObject(block.content);
  const hasFailed =
    block.is_error === true || asString(content?.type)?.endsWith("_tool_result_error") === true;
  // An advisor can answer the model in a form that nobody else can read.
  const { encrypted_content: _, ...readable } = content ?? {};
  // In a list, like the output of other tools, so that its text is found.
  const output = (content ? [readable] : (block.content ?? null)) as Json;
  const durationMs = elapsed(requested, ended);
  const payload = { output, durationMs, approvalWaitMs: null };
  return [
    hasFailed
      ? {
          type: "tool.call.failed",
          actor: "tool",
          callId,
          payload: { reason: "error", ...payload },
        }
      : { type: "tool.call.completed", actor: "tool", callId, payload },
  ];
}

export function toolUses(record: TranscriptRecord) {
  return contentBlocks(record, ...CALL_BLOCKS).flatMap(toolUse);
}

function toolUse(block: JsonObject) {
  const callId = asString(block.id);
  const tool = asString(block.name);
  if (callId === null || tool === null) return [];
  return [{ callId, tool, input: block.input ?? null }];
}

export function toolResults(record: TranscriptRecord) {
  // `api-request-blob` records repeat results too, so the type matters.
  if (record.type !== "user") return [];
  return contentBlocks(record, "tool_result").flatMap((block) => {
    const callId = asString(block.tool_use_id);
    if (callId === null) return [];
    return [{ callId, content: block.content ?? null, isError: block.is_error === true }];
  });
}
