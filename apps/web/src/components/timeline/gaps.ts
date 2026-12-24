import { type RowType, rowType } from "./row-type.ts";
import type { EventOf, Row } from "./rows.ts";

/** Rows of these types stand for something that LoopWatch could not capture or understand. */
export const GAP_TYPES: readonly RowType[] = ["Collector", "Unmapped"];

export type GapKind = EventOf<"collector.warning">["payload"]["code"] | "unmapped";

/** How often each kind of gap occurs. Kinds that do not occur are left out. */
export type Gaps = ReadonlyMap<GapKind, number>;

/**
 * What a fork repeats counts too, because the timeline shows it. One transcript line can fail in several
 * ways, and counts once for each kind.
 */
export function findGaps(rows: readonly Row[]): Gaps {
  const sources = new Map<GapKind, Set<string>>();
  for (const row of rows) {
    if (row.kind === "step" || !GAP_TYPES.includes(rowType(row))) continue;
    const { event } = row;
    const kind = event.type === "collector.warning" ? event.payload.code : "unmapped";
    const source = event.raw ? `${event.raw.file}@${event.raw.offset}` : event.id;
    sources.set(kind, (sources.get(kind) ?? new Set()).add(source));
  }
  return new Map([...sources].map(([kind, found]) => [kind, found.size]));
}
