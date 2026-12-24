import { File } from "lucide-react";
import { type FileChange, fileChanges } from "../file-changes.ts";
import type { StepRow } from "../rows.ts";
import { StepFrame } from "../StepFrame.tsx";
import { relativePath } from "../step-text.ts";

export function FileRow({ row, longestMs }: { row: StepRow; longestMs: number }) {
  const changes = fileChanges(row);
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
