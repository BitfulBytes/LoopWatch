import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { createDataFolder } from "./data-folder.ts";
import { findGitRepository } from "./git.ts";

export interface Repository {
  /** Root of the repository. Every event of its sessions records this path. */
  path: string;
  /** Every other worktree seen so far. Kept after Git forgets them, because sessions still name them. */
  worktrees: string[];
  /** No longer followed. Kept, because rebuilding its stored events needs the path. */
  removed: boolean;
}

export interface Change {
  repository: Repository;
  /** False when it was already so. */
  changed: boolean;
}

const FORMAT_VERSION = 1;

/** Every repository ever chosen, including removed ones. */
export function listRepositories(dataFolder: string): Repository[] {
  const file = listFile(dataFolder);
  if (!existsSync(file)) return [];
  let content: { version?: unknown; repositories?: unknown } | null = null;
  try {
    content = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  if (content?.version !== FORMAT_VERSION || !Array.isArray(content.repositories)) {
    throw new Error(`${file} is damaged or was written by another version of LoopWatch.`);
  }
  return content.repositories;
}

/** Follows the repository that `folder` is in, which can be a subfolder or a worktree of it. */
export function addRepository(dataFolder: string, folder: string): Change {
  const found = findGitRepository(folder);
  if (!found) throw new Error(`${resolve(folder)} is not in a Git repository.`);

  const repositories = listRepositories(dataFolder);
  let repository = repositories.find(({ path }) => path === found.root);
  const changed = !repository || repository.removed;
  if (!repository) {
    repository = { path: found.root, worktrees: [], removed: false };
    repositories.push(repository);
  }
  const newWorktrees = rememberWorktrees(repository, found.worktrees);
  repository.removed = false;
  if (changed || newWorktrees) save(dataFolder, repositories);
  return { repository, changed };
}

/** Stops following a repository. Returns null when it was never chosen. */
export function removeRepository(dataFolder: string, folder: string): Change | null {
  // The folder itself may be gone, and then only its exact path can be recognised.
  const root = findGitRepository(folder)?.root ?? resolve(folder);
  const repositories = listRepositories(dataFolder);
  const repository = repositories.find(({ path }) => path === root);
  if (!repository) return null;

  const changed = !repository.removed;
  if (changed) {
    repository.removed = true;
    save(dataFolder, repositories);
  }
  return { repository, changed };
}

/**
 * The followed repository that a session belongs to, from the `cwd` in its transcript, or null when
 * its lines must not be stored. When the session took place does not matter.
 *
 * This asks Git, so that new worktrees are recognised and a repository inside a followed one is not
 * mistaken for it. Call it once per `cwd`, not once per line.
 */
export function followedRepository(dataFolder: string, cwd: string): string | null {
  const repositories = listRepositories(dataFolder);
  const found = findGitRepository(cwd);
  const repository = found
    ? repositories.find(({ path }) => path === found.root)
    : closest(repositories, cwd);
  if (!repository || repository.removed) return null;
  if (found && rememberWorktrees(repository, found.worktrees)) save(dataFolder, repositories);
  return repository.path;
}

/**
 * True when the folder exists and is in no Git repository, chosen or not. It looks for `.git` itself,
 * because Git also reports none when it refuses to open a repository.
 */
export function isOutsideRepositories(folder: string): boolean {
  if (!existsSync(folder)) return false;
  let current = resolve(folder);
  while (!existsSync(join(current, ".git"))) {
    if (dirname(current) === current) return true;
    current = dirname(current);
  }
  return false;
}

/**
 * The repository that an already stored session belongs to, for rebuilding its events. It includes
 * removed repositories and uses only the list, because the folders may be gone.
 */
export function storedRepository(dataFolder: string, cwd: string): string | null {
  return closest(listRepositories(dataFolder), cwd)?.path ?? null;
}

/** The repository with the innermost folder around `cwd`, as one can be inside another. */
function closest(repositories: Repository[], cwd: string): Repository | undefined {
  let best: { repository: Repository; length: number } | undefined;
  for (const repository of repositories) {
    for (const folder of [repository.path, ...repository.worktrees]) {
      const inside = cwd === folder || cwd.startsWith(folder + sep);
      if (inside && folder.length > (best?.length ?? 0)) {
        best = { repository, length: folder.length };
      }
    }
  }
  return best?.repository;
}

/** Returns whether any of them was new. */
function rememberWorktrees(repository: Repository, worktrees: string[]): boolean {
  const added = worktrees.filter((path) => !repository.worktrees.includes(path));
  repository.worktrees.push(...added);
  return added.length > 0;
}

function listFile(dataFolder: string): string {
  return join(dataFolder, "repositories.json");
}

/** Replaces the file in one step, so that a reader never sees half of it. */
function save(dataFolder: string, repositories: Repository[]) {
  createDataFolder(dataFolder);
  const file = listFile(dataFolder);
  const temporary = `${file}.${process.pid}.tmp`;
  const content = JSON.stringify({ version: FORMAT_VERSION, repositories }, null, 2);
  writeFileSync(temporary, `${content}\n`, { mode: 0o600 });
  renameSync(temporary, file);
}
