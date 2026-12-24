import { type RefObject, useEffect, useState } from "react";
import { PeriodBand } from "./PeriodBand.tsx";
import type { Period } from "./period.ts";
import type { Row } from "./rows.ts";
import { visibleRows } from "./visible-rows.ts";

interface ListPositionProps {
  /** The element that scrolls the list. */
  list: RefObject<HTMLElement | null>;
  /** The rows in the list. */
  shown: readonly Row[];
  scale: Period;
}

/** Marks when the rows started that the list shows now. Only this renders again while it scrolls. */
export function ListPosition({ list, shown, scale }: ListPositionProps) {
  const [period, setPeriod] = useState<Period | null>(null);

  // Not a layout effect, because the list comes later in the page and is not there yet then.
  useEffect(() => {
    const scroller = list.current;
    if (!scroller) return;
    const measure = () => {
      const visible = visibleRows(scroller);
      const next = visible && startsOf(shown.slice(visible.first, visible.last + 1));
      setPeriod((current) =>
        current?.from === next?.from && current?.to === next?.to ? current : next,
      );
    };
    measure();
    scroller.addEventListener("scroll", measure, { passive: true });
    // Opening a long text or the details changes which rows fit.
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    const rows = scroller.querySelector("ol");
    if (rows) observer.observe(rows);
    return () => {
      scroller.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [list, shown]);

  return (
    period && (
      <PeriodBand
        period={period}
        scale={scale}
        className="border-primary/40 border-x bg-primary/8"
      />
    )
  );
}

/** From the first start to the last. The rows are in time order. */
function startsOf(rows: readonly Row[]): Period | null {
  const times = rows.flatMap(({ at }) => at ?? []);
  const from = times[0];
  const to = times.at(-1);
  return from === undefined || to === undefined ? null : { from, to };
}
