import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { clearFiles } from "../opened-files.ts";
import { useOpenedSessions } from "../opened-sessions.ts";
import { ChooseFilesButton } from "./ChooseFilesButton.tsx";
import { KeepScrollPosition } from "./KeepScrollPosition.tsx";
import { Page } from "./Page.tsx";
import { DashedCircle } from "./SessionStatusIcon.tsx";
import { SessionTable } from "./SessionTable.tsx";

export function SessionListPage() {
  const { repositories } = useOpenedSessions();
  const isEmpty = repositories.length === 0;
  return (
    <Page title="Sessions" actions={!isEmpty && <ListActions />}>
      <KeepScrollPosition>
        {isEmpty ? <NoSessions /> : <SessionTable repositories={repositories} />}
      </KeepScrollPosition>
    </Page>
  );
}

function ListActions() {
  return (
    <>
      <ChooseFilesButton variant="outline" size="sm">
        <Plus aria-hidden="true" data-icon="inline-start" />
        Add files
      </ChooseFilesButton>
      <Button variant="ghost" size="sm" onClick={clearFiles}>
        Clear all
      </Button>
    </>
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
          Drop your Claude Code transcripts anywhere on this page, or choose them. They are{" "}
          <code>.jsonl</code> files, and you can open several at once.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="items-start">
        <ChooseFilesButton>Choose files</ChooseFilesButton>
        <p className="text-muted-foreground">
          Your files stay in this browser. Nothing is uploaded, and a refresh clears them.
        </p>
      </EmptyContent>
    </Empty>
  );
}
