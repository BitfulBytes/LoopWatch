import { afterEach, beforeEach, expect, it } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let temp: string;

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), "loopwatch-cli-")));
});

afterEach(() => rmSync(temp, { recursive: true, force: true }));

function run(...args: string[]) {
  const result = Bun.spawnSync(["bun", join(import.meta.dir, "repositories-cli.ts"), ...args], {
    env: { ...process.env, HOME: temp },
  });
  return { code: result.exitCode, text: `${result.stdout}${result.stderr}`.trim() };
}

it("prints what changed", () => {
  const repo = join(temp, "repo");
  Bun.spawnSync(["git", "init", "--quiet", repo]);

  expect(run("add", repo)).toEqual({ code: 0, text: `Now following ${repo}` });
  expect(existsSync(join(temp, ".loopwatch", "repositories.json"))).toBe(true);
  expect(run("add", repo)).toEqual({ code: 0, text: `Already following ${repo}` });
  expect(run("list")).toEqual({ code: 0, text: repo });
  expect(run("remove", repo).text).toStartWith(`Stopped following ${repo}`);
  expect(run("remove", repo)).toEqual({ code: 0, text: `Already stopped following ${repo}` });
  expect(run("list")).toEqual({ code: 0, text: `${repo}  (removed)` });
});

it("fails with a readable message", () => {
  expect(run("add", temp)).toEqual({ code: 1, text: `${temp} is not in a Git repository.` });
  expect(run("remove", temp).code).toBe(1);
  expect(run("add").text).toStartWith("Choose which repositories");
});
