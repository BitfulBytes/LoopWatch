import { describeInput } from "@loopwatch/shared/tool-input";
import { cn } from "cn";
import { Link } from "wouter";
import { formatDuration } from "@/lib/format-duration.ts";
import { formatTime, timeTicks } from "@/lib/format-time.ts";
import { eventHash } from "@/routes.ts";
import { eventOf, type Row } from "./rows.ts";
import type { Segment } from "./summary.ts";

interface RunOverviewProps {
  period: { from: number; to: number };
  segments: Segment[];
  /** Only these have a row to go to. */
  shown: readonly Row[];
}

/** Keeps a very short segment visible and easy to click. */
const MIN_WIDTH_PX = 5;
/** Narrower segments have no room for a label. */
const MIN_LABELLED_SHARE = 0.12;

/** The whole session on one line. Each segment links to its row. */
export function RunOverview({ period, segments, shown }: RunOverviewProps) {
  const length = period.to - period.from;
  if (length === 0 || segments.length === 0) return null;
  const percent = (ms: number) => `${(ms / length) * 100}%`;
  // Calls run in parallel, so segments can overlap. Failures and waits go on top.
  const shownRows = new Set(shown);
  const visible = segments.filter(({ row }) => shownRows.has(row));
  const drawn = [
    ...visible.filter(({ kind }) => kind === "step"),
    ...visible.filter(({ kind }) => kind !== "step"),
  ];

  return (
    <nav aria-label="Run overview">
      <div className="relative h-5.5">
        <span aria-hidden="true" className="absolute inset-x-0 top-2.5 h-px bg-track" />
        {drawn.map((segment) => {
          const { row, kind, from, to } = segment;
          const label = describe(segment);
          return (
            <Link
              key={`${row.id} ${kind === "waited"}`}
              href={eventHash(row.id)}
              aria-label={`${formatTime(from)} ${label}`}
              title={`${formatTime(from)} ${label}`}
              className={cn(
                "absolute truncate rounded-[2px] font-medium text-foreground text-xs/5.5",
                kind === "step" && "top-1.75 h-2 bg-step",
                kind === "waited" && "top-0 h-5.5 bg-waited",
                kind === "failed" && "top-0 h-5.5 bg-failed",
              )}
              style={{
                left: `min(${percent(from - period.from)}, 100% - ${MIN_WIDTH_PX}px)`,
                minWidth: MIN_WIDTH_PX,
                width: percent(to - from),
              }}
            >
              {kind !== "step" && (to - from) / length > MIN_LABELLED_SHARE && (
                <span className="px-2">{label}</span>
              )}
            </Link>
          );
        })}
      </div>
      <div
        aria-hidden="true"
        className="relative mt-1 h-4 text-[11px]/4 text-muted-foreground tabular-nums"
      >
        {timeTicks(period).map(({ label, place }) => (
          <span key={place} className="absolute" style={{ left: `${place * 100}%` }}>
            {label}
          </span>
        ))}
      </div>
    </nav>
  );
}

function describe({ row, kind }: Segment): string {
  const { call } = row;
  if (kind === "waited") return `Waited for you ${formatDuration(call.approvalWaitMs ?? 0)}`;
  const started = eventOf(row, "tool.call.started");
  const input = started && describeInput(started.payload.input, started.repository.path);
  const name = call.command ?? [call.tool ?? "Unknown tool", input].filter(Boolean).join(" ");
  const duration = call.durationMs === null ? "" : ` ${formatDuration(call.durationMs)}`;
  return `${name}${duration}${kind === "failed" ? ", failed" : ""}`;
}
