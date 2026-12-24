import { describe, expect, it } from "bun:test";
import { matchRules } from "./rules.ts";

describe("matchRules", () => {
  it.each([
    ".github/workflows/ci.yml",
    ".claude/skills/pr/SKILL.md",
    "CLAUDE.md",
    "apps/web/CLAUDE.md",
    "apps/web/bunfig.toml",
    "tools/pr-gate/src/rules.ts",
    "tools/pr-gate/verdict.schema.json",
    ".github/CODEOWNERS",
    "package.json",
    "bun.lock",
    ".gitignore",
    "apps/web/screenshots/list.png",
    "packages/shared/src/event.ts",
    "apps/server/src/db/schema.ts",
    "apps/server/src/db/migrations/0001_init.sql",
    "apps/server/src/serve.ts",
    "docs/decisions/capture.md",
  ])("always counts %s as one-way", (path) => {
    expect(matchRules([path])).toHaveLength(1);
  });

  it.each([
    "README.md",
    "tools/pr-gate/README.md",
    "tools/pr-gate/NOTICE.md",
    ".github/pull_request_template.md",
    "apps/web/src/App.tsx",
    "apps/web/package.json",
    "packages/claude-code-adapter/src/read-lines.ts",
  ])("leaves %s to the reviewer", (path) => {
    expect(matchRules([path])).toEqual([]);
  });

  it("names the file that matched", () => {
    expect(matchRules(["README.md", "bun.lock"])[0]).toContain("`bun.lock`");
  });
});
