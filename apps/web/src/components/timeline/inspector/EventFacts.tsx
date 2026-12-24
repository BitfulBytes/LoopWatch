import { describeAttachments } from "@loopwatch/shared/prompt";
import type { ReactNode } from "react";
import { formatDuration } from "@/lib/format-duration.ts";
import { formatDateTime } from "@/lib/format-time.ts";
import { type EventRow, eventOf, eventsOf, type Row, type StepRow } from "../rows.ts";

/** Null when it should be known, but was not recorded. */
type Fact = [name: string, value: ReactNode | null];

const RESULTS = {
  completed: "Completed",
  error: "Failed",
  refused: "Refused",
  interrupted: "Interrupted",
};

const TRIGGERS = { auto: "Claude Code", manual: "you" };

const DECIDERS = { user: "you", policy: "a rule, mode or hook" };

export function EventFacts({ row, selectedId }: { row: Row; selectedId: string }) {
  const facts = [
    ...(row.kind === "step" ? stepFacts(row) : eventFacts(row)),
    ...idFacts(row, selectedId),
  ];
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
      {facts.map(([name, value]) => (
        <div key={name} className="col-span-2 grid grid-cols-subgrid">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="wrap-anywhere">
            {value ?? <span className="text-muted-foreground">Not recorded</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function stepFacts(step: StepRow): Fact[] {
  const { call, mayBeRunning } = step;
  const facts: Fact[] = [["Status", status(step)]];
  const mayHaveRun = call.result !== "refused" && !mayBeRunning;

  if (call.isCommand && mayHaveRun) {
    facts.push(["Exit status", eventOf(step, "command.failed")?.payload.exitCode ?? null]);
  }
  facts.push(["Requested", time(eventOf(step, "tool.call.started")?.occurredAt)]);
  if (!mayBeRunning) {
    const result = eventOf(step, "tool.call.completed") ?? eventOf(step, "tool.call.failed");
    facts.push(["Finished", time(result?.occurredAt)]);
  }
  if (mayHaveRun) facts.push(["Ran for", duration(call.durationMs)]);
  if (call.approvalWaitMs !== null) facts.push(["Waited for you", duration(call.approvalWaitMs)]);

  const approval = eventOf(step, "approval.granted") ?? eventOf(step, "approval.denied");
  if (approval) {
    const { decidedBy } = approval.payload;
    facts.push([
      approval.type === "approval.granted" ? "Approved by" : "Refused by",
      decidedBy && DECIDERS[decidedBy],
    ]);
  }
  if (call.isCommand) {
    facts.push(["Folder", eventOf(step, "command.started")?.payload.cwd ?? null]);
  }
  return facts;
}

function status({ call, mayBeRunning }: StepRow): string {
  if (call.result !== null) return RESULTS[call.result];
  return mayBeRunning ? "No result yet" : "No result recorded";
}

function eventFacts({ event }: EventRow): Fact[] {
  const facts: Fact[] = [
    ["Happened", time(event.occurredAt)],
    ["Received", time(event.receivedAt)],
  ];
  if (event.inferred) facts.push(["Source", "Inferred by LoopWatch"]);
  if (event.type === "prompt.submitted" && event.actor === "system") {
    facts.push(["Sent by", "Claude Code"]);
  }
  if (event.type === "message.relayed") {
    facts.push(["Written by", event.actor === "user" ? "you" : "another agent"]);
  }
  if (event.type === "prompt.submitted" && event.payload.attachments) {
    facts.push(["Attached", describeAttachments(event.payload)]);
  }
  if (event.type === "unmapped") facts.push(["Record type", event.payload.recordType]);
  if (event.type === "session.forked") {
    facts.push(["Forked from", event.payload.parentSessionId]);
  }
  if (event.type === "context.compacted") {
    const { trigger, tokensBefore, tokensAfter, durationMs } = event.payload;
    facts.push(
      ["Started by", trigger && TRIGGERS[trigger]],
      ["Tokens before", tokensBefore?.toLocaleString("en") ?? null],
      ["Tokens after", tokensAfter?.toLocaleString("en") ?? null],
      ["Took", duration(durationMs)],
    );
  }
  if (event.type === "model.changed") {
    facts.push(["From", event.payload.from], ["To", event.payload.to]);
  }
  if (event.type === "agent.notice") facts.push(["Level", event.payload.level]);
  return facts;
}

function idFacts(row: Row, selectedId: string): Fact[] {
  const event = eventsOf(row).find(({ id }) => id === selectedId);
  if (!event) return [];
  const facts: Fact[] = [["Event ID", id(event.id)]];
  if (event.callId !== null) facts.push(["Call ID", id(event.callId)]);
  facts.push(["Session ID", id(event.sessionId)]);
  if (event.subagent) {
    facts.push(["Subagent task", row.subagent?.task ?? null]);
    facts.push(["Subagent ID", id(event.subagent.id)]);
  }
  return facts;
}

function id(value: string): ReactNode {
  return <span className="font-mono text-xs/4.5">{value}</span>;
}

function time(at: string | null | undefined): ReactNode | null {
  return at ? <time dateTime={at}>{formatDateTime(Date.parse(at))}</time> : null;
}

function duration(ms: number | null): string | null {
  return ms === null ? null : formatDuration(ms);
}
