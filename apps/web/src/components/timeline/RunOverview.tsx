import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";
import { cn } from "cn";
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { formatTime, timeTicks } from "@/lib/format-time.ts";
import { eventHash } from "@/routes.ts";
import { ACTIVITIES, type Activity, activityOf } from "./activity.ts";
import { rowType } from "./row-type.ts";
import type { Row } from "./rows.ts";
import { describeSegment } from "./segment-text.ts";
import type { Segment } from "./summary.ts";

interface Period {
  from: number;
  to: number;
}

interface RunOverviewProps {
  period: Period;
  segments: Segment[];
  /** Only these have a row to go to. */
  shown: readonly Row[];
}

/** Keeps a very short segment visible and easy to click. A failure needs room for its cross. */
const MIN_WIDTH_PX = { activity: 5, waited: 5, failed: 10 };
/** Narrower segments have no room for a label. */
const MIN_LABELLED_SHARE = 0.12;

/** The whole session, with a lane for each kind of activity. Each segment links to its row. */
export function RunOverview({ period, segments, shown }: RunOverviewProps) {
  // One tooltip for all segments, because a session can have thousands.
  const [tooltip] = useState(() => TooltipPrimitive.createHandle<unknown>());
  const lanes = useMemo(() => toLanes(segments), [segments]);
  const shownRows = useMemo(() => new Set(shown), [shown]);
  if (period.to === period.from || segments.length === 0) return null;

  return (
    <nav aria-label="Run overview" className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
      {lanes.map(({ activity, segments }) => (
        <div key={activity.name} className="col-span-full grid grid-cols-subgrid">
          <span aria-hidden="true" className="text-[11px]/3.5 text-muted-foreground">
            {activity.name}
          </span>
          <ul aria-label={activity.name} className="relative isolate h-3.5">
            <li aria-hidden="true" className="absolute inset-x-0 top-1.5 h-px bg-track" />
            {segments
              .filter(({ row }) => shownRows.has(row))
              .map((segment) => (
                <li key={`${segment.row.id} ${segment.kind === "waited"}`}>
                  <SegmentLink
                    segment={segment}
                    activity={activity}
                    period={period}
                    tooltip={tooltip}
                  />
                </li>
              ))}
          </ul>
        </div>
      ))}
      <div
        aria-hidden="true"
        className="relative col-start-2 mt-0.5 h-4 text-[11px]/4 text-muted-foreground tabular-nums"
      >
        {timeTicks(period).map(({ label, place }) => (
          <span key={place} className="absolute" style={{ left: `${place * 100}%` }}>
            {label}
          </span>
        ))}
      </div>
      <Tooltip handle={tooltip}>
        {({ payload }) =>
          typeof payload === "string" && (
            <TooltipContent className="wrap-anywhere">{payload}</TooltipContent>
          )
        }
      </Tooltip>
    </nav>
  );
}

interface SegmentLinkProps {
  segment: Segment;
  activity: Activity;
  period: Period;
  tooltip: TooltipPrimitive.Handle<unknown>;
}

/** Failures and waits are taller than the rest, and a cross and stripes tell them apart. */
function SegmentLink({ segment, activity, period, tooltip }: SegmentLinkProps) {
  const { row, kind, from, to } = segment;
  const length = period.to - period.from;
  const percent = (ms: number) => `${(ms / length) * 100}%`;
  const description = describeSegment(segment);
  const label = `${formatTime(from)} ${description}`;

  return (
    <TooltipTrigger
      handle={tooltip}
      payload={label}
      delay={0}
      render={<Link href={eventHash(row.id)} />}
      aria-label={label}
      className={cn(
        "absolute flex items-center overflow-hidden rounded-[2px] font-medium text-[11px]/3.5 text-foreground ring-1 ring-background",
        kind === "activity" && `top-0.75 h-2 ${activity.fill}`,
        // Calls run in parallel, so segments can overlap. Failures and waits go on top.
        kind === "waited" && "z-1 h-3.5 bg-waited-stripes",
        kind === "failed" && "z-2 h-3.5 bg-failed",
      )}
      style={{
        left: `min(${percent(from - period.from)}, 100% - ${MIN_WIDTH_PX[kind]}px)`,
        minWidth: MIN_WIDTH_PX[kind],
        width: percent(to - from),
      }}
    >
      {kind === "failed" && <X aria-hidden="true" className="size-2.5 flex-none stroke-3" />}
      {kind !== "activity" && (to - from) / length > MIN_LABELLED_SHARE && (
        <span className="truncate px-1">{description}</span>
      )}
    </TooltipTrigger>
  );
}

/**
 * Only the activities that occur in the session. In time order, and a longer segment before a shorter one,
 * so that no segment covers all of a later or shorter one.
 */
function toLanes(segments: readonly Segment[]): { activity: Activity; segments: Segment[] }[] {
  const byActivity = Map.groupBy(segments, ({ row }) => activityOf(rowType(row)));
  return ACTIVITIES.flatMap((activity) => {
    const own = byActivity.get(activity);
    if (own === undefined) return [];
    return [{ activity, segments: own.toSorted((a, b) => a.from - b.from || b.to - a.to) }];
  });
}
