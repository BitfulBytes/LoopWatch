import { useState } from "react";
import type { SessionEvent } from "../rows.ts";

/** One event exactly as LoopWatch stored it. */
export function RawEvent({ event, defaultOpen }: { event: SessionEvent; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details open={open} onToggle={({ currentTarget }) => setOpen(currentTarget.open)}>
      <summary className="cursor-pointer py-1 font-mono text-xs/4.5">{event.type}</summary>
      {/* Only made when it is open, because an output can be very long. */}
      {open && (
        <pre className="wrap-anywhere mt-1 mb-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-muted px-3 py-2 font-mono text-xs/4.5">
          {JSON.stringify(event, null, 2)}
        </pre>
      )}
    </details>
  );
}
