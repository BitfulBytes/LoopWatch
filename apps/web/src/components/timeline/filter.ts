import { hasFailed, ROW_TYPES, type RowType, rowType } from "./row-type.ts";
import type { Row } from "./rows.ts";

export interface TimelineFilter {
  /** Empty shows every type. */
  types: readonly RowType[];
  failuresOnly: boolean;
}

export const NO_FILTER: TimelineFilter = { types: [], failuresOnly: false };

export interface FilteredRows {
  shown: Row[];
  /** How many rows each choice shows, given the rest of the filter. */
  counts: { all: number; failures: number; types: { type: RowType; count: number }[] };
}

export function filterRows(rows: readonly Row[], filter: TimelineFilter): FilteredRows {
  const { types, failuresOnly } = filter;
  const ofTypes = rows.filter((row) => types.length === 0 || types.includes(rowType(row)));
  const candidates = failuresOnly ? rows.filter(hasFailed) : rows;
  const inSession = new Set(rows.map(rowType));

  return {
    shown: failuresOnly ? ofTypes.filter(hasFailed) : ofTypes,
    counts: {
      all: candidates.length,
      failures: ofTypes.filter(hasFailed).length,
      // A selected type stays listed, so that it can always be turned off.
      types: ROW_TYPES.filter((type) => inSession.has(type) || types.includes(type)).map(
        (type) => ({ type, count: candidates.filter((row) => rowType(row) === type).length }),
      ),
    },
  };
}
