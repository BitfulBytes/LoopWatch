import { dataFolder } from "./data-folder.ts";
import { addRepository, listRepositories, removeRepository } from "./repositories.ts";

const USAGE = `Choose which repositories LoopWatch follows.

  bun run repos add <folder>      Follow a repository and all its worktrees
  bun run repos list              Show the chosen repositories
  bun run repos remove <folder>   Stop following one and keep what is stored`;

function run([command, folder, ...rest]: string[]): string {
  const data = dataFolder();
  if (command === "list" && folder === undefined) return list(data);
  if (command === "add" && folder && rest.length === 0) {
    const { repository, changed } = addRepository(data, folder);
    return `${changed ? "Now following" : "Already following"} ${repository.path}`;
  }
  if (command === "remove" && folder && rest.length === 0) {
    const result = removeRepository(data, folder);
    if (!result) throw new Error(`LoopWatch does not follow ${folder}. Nothing changed.`);
    const { repository, changed } = result;
    return changed
      ? `Stopped following ${repository.path}. What is already stored is kept.`
      : `Already stopped following ${repository.path}`;
  }
  throw new Error(USAGE);
}

function list(data: string): string {
  const repositories = listRepositories(data);
  if (repositories.length === 0) return "No repositories yet. Add one: bun run repos add <folder>";
  return repositories
    .flatMap(({ path, worktrees, removed }) => [
      removed ? `${path}  (removed)` : path,
      ...worktrees.map((worktree) => `  worktree ${worktree}`),
    ])
    .join("\n");
}

try {
  console.log(run(process.argv.slice(2)));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
