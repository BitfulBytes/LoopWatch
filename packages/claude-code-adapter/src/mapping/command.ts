import type { AgentEventOf } from "@loopwatch/shared";
import type { CreateEventMapper, EventDraft } from "./event-mapper.ts";
import { asObject, asString, type TranscriptRecord, textBlocks } from "./record.ts";
import { findTestRun, type TestRun } from "./test-command.ts";
import { createToolCallMapper } from "./tool-call.ts";

type Output = AgentEventOf<"tool.call.completed">["payload"]["output"];

/** The tools that run a shell command. Both name it `command` in their input. */
const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);

/**
 * Reports each shell command as a detail of its tool call. How the call ended, its full output and its
 * duration come from the tool call mapper, so the two events always agree.
 *
 * A command that went to the background only has its start. Its call completes at once, while the
 * command is still running.
 *
 * A command that runs tests also gives test events. How the tests ended is left out when the command does
 * not tell.
 */
export const createCommandMapper: CreateEventMapper = () => {
  const mapToolCall = createToolCallMapper();
  /** The commands without a result yet, and the tests that they run. */
  const commandCalls = new Map<string, TestRun | null>();

  return (record) => {
    // Claude Code writes one record per call and one per result, also for calls that ran in parallel.
    for (const call of mapToolCall(record)) {
      if (call.type === "tool.call.started") {
        const command = asString(asObject(call.payload.input)?.command);
        if (!call.callId || !SHELL_TOOLS.has(call.payload.tool) || command === null) return [];
        const testRun = findTestRun(command);
        commandCalls.set(call.callId, testRun);
        return [
          detail(call, {
            type: "command.started",
            // The shell keeps its directory between calls, and the record has the current one.
            payload: { command, cwd: asString(record.data.cwd) },
          }),
          ...(testRun ? [testDetail(call, "started")] : []),
        ];
      }

      if (call.type === "tool.call.completed" || call.type === "tool.call.failed") {
        const testRun = commandCalls.get(call.callId ?? "");
        if (!call.callId || testRun === undefined) return [];
        commandCalls.delete(call.callId);
        const output = outputText(call.payload.output);
        const { durationMs } = call.payload;
        if (call.type === "tool.call.failed") {
          const { reason } = call.payload;
          const exitCode = reason === "error" ? findExitCode(output) : null;
          const payload = { reason, output, exitCode, durationMs };
          return [
            detail(call, { type: "command.failed", payload }),
            ...(testRun?.reportsResult ? [testDetail(call, "failed")] : []),
          ];
        }
        if (isInBackground(record, output)) return [];
        return [
          detail(call, { type: "command.completed", payload: { output, durationMs } }),
          ...(testRun?.reportsResult ? [testDetail(call, "completed")] : []),
        ];
      }
    }
    return [];
  };
};

type CommandDraft = Extract<EventDraft, { type: `command.${string}` }>;
type Detail<D = CommandDraft> = D extends CommandDraft ? Pick<D, "type" | "payload"> : never;

function detail({ type, actor, callId }: EventDraft, draft: Detail): EventDraft {
  return { ...draft, actor, callId, parentType: type } as EventDraft;
}

/** Always inferred, because only the text of the command says that it runs tests. */
function testDetail(
  { actor, callId }: EventDraft,
  state: "started" | "completed" | "failed",
): EventDraft {
  const parentType = `command.${state}` as const;
  return {
    type: `test.${state}`,
    actor,
    callId,
    parentType,
    inferred: true,
    payload: {},
  } as EventDraft;
}

function outputText(output: Output): string {
  return textBlocks(output).join("\n");
}

/** There is no field for it. A failed command starts its output with it, unless it never ended. */
function findExitCode(output: string): number | null {
  const code = /^Exit code (-?\d+)(?:\n|$)/.exec(output)?.[1];
  return code === undefined ? null : Number(code);
}

/** By request, because it took too long, or because the user moved it there. */
function isInBackground(record: TranscriptRecord, output: string): boolean {
  const details = asObject(record.data.toolUseResult);
  if (details !== null) return asString(details.backgroundTaskId) !== null;
  // Results inside subagents have no details, only this sentence.
  return /^Command .*\bbackground.*\bID: /.test(output);
}
