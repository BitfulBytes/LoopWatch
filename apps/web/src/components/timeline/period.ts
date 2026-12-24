import { formatDuration } from "@/lib/format-duration.ts";
import { formatDateTime, formatTime } from "@/lib/format-time.ts";

/** A stretch of time, in milliseconds since 1970. */
export interface Period {
  from: number;
  to: number;
}

/** What a drag or a key changes about a period: one of its ends, or both together. */
export type PeriodPart = "start" | "end" | "whole";

/** Shorter periods would show the same time for their start and end. */
const MIN_LENGTH_MS = 1000;

export function lengthOf({ from, to }: Period): number {
  return to - from;
}

/** Also true when they only touch, because most events are a single moment. */
export function overlaps(a: Period, b: Period): boolean {
  return a.from <= b.to && a.to >= b.from;
}

/** The part of a period that lies within another one that it overlaps. */
export function clip({ from, to }: Period, within: Period): Period {
  return { from: clamp(from, within.from, within.to), to: clamp(to, within.from, within.to) };
}

/** The period between two moments, in either order. */
export function periodBetween(a: number, b: number, session: Period): Period {
  const { from, to } = clip({ from: Math.min(a, b), to: Math.max(a, b) }, session);
  const end = Math.min(Math.max(to, from + minLength(session)), session.to);
  return { from: Math.min(from, end - minLength(session)), to: end };
}

/** Moves the period or one of its ends, as far as the session allows. */
export function changePeriod(
  { from, to }: Period,
  part: PeriodPart,
  byMs: number,
  session: Period,
): Period {
  switch (part) {
    case "start":
      return { from: clamp(from + byMs, session.from, to - minLength(session)), to };
    case "end":
      return { from, to: clamp(to + byMs, from + minLength(session), session.to) };
    case "whole": {
      const shift = clamp(byMs, session.from - from, session.to - to);
      return { from: from + shift, to: to + shift };
    }
  }
}

/** Its start, end and length, with the day when the session spans several. */
export function describePeriod(period: Period, session: Period): string {
  const time = timeFormat(session);
  return `${time(period.from)} – ${time(period.to)} (${formatDuration(lengthOf(period))})`;
}

export function timeFormat(session: Period): (at: number) => string {
  const day = (at: number) => new Date(at).toDateString();
  return day(session.from) === day(session.to) ? formatTime : formatDateTime;
}

function minLength(session: Period): number {
  return Math.min(MIN_LENGTH_MS, lengthOf(session));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
