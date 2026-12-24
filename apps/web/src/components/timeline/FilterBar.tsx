import { cn } from "cn";
import { Toggle } from "@/components/ui/toggle.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { activityOf } from "./activity.ts";
import type { FilteredRows, TimelineFilter } from "./filter.ts";
import { ROW_TYPES } from "./row-type.ts";

interface FilterBarProps {
  filter: TimelineFilter;
  counts: FilteredRows["counts"];
  onChange: (filter: TimelineFilter) => void;
}

// The theme's muted grey is too faint to tell what is on.
const PRESSED = "font-normal aria-pressed:border-primary aria-pressed:text-primary";

/** Chooses which rows the timeline shows. */
export function FilterBar({ filter, counts, onChange }: FilterBarProps) {
  const { types, failuresOnly } = filter;

  return (
    <section
      aria-label="Filter"
      className="flex flex-none flex-wrap items-center gap-1.5 border-b px-5 py-2"
    >
      <Toggle
        variant="outline"
        size="sm"
        className={PRESSED}
        pressed={types.length === 0}
        onPressedChange={() => onChange({ ...filter, types: [] })}
      >
        All <Count>{counts.all}</Count>
      </Toggle>
      <ToggleGroup
        multiple
        aria-label="Event types"
        variant="outline"
        size="sm"
        spacing={1.5}
        className="flex-wrap"
        value={types}
        onValueChange={(values) =>
          onChange({ ...filter, types: ROW_TYPES.filter((type) => values.includes(type)) })
        }
      >
        {counts.types.map(({ type, count }) => (
          <ToggleGroupItem key={type} value={type} className={PRESSED}>
            <span
              aria-hidden="true"
              className={cn("size-2 rounded-[2px]", activityOf(type).fill)}
            />
            {type} <Count>{count}</Count>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Toggle
        variant="outline"
        size="sm"
        className={`ml-auto ${PRESSED}`}
        pressed={failuresOnly}
        onPressedChange={(failuresOnly) => onChange({ ...filter, failuresOnly })}
      >
        Failures only <Count>{counts.failures}</Count>
      </Toggle>
    </section>
  );
}

function Count({ children }: { children: number }) {
  return <span className="text-muted-foreground tabular-nums">{children}</span>;
}
