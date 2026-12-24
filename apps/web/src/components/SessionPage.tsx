import { promptTitle } from "@loopwatch/shared/prompt";
import { firstRequest, ownWork, toTimeline } from "@loopwatch/shared/timeline";
import { useMemo } from "react";
import { Timeline } from "@/components/timeline/Timeline.tsx";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert.tsx";
import type { StoredEvent } from "../session-stream.ts";
import { type SessionEvents, useSessionEvents } from "../use-session-events.ts";
import { ConnectionStatus } from "./ConnectionStatus.tsx";
import { Page, PageMessage } from "./Page.tsx";

export function SessionPage({ sessionId }: { sessionId: string }) {
  const session = useSessionEvents(sessionId);
  const events = session.status === "ready" ? session.events : undefined;
  const prompt = useMemo(() => firstPrompt(events ?? []), [events]);

  return (
    <Page
      title={prompt ?? sessionId}
      repository={events?.[0]?.event.repository.path}
      status={session.status === "ready" && <ConnectionStatus connection={session.connection} />}
    >
      <SessionContent session={session} />
    </Page>
  );
}

function firstPrompt(events: StoredEvent[]): string | undefined {
  // By time, because an earlier prompt can arrive later.
  const timeline = toTimeline(ownWork(events.map(({ event }) => event)));
  const request = firstRequest(timeline);
  return request ? promptTitle(request.payload) : undefined;
}

function SessionContent({ session }: { session: SessionEvents }) {
  if (session.status === "loading") return <PageMessage title="Loading session…" />;
  if (session.status === "unknown") {
    return <PageMessage title="LoopWatch has no session with this ID" />;
  }
  if (session.status === "failed") {
    return (
      <PageMessage title="Could not load this session">
        Is the LoopWatch server running?
      </PageMessage>
    );
  }
  return (
    <div className="flex h-full flex-col">
      {session.connection === "disconnected" && (
        <Alert className="m-3 w-auto flex-none">
          <AlertTitle>Live updates stopped</AlertTitle>
          <AlertDescription>Reload the page to continue.</AlertDescription>
        </Alert>
      )}
      <Timeline events={session.events} />
    </div>
  );
}
