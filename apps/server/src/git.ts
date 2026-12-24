export interface GitRepository {
  /** The main working tree, also when asked from a subfolder or another worktree. */
  root: string;
  /** Its other worktrees, wherever they are. */
  worktrees: string[];
}

/**
 * The repository that `folder` belongs to, or null when it is not in one or no longer exists. A
 * submodule or a clone inside another repository counts as a repository of its own.
 */
export function findGitRepository(folder: string): GitRepository | null {
  const dirs = git(folder, "rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir");
  const list = git(folder, "worktree", "list", "--porcelain", "-z");
  if (dirs === null || list === null) return null;

  // Git lists the main working tree first.
  const [main, ...worktrees] = list
    .split("\0")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length));
  if (!main) return null;

  // For a submodule, Git lists a folder inside `.git` as the main one, so ask for it directly.
  const [gitDir, commonDir] = dirs.split("\n");
  const topLevel = gitDir === commonDir ? git(folder, "rev-parse", "--show-toplevel") : null;
  return { root: topLevel?.replace(/\n$/, "") || main, worktrees };
}

/** Git's output, or null when it refuses. Throws when Git is not installed. */
function git(folder: string, ...args: string[]): string | null {
  // Inside a Git hook, variables such as GIT_DIR would point Git at another repository.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  const result = Bun.spawnSync(["git", "-C", folder, ...args], { env, stderr: "ignore" });
  return result.success ? result.stdout.toString() : null;
}
