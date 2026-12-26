import { plural } from "@loopwatch/shared/plural";
import { TriangleAlert, X } from "lucide-react";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import { dismissProblems, type OpeningProblem, useFileOpening } from "../opened-files.ts";

/** These files are not shown at all. */
const NOT_OPENED: OpeningProblem["kind"][] = ["empty", "not-a-transcript", "unreadable"];

/** Names each file that had a problem when files were last opened. Shows nothing when all went well. */
export function FileProblems() {
  const { problems } = useFileOpening();
  if (problems.length === 0) return null;
  const count = plural(problems.length, "file");
  const noneOpened = problems.every(({ kind }) => NOT_OPENED.includes(kind));

  return (
    <Alert className="mx-5 mt-3 w-auto flex-none">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>
        {noneOpened ? `${count} could not be opened` : `There is a problem with ${count}`}
      </AlertTitle>
      <AlertDescription className="max-h-40 overflow-auto">
        <ul>
          {problems.map(({ file, message }, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two files can have the same name and problem.
            <li key={index}>
              <span className="wrap-anywhere font-mono text-foreground text-xs">{file}</span>:{" "}
              {message}
            </li>
          ))}
        </ul>
      </AlertDescription>
      <AlertAction>
        <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={dismissProblems}>
          <X aria-hidden="true" />
        </Button>
      </AlertAction>
    </Alert>
  );
}
