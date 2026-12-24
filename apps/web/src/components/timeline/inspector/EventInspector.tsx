import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button.tsx";
import { clearSelectedEvent, useSelectedEventId } from "@/use-selected-event.ts";
import { eventsOf, type Row } from "../rows.ts";
import { EventContent } from "./EventContent.tsx";
import { EventFacts } from "./EventFacts.tsx";
import { RawEvent } from "./RawEvent.tsx";

/** Everything known about the event that the address names, beside the timeline. */
export function EventInspector({ rows }: { rows: Row[] }) {
  const selectedId = useSelectedEventId();
  const heading = useRef<HTMLHeadingElement>(null);
  const row = rows.find((candidate) => eventsOf(candidate).some(({ id }) => id === selectedId));
  const rowId = row?.id;

  // Only when the selection changes, so that live events never move the focus or the timeline.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above.
  useEffect(() => {
    if (rowId === undefined) return;
    heading.current?.focus({ preventScroll: true });
    document.getElementById(rowId)?.scrollIntoView({ block: "nearest" });
  }, [selectedId, rowId === undefined]);

  if (selectedId === null) return null;

  function close() {
    clearSelectedEvent();
    if (rowId !== undefined) document.getElementById(rowId)?.querySelector("a")?.focus();
  }

  return (
    <aside
      aria-label="Event details"
      className="absolute inset-y-0 right-0 flex w-full max-w-120 flex-none flex-col border-l bg-background lg:static"
    >
      <header className="flex flex-none items-center justify-between gap-3 border-b py-2 pr-3 pl-5">
        <h2 ref={heading} tabIndex={-1} className="wrap-anywhere font-semibold outline-none">
          {row ? title(row) : "Event not found"}
        </h2>
        <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={close}>
          <X aria-hidden="true" />
        </Button>
      </header>
      <div key={selectedId} className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-5 py-4">
        {row ? (
          <Details row={row} selectedId={selectedId} />
        ) : (
          <p className="wrap-anywhere text-muted-foreground">
            This session has no event with the ID {selectedId}
          </p>
        )}
      </div>
    </aside>
  );
}

function Details({ row, selectedId }: { row: Row; selectedId: string }) {
  return (
    <>
      <EventFacts row={row} selectedId={selectedId} />
      <EventContent row={row} />
      <section>
        <h3 className="mb-1.5 font-semibold">Raw events</h3>
        {eventsOf(row).map((event) => (
          <RawEvent
            key={event.id}
            event={event}
            // A link can name an event that has no row of its own.
            defaultOpen={event.id === selectedId && event.id !== row.id}
          />
        ))}
      </section>
    </>
  );
}

function title(row: Row): string {
  return row.kind === "step" ? (row.call.tool ?? "Unknown tool") : row.event.type;
}
