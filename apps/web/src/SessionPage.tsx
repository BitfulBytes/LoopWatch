import { Page, PageMessage } from "./Page.tsx";
import type { StoredEvent } from "./session-stream.ts";
import { type SessionEvents, useSessionEvents } from "./use-session-events.ts";

export function SessionPage({ sessionId }: { sessionId: string }) {
  const session = useSessionEvents(sessionId);
  const events = session.status === "ready" ? session.events : [];

  return (
    <Page title={firstPrompt(events) ?? sessionId} repository={events[0]?.event.repository.path}>
      <SessionContent session={session} />
    </Page>
  );
}

function firstPrompt(events: StoredEvent[]): string | undefined {
  for (const { event } of events) if (event.type === "prompt.submitted") return event.payload.text;
}

function SessionContent({ session }: { session: SessionEvents }) {
  if (session.status === "loading") return <PageMessage>Loading session…</PageMessage>;
  if (session.status === "unknown") {
    return <PageMessage>LoopWatch has no session with this ID</PageMessage>;
  }
  if (session.status === "failed") {
    return <PageMessage>Could not load this session. Is the LoopWatch server running?</PageMessage>;
  }
  return (
    <>
      {!session.live && <PageMessage>Live updates stopped. Reload to continue.</PageMessage>}
      <EventList events={session.events} />
    </>
  );
}

/** Placeholder: LW-23 replaces this with the timeline. */
function EventList({ events }: { events: StoredEvent[] }) {
  return (
    <ol aria-label="Events" className="py-1">
      {events.map(({ position, event }) => (
        <li key={event.id} value={position} className="px-5 py-1.5">
          {event.type}
        </li>
      ))}
    </ol>
  );
}
