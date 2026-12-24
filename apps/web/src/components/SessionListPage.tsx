import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { type LiveSessionList, useLiveSessionList } from "../use-live-session-list.ts";
import { ConnectionStatus } from "./ConnectionStatus.tsx";
import { KeepScrollPosition } from "./KeepScrollPosition.tsx";
import { LiveUpdatesStopped } from "./LiveUpdatesStopped.tsx";
import { Page, PageMessage } from "./Page.tsx";
import { DashedCircle } from "./SessionStatusIcon.tsx";
import { SessionTable } from "./SessionTable.tsx";

export function SessionListPage() {
  const list = useLiveSessionList();
  return (
    <Page
      title="Sessions"
      status={list.status === "ready" && <ConnectionStatus connection={list.connection} />}
    >
      <SessionListContent list={list} />
    </Page>
  );
}

function SessionListContent({ list }: { list: LiveSessionList }) {
  if (list.status === "loading") return <PageMessage title="Loading sessions…" />;
  if (list.status === "failed") {
    return (
      <PageMessage title="Could not load sessions">Is the LoopWatch server running?</PageMessage>
    );
  }
  return (
    <KeepScrollPosition>
      {list.connection === "disconnected" && <LiveUpdatesStopped />}
      {list.repositories.length === 0 ? (
        <NoSessions />
      ) : (
        <SessionTable repositories={list.repositories} />
      )}
    </KeepScrollPosition>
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
          <h2>No sessions yet</h2>
        </EmptyTitle>
        <EmptyDescription>
          Choose a repository to follow. LoopWatch lists the Claude Code sessions you run there and
          installs nothing in it.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="items-start">
        <code className="w-full rounded-md border bg-muted px-3 py-2">
          bun run repos add &lt;folder&gt;
        </code>
        <p className="text-muted-foreground">
          Still empty after a session? Check that Claude Code’s transcripts aren’t turned off.
        </p>
      </EmptyContent>
    </Empty>
  );
}
