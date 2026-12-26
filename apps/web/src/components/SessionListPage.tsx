import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { clearFiles } from "../opened-files.ts";
import { useOpenedSessions } from "../opened-sessions.ts";
import { ChooseFilesButton } from "./ChooseFilesButton.tsx";
import { KeepScrollPosition } from "./KeepScrollPosition.tsx";
import { LandingPage } from "./LandingPage.tsx";
import { Page } from "./Page.tsx";
import { SessionTable } from "./SessionTable.tsx";

/** The start page: the sessions that are open, or the landing page when there are none. */
export function SessionListPage() {
  const { repositories } = useOpenedSessions();
  if (repositories.length === 0) return <LandingPage />;
  return (
    <Page title="Sessions" actions={<ListActions />}>
      <KeepScrollPosition>
        <SessionTable repositories={repositories} />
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
