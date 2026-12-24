import { Circle } from "lucide-react";
import { Link } from "wouter";
import { sessionPath } from "@/routes.ts";
import { useSessionList } from "@/use-session-list.ts";
import type { EventOf, EventRow } from "../rows.ts";
import { TimelineRow } from "../TimelineRow.tsx";

type SessionEvent = EventOf<
  "session.started" | "session.resumed" | "session.forked" | "session.named" | "session.interrupted"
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
      {row.event.type === "session.forked" ? (
        <ForkedFrom parentId={row.event.payload.parentSessionId} />
      ) : (
        <span className="text-muted-foreground">{describe(row.event)}</span>
      )}
    </TimelineRow>
  );
}

function ForkedFrom({ parentId }: { parentId: string | null }) {
  const list = useSessionList();
  if (parentId === null) {
    return <span className="text-muted-foreground">Forked from another session</span>;
  }

  const shortName = `session ${parentId.slice(0, 8)}`;
  const parent =
    list.status === "ready"
      ? list.repositories.flatMap(({ sessions }) => sessions).find(({ id }) => id === parentId)
      : undefined;
  if (!parent) {
    const isMissing = list.status === "ready";
    return (
      <span className="text-muted-foreground">
        Forked from {shortName}
        {isMissing && ", which LoopWatch has not stored"}
      </span>
    );
  }
  return (
    <span className="flex gap-1 text-muted-foreground">
      <span className="flex-none">Forked from</span>
      {/* Above the link that covers the row. */}
      <Link
        href={sessionPath(parentId)}
        className="relative z-1 truncate font-medium text-primary hover:underline"
      >
        {parent.title ?? shortName}
      </Link>
    </span>
  );
}

function describe(event: Exclude<SessionEvent, { type: "session.forked" }>): string {
  switch (event.type) {
    case "session.started":
      return "Session started";
    case "session.resumed":
      return "Session resumed";
    case "session.named":
      return event.payload.name === null
        ? "The session’s name was removed"
        : `Session named “${event.payload.name}”`;
    case "session.interrupted":
      return event.inferred ? "May have been interrupted" : "You interrupted the session";
  }
}
