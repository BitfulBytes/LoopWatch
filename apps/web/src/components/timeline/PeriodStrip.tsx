import { cn } from "cn";
import { type KeyboardEvent, type Ref, useMemo, useRef } from "react";
import { PeriodBand, placeIn } from "./PeriodBand.tsx";
import {
  changePeriod,
  describePeriod,
  lengthOf,
  type Period,
  type PeriodPart,
  timeFormat,
} from "./period.ts";
import type { Row } from "./rows.ts";
import type { Segment } from "./summary.ts";
import type { PeriodDrag } from "./use-period-drag.ts";

/** How far keys move an end, as a share of the selected period. So it gets finer as that gets shorter. */
const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -0.01,
  ArrowDown: -0.01,
  ArrowRight: 0.01,
  ArrowUp: 0.01,
  PageDown: -0.1,
  PageUp: 0.1,
  Home: Number.NEGATIVE_INFINITY,
  End: Number.POSITIVE_INFINITY,
};
/** The least that a key moves an end. */
const MIN_KEY_STEP_MS = 1000;

const HANDLE = "absolute inset-y-0 w-2 cursor-ew-resize rounded-sm bg-primary outline-offset-1";

interface PeriodStripProps {
  session: Period;
  selection: Period | null;
  /** Of these it marks failures and waits, to find the way in the whole session. */
  segments: readonly Segment[];
  /** What the filter leaves. The marks of other rows are hidden. */
  matching: readonly Row[];
  /** Keeps hidden marks in the page, so that they can fade. */
  fades: boolean;
  drag: PeriodDrag;
  /** The handle that is always there. */
  startHandle: Ref<HTMLDivElement>;
}

/** The whole session as one line, with the selected period on it. It can be moved and resized. */
export function PeriodStrip({
  session,
  selection,
  segments,
  matching,
  fades,
  drag,
  startHandle,
}: PeriodStripProps) {
  const track = useRef<HTMLDivElement>(null);
  const period = drag.draft ?? selection ?? session;
  const { left, width } = placeIn(period, session);
  const time = timeFormat(session);
  const marks = useMemo(() => {
    const rows = new Set(matching);
    return segments
      .filter(({ row, kind }) => kind !== "activity" && (fades || rows.has(row)))
      .map((mark) => (
        <PeriodBand
          key={`${mark.row.id} ${mark.kind}`}
          period={mark}
          scale={session}
          className={cn(
            "inset-y-1 transition-opacity",
            mark.kind === "failed" ? "z-1 bg-failed" : "bg-waited",
            !rows.has(mark.row) && "opacity-0",
          )}
        />
      ));
  }, [segments, matching, fades, session]);

  const slider = (part: PeriodPart, name: string, value: number, text: string) => ({
    role: "slider",
    tabIndex: 0,
    "data-part": part,
    "aria-label": name,
    "aria-valuemin": session.from,
    "aria-valuemax": session.to,
    "aria-valuenow": value,
    "aria-valuetext": text,
    onKeyDown(event: KeyboardEvent) {
      const share = KEY_STEPS[event.key];
      if (share === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const step = Math.sign(share) * Math.max(Math.abs(share) * lengthOf(period), MIN_KEY_STEP_MS);
      drag.setDraft(changePeriod(period, part, step, session));
    },
    onKeyUp: drag.commit,
    onBlur: drag.commit,
  });

  return (
    <div
      ref={track}
      className="relative h-3.5 cursor-crosshair touch-pan-y select-none rounded-sm bg-muted"
      {...drag.handlers(track, session)}
    >
      {marks}
      <div
        className={cn(
          "absolute inset-y-0 z-2 min-w-0.5 border-primary border-y",
          selection && "cursor-grab bg-primary/15 active:cursor-grabbing",
        )}
        style={{ left, width }}
        // The whole session has nowhere to move to.
        {...(selection &&
          slider("whole", "Selected period", period.from, describePeriod(period, session)))}
      />
      {/* Beside the period, so that a short one can still be grabbed. */}
      <div
        ref={startHandle}
        className={cn(HANDLE, "z-3 -translate-x-full")}
        style={{ left }}
        {...slider("start", "Start of the period", period.from, time(period.from))}
      />
      <div
        className={cn(HANDLE, "z-3")}
        style={{ left: `calc(${left} + ${width})` }}
        {...slider("end", "End of the period", period.to, time(period.to))}
      />
    </div>
  );
}
