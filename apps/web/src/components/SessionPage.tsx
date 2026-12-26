import type { MissingTranscripts } from "@loopwatch/claude-code-adapter/opening";
import { sessionTitle } from "@loopwatch/shared/session-title";
import { useMemo } from "react";
import { Link } from "wouter";
import type { SessionEvent } from "@/components/timeline/rows.ts";
import { Timeline } from "@/components/timeline/Timeline.tsx";
import { buttonVariants } from "@/components/ui/button.tsx";
import { useOpenedSessions } from "../opened-sessions.ts";
import { EXAMPLE_ROUTE, SESSION_LIST_ROUTE } from "../routes.ts";
import { ChooseFilesButton } from "./ChooseFilesButton.tsx";
import { MissingFilesNotice } from "./MissingFilesNotice.tsx";
import { Page, PageMessage } from "./Page.tsx";

export function SessionPage({ sessionId }: { sessionId: string }) {
  const { events: opened, missing } = useOpenedSessions();
  const events = opened.get(sessionId);
  if (!events) return <SessionNotOpen />;
  return <OpenedSession sessionId={sessionId} events={events} missing={missing?.get(sessionId)} />;
}

interface OpenedSessionProps {
  sessionId: string;
  events: readonly SessionEvent[];
  missing: MissingTranscripts | undefined;
}

function OpenedSession({ sessionId, events, missing }: OpenedSessionProps) {
  const title = useMemo(() => sessionTitle(events), [events]);
  return (
    <Page title={title ?? sessionId} repository={events[0]?.repository.path}>
      <div className="flex h-full flex-col">
        {missing && <MissingFilesNotice missing={missing} />}
        <Timeline events={events} />
      </div>
    </Page>
  );
}

/** After a refresh, or for an address that someone else sent. */
function SessionNotOpen() {
  return (
    <Page
      title="Session not open"
      actions={
        <Link href={EXAMPLE_ROUTE} className={buttonVariants({ variant: "ghost", size: "sm" })}>
          View the example
        </Link>
      }
    >
      <PageMessage
        title="This session is no longer open"
        action={<ChooseFilesButton>Choose files</ChooseFilesButton>}
      >
        LoopWatch forgets your files when you refresh or close the page, and this address only works
        while the file is open. Open the transcript again to read it.{" "}
        <Link href={SESSION_LIST_ROUTE}>Go to the start page</Link>
      </PageMessage>
    </Page>
  );
}
