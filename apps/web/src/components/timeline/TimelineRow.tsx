import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { type ReactNode, useId } from "react";
import { Link } from "wouter";
import { formatDuration } from "@/lib/format-duration.ts";
import { formatTime } from "@/lib/format-time.ts";
import { eventLink } from "@/routes.ts";
import { useIsSelected } from "@/use-selected-event.ts";
import { type Activity, activityOf } from "./activity.ts";
import { LongText } from "./LongText.tsx";
import { OutputExcerpt } from "./OutputExcerpt.tsx";
import { rowType } from "./row-type.ts";
import { eventsOf, type Row } from "./rows.ts";
import { useHighlight } from "./use-highlight.ts";

const LINES = 6;
/** More, because prompts are what people look for. */
const PROMPT_LINES = 12;

interface TimelineRowProps {
  row: Row;
  icon: LucideIcon;
  type: string;
  /** `gap` is for what could not be captured or understood. */
  tone?: "prompt" | "failed" | "gap";
  /** What happened. It gets the full width when nothing is shown next to it. */
  children: ReactNode;
  /** Shown below what happened, also when that is shortened. */
  note?: ReactNode;
  /** A short status, such as `Exit 1`. */
  flag?: string | null;
  details?: ReactNode;
  /** What a program returned. It keeps its start and end when it is shortened. */
  output?: string | null;
  /** The bar is drawn relative to the longest step in the timeline. */
  timing?: { waitedMs: number; ranMs: number; longestMs: number } | null;
}

/**
 * The frame that every renderer fills in: time, type, what happened, status and duration. In a narrow
 * container it leaves out the type's name and the bar, and then the time too, with the status below.
 */
export function TimelineRow({
  row,
  icon: Icon,
  type,
  tone,
  children,
  note,
  flag,
  details,
  output,
  timing,
}: TimelineRowProps) {
  const failed = tone === "failed";
  const activity = activityOf(rowType(row));
  const selected = useIsSelected(eventsOf(row));
  const { isHighlighted, handlers } = useHighlight(row.id);
  const contentId = useId();
  const hasStatus = Boolean(flag) || Boolean(details) || Boolean(output);

  return (
    <li
      id={row.id}
      {...handlers}
      className={cn(
        "relative grid scroll-my-2 grid-cols-[54px_92px_minmax(200px,5fr)_minmax(280px,9fr)_120px_56px] gap-x-4 px-5 outline-2 @max-[58rem]:grid-cols-[54px_15px_minmax(0,5fr)_minmax(0,7fr)_56px] @max-[40rem]:grid-cols-[15px_minmax(0,1fr)_auto] outline-transparent -outline-offset-2 transition-[background-color,box-shadow,outline-color] *:py-1.5 hover:bg-accent",
        tone === "prompt" && "bg-muted font-semibold",
        failed && "bg-failed-muted",
        tone === "gap" &&
          "bg-[repeating-linear-gradient(135deg,var(--color-muted)_0_6px,transparent_6px_12px)]",
        isHighlighted && "inset-shadow-[3px_0] inset-shadow-primary bg-accent",
        // High contrast mode shows transparent outlines.
        selected ? "outline-ring" : "forced-colors:outline-none",
      )}
    >
      <span className="font-normal text-muted-foreground text-xs/4.5 tabular-nums @max-[40rem]:hidden">
        {row.at !== null && (
          <time dateTime={new Date(row.at).toISOString()}>{formatTime(row.at)}</time>
        )}
      </span>
      <span className="flex items-start gap-2 font-normal text-muted-foreground">
        <Icon
          aria-hidden="true"
          className={cn("mt-px size-3.75 flex-none", failed ? "text-destructive" : activity.icon)}
        />
        {/* Covers the whole row, so that a click anywhere selects it. */}
        <Link
          href={eventLink(row.id)}
          aria-describedby={contentId}
          aria-current={selected || undefined}
          className="after:absolute after:inset-0 @max-[58rem]:sr-only focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring focus-visible:after:-outline-offset-2"
        >
          {type}
        </Link>
      </span>
      <div
        id={contentId}
        className={cn(
          "wrap-anywhere min-w-0 whitespace-pre-wrap",
          !hasStatus && "col-span-2 @max-[40rem]:col-span-1",
        )}
      >
        {row.subagent && (
          <div className="line-clamp-2 font-normal text-muted-foreground">
            {row.subagent.task === null ? "Subagent" : `Subagent: ${row.subagent.task}`}
          </div>
        )}
        <LongText lines={tone === "prompt" ? PROMPT_LINES : LINES}>{children}</LongText>
        {note}
      </div>
      {hasStatus && (
        <div className="flex min-w-0 gap-3.5 @max-[40rem]:col-[2/-1] @max-[40rem]:row-start-2 @max-[40rem]:pt-0!">
          {flag && (
            <span className={cn("flex-none font-semibold", failed && "text-failed-text")}>
              {flag}
            </span>
          )}
          <div className="wrap-anywhere min-w-0 whitespace-pre-line text-muted-foreground">
            {details && <LongText lines={LINES}>{details}</LongText>}
            {output && <OutputExcerpt text={output} />}
          </div>
        </div>
      )}
      <Timing timing={timing ?? null} failed={failed} activity={activity} />
    </li>
  );
}

interface TimingProps {
  timing: TimelineRowProps["timing"];
  failed: boolean;
  activity: Activity;
}

function Timing({ timing, failed, activity }: TimingProps) {
  if (!timing) return null;
  const { waitedMs, ranMs, longestMs } = timing;
  const width = (ms: number) => `${longestMs === 0 ? 0 : (ms / longestMs) * 100}%`;

  return (
    <>
      <span aria-hidden="true" className="flex justify-end @max-[58rem]:hidden">
        <span className="mt-1.25 h-2 bg-waited" style={{ width: width(waitedMs) }} />
        <span
          className={cn("mt-1.25 h-2 min-w-0.75", failed ? "bg-failed" : activity.fill)}
          style={{ width: width(ranMs) }}
        />
      </span>
      <span className="whitespace-nowrap text-right tabular-nums">
        {formatDuration(waitedMs + ranMs)}
      </span>
    </>
  );
}
