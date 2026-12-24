import { afterEach, beforeEach, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addRepository,
  followedRepository,
  isOutsideRepositories,
  listRepositories,
  removeRepository,
  storedRepository,
} from "./repositories.ts";

let temp: string;
let data: string;
let repo: string;

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), "loopwatch-repositories-")));
  data = join(temp, "data");
  repo = createRepository("repo");
});

afterEach(() => rmSync(temp, { recursive: true, force: true }));

function git(folder: string, ...args: string[]) {
  const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
  const settings = [...identity, "-c", "commit.gpgsign=false", "-c", "protocol.file.allow=always"];
  const result = Bun.spawnSync(["git", "-C", folder, ...settings, ...args]);
  if (!result.success) throw new Error(result.stderr.toString());
}

function createFolder(...path: string[]): string {
  const folder = join(temp, ...path);
  mkdirSync(folder, { recursive: true });
  return folder;
}

function createRepository(...path: string[]): string {
  const folder = createFolder(...path);
  git(folder, "init", "--quiet");
  git(folder, "commit", "--quiet", "--allow-empty", "--message", "First");
  return folder;
}

function createWorktree(name: string): string {
  const folder = join(temp, name);
  git(repo, "worktree", "add", "--quiet", "--detach", folder);
  return folder;
}

it("adds a repository once", () => {
  expect(addRepository(data, repo).changed).toBe(true);
  expect(addRepository(data, repo).changed).toBe(false);
  expect(listRepositories(data)).toEqual([{ path: repo, worktrees: [], removed: false }]);
});

it("adds the whole repository from a subfolder or a worktree", () => {
  const worktree = createWorktree("worktree");

  expect(addRepository(data, createFolder("repo", "src")).repository.path).toBe(repo);
  expect(addRepository(data, worktree)).toMatchObject({
    repository: { path: repo },
    changed: false,
  });
});

it("refuses a folder that is not in a repository", () => {
  expect(() => addRepository(data, createFolder("plain"))).toThrow("not in a Git repository");
  expect(() => addRepository(data, join(temp, "missing"))).toThrow("not in a Git repository");
  expect(listRepositories(data)).toEqual([]);
});

it("follows only sessions in a chosen repository", () => {
  const other = createRepository("repo-2");
  const subfolder = createFolder("repo", "src");
  expect(followedRepository(data, repo)).toBeNull();

  addRepository(data, repo);

  expect(followedRepository(data, repo)).toBe(repo);
  expect(followedRepository(data, subfolder)).toBe(repo);
  expect(followedRepository(data, other)).toBeNull();
  expect(followedRepository(data, temp)).toBeNull();
});

it("follows sessions from before the repository was added, also when their folder is gone", () => {
  const cwd = join(repo, "deleted", "folder");
  expect(followedRepository(data, cwd)).toBeNull();

  addRepository(data, repo);

  expect(followedRepository(data, cwd)).toBe(repo);
  expect(followedRepository(data, `${repo}-2/deleted`)).toBeNull();
});

it("follows a worktree outside the folder, also after it is deleted", () => {
  const before = createWorktree("before");
  addRepository(data, repo);
  const after = createWorktree("after");

  for (const worktree of [before, after]) {
    expect(followedRepository(data, worktree)).toBe(repo);
    git(repo, "worktree", "remove", worktree);
    expect(followedRepository(data, join(worktree, "src"))).toBe(repo);
  }
});

it("does not follow another repository inside a chosen one until it is chosen too", () => {
  const clone = createRepository("repo", "vendor", "clone");
  git(repo, "submodule", "--quiet", "add", createRepository("library"), "module");
  addRepository(data, repo);

  for (const inner of [clone, join(repo, "module")]) {
    expect(followedRepository(data, inner)).toBeNull();
    expect(removeRepository(data, inner)).toBeNull();
    expect(addRepository(data, inner).repository.path).toBe(inner);
    expect(followedRepository(data, inner)).toBe(inner);
    expect(storedRepository(data, inner)).toBe(inner);
  }
});

it("stops following a removed repository but keeps its path for stored sessions", () => {
  const worktree = createWorktree("worktree");
  addRepository(data, repo);

  expect(removeRepository(data, repo)?.changed).toBe(true);
  expect(removeRepository(data, repo)?.changed).toBe(false);

  expect(followedRepository(data, repo)).toBeNull();
  expect(followedRepository(data, worktree)).toBeNull();
  expect(followedRepository(data, join(repo, "deleted"))).toBeNull();
  expect(storedRepository(data, join(worktree, "src"))).toBe(repo);
});

it("follows a repository again after it was removed", () => {
  addRepository(data, repo);
  removeRepository(data, repo);

  expect(addRepository(data, repo).changed).toBe(true);
  expect(followedRepository(data, repo)).toBe(repo);
  expect(listRepositories(data)).toHaveLength(1);
});

it("removes a repository whose folder is gone, but not one that was never chosen", () => {
  addRepository(data, repo);
  rmSync(repo, { recursive: true });

  expect(removeRepository(data, join(temp, "other"))).toBeNull();
  expect(removeRepository(data, repo)?.changed).toBe(true);
});

it("keeps the list private and never overwrites one it cannot read", () => {
  addRepository(data, repo);
  const file = join(data, "repositories.json");
  expect(statSync(data).mode & 0o777).toBe(0o700);
  expect(statSync(file).mode & 0o777).toBe(0o600);

  for (const content of ["{", "null", '{"version":2,"repositories":[]}']) {
    writeFileSync(file, content);
    expect(() => addRepository(data, repo)).toThrow("damaged");
  }
});

it("tells a folder outside every repository from one that is in another or gone", () => {
  expect(isOutsideRepositories(temp)).toBe(true);
  expect(isOutsideRepositories(createFolder("repo", "src"))).toBe(false);
  expect(isOutsideRepositories(createWorktree("worktree"))).toBe(false);
  expect(isOutsideRepositories(join(temp, "deleted"))).toBe(false);
});
