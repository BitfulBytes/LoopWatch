/** Longer than most commands and replies take, so a working session rarely looks idle. */
const DEFAULT_MINUTES = "10";

/** How long a session must be quiet before it is idle, in milliseconds. */
export function readIdleAfterMs(minutes: string = DEFAULT_MINUTES): number {
  const value = Number(minutes);
  if (!(value > 0)) throw new Error("LOOPWATCH_IDLE_MINUTES must be a number above 0");
  return value * 60_000;
}
