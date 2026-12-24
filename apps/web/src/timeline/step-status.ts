import { formatDuration } from "../lib/format-duration.ts";
import { eventOf, type StepRow } from "./rows.ts";
import { outputText } from "./step-text.ts";

export interface StepStatus {
  /** Null when there is nothing to point out. A call that completed is not called a success. */
  flag: string | null;
  notes: string[];
  /** What a failed call returned. */
  output: string | null;
}

/** Shorter waits are only the time it takes to start a call. */
const NOTABLE_WAIT_MS = 1000;

export function stepStatus(step: StepRow): StepStatus {
  const { call } = step;
  const failure = eventOf(step, "tool.call.failed")?.payload;
  const command = eventOf(step, "command.failed")?.payload;
  const wait = call.approvalWaitMs ?? 0;
  const waited = wait >= NOTABLE_WAIT_MS ? `Waited ${formatDuration(wait)} for you` : null;
  const ran = call.durationMs === null ? null : `then ran for ${formatDuration(call.durationMs)}`;
  const timing = waited === null ? [] : [ran === null ? waited : `${waited}, ${ran}`];

  switch (call.result) {
    case "error": {
      const exitCode = command?.exitCode ?? null;
      const text = command?.output ?? outputText(failure?.output ?? null);
      return {
        flag: exitCode === null ? "Failed" : `Exit ${exitCode}`,
        notes: timing,
        // Claude Code starts the output with the exit code, which the flag already shows.
        output: (exitCode === null ? text : text.replace(/^Exit code \d+\n?/, "")).trim() || null,
      };
    }
    case "refused": {
      const decidedBy = eventOf(step, "approval.denied")?.payload.decidedBy ?? null;
      const byUser = decidedBy === "user";
      const reason = decidedBy === "policy" ? ["Refused by a rule, mode or hook"] : [];
      return {
        flag: byUser ? "You refused" : "Refused",
        notes: [...reason, waited === null ? "Never ran" : `${waited}, never ran`],
        output: null,
      };
    }
    case "interrupted": {
      const stopped = call.durationMs === null ? [] : ["Stopped before it finished"];
      return { flag: "Interrupted", notes: [...stopped, ...timing], output: null };
    }
    case "completed": {
      // Calls that a rule or mode allowed have an approval too. Showing those would hide the user's.
      const byUser = eventOf(step, "approval.granted")?.payload.decidedBy === "user";
      return { flag: byUser ? "You approved" : null, notes: timing, output: null };
    }
    case null:
      return step.mayBeRunning
        ? { flag: "No result yet", notes: timing, output: null }
        : { flag: "No result", notes: ["Its result was not recorded"], output: null };
  }
}
