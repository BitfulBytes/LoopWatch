// Made once, because making one takes far longer than using it, and a session can have thousands of times.
const TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** The user's local time, such as `14:08:03`. */
export function formatTime(at: number): string {
  return TIME.format(at);
}

/** With the day, for a session that spans several. */
export function formatDateTime(at: number): string {
  return new Date(at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "medium" });
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TICK_STEPS = [
  ...[1, 2, 5, 10, 15, 30].map((n) => n * SECOND),
  ...[1, 2, 5, 10, 15, 30].map((n) => n * MINUTE),
  ...[1, 2, 3, 6, 12].map((n) => n * HOUR),
];
const MAX_TICKS = 10;
/** Closer to either end than this, a label would overlap the first one or stick out. */
const MARGIN = 0.07;

export interface Tick {
  label: string;
  /** From 0 at the start to 1 at the end. */
  place: number;
}

/** Labels for a time axis: its start, and then round times. */
export function timeTicks({ from, to }: { from: number; to: number }): Tick[] {
  const length = to - from;
  const step =
    TICK_STEPS.find((candidate) => length / candidate <= MAX_TICKS) ??
    Math.ceil(length / MAX_TICKS / DAY) * DAY;
  // Round in local time, because some time zones differ from UTC by half an hour.
  const offset = new Date(from).getTimezoneOffset() * MINUTE;

  const ticks: Tick[] = [{ label: formatTime(from), place: 0 }];
  for (let at = Math.ceil((from - offset) / step) * step + offset; at < to; at += step) {
    const place = (at - from) / length;
    if (place < MARGIN || place > 1 - MARGIN) continue;
    ticks.push({ label: tickLabel(at, step), place });
  }
  return ticks;
}

function tickLabel(at: number, step: number): string {
  if (step >= DAY) return format(at, { day: "numeric", month: "short" });
  return step >= MINUTE ? format(at, { hour: "2-digit", minute: "2-digit" }) : formatTime(at);
}

function format(at: number, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-GB", options).format(at);
}
