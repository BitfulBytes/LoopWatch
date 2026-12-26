import { Timeline } from "@/components/timeline/Timeline.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { exampleSession } from "../example-session.ts";
import { ChooseFilesButton } from "./ChooseFilesButton.tsx";
import { Page } from "./Page.tsx";

/** The example at its own address, so that it can be shared and works after a refresh. */
export function ExamplePage() {
  const { title, events } = exampleSession();
  return (
    <Page
      title={title}
      repository={events[0]?.repository.path}
      actions={
        <>
          <Badge variant="secondary">Example</Badge>
          <ChooseFilesButton variant="outline" size="sm">
            {/* One element, because the button puts space between them. */}
            <span>
              Open <span className="max-md:hidden">your </span>files
            </span>
          </ChooseFilesButton>
        </>
      }
    >
      <div className="flex h-full flex-col">
        <Timeline events={events} />
      </div>
    </Page>
  );
}
