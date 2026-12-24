/**
 * The places of the first and last row that the list shows now, or null when it has none. It only measures
 * a few rows, because a session can have thousands.
 */
export function visibleRows(scroller: HTMLElement): { first: number; last: number } | null {
  const rows = scroller.querySelector("ol")?.children;
  if (!rows || rows.length === 0) return null;
  const { top, bottom } = scroller.getBoundingClientRect();
  const end = rows.length - 1;
  const first = findPlace(rows, (row) => row.bottom > top);
  const afterLast = findPlace(rows, (row) => row.top >= bottom);
  return { first: Math.min(first, end), last: Math.max(Math.min(afterLast - 1, end), 0) };
}

/** Place of the first row for which it is true. It has to stay true for all rows below that one. */
function findPlace(rows: HTMLCollection, isTrue: (row: DOMRect) => boolean): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const row = rows[middle];
    if (row && isTrue(row.getBoundingClientRect())) high = middle;
    else low = middle + 1;
  }
  return low;
}
