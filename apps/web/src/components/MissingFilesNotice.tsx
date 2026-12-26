import type { MissingTranscripts } from "@loopwatch/claude-code-adapter/opening";
import { plural } from "@loopwatch/shared/plural";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert.tsx";
import { ChooseFilesButton } from "./ChooseFilesButton.tsx";

/** Says that a session has more transcripts than were opened. */
export function MissingFilesNotice({ missing }: { missing: MissingTranscripts }) {
  const { main, subagentCallIds } = missing;
  const calls = subagentCallIds.length;
  return (
    <Alert role="status" className="mx-5 mt-3 w-auto flex-none pr-28">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>
        {main ? "Only the work of subagents is shown" : "Some subagent work is missing"}
      </AlertTitle>
      <AlertDescription>
        {main && <>The transcript of the session itself is not open. </>}
        {calls > 0 && (
          <>
            {plural(calls, "call")} started subagents whose transcripts are not open. Claude Code
            keeps them in the <code>subagents</code> folder of the session.
          </>
        )}
      </AlertDescription>
      <AlertAction>
        <ChooseFilesButton variant="outline" size="sm">
          Add files
        </ChooseFilesButton>
      </AlertAction>
    </Alert>
  );
}
