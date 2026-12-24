import { Circle } from "lucide-react";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

type SessionEvent = EventOf<
  "session.started" | "session.resumed" | "session.forked" | "session.interrupted"
>;

export function SessionRow({ row }: { row: EventRow<SessionEvent> }) {
  // The other inferred ones are certain enough to state.
  const isGuess = row.event.type === "session.interrupted" && row.event.inferred;
  return (
    <TimelineRow
      row={row}
      icon={Circle}
      type="Session"
      flag={isGuess ? "Inferred" : null}
      details={isGuess && "The prompt has no reply"}
    >
      <span className="text-muted-foreground">{describe(row.event)}</span>
    </TimelineRow>
  );
}

function describe(event: SessionEvent): string {
  switch (event.type) {
    case "session.started":
      return "Session started";
    case "session.resumed":
      return "Session resumed";
    case "session.forked": {
      const parent = event.payload.parentSessionId;
      return `Forked from ${parent === null ? "another session" : `session ${parent.slice(0, 8)}`}`;
    }
    case "session.interrupted":
      return event.inferred ? "May have been interrupted" : "You interrupted the session";
  }
}
