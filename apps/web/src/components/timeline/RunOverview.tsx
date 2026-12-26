import { cn } from "cn";
import { X } from "lucide-react";
import {
  memo,
  type ReactNode,
  type Ref,
  type RefObject,
  type SyntheticEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip.tsx";
import { formatTime, timeTicks } from "@/lib/format-time.ts";
import { useDrawnCount } from "@/lib/use-drawn-count.ts";
import { ACTIVITIES, type Activity, activityOf } from "./activity.ts";
import { EventLink } from "./EventLink.tsx";
import type { FilteredRows } from "./filter.ts";
import { ListPosition } from "./ListPosition.tsx";
import { PeriodBand, placeIn } from "./PeriodBand.tsx";
import { PeriodStrip } from "./PeriodStrip.tsx";
import { clip, lengthOf, overlaps, type Period } from "./period.ts";
import { rowType } from "./row-type.ts";
import type { Row } from "./rows.ts";
import { describeSegment } from "./segment-text.ts";
import type { Segment } from "./summary.ts";
import { useHighlight } from "./use-highlight.ts";
import type { PeriodDrag } from "./use-period-drag.ts";

interface RunOverviewProps {
  /** The whole session. */
  session: Period;
  segments: Segment[];
  filtered: FilteredRows;
  selection: Period | null;
  drag: PeriodDrag;
  startHandle: Ref<HTMLDivElement>;
  /** The element that scrolls the timeline. */
  list: RefObject<HTMLElement | null>;
}

/** Keeps a very short segment visible and easy to click. A failure needs room for its cross. */
const MIN_WIDTH_PX = { activity: 5, waited: 5, failed: 10 };
/** With more segments than this, those that the filter hides go at once. Fading them all is slow. */
const MOST_FADING = 500;
/** Narrower segments have no room for a label. */
const MIN_LABELLED_SHARE = 0.12;

/**
 * The session as a line, and below it a lane for each kind of activity. The lanes zoom in on the selected
 * period, and dragging over them selects one.
 */
export function RunOverview({
  session,
  segments,
  filtered,
  selection,
  drag,
  startHandle,
  list,
}: RunOverviewProps) {
  const { matching, shown } = filtered;
  const track = useRef<HTMLDivElement>(null);
  if (session.to === session.from || segments.length === 0) return null;
  const scale = selection ?? session;

  return (
    <nav aria-label="Run overview" className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
      <span aria-hidden="true" className="text-[11px]/3.5 text-muted-foreground">
        Session
      </span>
      <PeriodStrip
        session={session}
        selection={selection}
        segments={segments}
        matching={matching}
        fades={segments.length <= MOST_FADING}
        drag={drag}
        startHandle={startHandle}
      />
      <div
        className="relative col-span-full grid cursor-crosshair touch-pan-y select-none grid-cols-subgrid gap-y-0.5"
        {...drag.handlers(track, scale)}
      >
        <div ref={track} className="absolute inset-0 col-start-2">
          <ListPosition list={list} shown={shown} scale={scale} />
          {drag.draft && <PeriodBand period={drag.draft} scale={scale} className="bg-primary/20" />}
        </div>
        <Lanes segments={segments} shown={shown} scale={scale} />
      </div>
    </nav>
  );
}

interface LanesProps {
  /** Of the whole session, so that the lanes stay the same whatever is selected. */
  segments: Segment[];
  /** Only these have a row to go to. The segments of others are hidden. */
  shown: readonly Row[];
  /** The time that the lanes cover. */
  scale: Period;
}

/** Each segment links to its row. They are not drawn again while something is dragged. */
const Lanes = memo(function Lanes({ segments, shown, scale }: LanesProps) {
  const lanes = useMemo(() => toLanes(segments), [segments]);
  const shownRows = useMemo(() => new Set(shown), [shown]);
  const fades = segments.length <= MOST_FADING;
  // Before counting what is drawn, so that a late period does not wait for all that comes before it.
  const visible = useMemo(
    () =>
      lanes.map(({ activity, segments }) => ({
        activity,
        segments: segments.filter(
          (segment) => (fades || shownRows.has(segment.row)) && overlaps(segment, scale),
        ),
      })),
    [lanes, shownRows, fades, scale],
  );
  const longest = Math.max(...visible.map(({ segments }) => segments.length));
  const drawn = useDrawnCount(visible, longest);

  return (
    <SegmentTooltip>
      {visible.map(({ activity, segments }) => (
        <div key={activity.name} className="col-span-full grid grid-cols-subgrid">
          <span aria-hidden="true" className="text-[11px]/3.5 text-muted-foreground">
            {activity.name}
          </span>
          <ul aria-label={activity.name} className="relative isolate h-3.5">
            <li aria-hidden="true" className="absolute inset-x-0 top-1.5 h-px bg-track" />
            {segments.slice(0, drawn).map((segment) => {
              const isHidden = !shownRows.has(segment.row);
              return (
                <li
                  key={`${segment.row.id} ${segment.kind === "waited"}`}
                  inert={isHidden}
                  aria-hidden={isHidden}
                >
                  <SegmentLink
                    segment={segment}
                    activity={activity}
                    scale={scale}
                    isHidden={isHidden}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <div
        aria-hidden="true"
        className="relative col-start-2 mt-0.5 h-4 text-[11px]/4 text-muted-foreground tabular-nums"
      >
        {timeTicks(scale).map(({ label, place }) => (
          // Not all of them fit in a narrow window.
          <span
            key={place}
            className="absolute max-md:even:hidden"
            style={{ left: `${place * 100}%` }}
          >
            {label}
          </span>
        ))}
      </div>
    </SegmentTooltip>
  );
});

/**
 * One tooltip for all segments, with the label of the one that the pointer or focus is on. A trigger per
 * segment listens to the window, which is slow with thousands.
 */
function SegmentTooltip({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  /** Stays after closing, so that the tooltip keeps its text while it fades. */
  const [segment, setSegment] = useState<Element | null>(null);
  const show = ({ target }: SyntheticEvent) => {
    const link = target instanceof Element ? target.closest("a") : null;
    setIsOpen(link !== null);
    if (link) setSegment(link);
  };
  const hide = () => setIsOpen(false);
  const handlers = {
    onMouseOver: show,
    onMouseLeave: hide,
    onFocus: show,
    onBlur: hide,
    onPointerDown: hide,
  };

  return (
    <div className="contents" {...handlers}>
      {children}
      <Tooltip open={isOpen} onOpenChange={setIsOpen}>
        <TooltipContent anchor={segment} className="pointer-events-none wrap-anywhere">
          {segment?.getAttribute("aria-label")}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

interface SegmentLinkProps {
  segment: Segment;
  activity: Activity;
  scale: Period;
  isHidden: boolean;
}

/** Failures and waits are taller than the rest, and a cross and stripes tell them apart. */
const SegmentLink = memo(function SegmentLink({
  segment,
  activity,
  scale,
  isHidden,
}: SegmentLinkProps) {
  const { row, kind } = segment;
  const { isHighlighted, handlers } = useHighlight(row.id);
  const visible = clip(segment, scale);
  const { left, width } = placeIn(visible, scale);
  const description = describeSegment(segment);

  return (
    <EventLink
      eventId={row.id}
      aria-label={`${formatTime(segment.from)} ${description}`}
      {...handlers}
      className={cn(
        "absolute flex items-center overflow-hidden rounded-[2px] font-medium text-[11px]/3.5 text-on-signal ring-1 ring-background transition-[opacity,box-shadow]",
        kind === "activity" && `top-0.75 h-2 ${activity.fill}`,
        // Calls run in parallel, so segments can overlap. Failures and waits go on top.
        kind === "waited" && "z-1 h-3.5 bg-waited-stripes",
        kind === "failed" && "z-2 h-3.5 bg-failed",
        isHighlighted && "z-3 ring-2 ring-foreground",
        isHidden && "opacity-0",
      )}
      style={{
        left: `min(${left}, 100% - ${MIN_WIDTH_PX[kind]}px)`,
        minWidth: MIN_WIDTH_PX[kind],
        width,
      }}
    >
      {kind === "failed" && <X aria-hidden="true" className="size-2.5 flex-none stroke-3" />}
      {kind !== "activity" && lengthOf(visible) / lengthOf(scale) > MIN_LABELLED_SHARE && (
        <span className="truncate px-1">{description}</span>
      )}
    </EventLink>
  );
});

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
