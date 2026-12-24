import { describe, expect, it } from "bun:test";
import { changesOnlyOwnPackages } from "./lockfile.ts";

const before = `{
  "lockfileVersion": 2,
  "workspaces": {
    "": { "name": "loopwatch", "devDependencies": { "typescript": "^7.1.2", }, },
    "apps/web": { "name": "@loopwatch/web", "dependencies": { "hono": "^5.0.5", }, },
  },
  "packages": {
    "@loopwatch/web": ["@loopwatch/web@workspace:apps/web"],
    "hono": ["hono@5.0.5", "", {}, "sha512-a"],
  },
}`;

describe("changesOnlyOwnPackages", () => {
  it("accepts a package that starts using one of ours", () => {
    const after = before.replace(
      `"hono": "^5.0.5",`,
      `"@loopwatch/shared": "workspace:*", "hono": "^5.0.5",`,
    );
    expect(after).not.toBe(before);
    expect(changesOnlyOwnPackages(before, after)).toBe(true);
  });

  it("accepts a new package of ours", () => {
    const after = before
      .replace(
        `"apps/web": {`,
        `"packages/new": { "name": "@loopwatch/new", "dependencies": { "@loopwatch/web": "workspace:*" } },\n"apps/web": {`,
      )
      .replace(
        `"packages": {`,
        `"packages": {\n"@loopwatch/new": ["@loopwatch/new@workspace:packages/new"],`,
      );
    expect(changesOnlyOwnPackages(before, after)).toBe(true);
  });

  it.each([
    ["adds a dependency", `"hono": "^5.0.5",`, `"hono": "^5.0.5", "zod": "^4.6.7",`],
    ["changes a version range", `"^5.0.5"`, `"^5.1.0"`],
    ["changes a resolved version", `hono@5.0.5`, `hono@5.0.6`],
    ["changes a checksum", `sha512-a`, `sha512-b`],
    [
      "adds an indirect dependency",
      `"packages": {`,
      `"packages": {\n"x": ["x@1.0.0", "", {}, "sha512-c"],`,
    ],
    [
      "adds an override",
      `"lockfileVersion": 2,`,
      `"lockfileVersion": 2, "overrides": { "hono": "4.0.0" },`,
    ],
    ["cannot be read", `{`, ``],
  ])("rejects a lockfile that %s", (_, from, to) => {
    const after = before.replace(from, to);
    expect(after).not.toBe(before);
    expect(changesOnlyOwnPackages(before, after)).toBe(false);
  });
});
