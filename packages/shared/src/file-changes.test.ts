import { expect, it } from "bun:test";
import { describeChanges, type FileChange, totalChanges } from "./file-changes.ts";

const change = (path: string, lines: FileChange["lines"]): FileChange => ({
  path,
  operation: "modified",
  lines,
});

it("counts a file once and adds up its lines", () => {
  const total = totalChanges([
    change("a.ts", { added: 2, removed: 1 }),
    change("a.ts", { added: 1, removed: 0 }),
    change("b.ts", { added: 0, removed: 4 }),
  ]);
  expect(describeChanges(total)).toBe("2 files changed, +3 −5");
});

it("leaves the lines out when some are not known", () => {
  const total = totalChanges([change("a.ts", { added: 2, removed: 1 }), change("b.ts", null)]);
  expect(describeChanges(total)).toBe("2 files changed");
});
