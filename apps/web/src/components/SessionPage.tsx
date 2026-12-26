import { sessionTitle } from "@loopwatch/shared/session-title";
import { useMemo } from "react";
import { Link } from "wouter";
import type { SessionEvent } from "@/components/timeline/rows.ts";
import { Timeline } from "@/components/timeline/Timeline.tsx";
import { useOpenedSessions } from "../opened-sessions.ts";
import { SESSION_LIST_ROUTE } from "../routes.ts";
import { Page, PageMessage } from "./Page.tsx";

export function SessionPage({ sessionId }: { sessionId: string }) {
  const events = useOpenedSessions().events.get(sessionId);
  return events ? <OpenedSession sessionId={sessionId} events={events} /> : <SessionNotOpen />;
}

interface OpenedSessionProps {
  sessionId: string;
  events: readonly SessionEvent[];
}

function OpenedSession({ sessionId, events }: OpenedSessionProps) {
  const title = useMemo(() => sessionTitle(events), [events]);
  return (
    <Page title={title ?? sessionId} repository={events[0]?.repository.path}>
      <div className="flex h-full flex-col">
        <Timeline events={events} />
      </div>
    </Page>
  );
}

/** After a refresh, or for an address that someone else sent. */
function SessionNotOpen() {
  return (
    <Page title="Session not open">
      <PageMessage title="This session is no longer open">
        LoopWatch forgets your files when you refresh or close the page, and this address only works
        while the file is open. <Link href={SESSION_LIST_ROUTE}>Go to the start page</Link>
      </PageMessage>
    </Page>
  );
}
