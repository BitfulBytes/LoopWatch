import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { useOpenedSessions } from "../opened-sessions.ts";
import { KeepScrollPosition } from "./KeepScrollPosition.tsx";
import { Page } from "./Page.tsx";
import { DashedCircle } from "./SessionStatusIcon.tsx";
import { SessionTable } from "./SessionTable.tsx";

export function SessionListPage() {
  const { repositories } = useOpenedSessions();
  return (
    <Page title="Sessions">
      <KeepScrollPosition>
        {repositories.length === 0 ? <NoSessions /> : <SessionTable repositories={repositories} />}
      </KeepScrollPosition>
    </Page>
  );
}

function NoSessions() {
  return (
    <Empty className="h-full text-left">
      <EmptyHeader className="w-full items-start">
        <EmptyMedia>
          <svg aria-hidden="true" viewBox="0 0 14 14" fill="none" className="size-9">
            <DashedCircle strokeWidth={1} />
          </svg>
        </EmptyMedia>
        <EmptyTitle>
          <h2>No sessions open</h2>
        </EmptyTitle>
        <EmptyDescription>
          LoopWatch no longer follows live sessions. Opening your own Claude Code transcripts is not
          possible yet.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="items-start">
        <p className="text-muted-foreground">To look around with invented sessions, run:</p>
        <code className="w-full rounded-md border bg-muted px-3 py-2">bun run dev:fixtures</code>
      </EmptyContent>
    </Empty>
  );
}
