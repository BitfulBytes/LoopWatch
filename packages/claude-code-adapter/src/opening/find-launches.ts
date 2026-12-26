import type { AgentEvent } from "@loopwatch/shared";
import { asObject, asString, type StoredLine, textBlocks } from "../mapping/record.ts";

export interface OpenedSubagent {
  id: string;
  /** What it was asked to do. Null when its transcript does not say. */
  prompt: string | null;
}

export interface Launches {
  /** The call that launched each subagent, by subagent ID. Not every subagent has one. */
  callIds: Map<string, string>;
  /** Calls that launched a subagent of which there is no transcript, in the order of the events. */
  withoutTranscript: string[];
}

/** `Task` is what older versions of Claude Code call `Agent`. */
const AGENT_TOOLS = ["Agent", "Task"];

/** Claude Code puts this below what the subagent answered. */
const AGENT_ID = /^agentId: (\w+)/gm;

/**
 * Finds out which call launched which subagent, from what the calls say. Claude Code has the answer in
 * the `.meta.json` beside a subagent's transcript, but people open transcripts without it.
 *
 * The result of a call names its subagent. It does not in old versions, or when the call was
 * interrupted. Then the subagent is the one that was asked the same.
 */
export function findLaunches(
  events: readonly AgentEvent[],
  subagents: readonly OpenedSubagent[],
): Launches {
  const calls = agentCalls(events);
  const callIds = new Map<string, string>();
  for (const { callId, agentId } of calls) {
    // A later call can continue the same subagent.
    if (agentId !== null && !callIds.has(agentId)) callIds.set(agentId, callId);
  }

  const opened = new Set(subagents.map(({ id }) => id));
  const unnamed = calls.filter(({ agentId }) => agentId === null);
  for (const { id, prompt } of subagents) {
    if (callIds.has(id) || prompt === null) continue;
    const index = unnamed.findIndex((call) => call.prompt === prompt);
    const [call] = index === -1 ? [] : unnamed.splice(index, 1);
    if (call) callIds.set(id, call.callId);
  }

  // Nothing links the subagents of a workflow to its call. So this only notices when there are none.
  const hasUnlinked = subagents.some(({ id }) => !callIds.has(id));
  const missing = new Set([
    ...calls.flatMap(({ callId, agentId }) =>
      agentId !== null && !opened.has(agentId) ? [callId] : [],
    ),
    ...unnamed.flatMap(({ callId, hasRun }) => (hasRun ? [callId] : [])),
    ...(hasUnlinked ? [] : workflowCalls(events)),
  ]);
  const withoutTranscript = events.flatMap(({ type, callId, copiedByFork }) =>
    // What a fork repeats was launched by its parent.
    type === "tool.call.started" && missing.has(callId) && !copiedByFork ? [callId] : [],
  );
  return { callIds, withoutTranscript };
}

/** What a subagent was asked to do, which its transcript starts with. */
export function subagentPrompt(lines: readonly StoredLine[]): string | null {
  for (const { text } of lines) {
    try {
      const record = asObject(JSON.parse(text));
      if (record?.type !== "user") continue;
      return asString(textBlocks(asObject(record.message)?.content).join("\n").trim());
    } catch {
      // The mapper reports lines that cannot be parsed.
    }
  }
  return null;
}

function agentCalls(events: readonly AgentEvent[]) {
  const results = resultsByCall(events);
  return startedCalls(events, AGENT_TOOLS).map(({ callId, payload }) => {
    const result = results.get(callId);
    const text = textBlocks(result?.payload.output).join("\n");
    return {
      callId,
      prompt: asString(asString(asObject(payload.input)?.prompt)?.trim()),
      agentId: [...text.matchAll(AGENT_ID)].at(-1)?.[1] ?? null,
      hasRun: hasRun(result),
    };
  });
}

function workflowCalls(events: readonly AgentEvent[]): string[] {
  const results = resultsByCall(events);
  return startedCalls(events, ["Workflow"]).flatMap(({ callId }) =>
    hasRun(results.get(callId)) ? [callId] : [],
  );
}

function startedCalls(events: readonly AgentEvent[], tools: string[]) {
  return events.flatMap((event) =>
    event.type === "tool.call.started" && tools.includes(event.payload.tool) ? [event] : [],
  );
}

type Result = ReturnType<typeof resultsByCall> extends Map<string, infer R> ? R : never;

function resultsByCall(events: readonly AgentEvent[]) {
  return new Map(
    events.flatMap((event) =>
      event.type === "tool.call.completed" || event.type === "tool.call.failed"
        ? [[event.callId, event] as const]
        : [],
    ),
  );
}

/**
 * Whether a call got as far as launching something. One without a result was still running when the
 * file was copied, or its session was killed. One that failed never started, unless it was interrupted.
 */
function hasRun(result: Result | undefined): boolean {
  if (result?.type !== "tool.call.failed") return true;
  return result.payload.reason === "interrupted" && result.payload.durationMs !== null;
}
