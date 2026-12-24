import { cn } from "cn";
import { clip, lengthOf, overlaps, type Period } from "./period.ts";

interface PeriodBandProps {
  period: Period;
  /** The time that the element around it covers. */
  scale: Period;
  className: string;
}

/** Marks a period in the overview, over the full height of the element around it. */
export function PeriodBand({ period, scale, className }: PeriodBandProps) {
  if (!overlaps(period, scale)) return null;
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-y-0 min-w-0.5", className)}
      style={placeIn(clip(period, scale), scale)}
    />
  );
}

/** Where a period is on a scale, as CSS. */
export function placeIn(period: Period, scale: Period): { left: string; width: string } {
  const percent = (ms: number) => `${(ms / lengthOf(scale)) * 100}%`;
  return { left: percent(period.from - scale.from), width: percent(lengthOf(period)) };
}
