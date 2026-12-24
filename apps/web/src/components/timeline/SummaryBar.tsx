import { describeChanges } from "@loopwatch/shared/file-changes";
import { plural } from "@loopwatch/shared/plural";
import { type RefObject, useEffect, useEffectEvent, useRef } from "react";
import { Button } from "@/components/ui/button.tsx";
import { formatCount } from "@/lib/format-count.ts";
import { formatDuration } from "@/lib/format-duration.ts";
import type { FilteredRows } from "./filter.ts";
import { describePeriod, type Period } from "./period.ts";
import { RunOverview } from "./RunOverview.tsx";
import type { SessionEvent } from "./rows.ts";
import type { TimelineSummary } from "./summary.ts";
import { usePeriodDrag } from "./use-period-drag.ts";

const AGENT_NAMES: Record<string, string> = { "claude-code": "Claude Code" };
/** Nothing can be selected when no event says when it happened. */
const NO_PERIOD: Period = { from: 0, to: 0 };

interface SummaryBarProps {
  /** Of the whole session. */
  session: TimelineSummary;
  /** Of the selected period, or of the whole session. */
  summary: TimelineSummary;
  /** The latest event, which says what the agent and branch are now. */
  latest: SessionEvent;
  /** What the filter leaves. Only the overview follows it. */
  filtered: FilteredRows;
  selection: Period | null;
  /** Null goes back to the whole session. */
  onSelect: (selection: Period | null) => void;
  /** The element that scrolls the timeline. */
  list: RefObject<HTMLElement | null>;
}

/** What the timeline adds up to. It stays in view while the timeline scrolls. */
export function SummaryBar({
  session,
  summary,
  latest,
  filtered,
  selection,
  onSelect,
  list,
}: SummaryBarProps) {
  const { source, repository } = latest;
  const agent = AGENT_NAMES[source.name] ?? source.name;
  const whole = session.period ?? NO_PERIOD;
  const section = useRef<HTMLElement>(null);
  const startHandle = useRef<HTMLDivElement>(null);
  const drag = usePeriodDrag(whole, selection, select);
  const selected = drag.draft ?? selection;

  function select(period: Period) {
    const isWhole = period.from <= whole.from && period.to >= whole.to;
    onSelect(isWhole ? null : period);
  }

  function clear() {
    // What has the focus can disappear with the selection.
    if (section.current?.contains(document.activeElement)) startHandle.current?.focus();
    onSelect(null);
  }

  const onEscape = useEffectEvent(() => (drag.draft ? drag.cancel() : clear()));
  const canEscape = selected !== null;
  useEffect(() => {
    if (!canEscape) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onEscape();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [canEscape]);

  return (
    <section
      ref={section}
      aria-label="Summary"
      className="flex flex-none flex-col gap-2.5 border-b px-5 pt-3 pb-2"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        {facts(summary, selected === null).map((fact) => (
          <span key={fact}>{fact}</span>
        ))}
        {selected && (
          <span className="flex items-center gap-2 font-semibold text-primary tabular-nums">
            {describePeriod(selected, whole)}
            {selection && (
              // No taller than the text, so that nothing moves when it appears.
              <Button variant="outline" size="xs" className="-my-1" onClick={clear}>
                Show whole session
              </Button>
            )}
          </span>
        )}
        <span className="ml-auto text-muted-foreground">
          {repository.branch === null ? agent : `${agent} on ${repository.branch}`}
        </span>
      </div>
      {session.period && (
        <RunOverview
          session={session.period}
          segments={session.segments}
          filtered={filtered}
          selection={selection}
          drag={drag}
          startHandle={startHandle}
          list={list}
        />
      )}
    </section>
  );
}

/** Leaves out what is not known, because that is not the same as zero. */
function facts(summary: TimelineSummary, withLength: boolean): string[] {
  const { steps, failedSteps, waitedMs, period, changes, tokens } = summary;
  const facts = [
    failedSteps === 0 ? plural(steps, "step") : `${failedSteps} of ${plural(steps, "step")} failed`,
  ];
  if (waitedMs !== null) facts.push(`Waited ${formatDuration(waitedMs)} for you`);
  if (withLength && period) facts.push(`Took ${formatDuration(period.to - period.from)}`);
  if (changes.files > 0) facts.push(describeChanges(changes));
  if (tokens) {
    facts.push(
      `${formatCount(tokens.used)} tokens, plus ${formatCount(tokens.readFromCache)} from cache`,
    );
  }
  return facts;
}
