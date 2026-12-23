import { Glob } from "bun";

interface Rule {
  reason: string;
  paths: string[];
}

/** Files that are always a one-way door, whatever the reviewer says. Globs match the whole path. */
export const ONE_WAY_RULES: Rule[] = [
  {
    // Includes everything the reviewer follows as instructions, and what CI checks before a merge.
    reason: "Changes how pull requests are reviewed, classified or checked",
    paths: [
      ".github/workflows/**",
      ".github/actions/**",
      ".claude/**",
      "**/CLAUDE.md",
      "**/AGENTS.md",
      "**/REVIEW.md",
      "tools/pr-gate/src/**",
      "tools/pr-gate/*.json",
      "package.json",
      "biome.json",
      "**/bunfig.toml",
    ],
  },
  {
    // A dependency change always changes the lockfile, because CI installs with --frozen-lockfile.
    reason: "Adds or changes a dependency or the Bun version",
    paths: ["bun.lock", ".bun-version", "**/.npmrc", "patches/**"],
  },
  {
    reason: "Changes the event schema or how data is stored",
    paths: [
      "packages/shared/src/event*.ts",
      "**/*schema*.ts",
      "**/migrations/**",
      "**/*migration*.ts",
      "**/*.sql",
    ],
  },
  {
    reason: "Could change who can reach the server",
    paths: ["apps/server/src/serve.ts", "apps/server/src/main.ts", "apps/web/vite.config.ts"],
  },
  { reason: "Could let private files into the repository", paths: ["**/.gitignore"] },
  { reason: "Records a project decision", paths: ["docs/decisions/**"] },
];

export function matchRules(paths: string[]): string[] {
  return ONE_WAY_RULES.flatMap(({ reason, paths: patterns }) => {
    const globs = patterns.map((pattern) => new Glob(pattern));
    const hit = paths.find((path) => globs.some((glob) => glob.match(path)));
    return hit ? [`${reason} (\`${hit}\`)`] : [];
  });
}
