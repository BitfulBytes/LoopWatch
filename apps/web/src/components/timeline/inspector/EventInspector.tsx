import { Collapsible } from "@base-ui/react/collapsible";
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { clearSelectedEvent, useSelectedEventId } from "@/use-selected-event.ts";
import { eventsOf, type Row } from "../rows.ts";
import { EventContent } from "./EventContent.tsx";
import { EventFacts } from "./EventFacts.tsx";
import { RawEvent } from "./RawEvent.tsx";

interface EventInspectorProps {
  rows: readonly Row[];
  /** The rows that the timeline has drawn so far. In a long session the others follow. */
  drawn: readonly Row[];
}

/** Everything known about the event that the address names, beside the timeline. */
export function EventInspector({ rows, drawn }: EventInspectorProps) {
  const openId = useSelectedEventId();
  /** Stays after closing, so that the panel keeps its content while it slides out. */
  const [selectedId, setSelectedId] = useState(openId);
  if (openId !== null && openId !== selectedId) setSelectedId(openId);
  const heading = useRef<HTMLHeadingElement>(null);
  const row = useMemo(
    () => rows.find((candidate) => eventsOf(candidate).some(({ id }) => id === selectedId)),
    [rows, selectedId],
  );
  const rowId = row?.id;

  // Only when the selection changes, so that live events never move the focus or the timeline.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above.
  useEffect(() => {
    if (openId === null || rowId === undefined) return;
    heading.current?.focus({ preventScroll: true });
  }, [openId, rowId === undefined]);

  const isDrawn = useMemo(() => row !== undefined && drawn.includes(row), [drawn, row]);
  /** The last event that the timeline went to. */
  const shownId = useRef<string | null>(null);
  useEffect(() => {
    if (openId === null) shownId.current = null;
    if (!isDrawn || rowId === undefined || openId === null || shownId.current === openId) return;
    shownId.current = openId;
    document.getElementById(rowId)?.scrollIntoView({ block: "nearest" });
  }, [openId, rowId, isDrawn]);

  function close() {
    clearSelectedEvent();
    if (rowId !== undefined) document.getElementById(rowId)?.querySelector("a")?.focus();
  }

  return (
    <Collapsible.Root open={openId !== null} className="contents">
      <Collapsible.Panel
        render={<aside />}
        aria-label="Event details"
        inert={openId === null}
        // Out of the way as soon as it closes, so that the timeline takes the space only once. Above the
        // buttons in the timeline.
        className="absolute inset-y-0 right-0 z-10 flex w-full max-w-120 flex-none flex-col border-l bg-background transition-transform duration-200 ease-out data-ending-style:translate-x-full data-starting-style:translate-x-full lg:data-open:static"
      >
        <header className="flex flex-none items-center justify-between gap-3 border-b py-2 pr-3 pl-5">
          <h2 ref={heading} tabIndex={-1} className="wrap-anywhere font-semibold outline-none">
            {row ? title(row) : "Event not found"}
          </h2>
          <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={close}>
            <X aria-hidden="true" />
          </Button>
        </header>
        <div
          key={selectedId}
          className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-5 py-4"
        >
          {row && selectedId !== null ? (
            <Details row={row} selectedId={selectedId} />
          ) : (
            <p className="wrap-anywhere text-muted-foreground">
              This session has no event with the ID {selectedId}
            </p>
          )}
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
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
