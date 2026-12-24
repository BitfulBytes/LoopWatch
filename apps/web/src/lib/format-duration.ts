const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Rounded down, such as "0.2s", "2m 58s", "1h 05m" or "3d 04h". */
export function formatDuration(ms: number): string {
  if (ms < MINUTE) return `${Math.floor(ms / 100) / 10}s`;
  if (ms < HOUR) return twoUnits(ms, [MINUTE, "m"], [SECOND, "s"]);
  if (ms < DAY) return twoUnits(ms, [HOUR, "h"], [MINUTE, "m"]);
  return twoUnits(ms, [DAY, "d"], [HOUR, "h"]);
}

type Unit = [ms: number, name: string];

function twoUnits(ms: number, [large, largeName]: Unit, [small, smallName]: Unit): string {
  const rest = Math.floor((ms % large) / small);
  return `${Math.floor(ms / large)}${largeName} ${String(rest).padStart(2, "0")}${smallName}`;
}
