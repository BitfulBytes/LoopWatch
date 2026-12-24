import { type FileChange, fileChanges } from "@loopwatch/shared/file-changes";
import { relativePath } from "@loopwatch/shared/tool-input";
import { File } from "lucide-react";
import type { StepRow } from "../rows.ts";
import { StepFrame } from "../StepFrame.tsx";

export function FileRow({ row, longestMs }: { row: StepRow; longestMs: number }) {
  const changes = fileChanges(row.events);
  const repository = row.events[0]?.repository.path ?? "";
  return (
    <StepFrame
      row={row}
      longestMs={longestMs}
      icon={File}
      type="File"
      note={changes.map(describe).join("\n")}
    >
      {changes.map(({ path }) => relativePath(path, repository)).join("\n")}
    </StepFrame>
  );
}

function describe({ operation, lines }: FileChange): string {
  const verb = operation === "created" ? "Created" : "Changed";
  if (lines === null) return `${verb}, no diff recorded`;
  if (operation === "created") return `Created, +${lines.added}`;
  return `+${lines.added} −${lines.removed}`;
}
