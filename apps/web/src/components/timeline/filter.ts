import { hasFailed, ROW_TYPES, type RowType, rowType } from "./row-type.ts";
import type { Row } from "./rows.ts";

export interface TimelineFilter {
  /** Empty shows every type. */
  types: readonly RowType[];
  failuresOnly: boolean;
}

export const NO_FILTER: TimelineFilter = { types: [], failuresOnly: false };

export interface FilteredRows {
  /** What the filter leaves of the whole session. */
  matching: Row[];
  /** What is left of that in the selected period. */
  shown: Row[];
  /** How many rows each choice shows, given the rest of the filter and the selected period. */
  counts: { all: number; failures: number; types: { type: RowType; count: number }[] };
}

/** `inPeriod` are the rows of the selected period, or all rows. */
export function filterRows(
  rows: readonly Row[],
  inPeriod: ReadonlySet<Row>,
  filter: TimelineFilter,
): FilteredRows {
  const { types, failuresOnly } = filter;
  const isOfType = (row: Row) => types.length === 0 || types.includes(rowType(row));
  const matching = rows.filter((row) => isOfType(row) && (!failuresOnly || hasFailed(row)));
  const period = [...inPeriod];
  const candidates = failuresOnly ? period.filter(hasFailed) : period;
  const inSession = new Set(rows.map(rowType));

  return {
    matching,
    shown: matching.filter((row) => inPeriod.has(row)),
    counts: {
      all: candidates.length,
      failures: period.filter((row) => isOfType(row) && hasFailed(row)).length,
      // Also those that the period does not have, so that the buttons stay in place while it changes.
      // A selected type stays listed, so that it can always be turned off.
      types: ROW_TYPES.filter((type) => inSession.has(type) || types.includes(type)).map(
        (type) => ({ type, count: candidates.filter((row) => rowType(row) === type).length }),
      ),
    },
  };
}
