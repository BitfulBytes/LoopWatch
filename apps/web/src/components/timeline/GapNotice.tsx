import { plural } from "@loopwatch/shared/plural";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { GapKind, Gaps } from "./gaps.ts";

/** In the order the notice lists them. */
const DESCRIPTIONS: [GapKind, (count: number) => string][] = [
  ["unreadable-line", (count) => `${plural(count, "transcript line")} could not be read`],
  ["mapping-failed", (count) => `${plural(count, "transcript line")} could not be understood`],
  ["unmapped", (count) => `${plural(count, "record")} of a type not known to LoopWatch yet`],
  ["missing-output", (count) => `${plural(count, "tool output")} only stored in shortened form`],
];

/** Says that the session was not fully captured, and why. Shows nothing when there are no gaps. */
export function GapNotice({ gaps, onShow }: { gaps: Gaps; onShow: () => void }) {
  if (gaps.size === 0) return null;
  // Shortened output hides no events.
  const eventsMayBeMissing = [...gaps.keys()].some((kind) => kind !== "missing-output");
  const reasons = DESCRIPTIONS.flatMap(([kind, describe]) => {
    const count = gaps.get(kind);
    return count === undefined ? [] : [describe(count)];
  });

  return (
    // Not an alert, which would interrupt a screen reader each time a live session gets another gap.
    <Alert role="status" className="mx-5 mt-3 w-auto flex-none pr-28">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>
        {eventsMayBeMissing ? "This timeline may be incomplete" : "Some output is incomplete"}
      </AlertTitle>
      <AlertDescription>{reasons.join(", ")}</AlertDescription>
      <AlertAction>
        <Button variant="outline" size="sm" onClick={onShow}>
          Show gaps
        </Button>
      </AlertAction>
    </Alert>
  );
}
