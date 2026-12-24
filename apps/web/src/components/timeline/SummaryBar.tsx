import { formatDuration } from "@/lib/format-duration.ts";
import { RunOverview } from "./RunOverview.tsx";
import type { Row, SessionEvent } from "./rows.ts";
import type { TimelineSummary } from "./summary.ts";

const AGENT_NAMES: Record<string, string> = { "claude-code": "Claude Code" };

interface SummaryBarProps {
  summary: TimelineSummary;
  /** The latest event, which says what the agent and branch are now. */
  latest: SessionEvent;
  /** The rows that the filter leaves. Only the overview follows it. */
  shown: readonly Row[];
}

/** What the timeline adds up to. It stays in view while the timeline scrolls. */
export function SummaryBar({ summary, latest, shown }: SummaryBarProps) {
  const { source, repository } = latest;
  const agent = AGENT_NAMES[source.name] ?? source.name;

  return (
    <section
      aria-label="Summary"
      className="flex flex-none flex-col gap-2.5 border-b px-5 pt-3 pb-2"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        {facts(summary).map((fact) => (
          <span key={fact}>{fact}</span>
        ))}
        <span className="ml-auto text-muted-foreground">
          {repository.branch === null ? agent : `${agent} on ${repository.branch}`}
        </span>
      </div>
      {summary.period && (
        <RunOverview period={summary.period} segments={summary.segments} shown={shown} />
      )}
    </section>
  );
}

/** Leaves out what is not known, because that is not the same as zero. */
function facts(summary: TimelineSummary): string[] {
  const { steps, failedSteps, waitedMs, period, changedFiles, changedLines, tokens } = summary;
  const facts = [
    failedSteps === 0 ? plural(steps, "step") : `${failedSteps} of ${plural(steps, "step")} failed`,
  ];
  if (waitedMs !== null) facts.push(`Waited ${formatDuration(waitedMs)} for you`);
  if (period) facts.push(`Took ${formatDuration(period.to - period.from)}`);
  if (changedFiles > 0) {
    const lines = changedLines ? `, +${changedLines.added} −${changedLines.removed}` : "";
    facts.push(`${plural(changedFiles, "file")} changed${lines}`);
  }
  if (tokens) {
    facts.push(`${compact(tokens.used)} tokens, plus ${compact(tokens.readFromCache)} from cache`);
  }
  return facts;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function compact(count: number): string {
  return new Intl.NumberFormat("en", { notation: "compact" }).format(count).toLowerCase();
}
