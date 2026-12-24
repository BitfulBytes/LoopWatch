import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { type SessionList, useSessionList } from "../use-session-list.ts";
import { Page, PageMessage } from "./Page.tsx";
import { UnknownCircle } from "./SessionStatusIcon.tsx";
import { SessionTable } from "./SessionTable.tsx";

export function SessionListPage() {
  return (
    <Page title="Sessions">
      <SessionListContent list={useSessionList()} />
    </Page>
  );
}

function SessionListContent({ list }: { list: SessionList }) {
  if (list.status === "loading") return <PageMessage title="Loading sessions…" />;
  if (list.status === "failed") {
    return (
      <PageMessage title="Could not load sessions">Is the LoopWatch server running?</PageMessage>
    );
  }
  if (list.repositories.length === 0) return <NoSessions />;
  return <SessionTable repositories={list.repositories} />;
}

function NoSessions() {
  return (
    <Empty className="h-full text-left">
      <EmptyHeader className="w-full items-start">
        <EmptyMedia>
          <svg aria-hidden="true" viewBox="0 0 14 14" fill="none" className="size-9">
            <UnknownCircle strokeWidth={1} />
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
          Still empty after a session? Reload this page, and check that Claude Code’s transcripts
          aren’t turned off.
        </p>
      </EmptyContent>
    </Empty>
  );
}
